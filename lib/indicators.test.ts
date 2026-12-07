import { test } from "node:test";
import assert from "node:assert/strict";
import { rsi, maxDrawdown, drawdownFromHigh, realizedVol, aggregateFunding, riskScore, var95 } from "./indicators.ts";
import { multiplier, decide, backtest } from "./agent.ts";

test("rsi: monotonic rise -> 100, fall -> 0", () => {
  const up = Array.from({ length: 40 }, (_, i) => 100 + i);
  assert.equal(rsi(up, 39), 100);
  const down = up.slice().reverse();
  assert.ok(rsi(down, 39) < 1);
});

test("drawdowns", () => {
  assert.equal(maxDrawdown([100, 50, 120, 60]), 0.5);
  assert.ok(Math.abs(drawdownFromHigh([100, 80], 1) - 0.2) < 1e-12);
});

test("realized vol of constant series is 0, VaR of flat is 0", () => {
  const flat = Array(100).fill(10);
  assert.equal(realizedVol(flat, 99), 0);
  assert.ok(var95(flat, 99) === 0);
});

test("funding is OI-weighted, percent -> fraction, annualised x3x365", () => {
  const f = aggregateFunding([{ funding_rate: 0.01, open_interest: 3 }, { funding_rate: -0.01, open_interest: 1 }])!;
  assert.ok(Math.abs(f.per8h - 0.00005) < 1e-12);
  assert.ok(Math.abs(f.annual - 0.00005 * 1095) < 1e-12);
  assert.equal(aggregateFunding([{ funding_rate: 5, open_interest: 1 }]), null); // outlier dropped
});

test("multiplier: 2x at 0, 1x at 50, 0 above pause line", () => {
  assert.equal(multiplier(0, "balanced"), 2);
  assert.equal(multiplier(50, "balanced"), 1);
  assert.equal(multiplier(90, "balanced"), 0);
});

test("decide never spends more than budget + reserve", () => {
  const views = [{ id: "a", symbol: "A", price: 1, score: 0, change24h: 0 }, { id: "b", symbol: "B", price: 1, score: 0, change24h: 0 }];
  const p = decide(views, [{ id: "a", symbol: "A", target: 0.5 }, { id: "b", symbol: "B", target: 0.5 }], 100, 20, "aggressive");
  assert.ok(p.spend <= 120 + 1e-9);
  assert.ok(Math.abs(p.reserveAfter) < 1e-9);
});

test("crash halves the buy", () => {
  const v = (c: number) => [{ id: "a", symbol: "A", price: 1, score: 50, change24h: c }];
  const h = [{ id: "a", symbol: "A", target: 1 }];
  assert.equal(decide(v(-20), h, 100, 0, "balanced").spend, 50);
  assert.equal(decide(v(-5), h, 100, 0, "balanced").spend, 100);
});

test("backtest: same deposits, cash conserved, score is causal", () => {
  const p = Array.from({ length: 400 }, (_, i) => 100 + 30 * Math.sin(i / 25) + i * 0.1);
  const t = p.map((_, i) => i * 86400000);
  const r = backtest({ series: { a: { t, p } }, holdings: [{ id: "a", symbol: "A", target: 1 }], budget: 10, everyDays: 7, profile: "balanced", startIndex: 200 });
  assert.equal(r.plain.contributed, r.smart.contributed);
  assert.ok(Math.abs(r.smart.invested + r.curve.at(-1)!.smartCash - r.smart.contributed) < 1e-6);
  // causality: score at day 250 must not change if future prices change
  const p2 = p.slice(); for (let i = 251; i < p2.length; i++) p2[i] *= 3;
  assert.equal(riskScore(p, 250).score, riskScore(p2, 250).score);
});

test("rebalance tilts buys to the under-weight asset and keeps the budget", () => {
  const v = [{ id: "a", symbol: "A", price: 1, score: 50, change24h: 0 }, { id: "b", symbol: "B", price: 1, score: 50, change24h: 0 }];
  const h = [{ id: "a", symbol: "A", target: 0.5 }, { id: "b", symbol: "B", target: 0.5 }];
  const p = decide(v, h, 100, 0, "balanced", undefined, { a: 900, b: 100 });
  assert.equal(p.orders[0].usd, 0);
  assert.ok(Math.abs(p.orders[1].usd - 100) < 1e-9);
});

test("validation: bands cover every sample", async () => {
  const { validateScore } = await import("./validation.ts");
  const p = Array.from({ length: 400 }, (_, i) => 100 + 30 * Math.sin(i / 25));
  const r = validateScore([p], 30);
  assert.equal(r.bands.reduce((a, b) => a + b.n, 0), r.samples);
});

test("backtest with seed: both strategies get the same capital", () => {
  const p = Array.from({ length: 400 }, (_, i) => 100 + 30 * Math.sin(i / 25));
  const t = p.map((_, i) => i * 86400000);
  const r = backtest({ series: { a: { t, p } }, holdings: [{ id: "a", symbol: "A", target: 1 }], budget: 10, everyDays: 7, profile: "balanced", startIndex: 200, seed: 80, feeBps: 20 });
  assert.equal(r.plain.contributed, r.smart.contributed);
  assert.ok(Math.abs(r.plain.invested - r.plain.contributed) < 1e-6);
  assert.ok(r.smart.invested + r.curve.at(-1)!.smartCash - r.smart.contributed < 1e-6);
});
