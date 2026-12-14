"use client";
// Non-custodial execution: the agent proposes, the user's wallet signs.
// Quotes and transactions come from Jupiter; prices are cross-checked against
// CoinGecko before anything is signed.

import { Connection, VersionedTransaction } from "@solana/web3.js";
import { checkQuote, checkSwapTx, feeSwapFields, outBeforeFee, quoteQuery } from "./txcheck.ts";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUP = process.env.NEXT_PUBLIC_JUPITER_API || "https://lite-api.jup.ag/swap/v1";
// The public mainnet RPC refuses browser origins (403), so by default the
// browser goes through our own /api/rpc relay (app/api/rpc/route.ts).
// A NEXT_PUBLIC_ override pointing at that same public endpoint is ignored.
const PUBLIC_RPC = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "";
const rpcUrl = () =>
  PUBLIC_RPC && !/api\.mainnet-beta\.solana\.com/.test(PUBLIC_RPC) ? PUBLIC_RPC : `${window.location.origin}/api/rpc`;

export type Provider = {
  name: string;
  icon?: string;
  publicKey?: { toString(): string } | null;
  connect: (o?: any) => Promise<any>;
  disconnect?: () => Promise<void>;
  signTransaction?: (tx: VersionedTransaction) => Promise<VersionedTransaction>;
  signAndSendTransaction?: (tx: VersionedTransaction) => Promise<{ signature: string }>;
};

// --- Wallet Standard --------------------------------------------------------
// Most Solana wallets now announce themselves through the Wallet Standard
// (Jupiter, OKX, MetaMask, Coinbase, Phantom, Solflare, Backpack...) instead of,
// or as well as, a window global. Listen for them once, as early as possible.
const standard: any[] = [];
let listening = false;
function listenStandard() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  const api = Object.freeze({ register: (...ws: any[]) => { for (const w of ws) if (!standard.includes(w)) standard.push(w); return () => {}; } });
  window.addEventListener("wallet-standard:register-wallet", (e: any) => { try { e.detail(api); } catch {} });
  try { window.dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: api })); } catch {}
}
listenStandard();

const MAINNET = "solana:mainnet";

/**
 * Mobile Wallet Adapter: on Android (Chrome and the Solana dApp Store app) it
 * registers as a Wallet Standard wallet that hands the signature to the phone's
 * wallet app (Seed Vault on Seeker, Phantom, Solflare...). A no-op on desktop
 * and inside wallet in-app browsers. Loaded lazily so desktop never pays for it.
 */
let mwa = false;
export async function registerMobileWallet() {
  if (mwa || typeof window === "undefined" || !/Android/i.test(navigator.userAgent)) return;
  mwa = true;
  const m = await import("@solana-mobile/wallet-standard-mobile");
  m.registerMwa({
    appIdentity: { name: "RiskPilot", uri: window.location.origin, icon: "icon-192.png" },
    authorizationCache: m.createDefaultAuthorizationCache(),
    chains: [MAINNET],
    chainSelector: m.createDefaultChainSelector(),
    onWalletNotFound: m.createDefaultWalletNotFoundHandler(),
  });
}

/** True inside the Solana dApp Store app (the Web Shell adds this to the user agent). */
export const isWebShell = () => typeof navigator !== "undefined" && /Solana Mobile Web Shell/i.test(navigator.userAgent);

