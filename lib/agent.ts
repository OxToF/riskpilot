// The RiskPilot agent: observe -> decide -> act, with explicit guardrails.
// The policy is deterministic and auditable: the same inputs always give the
// same orders, and every order carries the reasons that produced it.

import { riskScore, clamp, maxDrawdown, band } from "./indicators.ts";

export type Profile = "conservative" | "balanced" | "aggressive";

export const PROFILES: Record<Profile, { minM: number; maxM: number; pauseAbove: number; label: string }> = {
  conservative: { minM: 0.5, maxM: 1.5, pauseAbove: 90, label: "Conservative · 0.5x–1.5x" },
  balanced: { minM: 0.25, maxM: 2, pauseAbove: 85, label: "Balanced · 0.25x–2x" },
  aggressive: { minM: 0, maxM: 3, pauseAbove: 80, label: "Aggressive · 0x–3x" },
};

/** Spend multiplier from the 0-100 risk score: maxM at 0, 1x at 50, minM at 100. */
export function multiplier(score: number, p: Profile): number {
  const { minM, maxM, pauseAbove } = PROFILES[p];
  if (score >= pauseAbove) return 0;
  return score <= 50 ? maxM + (1 - maxM) * (score / 50) : 1 + (minM - 1) * ((score - 50) / 50);
}

export type Holding = { id: string; symbol: string; target: number }; // target weight 0..1

export type AssetView = {
  id: string;
  symbol: string;
  price: number;
  score: number;
  change24h: number | null;
  liquidityUsd?: number | null; // on-chain reserve backing the Solana route, when known
};

export type Order = {
  id: string;
  symbol: string;
  usd: number;
  multiplier: number;
  score: number;
  reasons: string[];
  status: "buy" | "skip" | "reduced";
};

export type Plan = {
  orders: Order[];
  spend: number;
  budget: number;
  reserveAfter: number;
  journal: string[];
};

export type Guardrails = {
  maxOrderUsd: number; // hard cap per order
  crashPct: number; // 24h drop that triggers tranche-splitting (e.g. 0.15)
  minLiquidityUsd: number; // refuse routes thinner than this
  maxLiqShare: number; // never be more than this share of pool liquidity
};

export const DEFAULT_GUARDS: Guardrails = { maxOrderUsd: 5000, crashPct: 0.15, minLiquidityUsd: 250_000, maxLiqShare: 0.005 };

/**
 * One agent cycle. `reserve` is cash the agent kept back in earlier cycles; it
 * may deploy it when risk is low, which is what lets a smart DCA buy more of
 * the dip without ever spending more than the user contributed.
 */
