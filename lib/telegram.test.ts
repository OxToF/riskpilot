import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { alertsFor, blinkLinks, cycleText, handle, newSub, paramsOf } from "./telegram.ts";
import { planFrom, parseParams, toQuery } from "./plan.ts";

const market = JSON.parse(readFileSync(new URL("../data/demo/market.json", import.meta.url), "utf8"));

test("telegram: commands update settings and reject bad values", () => {
  let o = handle(null, 7, "/now");
  assert.equal(o.sub, null);
  o = handle(null, 7, "/start");
  assert.ok(o.sub && o.cycle);
  const s = o.sub!;
  assert.equal(handle(s, 7, "/budget 250").sub!.budget, 250);
  assert.equal(handle(s, 7, "/reserve $1,200").sub!.reserve, 1200);
  assert.equal(handle(s, 7, "/profile Aggressive").sub!.profile, "aggressive");
  assert.equal(handle(s, 7, "/day fri").sub!.day, 5);
  assert.equal(handle(s, 7, "/budget@RiskPilotBot 50").sub!.budget, 50);
  assert.equal(handle(s, 7, "/budget 0").sub, s, "out of range is refused");
  assert.equal(handle(s, 7, "/profile yolo").sub, s);
  assert.equal(handle(s, 7, "/budget").sub, s);
  assert.equal(handle(s, 7, "/assets btc").sub, s);
  assert.equal(handle(s, 7, "/assets bitcoin:60, solana:40").sub!.w, "bitcoin:60,solana:40");
  assert.ok(handle(s, 7, "/stop").remove);
});

test("telegram: /done carries the reserve the last cycle left", () => {
  const s = { ...newSub(1), last: { at: "", reserveAfter: 42.345, spend: 80 } };
  assert.equal(handle(s, 1, "/done").sub!.reserve, 42.35);
  assert.equal(handle(newSub(1), 1, "/done").sub!.reserve, 0);
});

test("telegram: the cycle matches the Blink's plan and links to it", () => {
  const s = { ...newSub(1), reserve: 800 };
  const p = paramsOf(s);
  const viaBot = planFrom(p, market, { rows: [] }).plan;
  const viaBlink = planFrom(parseParams(new URLSearchParams(toQuery(p))) as any, market, { rows: [] }).plan;
  assert.deepEqual(viaBot.orders.map((o) => o.usd), viaBlink.orders.map((o) => o.usd));
  const text = cycleText(s, viaBot, true);
  assert.match(text, /CoinGecko/);
  assert.ok(text.includes(`$${viaBot.spend.toFixed(2)}`));
  const { action, buttons } = blinkLinks("https://rp.example", p);
  assert.equal(action, "https://rp.example/api/actions/dca?budget=100&profile=balanced&reserve=800&maxdev=1.5&w=bitcoin:50,ethereum:20,solana:30");
  assert.ok(buttons.flat().every((b) => b.url.startsWith("https://")));
  assert.equal(blinkLinks("http://localhost:3210", p).buttons.length, 0, "no buttons Telegram would reject");
});

test("telegram: alerts fire on band change and on a 24h crash only", () => {
  const v = [{ id: "bitcoin", symbol: "BTC", score: 20, change24h: -2 }];
  const first = alertsFor(newSub(1), v);
  assert.equal(first.text, null, "no alert on the first observation");
  assert.equal(alertsFor({ ...newSub(1), bands: first.bands }, v).text, null);
  assert.match(alertsFor({ ...newSub(1), bands: first.bands }, [{ ...v[0], score: 50 }]).text!, /BTC.*moved/);
  assert.match(alertsFor({ ...newSub(1), bands: first.bands }, [{ ...v[0], change24h: -18 }]).text!, /down 18\.0%/);
});
