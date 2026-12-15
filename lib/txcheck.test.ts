import { test } from "node:test";
import assert from "node:assert/strict";
import { checkQuote, checkSwapTx, outBeforeFee, USDC } from "./txcheck.ts";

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

test("the quote must carry exactly RiskPilot's fee, no more, no hidden one", () => {
  const q = { inputMint: USDC, outputMint: "MintA", inAmount: "5000000", swapMode: "ExactIn", platformFee: { amount: "2150", feeBps: 25 } };
  checkQuote(q, "MintA", 5_000_000, 25);
  assert.throws(() => checkQuote({ ...q, platformFee: { amount: "8600", feeBps: 100 } }, "MintA", 5_000_000, 25), /different fee/);
  assert.throws(() => checkQuote(q, "MintA", 5_000_000, 0), /different fee/);
  checkQuote({ ...q, platformFee: null }, "MintA", 5_000_000, 0);
});

test("with a fee on, the fee account must be in the transaction", () => {
  const FEE = "FeeUsdcAccount11111111111111111111111111111";
  checkSwapTx(tx([OWNER, FEE, JUP], [2]), OWNER, FEE);
  assert.throws(() => checkSwapTx(tx([OWNER, "Thief111111111111111111111111111111111111111", JUP], [2]), OWNER, FEE), /RiskPilot's account/);
});

test("the route price ignores RiskPilot's fee", () => {
  assert.equal(outBeforeFee({ outAmount: "86106561", platformFee: { amount: "215805", feeBps: 25 } }), 86322366);
  assert.equal(outBeforeFee({ outAmount: "100" }), 100);
});

test("the fee is always quoted with Jupiter's V2 instructions (Token-2022 stocks fail without)", async () => {
  process.env.NEXT_PUBLIC_RISKPILOT_FEE_ACCOUNT = "FeeAccount";
  const on = await import(`./txcheck.ts?fee=${"on"}`);
  assert.match(on.quoteQuery("MintA", 1_000_000), /platformFeeBps=25&instructionVersion=V2/);
  delete process.env.NEXT_PUBLIC_RISKPILOT_FEE_ACCOUNT;
});
