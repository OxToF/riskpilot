"use client";
// Non-custodial execution: the agent proposes, the user's wallet signs.
// Quotes and transactions come from Jupiter; prices are cross-checked against
// CoinGecko before anything is signed.

import { Connection, VersionedTransaction } from "@solana/web3.js";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUP = process.env.NEXT_PUBLIC_JUPITER_API || "https://lite-api.jup.ag/swap/v1";
const RPC = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";

export type Provider = {
  name: string;
  publicKey?: { toString(): string } | null;
  connect: (o?: any) => Promise<any>;
  disconnect?: () => Promise<void>;
  signTransaction?: (tx: VersionedTransaction) => Promise<VersionedTransaction>;
  signAndSendTransaction?: (tx: VersionedTransaction) => Promise<{ signature: string }>;
};

export function providers(): Provider[] {
  if (typeof window === "undefined") return [];
  const w = window as any;
  const out: Provider[] = [];
  const ph = w.phantom?.solana || (w.solana?.isPhantom ? w.solana : null);
  if (ph) out.push(Object.assign(ph, { name: "Phantom" }));
  if (w.solflare?.isSolflare) out.push(Object.assign(w.solflare, { name: "Solflare" }));
  if (w.backpack?.solana) out.push(Object.assign(w.backpack.solana, { name: "Backpack" }));
  return out;
}

export async function connect(p: Provider): Promise<string> {
  const r = await p.connect();
  const pk = r?.publicKey || p.publicKey;
  if (!pk) throw new Error("Wallet did not return a public key");
  return pk.toString();
}

export type Quote = {
  raw: any;
  inUsd: number;
  outUnits: number;
  execPrice: number; // USDC per unit actually received
  refPrice: number; // CoinGecko price
  deviation: number; // execPrice / refPrice - 1 (positive = paying more than market)
  impact: number;
  route: string;
};

export async function quote(outputMint: string, decimals: number, usd: number, refPrice: number, slippageBps = 50): Promise<Quote> {
  const amount = Math.floor(usd * 1e6);
  const r = await fetch(`${JUP}/quote?inputMint=${USDC_MINT}&outputMint=${outputMint}&amount=${amount}&slippageBps=${slippageBps}&restrictIntermediateTokens=true`);
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error || `Jupiter ${r.status}`);
  const outUnits = Number(j.outAmount) / 10 ** decimals;
  const execPrice = usd / outUnits;
  return {
    raw: j,
    inUsd: usd,
    outUnits,
    execPrice,
    refPrice,
    deviation: execPrice / refPrice - 1,
    impact: Number(j.priceImpactPct || 0),
    route: (j.routePlan || []).map((s: any) => s.swapInfo?.label).filter(Boolean).join(" → "),
  };
}

export type Execution = { signature: string; inUsd: number; outUnits: number; execPrice: number; deviation: number; feeSol: number };

/**
 * Build the Jupiter swap, have the wallet sign it, wait for confirmation, then
 * read what actually changed on-chain. Nothing is recorded as filled from the
 * quote alone: a dropped or failed transaction throws.
 */
export async function executeSwap(p: Provider, owner: string, q: Quote, outputMint: string, decimals: number): Promise<Execution> {
  const r = await fetch(`${JUP}/swap`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ quoteResponse: q.raw, userPublicKey: owner, dynamicComputeUnitLimit: true, dynamicSlippage: false, prioritizationFeeLamports: "auto" }),
  });
  const j = await r.json();
  if (!r.ok || !j.swapTransaction) throw new Error(j.error || "Jupiter could not build the swap");
  const tx = VersionedTransaction.deserialize(Uint8Array.from(atob(j.swapTransaction), (c) => c.charCodeAt(0)));
  const conn = new Connection(RPC, "confirmed");
  let signature: string;
  if (p.signAndSendTransaction) {
    signature = (await p.signAndSendTransaction(tx)).signature;
  } else {
    if (!p.signTransaction) throw new Error("Wallet cannot sign transactions");
    const signed = await p.signTransaction(tx);
    signature = await conn.sendRawTransaction(signed.serialize(), { skipPreflight: false, maxRetries: 3 });
  }
  const conf = await conn.confirmTransaction(
    { signature, blockhash: tx.message.recentBlockhash, lastValidBlockHeight: j.lastValidBlockHeight },
    "confirmed",
  );
  if (conf.value.err) throw new Error(`Transaction failed on-chain: ${JSON.stringify(conf.value.err)}`);
  const t = await conn.getTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
  if (!t?.meta) throw new Error(`Confirmed but not readable yet: ${signature}`);
  const keys = t.transaction.message.getAccountKeys({ accountKeysFromLookups: t.meta.loadedAddresses }).staticAccountKeys.map((k) => k.toBase58());
  const delta = (mint: string) => {
    const sum = (arr: typeof t.meta.preTokenBalances) =>
      (arr || []).filter((b) => b.owner === owner && b.mint === mint).reduce((a, b) => a + Number(b.uiTokenAmount.uiAmountString || 0), 0);
    return sum(t.meta!.postTokenBalances) - sum(t.meta!.preTokenBalances);
  };
  const feeSol = t.meta.fee / 1e9;
  const spent = -delta(USDC_MINT);
  let received = delta(outputMint);
  if (outputMint === "So11111111111111111111111111111111111111112" && received <= 0) {
    // Jupiter unwraps SOL into the wallet: read the native balance change and add back the network fee.
    const k = keys.indexOf(owner);
    received = (t.meta.postBalances[k] - t.meta.preBalances[k]) / 1e9 + feeSol;
  }
  if (!(spent > 0) || !(received > 0)) throw new Error(`Could not read the fill from ${signature}`);
  const execPrice = spent / received;
  return { signature, inUsd: spent, outUnits: received, execPrice, deviation: execPrice / q.refPrice - 1, feeSol };
}
