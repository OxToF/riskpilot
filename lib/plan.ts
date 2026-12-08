// One DCA cycle computed server-side, shared by the Blink (/api/actions/dca)
// and the Telegram bot, so both always show the same plan for the same inputs.

import { decide, PROFILES, type AssetView, type Holding, type Profile } from "./agent.ts";
import { CORE } from "./data.ts";

export type PlanParams = { budget: number; profile: Profile; reserve: number; holdings: Holding[]; maxDev: number };

export const DEFAULT_WEIGHTS = "bitcoin:50,ethereum:20,solana:30";

export function parseWeights(w: string): Holding[] | string {
  const holdings: Holding[] = [];
  for (const part of w.split(",").slice(0, 8)) {
    const [id, pct] = part.trim().split(":");
    if (!/^[a-z0-9-]{1,80}$/.test(id || "") || !(Number(pct) > 0)) return `bad weight "${part}"`;
    holdings.push({ id, symbol: id, target: Number(pct) / 100 });
  }
  return holdings.length ? holdings : "no asset";
}

export function validate(p: { budget: number; reserve: number; profile: string; maxDev: number }): string | null {
  if (!(p.budget >= 1 && p.budget <= 10_000)) return "budget must be between 1 and 10,000 USDC";
  if (!(p.reserve >= 0 && p.reserve <= 1_000_000)) return "reserve must be between 0 and 1,000,000 USDC";
  if (!PROFILES[p.profile as Profile]) return "profile must be conservative, balanced or aggressive";
  if (!(p.maxDev > 0 && p.maxDev <= 0.1)) return "maxdev must be between 0 and 10 (%)";
  return null;
}

export function parseParams(sp: URLSearchParams): PlanParams | string {
  const budget = Number(sp.get("budget") || 100);
  const reserve = Number(sp.get("reserve") || 0);
  const profile = (sp.get("profile") || "balanced") as Profile;
  const maxDev = Number(sp.get("maxdev") || 1.5) / 100;
  const err = validate({ budget, reserve, profile, maxDev });
  if (err) return err;
  const holdings = parseWeights(sp.get("w") || DEFAULT_WEIGHTS);
  if (typeof holdings === "string") return holdings;
  return { budget, profile, reserve, holdings, maxDev };
}

/** The query string the Blink expects for these parameters. */
export function toQuery(p: PlanParams): string {
  const w = p.holdings.map((h) => `${h.id}:${Math.round(h.target * 100)}`).join(",");
  return `budget=${p.budget}&profile=${p.profile}&reserve=${Math.round(p.reserve)}&maxdev=${(p.maxDev * 100).toFixed(1)}&w=${w}`;
}

export type PlanAsset = { h: Holding; mint: string; decimals: number; view: AssetView };

/** Pure: builds the cycle from already loaded market and stocks data. */
export function planFrom(p: PlanParams, market: any, stocks: any, cryptos?: any) {
  const assets = p.holdings.map((h): PlanAsset | null => {
    const core = CORE.find((c) => c.id === h.id);
    const a = market.assets.find((x: any) => x.id === h.id);
    if (core && a) return { h: { ...h, symbol: core.symbol }, mint: core.mint, decimals: core.decimals, view: { id: h.id, symbol: core.symbol, price: a.price, score: a.risk.score, change24h: a.change24h, liquidityUsd: null } };
    const r = [...((stocks?.rows as any[]) || []), ...((cryptos?.rows as any[]) || [])].find((x) => x.id === h.id);
    if (!r?.mint || r.decimals == null) return null;
    // xStocks and other tokens are scored on price history in the app; here we take the neutral line so a remote cycle never over-buys an unscored asset.
    return { h: { ...h, symbol: r.symbol }, mint: r.mint, decimals: r.decimals, view: { id: h.id, symbol: r.symbol, price: r.price, score: 50, change24h: r.change24h, liquidityUsd: r.liquidityUsd } };
  });
  const missing = p.holdings.filter((_, i) => !assets[i]).map((h) => h.id);
  if (missing.length) throw new Error(`unsupported asset: ${missing.join(", ")}`);
  const ok = assets as PlanAsset[];
  const plan = decide(ok.map((a) => a.view), ok.map((a) => a.h), p.budget, p.reserve, p.profile);
  return { ok, plan, source: market.source };
}
