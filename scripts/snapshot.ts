// Records a real CoinGecko snapshot for demo mode (no API key needed to view it).
// Usage: COINGECKO_API_KEY=... npm run snapshot   (works keyless too, slowly)
// Calls the same functions as the live API routes, so the snapshot has exactly
// the shape and numbers the app would have served at that moment.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { market, stocks, treasury, series, cryptos } from "../lib/data.ts";

const dir = new URL("../data/demo/", import.meta.url);
mkdirSync(new URL("series/", dir), { recursive: true });
const save = (name: string, data: unknown) => {
  writeFileSync(new URL(name, dir), JSON.stringify(data));
  console.log("saved", name);
};

const only = process.argv[2]; // optional: market | stocks | treasury
if (!only || only === "market") save("market.json", await market());
if (!only || only === "stocks" || only === "series") {
  const s = only === "series" ? JSON.parse(readFileSync(new URL("stocks.json", dir), "utf8")) as Awaited<ReturnType<typeof stocks>> : await stocks();
  // Refuse a degraded snapshot: every row needs its Solana mint, and most need liquidity.
  const withMint = s.rows.filter((r) => r.mint).length;
  const withLiq = s.rows.filter((r) => r.liquidityUsd != null).length;
  if (!withMint || withLiq < withMint / 2) throw new Error(`stocks incomplete: ${withMint} mints, ${withLiq} with liquidity (rate limited? retry)`);
  if (only !== "series") save("stocks.json", s);
  const deep = s.rows.filter((r) => r.mint && (r.liquidityUsd ?? 0) > 1_000_000).slice(0, 8);
  for (const r of deep) {
    if (existsSync(new URL(`series/${r.id}.json`, dir)) && only === "series") continue;
    try {
      save(`series/${r.id}.json`, await series(r.id));
    } catch (e) {
      console.log("skipped", r.id, (e as Error).message, "(re-run `npm run snapshot -- series` later)");
    }
  }
}
if (!only || only === "cryptos") {
  const c = await cryptos();
  if (c.rows.length < 5) throw new Error(`cryptos incomplete: ${c.rows.length} rows (rate limited? retry)`);
  save("cryptos.json", c);
}
if (!only || only === "treasury") {
  const t = await treasury();
  if (!t.coins.some((c) => c.companies.count > 0)) throw new Error("treasury snapshot is empty");
  save("treasury.json", t);
}
console.log("done", new Date().toISOString());
