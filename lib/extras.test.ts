import { test } from "node:test";
import assert from "node:assert/strict";
import { ema, signals } from "./indicators.ts";
import { decode, mergeNews, parseFearGreed, parseRss, putCall, tagAssets } from "./extras.ts";

test("ema: seeded with the SMA, then exponential", () => {
  const e = ema([1, 2, 3, 4, 5], 3);
  assert.deepEqual(e.slice(0, 2), [null, null]);
  assert.equal(e[2], 2);
  assert.equal(e[3], 3); // 4*0.5 + 2*0.5
  assert.equal(e[4], 4);
});

test("signals: golden cross after a long rise, death cross after a fall", () => {
  const up = Array.from({ length: 300 }, (_, i) => 100 + i);
  assert.equal(signals(up).cross?.state, "golden");
  const down = [...up, ...Array.from({ length: 200 }, (_, i) => 399 - i * 2)];
  const s = signals(down);
  assert.equal(s.cross?.state, "death");
  assert.ok(s.cross!.daysAgo! > 0 && s.cross!.daysAgo! < 200);
  assert.equal(signals(up.slice(0, 150)).cross, null, "no EMA 200 yet");
  assert.equal(s.rsi.label, "Oversold");
  const v = signals(up, [...Array(40).fill(100), 300]).volume!;
  assert.equal(v.last, 300);
  assert.equal(v.vs30, 2);
});

test("fear & greed: latest value and lookbacks", () => {
  const j = { data: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ value: String(10 + k), value_classification: "Fear", timestamp: String(1_000_000 - k * 86400) })) };
  const f = parseFearGreed(j)!;
  assert.equal(f.value, 10);
  assert.equal(f.yesterday, 11);
  assert.equal(f.weekAgo, 17);
  assert.equal(parseFearGreed({ data: [] }), null);
});

test("put/call: open interest of puts over calls, by underlying", () => {
  const rows = [
    { instrument_name: "SOL_USDC-25DEC26-96-P", open_interest: 30 },
    { instrument_name: "SOL_USDC-25DEC26-96-C", open_interest: 60 },
    { instrument_name: "XRP_USDC-25DEC26-1-P", open_interest: 999 },
  ];
  assert.equal(putCall(rows, "SOL_USDC-")!.oi, 0.5);
  assert.equal(putCall([{ instrument_name: "BTC-1JAN27-1-P", open_interest: 5 }]), null, "no calls, no ratio");
});

test("news: RSS parsing, entities, asset tags, de-duplication", () => {
  const xml = `<rss><channel>
    <item><title><![CDATA[Bitcoin &amp; Ether slide as ETH ETF outflows grow]]></title><link>https://a.example/1</link><pubDate>Tue, 08 Dec 2026 12:00:00 +0000</pubDate></item>
    <item><title>Solana validators vote on fee change</title><link>https://a.example/2</link><pubDate>Tue, 08 Dec 2026 13:00:00 +0000</pubDate></item>
    <item><title>No link here</title></item>
  </channel></rss>`;
  const a = parseRss(xml, "A");
  assert.equal(a.length, 2);
  assert.equal(a[0].title, "Bitcoin & Ether slide as ETH ETF outflows grow");
  assert.deepEqual(a[0].assets, ["BTC", "ETH"]);
  assert.deepEqual(tagAssets("A sol-gel story about the sun"), []);
  assert.deepEqual(tagAssets("SOL hits a new low"), ["SOL"]);
  assert.equal(decode("It&#8217;s"), "It’s");
  const b = parseRss(xml.replace("https://a.example/2", "https://b.example/2"), "B");
  const m = mergeNews([a, b]);
  assert.equal(m.length, 2, "same story from two outlets shows once");
  assert.equal(m[0].title, "Solana validators vote on fee change", "newest first");
});
