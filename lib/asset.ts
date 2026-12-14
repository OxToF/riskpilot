// One asset, everything RiskPilot knows about it: price, history, entry-risk
// score, risk numbers in plain units, facts from CoinGecko, and whether the DCA
// can buy it on Solana. Any coin the app shows (core, DCA catalog, xStocks,
// home feed) can be opened; anything else is refused so an open id cannot
// spend the CoinGecko quota.

import { cgSafe } from "./cg.ts";
import { CORE } from "./data.ts";
import { maxDrawdown, realizedVol, riskScore, var95 } from "./indicators.ts";
import { DEFAULT_GUARDS } from "./agent.ts";
import { dataMode, loadCryptos, loadMarket, loadSeries, loadStocks } from "./source.ts";
import { solanaHome } from "./solana-home.ts";
import { shortDescription } from "./text.ts";

export type AssetKind = "crypto" | "stock";

/** Where the asset is listed in the app, and whether the DCA can buy it. */
async function locate(id: string) {
  const core = CORE.find((c) => c.id === id);
  if (core) {
    const m = await loadMarket();
    const a = (m.assets as any[]).find((x) => x.id === id);
    return { kind: "crypto" as AssetKind, row: a, core: a, buyable: true, whyNot: null as string | null };
  }
  const [s, c] = await Promise.all([loadStocks().catch(() => ({ rows: [] })), loadCryptos().catch(() => ({ rows: [] }))]);
  const crypto = (c.rows as any[]).find((r) => r.id === id);
  if (crypto) return { kind: "crypto" as AssetKind, row: crypto, core: null, buyable: true, whyNot: null };
  const stock = (s.rows as any[]).find((r) => r.id === id);
  if (stock) {
    const ok = !!stock.mint && stock.decimals != null && (stock.liquidityUsd ?? 0) >= DEFAULT_GUARDS.minLiquidityUsd;
    return { kind: "stock" as AssetKind, row: stock, core: null, buyable: ok, whyNot: ok ? null : "Not enough on-chain liquidity on Solana to route a buy safely." };
  }
  const h = await solanaHome().catch(() => null);
  const home = h && [...h.memes, ...h.movers.up, ...h.movers.down].find((r: any) => r.id === id);
  const trend = h?.trending.find((t: any) => t.coingeckoId === id);
  const r = home || (trend && { ...trend, id });
  if (r) return { kind: "crypto" as AssetKind, row: r, core: null, buyable: false, whyNot: "Not in the DCA list: too small, too young or not liquid enough on Solana." };
  return null;
}

export async function assetDetail(id: string) {
  const where = await locate(id);
  if (!where) return null;
  const { row, core, kind } = where;
  const live = dataMode() === "live";
  const [s, info] = await Promise.all([
    core ? Promise.resolve(core.series) : loadSeries(id),
    live ? cgSafe<any>(`/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false`, 3600) : Promise.resolve(null),
  ]);
  const md = info?.market_data || {};
  const price: number = row.price ?? md.current_price?.usd ?? s.p[s.p.length - 1];
  const p = [...s.p, price];
  const i = p.length - 1;
  const enough = p.length > 30;
  const r = core ? core.risk : enough ? (({ score, band, components }) => ({ score, band, components }))(riskScore(p, i)) : null;

  return {
    id,
    symbol: String(row.symbol || info?.symbol || id).toUpperCase().replace(/X$/, kind === "stock" ? "x" : "X"),
    name: row.name || info?.name || id,
    image: row.image || info?.image?.large || null,
    kind,
    price,
    change24h: row.change24h ?? md.price_change_percentage_24h ?? null,
    change7d: row.change7d ?? md.price_change_percentage_7d ?? null,
    change30d: core?.change30d ?? md.price_change_percentage_30d ?? (s.p.length > 30 ? (price / s.p[s.p.length - 30] - 1) * 100 : null),
    change1y: md.price_change_percentage_1y ?? (s.p.length >= 360 ? (price / s.p[Math.max(0, s.p.length - 365)] - 1) * 100 : null),
    marketCap: row.marketCap ?? md.market_cap?.usd ?? null,
    volume24h: row.volume24h ?? core?.volume24h ?? md.total_volume?.usd ?? null,
    rank: info?.market_cap_rank ?? null,
    ath: core?.ath ?? md.ath?.usd ?? null,
    athChange: core?.athChange ?? md.ath_change_percentage?.usd ?? null,
    athDate: md.ath_date?.usd ?? null,
    circulating: md.circulating_supply ?? null,
    maxSupply: md.max_supply ?? null,
    description: shortDescription(info?.description?.en),
    homepage: (info?.links?.homepage || []).find((u: string) => /^https?:\/\//.test(u)) || null,
    categories: ((info?.categories || []) as string[]).filter(Boolean).slice(0, 4),
    mint: row.mint ?? null,
    via: core?.via ?? null,
    liquidityUsd: row.liquidityUsd ?? null,
    premium: row.premium ?? null,
    refPrice: row.refPrice ?? null,
    buyable: where.buyable,
    whyNot: where.whyNot,
    funding: core?.funding ?? null,
    risk: r,
    vol30: enough ? realizedVol(p, i) : null,
    var95: enough ? var95(p, i) : null,
    maxDD1y: enough ? maxDrawdown(p.slice(-365)) : null,
    series: { t: s.t, p: s.p, v: s.v || [] },
    updatedAt: Date.now(),
  };
}
