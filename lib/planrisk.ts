// Risk of a whole DCA plan, from the daily history of what it buys, weighted by
// the split. Pure so the DCA page and the tests share it.

import { maxDrawdown, stdev } from "./indicators.ts";

export type PlanLeg = { id: string; symbol: string; weight: number; prices: number[]; score: number | null };

export type RiskLevel = { label: "Low" | "Medium" | "High" | "Very high"; tone: "good" | "neutral" | "warn" | "bad"; text: string };

/** Swing level from annualised volatility, in words a first-time buyer understands. */
export function riskLevel(vol: number): RiskLevel {
  if (vol < 0.25) return { label: "Low", tone: "good", text: "Moves like a broad stock index." };
  if (vol < 0.5) return { label: "Medium", tone: "neutral", text: "Swings like Bitcoin or a growth stock." };
  if (vol < 0.8) return { label: "High", tone: "warn", text: "Big swings: drops of a third happen." };
  return { label: "Very high", tone: "bad", text: "Wild swings: halving in weeks is possible." };
}

export function planRisk(legs: PlanLeg[], days = 365) {
  const used = legs.filter((l) => l.weight > 0 && l.prices.length > 30);
  const tw = used.reduce((a, l) => a + l.weight, 0);
  if (!used.length || !tw) return null;
  const w = used.map((l) => l.weight / tw);
  // Histories end today for every asset: align them from the end.
  const L = Math.min(days + 1, ...used.map((l) => l.prices.length));
  const rets: number[] = [];
  const index = [1];
  for (let d = 1; d < L; d++) {
    let r = 0;
    used.forEach((l, k) => {
      const s = l.prices;
      const a = s[s.length - L + d - 1];
      const b = s[s.length - L + d];
      if (a > 0 && b > 0) r += w[k] * (b / a - 1);
    });
    rets.push(r);
    index.push(index[index.length - 1] * (1 + r));
  }
  const sorted = [...rets].sort((a, b) => a - b);
  const var95 = rets.length >= 20 ? -sorted[Math.floor(sorted.length * 0.05)] : null;
  const vol = stdev(rets) * Math.sqrt(365);
  const scored = used.filter((l) => l.score != null && Number.isFinite(l.score));
  const sw = scored.reduce((a, l) => a + l.weight, 0);
  const score = sw ? scored.reduce((a, l) => a + l.weight * (l.score as number), 0) / sw : null;
  const top = used.reduce((a, l, k) => (w[k] > a.w ? { symbol: l.symbol, w: w[k] } : a), { symbol: "", w: 0 });
  // Each asset's own swings, to point at what drives the plan's risk.
  const legVol = used.map((l) => {
    const s = l.prices.slice(-L);
    const r: number[] = [];
    for (let d = 1; d < s.length; d++) if (s[d - 1] > 0 && s[d] > 0) r.push(s[d] / s[d - 1] - 1);
    return { symbol: l.symbol, vol: stdev(r) * Math.sqrt(365) };
  });
  const wildest = legVol.reduce((a, b) => (b.vol > a.vol ? b : a));
  return { score, vol, var95, maxDD: maxDrawdown(index), days: L - 1, level: riskLevel(vol), top, wildest, legs: legVol };
}
