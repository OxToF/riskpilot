import { test } from "node:test";
import assert from "node:assert/strict";
import { movers, trendingTokens } from "./solana-home.ts";
import { summarize } from "./etf.ts";

test("movers skip stablecoins and small caps, split gainers and losers", () => {
  const c = (symbol: string, ch: number, cap = 1e9, price = 2) => ({ id: symbol, symbol, name: symbol, current_price: price, market_cap: cap, price_change_percentage_24h: ch });
  const m = movers([c("aaa", 12), c("bbb", -9), c("usdc", 0.1, 1e10, 1), c("tiny", 80, 1e6), c("ccc", 3)]);
  assert.deepEqual(m.up.map((r) => r.symbol), ["AAA", "CCC"]);
  assert.deepEqual(m.down.map((r) => r.symbol), ["BBB"]);
});

test("trending keeps tokens with depth and history, once each", () => {
  const now = Date.parse("2026-12-09T00:00:00Z");
  const pool = (tok: string, cap: number, liq: number, created: string) => ({ attributes: { market_cap_usd: String(cap), reserve_in_usd: String(liq), pool_created_at: created, base_token_price_usd: "1", price_change_percentage: { h24: "5" }, volume_usd: { h24: "100" } }, relationships: { base_token: { data: { id: tok } } } });
  const token = (id: string, symbol: string) => ({ id, type: "token", attributes: { address: id, symbol, name: symbol, image_url: "missing.png" } });
  const r = trendingTokens({
    data: [pool("a", 5e7, 1e6, "2026-10-01T00:00:00Z"), pool("a", 5e7, 1e6, "2026-10-01T00:00:00Z"), pool("b", 2e5, 1e5, "2026-12-08T22:00:00Z"), pool("c", 9e6, 3e5, "2026-12-08T00:00:00Z")],
    included: [token("a", "good"), token("b", "rug"), token("c", "young")],
  }, now);
  assert.deepEqual(r.map((x) => x.symbol), ["GOOD"]);
  assert.equal(r[0].image, null);
});

test("ETF summary: oldest first, 5-day sum and same-sign streak", () => {
  const rows = [5, -2, 3, 4, 1, 7].map((v, i) => ({ date: `2026-12-0${6 - i > 0 ? 6 - i : 1}`.replace("-00", "-01"), total_net_inflow: v * 1e6, total_value_traded: 1, total_net_assets: 1, cum_net_inflow: 1 }));
  rows[5].date = "2026-11-30";
  const s = summarize(rows)!;
  assert.equal(s.days[0].date, "2026-11-30");
  assert.equal(s.last.netInflow, 5e6);
  assert.equal(s.week, (5 - 2 + 3 + 4 + 1) * 1e6);
  assert.equal(s.streak, 1);
  assert.equal(summarize([]), null);
});
