// Response types of the API routes, derived from the server functions that build
// them, so the UI breaks at compile time if a payload changes shape.
import type { cryptos, market, stocks, treasury, wallet } from "./data.ts";

export type Source = { source?: { mode: "live" | "snapshot"; at?: number | null } };
export type MarketData = Awaited<ReturnType<typeof market>> & Source;
export type MarketAsset = MarketData["assets"][number];
export type StocksData = Awaited<ReturnType<typeof stocks>> & Source;
export type StockRow = StocksData["rows"][number];
export type TreasuryData = Awaited<ReturnType<typeof treasury>> & Source;
export type WalletData = Awaited<ReturnType<typeof wallet>>;
export type CryptosData = Awaited<ReturnType<typeof cryptos>> & Source;