export function decide(
  views: AssetView[],
  holdings: Holding[],
  budget: number,
  reserve: number,
  profile: Profile,
  g: Guardrails = DEFAULT_GUARDS,
  current?: Record<string, number> | null, // USD already held per asset: tilts buys toward under-weight assets
): Plan {
  const journal: string[] = [];
  const cash = budget + reserve;
  journal.push(`Observe: budget $${budget.toFixed(2)} this cycle + $${reserve.toFixed(2)} in reserve = $${cash.toFixed(2)} available.`);

  // Base allocation: target weights, or "rebalance through buys" when holdings are known.
  const tw = holdings.reduce((a, h) => a + h.target, 0) || 1;
  let base = holdings.map((h) => budget * h.target);
  const held = current ? holdings.reduce((a, h) => a + (current[h.id] || 0), 0) : 0;
  if (current && held > 0) {
    const after = held + budget * tw;
    const deficit = holdings.map((h) => Math.max(0, (h.target / tw) * after - (current[h.id] || 0)));
    const sd = deficit.reduce((a, b) => a + b, 0);
    if (sd > 0) {
      base = deficit.map((d) => (budget * tw * d) / sd);
      journal.push(`Rebalance: $${held.toFixed(0)} already held, buys tilted toward under-weight assets.`);
    }
  }

  const raw = holdings.map((h) => {
    const v = views.find((x) => x.id === h.id);
    const reasons: string[] = [];
    if (!v) return { h, v, m: 0, reasons: ["No market data: skipped."] };
    if (current && held > 0) {
      const w = (current[h.id] || 0) / held;
      reasons.push(`Wallet weight ${(w * 100).toFixed(0)}% vs target ${((h.target / tw) * 100).toFixed(0)}% -> base $${base[holdings.indexOf(h)].toFixed(2)}.`);
    }
    let m = multiplier(v.score, profile);
    reasons.push(`Risk ${v.score.toFixed(0)}/100 (${band(v.score).label}) -> ${m.toFixed(2)}x of base allocation.`);
    if (m === 0) reasons.push(`Score above the ${PROFILES[profile].pauseAbove} pause line: no buying into a stretched market.`);
    if (v.change24h != null && v.change24h <= -g.crashPct * 100) {
      m = m / 2;
      reasons.push(`Down ${v.change24h.toFixed(1)}% in 24h: half now, half kept in reserve for the next cycle (no knife-catching in one go).`);
    }
    return { h, v, m, reasons };
  });

  // Desired spend per asset, then scale down if it exceeds available cash.
  let want = raw.map((r, k) => base[k] * r.m);
  const total = want.reduce((a, b) => a + b, 0);
  if (total > cash && total > 0) {
    const k = cash / total;
    want = want.map((w) => w * k);
    journal.push(`Decide: wanted $${total.toFixed(2)}, capped to available cash (x${k.toFixed(2)}).`);
  }

  const orders: Order[] = raw.map((r, idx) => {
    let usd = want[idx];
    const reasons = [...r.reasons];
    let status: Order["status"] = usd > 0.01 ? "buy" : "skip";
    if (usd > g.maxOrderUsd) {
      reasons.push(`Capped at max order size $${g.maxOrderUsd}.`);
      usd = g.maxOrderUsd;
      status = "reduced";
    }
    const liq = r.v?.liquidityUsd;
    if (liq != null && usd > 0) {
      if (liq < g.minLiquidityUsd) {
        reasons.push(`On-chain liquidity $${Math.round(liq).toLocaleString()} is under the $${g.minLiquidityUsd.toLocaleString()} floor: skipped.`);
        usd = 0;
        status = "skip";
      } else if (usd > liq * g.maxLiqShare) {
        reasons.push(`Sized down to ${(g.maxLiqShare * 100).toFixed(1)}% of pool liquidity to limit price impact.`);
        usd = liq * g.maxLiqShare;
        status = "reduced";
      }
    }
    return { id: r.h.id, symbol: r.h.symbol, usd: Math.max(0, usd), multiplier: r.m, score: r.v?.score ?? NaN, reasons, status };
  });

  const spend = orders.reduce((a, o) => a + o.usd, 0);
  const reserveAfter = Math.max(0, cash - spend);
  journal.push(`Act: ${orders.filter((o) => o.usd > 0).length} order(s) for $${spend.toFixed(2)}; $${reserveAfter.toFixed(2)} carried to reserve.`);
  return { orders, spend, budget, reserveAfter, journal };
}

// ---------------------------------------------------------------------------
// Backtest: the same policy replayed on daily CoinGecko history.

export type BacktestInput = {
  series: Record<string, { t: number[]; p: number[] }>; // aligned daily closes per asset
  holdings: Holding[];
  budget: number; // contributed each period
  everyDays: number; // period length
  profile: Profile;
  startIndex: number; // first index with enough history to score
  seed?: number; // "dry powder" available at the start to BOTH strategies
  feeBps?: number; // swap cost per buy (fees + slippage), applied to both strategies
};

export type Curve = { t: number; contributed: number; plainValue: number; smartValue: number; smartCash: number; score: number };

export type Stats = {
  contributed: number;
  invested: number;
  finalValue: number;
  pnl: number;
  pnlPct: number;
  maxDD: number;
  avgCost: Record<string, number>;
  buys: number;
};

