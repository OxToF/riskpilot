// Pure, dependency-free market maths. Every function only looks at data up to
// index `i`, so the same code drives the live score AND the backtest with no
// look-ahead bias.

export type Point = [number, number]; // [timestamp ms, value]

export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

export function sma(v: number[], n: number, i: number): number {
  const s = Math.max(0, i - n + 1);
  let t = 0;
  for (let k = s; k <= i; k++) t += v[k];
  return t / (i - s + 1);
}

/** Wilder RSI computed on the window ending at i. */
export function rsi(v: number[], i: number, n = 14): number {
  if (i < n) return 50;
  let gain = 0;
  let loss = 0;
  const start = Math.max(1, i - n * 5); // warm-up window for Wilder smoothing
  for (let k = start; k < start + n && k <= i; k++) {
    const d = v[k] - v[k - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  gain /= n;
  loss /= n;
  for (let k = start + n; k <= i; k++) {
    const d = v[k] - v[k - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
  }
  if (loss === 0) return gain === 0 ? 50 : 100;
  return 100 - 100 / (1 + gain / loss);
}

export function logReturns(v: number[], from: number, to: number): number[] {
  const r: number[] = [];
  for (let k = Math.max(1, from); k <= to; k++) if (v[k - 1] > 0 && v[k] > 0) r.push(Math.log(v[k] / v[k - 1]));
  return r;
}

export function stdev(x: number[]): number {
  if (x.length < 2) return 0;
  const m = x.reduce((a, b) => a + b, 0) / x.length;
  return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1));
}

/** Annualised realised volatility over `w` daily returns ending at i (crypto trades 365 d/yr). */
export function realizedVol(v: number[], i: number, w = 30): number {
  return stdev(logReturns(v, i - w + 1, i)) * Math.sqrt(365);
}

/** Share of past observations (within `lookback`) with a lower 30d vol than today. */
export function volPercentile(v: number[], i: number, lookback = 365): number {
  const now = realizedVol(v, i);
  const start = Math.max(30, i - lookback);
  let below = 0;
  let n = 0;
  for (let k = start; k < i; k += 3) {
    n++;
    if (realizedVol(v, k) < now) below++;
  }
  return n ? below / n : 0.5;
}

/** Fractional drawdown of v[i] from the highest value in the trailing window. */
export function drawdownFromHigh(v: number[], i: number, lookback = 365): number {
  let hi = 0;
  for (let k = Math.max(0, i - lookback + 1); k <= i; k++) hi = Math.max(hi, v[k]);
  return hi > 0 ? 1 - v[i] / hi : 0;
}

export function maxDrawdown(v: number[]): number {
  let peak = -Infinity;
  let mdd = 0;
  for (const x of v) {
    peak = Math.max(peak, x);
    if (peak > 0) mdd = Math.max(mdd, 1 - x / peak);
  }
  return mdd;
}

/** One-day historical Value-at-Risk at 95 %: the loss exceeded on 5 % of days. */
export function var95(v: number[], i: number, w = 365): number {
  const r = logReturns(v, i - w + 1, i).sort((a, b) => a - b);
  if (r.length < 20) return 0;
  return -(Math.exp(r[Math.floor(r.length * 0.05)]) - 1);
}

export type Component = { key: string; label: string; value: string; risk: number; weight: number; note: string };
export type Band = { label: string; tone: "good" | "ok" | "neutral" | "warn" | "bad" };

export function band(score: number): Band {
  if (score < 25) return { label: "Accumulate", tone: "good" };
  if (score < 45) return { label: "Favorable", tone: "ok" };
  if (score < 60) return { label: "Neutral", tone: "neutral" };
  if (score < 75) return { label: "Caution", tone: "warn" };
  return { label: "Overheated", tone: "bad" };
}

/**
 * Entry-risk score, 0 (cheap / washed out) to 100 (stretched / crowded).
 * Each component maps to 0..1 then is weighted. `fundingAnnual` is the
 * open-interest-weighted perpetual funding, annualised (live only: CoinGecko
 * has no funding history, so the backtest scores on price factors alone).
 */
export function riskScore(prices: number[], i: number, fundingAnnual?: number | null) {
  const n = i + 1;
  const trendN = Math.min(200, n);
  const mayer = prices[i] / sma(prices, trendN, i);
  const r = rsi(prices, i);
  const dd = drawdownFromHigh(prices, i);
  const vp = volPercentile(prices, i);
  const vol = realizedVol(prices, i);

  const comps: Component[] = [
    {
      key: "trend",
      label: `Price / ${trendN}d average`,
      value: mayer.toFixed(2) + "x",
      risk: clamp((mayer - 0.8) / (1.6 - 0.8)),
      weight: 0.3,
      note: "Mayer-style multiple: far above the long average means stretched; below it means discounted.",
    },
    {
      key: "rsi",
      label: "RSI 14d",
      value: r.toFixed(0),
      risk: clamp((r - 25) / (80 - 25)),
      weight: 0.2,
      note: "Short-term momentum. Above 70 is overbought, below 30 oversold.",
    },
    {
      key: "dd",
      label: "Drawdown from 1y high",
      value: (dd * 100).toFixed(1) + "%",
      risk: clamp(1 - dd / 0.5),
      weight: 0.2,
      note: "Buying 50 % under the high carries less valuation risk than buying at the high.",
    },
    {
      key: "vol",
      label: "30d volatility (percentile)",
      value: `${(vol * 100).toFixed(0)}% · p${(vp * 100).toFixed(0)}`,
      risk: vp,
      weight: 0.15,
      note: "Annualised realised volatility, ranked against the last year. High = larger swings, size down.",
    },
  ];
  if (fundingAnnual != null && Number.isFinite(fundingAnnual)) {
    comps.push({
      key: "funding",
      label: "Perp funding (annualised)",
      value: (fundingAnnual * 100).toFixed(1) + "%",
      risk: clamp((fundingAnnual + 0.1) / (0.3 + 0.1)),
      weight: 0.15,
      note: "Open-interest-weighted funding across perpetual venues. High positive = crowded longs paying up.",
    });
  }
  const wsum = comps.reduce((a, c) => a + c.weight, 0);
  const score = (comps.reduce((a, c) => a + c.risk * c.weight, 0) / wsum) * 100;
  return { score, band: band(score), components: comps, mayer, rsi: r, drawdown: dd, vol, volPct: vp };
}

/** Funding from CoinGecko /derivatives tickers: `funding_rate` is a percent per funding interval (8h on most venues). */
export function aggregateFunding(tickers: { funding_rate: number | null; open_interest: number | null }[]) {
  let w = 0;
  let s = 0;
  for (const t of tickers) {
    const oi = Number(t.open_interest) || 0;
    const fr = Number(t.funding_rate);
    if (!oi || !Number.isFinite(fr) || Math.abs(fr) > 1) continue; // drop broken outliers (>1 %/8h)
    w += oi;
    s += fr * oi;
  }
  if (!w) return null;
  const per8h = s / w / 100; // percent -> fraction
  return { per8h, annual: per8h * 3 * 365, oi: w };
}

/** Exponential moving average over the whole series (seeded with the first SMA). */
export function ema(v: number[], n: number): (number | null)[] {
  const out: (number | null)[] = new Array(v.length).fill(null);
  if (v.length < n) return out;
  const k = 2 / (n + 1);
  let e = v.slice(0, n).reduce((a, b) => a + b, 0) / n;
  out[n - 1] = e;
  for (let i = n; i < v.length; i++) out[i] = e = v[i] * k + e * (1 - k);
  return out;
}

export type Tone = "good" | "warn" | "bad" | "neutral";

/** Plain-language trading signals from a daily close series (last value = today). */
export function signals(p: number[], vols?: number[]) {
  const i = p.length - 1;
  const fast = ema(p, 50);
  const slow = ema(p, 200);
  let cross: { state: "golden" | "death"; daysAgo: number | null; gap: number } | null = null;
  if (fast[i] != null && slow[i] != null) {
    const above = (k: number) => (fast[k] as number) > (slow[k] as number);
    const state = above(i) ? "golden" : "death";
    let k = i;
    while (k > 0 && fast[k - 1] != null && slow[k - 1] != null && above(k - 1) === above(i)) k--;
    const found = k > 0 && fast[k - 1] != null && slow[k - 1] != null;
    cross = { state, daysAgo: found ? i - k : null, gap: (fast[i] as number) / (slow[i] as number) - 1 };
  }
  const r = rsi(p, i);
  const rsiTone: Tone = r < 30 ? "good" : r > 70 ? "bad" : "neutral";
  let volume: { last: number; vs30: number } | null = null;
  if (vols && vols.length > 31) {
    const last = vols[vols.length - 1];
    const base = vols.slice(-31, -1).reduce((a, b) => a + b, 0) / 30;
    volume = { last, vs30: base ? last / base - 1 : 0 };
  }
  return {
    rsi: { value: r, label: r < 30 ? "Oversold" : r > 70 ? "Overbought" : r < 45 ? "Weak" : r > 55 ? "Strong" : "Neutral", tone: rsiTone },
    cross,
    ema50: fast,
    ema200: slow,
    volume,
    drawdown: drawdownFromHigh(p, i),
  };
}