function fromStandard(w: any): Provider | null {
  const f = w.features || {};
  const solana = (w.chains || []).some((c: string) => c.startsWith("solana:"));
  if (!solana || !f["standard:connect"] || !f["solana:signTransaction"]) return null;
  let account: any = w.accounts?.[0] || null;
  const p: Provider = {
    name: w.name,
    icon: w.icon,
    get publicKey() { return account ? { toString: () => account.address } : null; },
    async connect(o?: any) {
      const r = await f["standard:connect"].connect(o?.onlyIfTrusted ? { silent: true } : undefined);
      account = r?.accounts?.[0] || w.accounts?.[0] || null;
      if (!account) throw new Error(o?.onlyIfTrusted ? "not trusted" : "The wallet shared no account");
      return { publicKey: { toString: () => account.address } };
    },
    async disconnect() { await f["standard:disconnect"]?.disconnect(); account = null; },
    async signTransaction(tx: VersionedTransaction) {
      if (!account) throw new Error("Connect the wallet first");
      const [out] = await f["solana:signTransaction"].signTransaction({ transaction: tx.serialize(), account, chain: MAINNET });
      return VersionedTransaction.deserialize(out.signedTransaction);
    },
  };
  return p;
}

/** Every Solana wallet on the page: Wallet Standard first, then legacy window globals not already listed. */
export function providers(): Provider[] {
  if (typeof window === "undefined") return [];
  listenStandard();
  const out: Provider[] = [];
  for (const w of standard) {
    const p = fromStandard(w);
    if (p && !out.some((x) => x.name === p.name)) out.push(p);
  }
  const w = window as any;
  const add = (name: string, prov: any) => { if (prov && !out.some((x) => x.name === name)) out.push(Object.assign(prov, { name })); };
  add("Phantom", w.phantom?.solana || (w.solana?.isPhantom ? w.solana : null));
  add("Solflare", w.solflare?.isSolflare ? w.solflare : null);
  add("Backpack", w.backpack?.solana);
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
  const r = await fetch(`${JUP}/quote?${quoteQuery(outputMint, amount, slippageBps)}`);
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error || `Jupiter ${r.status}`);
  checkQuote(j, outputMint, amount);
  const outUnits = Number(j.outAmount) / 10 ** decimals;
  // Route price without RiskPilot's fee: the CoinGecko check judges the route, the fee is shown apart.
  const execPrice = usd / (outBeforeFee(j) / 10 ** decimals);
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

/**
 * Poll until the signature is confirmed or its blockhash expires. Plain HTTP
 * only: confirmTransaction() also opens a websocket, which the relay cannot carry.
 */
async function waitConfirmed(conn: Connection, signature: string, lastValidBlockHeight?: number) {
  for (let i = 0; i < 90; i++) {
    const st = (await conn.getSignatureStatuses([signature])).value[0];
    if (st?.err) throw new Error(`Transaction failed on-chain: ${JSON.stringify(st.err)}`);
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return;
    if (lastValidBlockHeight && i % 5 === 4 && (await conn.getBlockHeight("confirmed")) > lastValidBlockHeight)
      throw new Error(`Transaction expired before it landed: ${signature}`);
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`Not confirmed after 3 minutes: ${signature}`);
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
    body: JSON.stringify({ quoteResponse: q.raw, userPublicKey: owner, dynamicComputeUnitLimit: true, dynamicSlippage: false, prioritizationFeeLamports: "auto", ...feeSwapFields() }),
  });
  const j = await r.json();
  if (!r.ok || !j.swapTransaction) throw new Error(j.error || "Jupiter could not build the swap");
  const tx = VersionedTransaction.deserialize(Uint8Array.from(atob(j.swapTransaction), (c) => c.charCodeAt(0)));
  // Inspect what the wallet is about to sign: our wallet pays, nobody else signs, only swap programs.
  checkQuote(q.raw, outputMint, Math.floor(q.inUsd * 1e6));
  checkSwapTx(tx, owner);
  const conn = new Connection(rpcUrl(), "confirmed");
  let signature: string;
  if (p.signAndSendTransaction) {
    signature = (await p.signAndSendTransaction(tx)).signature;
  } else {
    if (!p.signTransaction) throw new Error("Wallet cannot sign transactions");
    const signed = await p.signTransaction(tx);
    signature = await conn.sendRawTransaction(signed.serialize(), { skipPreflight: false, maxRetries: 3 });
  }
  await waitConfirmed(conn, signature, j.lastValidBlockHeight);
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
