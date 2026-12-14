"use client";
// Put any assets side by side: Bitcoin against the S&P 500, Solana against
// Nvidia. Starts with the assets of the user's DCA plan.
import { useEffect, useMemo, useState } from "react";
import { band, signals } from "@/lib/indicators.ts";
import { planRisk } from "@/lib/planrisk.ts";
import { Chart, Chg, Skel, compact, pct, usd } from "./ui";
import { SearchPalette, type CatalogItem } from "./Search";
import { useAssets, type AssetDetail } from "./useAssets";

const COLORS = ["#5b8cff", "#f5b942", "#3ddc97", "#c084fc", "#ff7a59", "#38bdf8"];
const MAX = 6;
const RANGES = [["1M", 30], ["3M", 90], ["6M", 180], ["1Y", 365], ["Max", 0]] as const;
const KEY = "rp.compare";
const price = (p: number | null | undefined) => (p != null && p > 0 && p < 0.01 ? "$" + p.toPrecision(3) : usd(p, p != null && p < 1 ? 4 : 2));
const chipTone = (t: string) => (t === "ok" ? "good" : t);

export function Compare({ planIds, catalog, onOpen }: { planIds: string[]; catalog: CatalogItem[]; onOpen: (id: string) => void }) {
  // null = follow the DCA plan; a list once the user picks their own.
  const [own, setOwn] = useState<string[] | null>(null);
  useEffect(() => {
    try { const s = localStorage.getItem(KEY); if (s) setOwn(JSON.parse(s)); } catch {}
  }, []);
  const save = (v: string[] | null) => {
    setOwn(v);
    if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY);
  };
  const ids = (own ?? planIds).slice(0, MAX);
  const [picking, setPicking] = useState(false);
  const [range, setRange] = useState<number>(365);
  const { data, errors, retry } = useAssets(ids);
  const loaded = ids.map((id) => data[id]).filter(Boolean) as AssetDetail[];
  const color = (id: string) => COLORS[ids.indexOf(id) % COLORS.length];

  const rows = useMemo(() => loaded.map((d) => {
    const p = [...d.series.p, d.price];
    const s = p.length > 30 ? signals(p) : null;
    const yr = planRisk([{ id: d.id, symbol: d.symbol, weight: 1, prices: p, score: d.risk?.score ?? null }]);
    return { d, p, s, yr };
  }), [loaded]);

  // Every line starts at 0 % on the same day: the shortest history sets the window.
  const chart = useMemo(() => {
    if (!rows.length) return null;
    const longest = Math.min(...rows.map((r) => r.p.length));
    const n = range ? Math.min(range + 1, longest) : longest;
    const ref = rows.find((r) => r.p.length >= n)!;
    const x = [...ref.d.series.t, Date.now()].slice(-n);
    const lines = rows.map((r) => {
      const seg = r.p.slice(-n);
      return { name: r.d.symbol, color: color(r.d.id), data: seg.map((v) => (v / seg[0] - 1) * 100), perf: seg[seg.length - 1] / seg[0] - 1 };
    });
    return { x, lines, days: n - 1 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, range]);
  const short = rows.length > 1 && chart && range && chart.days < range;

  const add = (id: string) => { if (!ids.includes(id) && ids.length < MAX) save([...ids, id]); };
  const remove = (id: string) => save(ids.filter((x) => x !== id));
  const best = chart ? chart.lines.reduce((a, b) => (b.perf > a.perf ? b : a), chart.lines[0]) : null;

  return (
    <div className="card compare">
      <div className="row between" style={{ flexWrap: "wrap", gap: 10 }}>
        <div>
          <h2 style={{ margin: 0 }}>Compare</h2>
          <p className="muted small" style={{ margin: "2px 0 0" }}>{own ? "Your own selection." : "The assets of your DCA plan."} Add any crypto or stock to put it side by side.</p>
        </div>
        <div className="seg">{RANGES.map(([l, d]) => <button key={l} className={range === d ? "on" : ""} onClick={() => setRange(d)}>{l}</button>)}</div>
      </div>

      <div className="cmp-chips">
        {ids.map((id) => {
          const d = data[id];
          return (
            <span key={id} className="cmp-chip" style={{ borderColor: color(id) }}>
              <i style={{ background: color(id) }} />
              <button className="linkish" onClick={() => onOpen(id)} title="Open its page"><b>{d?.symbol || catalog.find((c) => c.id === id)?.symbol || id}</b></button>
              {ids.length > 1 && <button className="link" onClick={() => remove(id)} aria-label="Remove">✕</button>}
            </span>
          );
        })}
        {ids.length < MAX && <button className="ghost small" onClick={() => setPicking(true)}>+ Add</button>}
        {own && <button className="link small" onClick={() => save(null)}>Back to my DCA assets</button>}
      </div>

      {!rows.length ? <div style={{ marginTop: 12 }}><Skel h={220} /></div> : chart && (
        <>
          <Chart x={chart.x} height={240} fmt={(v) => `${v > 0 ? "+" : ""}${v.toFixed(0)}%`}
            xFmt={(t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(chart.days > 200 ? { year: "2-digit" } : {}) })}
            lines={chart.lines.map((l) => ({ name: l.name, color: l.color, data: l.data }))} />
          <div className="hint">
            Change in price since {new Date(chart.x[0]).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}, every asset starting at 0 %.
            {best && rows.length > 1 && <> Best: <b style={{ color: best.color }}>{best.name}</b> {pct(best.perf, 0)}.</>}
            {short && <> Shortened to {chart.days} days: that is all the history one of them has.</>}
          </div>
        </>
      )}
      {ids.filter((id) => errors[id]).map((id) => <div key={id} className="hint warn">{id}: {errors[id]} <button className="link" onClick={() => retry(id)}>Retry</button></div>)}
      {ids.length > loaded.length && !ids.every((id) => data[id] || errors[id]) && <div className="hint">Loading {ids.length - loaded.length} more…</div>}

      {rows.length > 0 && (
        <div className="cmp-table">
          <table>
            <thead>
              <tr>
                <th />
                {rows.map(({ d }) => (
                  <th key={d.id} className="r">
                    <button className="linkish cmp-head" onClick={() => onOpen(d.id)}>
                      <i style={{ background: color(d.id) }} />{d.symbol} ›
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <Row label="Price" cells={rows.map(({ d }) => price(d.price))} />
              <Row label="24 hours" cells={rows.map(({ d }) => <Chg v={d.change24h} />)} />
              <Row label="7 days" cells={rows.map(({ d }) => <Chg v={d.change7d} />)} />
              <Row label="30 days" cells={rows.map(({ d }) => <Chg v={d.change30d} />)} />
              <Row label="1 year" cells={rows.map(({ d }) => <Chg v={d.change1y} />)} />
              <tr className="cmp-sep"><td colSpan={rows.length + 1}>Good time to buy?</td></tr>
              <Row label="Entry score" hint="0 = cheap versus its own history, 100 = overheated" cells={rows.map(({ d }) => d.risk ? <span className={`chip ${chipTone(band(d.risk.score).tone)}`}>{d.risk.score.toFixed(0)} · {band(d.risk.score).label}</span> : "–")} />
              <Row label="Drop from 1-year high" cells={rows.map(({ s }) => s ? pct(-s.drawdown, 0) : "–")} />
              <Row label="Trend (50 vs 200 days)" cells={rows.map(({ s }) => s?.cross ? <span className={s.cross.state === "golden" ? "up" : "down"}>{s.cross.state === "golden" ? "Up" : "Down"}</span> : "–")} />
              <Row label="Momentum (RSI)" cells={rows.map(({ s }) => s ? `${s.rsi.value.toFixed(0)} · ${s.rsi.label}` : "–")} />
              <tr className="cmp-sep"><td colSpan={rows.length + 1}>How much can it swing?</td></tr>
              <Row label="Swing level" cells={rows.map(({ yr }) => yr ? <span className={`pill ${yr.level.tone}`}>{yr.level.label}</span> : "–")} />
              <Row label="Volatility / year" cells={rows.map(({ yr }) => yr ? `${(yr.vol * 100).toFixed(0)}%` : "–")} />
              <Row label="A bad day (1 in 20)" cells={rows.map(({ yr }) => yr?.var95 != null ? <span className="down">{pct(-yr.var95)}</span> : "–")} />
              <Row label="Worst fall, 1 year" cells={rows.map(({ yr }) => yr ? <span className="down">{pct(-yr.maxDD, 0)}</span> : "–")} />
              <tr className="cmp-sep"><td colSpan={rows.length + 1}>Size</td></tr>
              <Row label="Market cap" cells={rows.map(({ d }) => compact(d.marketCap))} />
              <Row label="Traded in 24h" cells={rows.map(({ d }) => compact(d.volume24h))} />
              <Row label="Liquidity on Solana" cells={rows.map(({ d }) => d.via ? "deep" : compact(d.liquidityUsd))} />
            </tbody>
          </table>
        </div>
      )}
      {picking && <SearchPalette items={catalog.filter((c) => !ids.includes(c.id))} onOpen={add} onClose={() => setPicking(false)} hint="Pick an asset to add to the comparison." />}
    </div>
  );
}

function Row({ label, cells, hint }: { label: string; cells: React.ReactNode[]; hint?: string }) {
  return (
    <tr title={hint}>
      <td className="small muted">{label}</td>
      {cells.map((c, k) => <td key={k} className="r num">{c}</td>)}
    </tr>
  );
}
