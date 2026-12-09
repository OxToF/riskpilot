"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export function useApi<T>(path: string | null, refreshMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      const r = await fetch(path);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setData(j);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    load();
    if (!refreshMs) return;
    const t = setInterval(load, refreshMs);
    return () => clearInterval(t);
  }, [load, refreshMs]);
  return { data, error, loading, reload: load };
}

export const usd = (x: number | null | undefined, d?: number) => {
  if (x == null || !Number.isFinite(x)) return "–";
  if (Math.abs(x) < 1e-6) x = 0;
  const a = Math.abs(x);
  if (d == null) d = a >= 1000 ? 0 : a >= 1 || a === 0 ? 2 : 4;
  return x.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: d, minimumFractionDigits: d });
};
export const compact = (x: number | null | undefined, prefix = "$") => {
  if (x == null || !Number.isFinite(x)) return "–";
  const a = Math.abs(x);
  const s = a >= 1e12 ? (x / 1e12).toFixed(2) + "T" : a >= 1e9 ? (x / 1e9).toFixed(2) + "B" : a >= 1e6 ? (x / 1e6).toFixed(2) + "M" : a >= 1e3 ? (x / 1e3).toFixed(1) + "K" : x.toFixed(2);
  return prefix + s;
};
export const pct = (x: number | null | undefined, d = 1, alreadyPct = false) => {
  if (x == null || !Number.isFinite(x)) return "–";
  const v = alreadyPct ? x : x * 100;
  return (v > 0 ? "+" : "") + v.toFixed(d) + "%";
};
export const Chg = ({ v, d = 1 }: { v: number | null | undefined; d?: number }) => (
  <span className={v == null ? "muted" : v >= 0 ? "up" : "down"}>{pct(v, d, true)}</span>
);
export const num = (x: number | null | undefined, d = 2) =>
  x == null || !Number.isFinite(x) ? "–" : x.toLocaleString("en-US", { maximumFractionDigits: d });

/** CoinGecko attribution, required wherever its data is shown. */
export function Attribution({ what = "Data" }: { what?: string }) {
  return (
    <a className="attr" href="https://www.coingecko.com/en/api?utm_source=riskpilot&utm_medium=referral" target="_blank" rel="noreferrer">
      {what} provided by <b style={{ color: "#8dc63f" }}>CoinGecko</b>
    </a>
  );
}

export function Gauge({ score }: { score: number }) {
  return (
    <div className="gauge" title={`${score.toFixed(0)} / 100`}>
      <b style={{ left: `${Math.max(0, Math.min(100, score))}%` }} />
    </div>
  );
}

export function Skel({ h = 18, w = "100%" }: { h?: number; w?: number | string }) {
  return <div className="skeleton" style={{ height: h, width: w }} />;
}

export function ErrorBox({ error, retry }: { error: string; retry?: () => void }) {
  return (
    <div className="note">
      <span className="err">Could not load: {error}</span> {retry && <button className="ghost" onClick={retry}>Retry</button>}
      {/rate limit|429/i.test(error) && <div>CoinGecko rate limit: set COINGECKO_API_KEY in .env.local (see README).</div>}
    </div>
  );
}

export type Line = { name: string; color: string; data: (number | null)[]; dash?: boolean; area?: boolean; axis?: "left" | "right" };

/** Minimal dependency-free SVG line chart with a hover crosshair. */
export function Chart({ x, lines, height = 220, fmt = (v: number) => compact(v), fmtRight, xFmt }: {
  x: number[];
  lines: Line[];
  height?: number;
  fmt?: (v: number) => string;
  fmtRight?: (v: number) => string;
  xFmt?: (t: number) => string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const pad = { l: 58, r: fmtRight ? 50 : 10, t: 10, b: 22 };
  const iw = Math.max(10, w - pad.l - pad.r);
  const ih = height - pad.t - pad.b;
  const range = (axis: "left" | "right") => {
    const vals = lines.filter((l) => (l.axis || "left") === axis).flatMap((l) => l.data.filter((v): v is number => v != null && Number.isFinite(v)));
    if (!vals.length) return [0, 1];
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (lo === hi) { lo -= 1; hi += 1; }
    const m = (hi - lo) * 0.06;
    return [lo >= 0 ? Math.max(0, lo - m) : lo - m, hi + m];
  };
  const [l0, l1] = range("left");
  const [r0, r1] = range("right");
  const n = x.length;
  const X = (i: number) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * iw);
  const Y = (v: number, axis: "left" | "right" = "left") => {
    const [a, b] = axis === "left" ? [l0, l1] : [r0, r1];
    return pad.t + ih - ((v - a) / (b - a)) * ih;
  };
  const xf = xFmt || ((t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "2-digit" }));
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <svg width={w} height={height} onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const i = Math.round(((e.clientX - r.left - pad.l) / iw) * (n - 1));
          setHover(i >= 0 && i < n ? i : null);
        }}>
        {ticks.map((f) => {
          const v = l0 + (l1 - l0) * f;
          return (
            <g key={f}>
              <line x1={pad.l} x2={pad.l + iw} y1={Y(v)} y2={Y(v)} stroke="#1a2436" />
              <text x={pad.l - 6} y={Y(v) + 4} fill="#6b7890" fontSize="10.5" textAnchor="end">{fmt(v)}</text>
              {fmtRight && <text x={pad.l + iw + 6} y={pad.t + ih - f * ih + 4} fill="#6b7890" fontSize="10.5">{fmtRight(r0 + (r1 - r0) * f)}</text>}
            </g>
          );
        })}
        {[0, Math.floor(n / 3), Math.floor((2 * n) / 3), n - 1].filter((i, k, a) => n > 0 && a.indexOf(i) === k).map((i) => (
          <text key={i} x={X(i)} y={height - 5} fill="#6b7890" fontSize="10.5" textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}>{xf(x[i])}</text>
        ))}
        {lines.map((l) => {
          let d = "";
          l.data.forEach((v, i) => {
            if (v == null || !Number.isFinite(v)) return;
            d += (d ? "L" : "M") + X(i).toFixed(1) + "," + Y(v, l.axis).toFixed(1);
          });
          const first = l.data.findIndex((v) => v != null);
          return (
            <g key={l.name}>
              {l.area && d && <path d={`${d}L${X(n - 1)},${pad.t + ih}L${X(first)},${pad.t + ih}Z`} fill={l.color} opacity={0.1} />}
              <path d={d} fill="none" stroke={l.color} strokeWidth={1.7} strokeDasharray={l.dash ? "4 4" : undefined} />
            </g>
          );
        })}
        {hover != null && <line x1={X(hover)} x2={X(hover)} y1={pad.t} y2={pad.t + ih} stroke="#3a4a66" />}
      </svg>
      {hover != null && (
        <div className="chart-tip" style={{ left: Math.min(X(hover) + 10, w - 190), top: 8 }}>
          <div className="muted">{xf(x[hover])}</div>
          {lines.map((l) => (
            <div key={l.name}>
              <span style={{ color: l.color }}>■</span> {l.name}: <b>{l.data[hover] == null ? "–" : (l.axis === "right" && fmtRight ? fmtRight : fmt)(l.data[hover] as number)}</b>
            </div>
          ))}
        </div>
      )}
      <div className="legend">{lines.map((l) => <span key={l.name}><i style={{ background: l.color }} />{l.name}</span>)}</div>
    </div>
  );
}

/** Only http(s) links from third-party data ever become an href (no javascript: or data:). */
export const safeHref = (u: unknown): string | undefined => (typeof u === "string" && /^https?:\/\//i.test(u) ? u : undefined);
