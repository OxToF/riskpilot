import { test } from "node:test";
import assert from "node:assert/strict";
import { planRisk, riskLevel } from "./planrisk.ts";
import { shortDescription } from "./text.ts";

const walk = (n: number, seed: number, amp: number) => {
  let x = 100;
  let s = seed;
  return Array.from({ length: n }, () => {
    s = (s * 9301 + 49297) % 233280;
    x *= 1 + amp * (s / 233280 - 0.5);
    return x;
  });
};

test("planRisk: a flat asset adds no risk, weights are normalised", () => {
  const flat = Array(200).fill(10);
  const r = planRisk([{ id: "a", symbol: "A", weight: 2, prices: flat, score: 40 }, { id: "b", symbol: "B", weight: 2, prices: flat, score: 60 }])!;
  assert.equal(r.vol, 0);
  assert.equal(r.maxDD, 0);
  assert.equal(r.score, 50);
  assert.equal(r.top.w, 0.5);
});

test("planRisk: mixing in a calm asset lowers the swings of a wild one", () => {
  const wild = walk(400, 1, 0.2);
  const calm = walk(400, 7, 0.02);
  const alone = planRisk([{ id: "w", symbol: "W", weight: 1, prices: wild, score: null }])!;
  const mixed = planRisk([{ id: "w", symbol: "W", weight: 0.5, prices: wild, score: null }, { id: "c", symbol: "C", weight: 0.5, prices: calm, score: null }])!;
  assert.ok(mixed.vol < alone.vol);
  assert.ok(mixed.var95! < alone.var95!);
  assert.equal(mixed.wildest.symbol, "W");
  assert.equal(alone.score, null);
});

test("planRisk: histories of different lengths are aligned from today", () => {
  const r = planRisk([{ id: "a", symbol: "A", weight: 1, prices: walk(500, 3, 0.05), score: 50 }, { id: "b", symbol: "B", weight: 1, prices: walk(90, 5, 0.05), score: 50 }])!;
  assert.equal(r.days, 89);
  assert.equal(planRisk([{ id: "a", symbol: "A", weight: 1, prices: [1, 2], score: 1 }]), null);
});

test("riskLevel bands", () => {
  assert.equal(riskLevel(0.15).label, "Low");
  assert.equal(riskLevel(0.45).label, "Medium");
  assert.equal(riskLevel(0.7).label, "High");
  assert.equal(riskLevel(1.2).label, "Very high");
});

test("shortDescription strips HTML and keeps two sentences", () => {
  assert.equal(shortDescription('<a href="x">Solana</a> is fast. It is cheap! It has memes.'), "Solana is fast. It is cheap!");
  assert.equal(shortDescription(""), null);
});
