import { test } from "node:test";
import assert from "node:assert/strict";
import { checkQuote, checkSwapTx, USDC } from "./txcheck.ts";

const OWNER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const JUP = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
const k = (s: string) => ({ toBase58: () => s });
const tx = (keys: string[], programs: number[], signers = 1) => ({
  message: { header: { numRequiredSignatures: signers }, staticAccountKeys: keys.map(k), compiledInstructions: programs.map((programIdIndex) => ({ programIdIndex })) },
});

test("a plain Jupiter swap paid by the owner passes", () => {
  checkSwapTx(tx([OWNER, "ComputeBudget111111111111111111111111111111", JUP], [1, 2]), OWNER);
});

test("refuses another fee payer, a second signer, or an unknown program", () => {
  assert.throws(() => checkSwapTx(tx(["Other1111111111111111111111111111111111111", JUP], [1]), OWNER), /not paid by your wallet/);
  assert.throws(() => checkSwapTx(tx([OWNER, JUP], [1], 2), OWNER), /another signer/);
  assert.throws(() => checkSwapTx(tx([OWNER, "Evi1Program11111111111111111111111111111111"], [1]), OWNER), /unexpected program/);
});

test("the quote must be USDC in, the planned token out, the planned amount", () => {
  const q = { inputMint: USDC, outputMint: "MintA", inAmount: "20000000", swapMode: "ExactIn" };
  checkQuote(q, "MintA", 20_000_000);
  assert.throws(() => checkQuote({ ...q, outputMint: "MintB" }, "MintA", 20_000_000), /different token/);
  assert.throws(() => checkQuote({ ...q, inAmount: "90000000" }, "MintA", 20_000_000), /different amount/);
  assert.throws(() => checkQuote({ ...q, inputMint: "So11111111111111111111111111111111111111112" }, "MintA", 20_000_000), /USDC/);
});
