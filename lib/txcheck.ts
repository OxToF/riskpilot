// Checks on everything that reaches the user's wallet. Jupiter builds the swap;
// these functions make sure the quote and the transaction are exactly the buy
// the user asked for before a wallet is ever asked to sign. Pure, unit-tested,
// used by the web app and by the Blink.

export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/**
 * RiskPilot's fee on each buy, taken by Jupiter in USDC inside the swap and sent
 * to the USDC token account below. With no account configured the fee is off.
 */
export const PLATFORM_FEE_BPS = 25;
export const FEE_ACCOUNT = process.env.NEXT_PUBLIC_RISKPILOT_FEE_ACCOUNT || "";
export const feeBps = () => (FEE_ACCOUNT ? PLATFORM_FEE_BPS : 0);

/** The only programs a USDC -> token swap built by Jupiter may call. */
export const ALLOWED_PROGRAMS = new Set([
  "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", // Jupiter aggregator v6
  "ComputeBudget111111111111111111111111111111", // priority fee and compute limit
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", // SPL Token
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", // Token-2022 (xStocks)
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", // associated token accounts
  "11111111111111111111111111111111", // system program (wrapping / unwrapping SOL)
]);

/** Throws unless the quote is USDC -> outputMint for exactly `amount` base units, with exactly our fee. */
export function checkQuote(q: any, outputMint: string, amount: number, expectedFeeBps = feeBps()) {
  if (q?.inputMint !== USDC) throw new Error("Refused: the route does not spend USDC.");
  if (q?.outputMint !== outputMint) throw new Error("Refused: the route buys a different token than the one in your plan.");
  if (String(q?.inAmount) !== String(amount)) throw new Error("Refused: the route spends a different amount than the plan.");
  if (q?.swapMode && q.swapMode !== "ExactIn") throw new Error("Refused: unexpected swap mode.");
  if (Number(q?.platformFee?.feeBps ?? 0) !== expectedFeeBps) throw new Error("Refused: the route charges a different fee than RiskPilot's.");
}

/**
 * Quote query string for a USDC -> outputMint buy, with RiskPilot's fee when it is on.
 * The fee needs Jupiter's V2 instructions: the default "Route" one rejects a USDC fee
 * account when the bought token is Token-2022 (every xStock), with error 0x177e.
 */
export function quoteQuery(outputMint: string, amount: number, slippageBps = 50) {
  const fee = feeBps();
  return `inputMint=${USDC}&outputMint=${outputMint}&amount=${amount}&slippageBps=${slippageBps}&restrictIntermediateTokens=true${fee ? `&platformFeeBps=${fee}&instructionVersion=V2` : ""}`;
}

/** Fields to add to Jupiter's /swap body so the fee goes to RiskPilot's USDC account. */
export const feeSwapFields = () => (FEE_ACCOUNT ? { feeAccount: FEE_ACCOUNT } : {});

/** Tokens received before RiskPilot's fee, so the route-vs-CoinGecko check measures the route alone. */
export const outBeforeFee = (q: any) => Number(q.outAmount) + Number(q?.platformFee?.amount ?? 0);

/** Minimal shape of a VersionedTransaction message, so this file needs no web3 import. */
export type TxLike = {
  message: {
    header: { numRequiredSignatures: number };
    staticAccountKeys: { toBase58(): string }[];
    compiledInstructions: { programIdIndex: number }[];
  };
};

/**
 * Throws unless the transaction is paid and signed by the owner alone and only
 * calls the allow-listed programs. Program ids cannot come from address lookup
 * tables, so checking the static keys covers every instruction.
 */
export function checkSwapTx(tx: TxLike, owner: string, feeAccount = FEE_ACCOUNT) {
  const keys = tx.message.staticAccountKeys.map((k) => k.toBase58());
  // The fee must land in RiskPilot's account, not in one swapped in by the route builder.
  if (feeAccount && !keys.includes(feeAccount)) throw new Error("Refused: the fee does not go to RiskPilot's account.");
  if (keys[0] !== owner) throw new Error("Refused: the transaction is not paid by your wallet.");
  if (tx.message.header.numRequiredSignatures !== 1) throw new Error("Refused: the transaction asks for another signer.");
  for (const ix of tx.message.compiledInstructions) {
    const pid = keys[ix.programIdIndex];
    if (!pid || !ALLOWED_PROGRAMS.has(pid)) throw new Error(`Refused: the transaction calls an unexpected program (${pid ?? "unknown"}).`);
  }
}
