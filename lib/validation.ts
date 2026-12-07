// Does the score mean anything? For every past day we compute the score with
// data available that day, then look at what the price did over the next N
// days. Grouping by score band shows whether low scores were followed by better
// returns. Windows overlap (daily samples), so counts are not independent.

import { riskScore } from "./indicators.ts";

export const BANDS = [
  { lo: 0, hi: 25, label: "0–25 Accumulate" },
  { lo: 25, hi: 45, label: "25–45 Favorable" },
  { lo: 45, hi: 60, label: "45–60 Neutral" },
  { lo: 60, hi: 75, label: "60–75 Caution" },
  { lo: 75, hi: 101, label: "75–100 Overheated" },
];

export type BandStat = { label: string; n: number; avg: number | null; median: number | null; hit: number | null };

export function validateScore(series: number[][], horizon: number, warmup = 120): { bands: BandStat[]; samples: number; corr: number | null } {
  const buckets = BANDS.map(() => [] as number[]);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of series) {
    for (let i = warmup; i + horizon < p.length; i++) {
      const s = riskScore(p, i).score;
      const r = p[i + horizon] / p[i] - 1;
      const b = BANDS.findIndex((x) => s >= x.lo && s < x.hi);
      buckets[b].push(r);
      xs.push(s);
      ys.push(r);
    }
  }
  const bands = BANDS.map((b, k) => {
    const v = buckets[k].slice().sort((a, c) => a - c);
    if (!v.length) return { label: b.label, n: 0, avg: null, median: null, hit: null };
    return {
      label: b.label,
      n: v.length,
      avg: v.reduce((a, c) => a + c, 0) / v.length,
      median: v[Math.floor(v.length / 2)],
      hit: v.filter((x) => x > 0).length / v.length,
    };
  });
  return { bands, samples: xs.length, corr: pearson(xs, ys) };
}

function pearson(x: number[], y: number[]): number | null {
  const n = x.length;
  if (n < 10) return null;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}
