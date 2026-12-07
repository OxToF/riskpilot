// Checks the recorded CoinGecko snapshot end to end: every number the UI shows
// for the core assets can be recomputed from the raw series in the same file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { riskScore, realizedVol, var95 } from "./indicators.ts";

const file = new URL("../data/demo/market.json", import.meta.url);

test("snapshot: risk scores and risk metrics are reproducible from the raw series", { skip: !existsSync(file) }, () => {
  const m = JSON.parse(readFileSync(file, "utf8"));
  assert.ok(m.assets.length >= 3);
  for (const a of m.assets) {
    const p = [...a.series.p, a.price];
    const i = p.length - 1;
    const r = riskScore(p, i, a.funding?.annual ?? null);
    assert.ok(Math.abs(r.score - a.risk.score) < 1e-9, `${a.symbol} score`);
    assert.ok(a.risk.score >= 0 && a.risk.score <= 100);
    assert.ok(Math.abs(realizedVol(p, i) - a.vol30) < 1e-9, `${a.symbol} vol`);
    assert.ok(Math.abs(var95(p, i) - a.var95) < 1e-9, `${a.symbol} VaR`);
    // Daily series: one point per day, no live point left in the middle.
    const gaps = a.series.t.slice(1).map((t: number, k: number) => t - a.series.t[k]);
    assert.ok(gaps.every((g: number) => g > 20 * 3600e3 && g < 28 * 3600e3), `${a.symbol} daily spacing`);
  }
});

test("snapshot: funding is per-interval percent converted to a fraction", { skip: !existsSync(file) }, () => {
  const m = JSON.parse(readFileSync(file, "utf8"));
  for (const a of m.assets) {
    if (!a.funding) continue;
    assert.ok(Math.abs(a.funding.annual - a.funding.per8h * 1095) < 1e-12);
    assert.ok(Math.abs(a.funding.per8h) < 0.01, `${a.symbol} funding looks like a percent, not a fraction`);
  }
});