export function backtest(inp: BacktestInput) {
  const ids = inp.holdings.map((h) => h.id);
  const ref = inp.series[ids[0]];
  const N = ref.p.length;
  const plain: Record<string, number> = {};
  const smart: Record<string, number> = {};
  const plainSpent: Record<string, number> = {};
  const smartSpent: Record<string, number> = {};
  ids.forEach((id) => (plain[id] = smart[id] = plainSpent[id] = smartSpent[id] = 0));
  const seed = inp.seed ?? 0;
  const fee = (inp.feeBps ?? 0) / 10_000;
  const cycles = Math.ceil((N - inp.startIndex) / inp.everyDays);
  // Same money, different timing: plain DCA spreads the seed evenly over every
  // cycle; the agent keeps it in reserve and deploys it when the score is low.
  const plainPerCycle = inp.budget + seed / cycles;
  let reserve = seed;
  let contributed = seed;
  let smartBuys = 0;
  let plainBuys = 0;
  const curve: Curve[] = [];
  const decisions: { t: number; spend: number; budget: number; scores: Record<string, number> }[] = [];

  for (let i = inp.startIndex; i < N; i++) {
    const scores: Record<string, number> = {};
    for (const id of ids) scores[id] = riskScore(inp.series[id].p, i).score;

    if ((i - inp.startIndex) % inp.everyDays === 0) {
      contributed += inp.budget;
      // Plain DCA: fixed split, every period, no matter what.
      for (const h of inp.holdings) {
        const usd = plainPerCycle * h.target;
        plain[h.id] += (usd * (1 - fee)) / inp.series[h.id].p[i];
        plainSpent[h.id] += usd;
        plainBuys++;
      }
      // Smart DCA: identical cash inflow, the agent decides how much to deploy.
      const views: AssetView[] = ids.map((id) => {
        const p = inp.series[id].p;
        return { id, symbol: id, price: p[i], score: scores[id], change24h: i > 0 ? (p[i] / p[i - 1] - 1) * 100 : null };
      });
      const plan = decide(views, inp.holdings, inp.budget, reserve, inp.profile, { ...DEFAULT_GUARDS, maxOrderUsd: Infinity });
      for (const o of plan.orders) {
        if (o.usd <= 0) continue;
        smart[o.id] += (o.usd * (1 - fee)) / inp.series[o.id].p[i];
        smartSpent[o.id] += o.usd;
        smartBuys++;
      }
      reserve = plan.reserveAfter;
      decisions.push({ t: ref.t[i], spend: plan.spend, budget: inp.budget, scores });
    }

    const plainCash = seed - (seed / cycles) * Math.min(cycles, Math.floor((i - inp.startIndex) / inp.everyDays) + 1);
    const pv = ids.reduce((a, id) => a + plain[id] * inp.series[id].p[i], 0) + Math.max(0, plainCash);
    const sv = ids.reduce((a, id) => a + smart[id] * inp.series[id].p[i], 0) + reserve;
    const avgScore = inp.holdings.reduce((a, h) => a + scores[h.id] * h.target, 0);
    curve.push({ t: ref.t[i], contributed, plainValue: pv, smartValue: sv, smartCash: reserve, score: avgScore });
  }

  const stats = (units: Record<string, number>, spent: Record<string, number>, cash: number, values: number[], buys: number): Stats => {
    const last = N - 1;
    const finalValue = ids.reduce((a, id) => a + units[id] * inp.series[id].p[last], 0) + cash;
    const invested = ids.reduce((a, id) => a + spent[id], 0);
    const avgCost: Record<string, number> = {};
    ids.forEach((id) => (avgCost[id] = units[id] > 0 ? spent[id] / units[id] : NaN));
    // Drawdown of the P&L-adjusted equity (value / contributed) so new deposits don't mask losses.
    const ratio = curve.map((c, k) => (c.contributed > 0 ? values[k] / c.contributed : 1));
    return { contributed, invested, finalValue, pnl: finalValue - contributed, pnlPct: contributed ? finalValue / contributed - 1 : 0, maxDD: maxDrawdown(ratio), avgCost, buys };
  };

  return {
    curve,
    decisions,
    plain: stats(plain, plainSpent, 0, curve.map((c) => c.plainValue), plainBuys),
    seed,
    feeBps: inp.feeBps ?? 0,
    smart: stats(smart, smartSpent, reserve, curve.map((c) => c.smartValue), smartBuys),
  };
}

export const fmtUsd = (x: number, d = 0) =>
  Number.isFinite(x) ? x.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: d, minimumFractionDigits: d }) : "–";

export { clamp };
