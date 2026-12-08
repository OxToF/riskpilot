// Where the data comes from.
// - live:     CoinGecko API (the default whenever COINGECKO_API_KEY is set)
// - snapshot: a real CoinGecko response recorded with `npm run snapshot`, served
//             as is and labelled in the UI with the time it was taken. Used when
//             no key is configured, so anyone can open the app in two seconds
//             instead of waiting minutes on the keyless rate limit.

import { market, stocks, treasury, series, cryptos } from "./data.ts";
import demoMarket from "../data/demo/market.json";
import demoStocks from "../data/demo/stocks.json";
import demoTreasury from "../data/demo/treasury.json";
import demoCryptos from "../data/demo/cryptos.json";

export function dataMode(): "live" | "snapshot" {
  const forced = process.env.RISKPILOT_DATA;
  if (forced === "live" || forced === "snapshot") return forced;
  return process.env.COINGECKO_API_KEY?.trim() ? "live" : "snapshot";
}

const tag = <T extends object>(d: T) => ({ ...d, source: { mode: "snapshot" as const, at: (d as any).updatedAt ?? null } });

export async function loadMarket(): Promise<any> {
  return dataMode() === "snapshot" ? tag(demoMarket) : { ...(await market()), source: { mode: "live" } };
}
export async function loadStocks(): Promise<any> {
  return dataMode() === "snapshot" ? tag(demoStocks) : { ...(await stocks()), source: { mode: "live" } };
}
export async function loadCryptos(): Promise<any> {
  return dataMode() === "snapshot" ? tag(demoCryptos) : { ...(await cryptos()), source: { mode: "live" } };
}
export async function loadTreasury(): Promise<any> {
  return dataMode() === "snapshot" ? tag(demoTreasury) : { ...(await treasury()), source: { mode: "live" } };
}
export async function loadSeries(id: string): Promise<any> {
  if (dataMode() === "snapshot") {
    const core = (demoMarket as any).assets.find((a: any) => a.id === id);
    if (core) return core.series;
    try {
      return (await import(`../data/demo/series/${id}.json`)).default;
    } catch {
      // Not in the snapshot: fall back to a live keyless call.
    }
  }
  return series(id);
}
