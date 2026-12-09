// Checks on everything that reaches the user's wallet. Jupiter builds the swap;
// these functions make sure the quote and the transaction are exactly the buy
// the user asked for before a wallet is ever asked to sign. Pure, unit-tested,
// used by the web app and by the Blink.

export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** The only programs a USDC -> token swap built by Jupiter may call. */
export const ALLOWED_PROGRAMS = new Set([
  "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", // Jupiter aggregator v6
  "ComputeBudget111111111111111111111111111111", // priority fee and compute limit
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", // SPL Token
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", // Token-2022 (xStocks)
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", // associated token accounts
  "11111111111111111111111111111111", // system program (wrapping / unwrapping SOL)
]);

/** Throws unless the quote is USDC -> outputMint for exactly `amount` base units. */
export function checkQuote(q: any, outputMint: string, amount: number) {
  if (q?.inputMint !== USDC) throw new Error("Refused: the route does not spend USDC.");
  if (q?.outputMint !== outputMint) throw new Error("Refused: the route buys a different token than the one in your plan.");
  if (String(q?.inAmount) !== String(amount)) throw new Error("Refused: the route spends a different amount than the plan.");
  if (q?.swapMode && q.swapMode !== "ExactIn") throw new Error("Refused: unexpected swap mode.");
}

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
export function checkSwapTx(tx: TxLike, owner: string) {
  const keys = tx.message.staticAccountKeys.map((k) => k.toBase58());
  if (keys[0] !== owner) throw new Error("Refused: the transaction is not paid by your wallet.");
  if (tx.message.header.numRequiredSignatures !== 1) throw new Error("Refused: the transaction asks for another signer.");
  for (const ix of tx.message.compiledInstructions) {
    const pid = keys[ix.programIdIndex];
    if (!pid || !ALLOWED_PROGRAMS.has(pid)) throw new Error(`Refused: the transaction calls an unexpected program (${pid ?? "unknown"}).`);
  }
}
