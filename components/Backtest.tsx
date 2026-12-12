"use client";
import { feeBps as platformFeeBps } from "@/lib/txcheck.ts";
import { useEffect, useMemo, useState } from "react";
import { backtest, PROFILES, type Profile } from "@/lib/agent.ts";
import { validateScore } from "@/lib/validation.ts";
import { STYLES, type AgentConfig } from "./Agent";
import { Attribution, Chart, num, pct, usd } from "./ui";

export function Backtest({ market, cfg }: { market: any; cfg: AgentConfig }) {
  const [extra, setExtra] = useState<Record<string, { t: number[]; p: number[] }>>({});
  const [everyDays, setEvery] = useState(cfg.everyDays);
  const [profile, setProfile] = useState<Profile>(cfg.profile);
  const [seedCycles, setSeedCycles] = useState(8);
  // Network and route cost (about 20 bps) plus RiskPilot's own fee when it is on.
  const [feeBps, setFeeBps] = useState(20 + platformFeeBps());
  useEffect(() => setEvery(cfg.everyDays), [cfg.everyDays]);
  useEffect(() => setProfile(cfg.profile), [cfg.profile]);

  useEffect(() => {
    for (const h of cfg.holdings) {
      if (market.assets.find((a: any) => a.id === h.id) || extra[h.id]) continue;
      fetch(`/api/series?id=${h.id}`).then((r) => r.json()).then((s) => s.p && setExtra((x) => ({ ...x, [h.id]: s })));
    }
  }, [cfg.holdings, market, extra]);

  const res = useMemo(() => {
    const raw: Record<string, { t: number[]; p: number[] }> = {};
    for (const h of cfg.holdings) {
      const core = market.assets.find((a: any) => a.id === h.id);
      const s = core ? core.series : extra[h.id];
      if (!s) return null;
      raw[h.id] = s;
    }
    // Align every asset on the UTC days they all have.
    const day = (t: number) => Math.floor(t / 86400_000);
    const sets = Object.values(raw).map((s) => new Map(s.t.map((t, i) => [day(t), s.p[i]])));
    const days = [...sets[0].keys()].filter((d) => sets.every((m) => m.has(d))).sort((a, b) => a - b);
    if (days.length < 90) return { error: `Only ${days.length} days of common history: add assets with a longer track record.` };
    const series: Record<string, { t: number[]; p: number[] }> = {};
    Object.keys(raw).forEach((id, k) => (series[id] = { t: days.map((d) => d * 86400_000), p: days.map((d) => sets[k].get(d)!) }));
    const tot = cfg.holdings.reduce((a, h) => a + h.target, 0) || 1;
    const holdings = cfg.holdings.map((h) => ({ ...h, target: h.target / tot }));
    const startIndex = Math.min(200, Math.max(60, Math.floor(days.length / 3)));
    const run = (p: Profile) => backtest({ series, holdings, budget: cfg.budget, everyDays, profile: p, startIndex, seed: seedCycles * cfg.budget, feeBps });
    const all = (Object.keys(PROFILES) as Profile[]).map((p) => ({ p, r: run(p) }));
    return { main: run(profile), all, startIndex, days: days.length };
  }, [cfg, market, extra, everyDays, profile, seedCycles, feeBps]);

  if (!res) return <p className="muted">Loading history…</p>;
  if ("error" in res) return <div className="note">{res.error}</div>;
  const { main } = res;
  const c = main.curve;
  const edge = main.smart.finalValue / main.plain.finalValue - 1;

  return (
    <>
      <div className="page-head" style={{ marginTop: 34 }}><h1>Does it work?</h1><p>The same agent replayed day by day on CoinGecko price history, against a plain DCA that buys the same amount every time, with the same money and the same fees.</p></div>
      <div className="card">
        <div className="row" style={{ gap: 16, marginBottom: 10 }}>
          <label className="f">Style<select value={profile} onChange={(e) => setProfile(e.target.value as Profile)}>{STYLES.map((s) => <option key={s.p} value={s.p}>{s.name}</option>)}</select></label>
          <label className="f">Every<select value={everyDays} onChange={(e) => setEvery(+e.target.value)}>{[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d === 1 ? "day" : `${d} days`}</option>)}</select></label>
          <label className="f">Starting cushion<select value={seedCycles} onChange={(e) => setSeedCycles(+e.target.value)}>{[0, 4, 8, 13, 26].map((n) => <option key={n} value={n}>{n ? `${n} cycles · ${usd(n * cfg.budget, 0)}` : "none"}</option>)}</select></label>
          <label className="f">Swap cost (bps)<input type="number" min={0} max={200} value={feeBps} onChange={(e) => setFeeBps(Math.max(0, +e.target.value))} style={{ width: 80 }} /></label>
          <div className="small muted" style={{ alignSelf: "flex-end" }}>
            {cfg.holdings.map((h) => `${h.symbol} ${Math.round(h.target * 100)}%`).join(" · ")} · {usd(cfg.budget)} per cycle · {c.length} days tested after a {res.startIndex}-day warm-up
          </div>
        </div>
        <div className="grid g4" style={{ marginBottom: 12 }}>
          <Kpi k="Money put in (both)" v={usd(main.plain.contributed)} s={main.seed ? `${usd(main.seed, 0)} cushion + deposits` : "deposits only"} />
          <Kpi k="Plain DCA ends with" v={usd(main.plain.finalValue)} s={pct(main.plain.pnlPct)} tone={main.plain.pnl >= 0} />
          <Kpi k="RiskPilot ends with" v={usd(main.smart.finalValue)} s={`${pct(main.smart.pnlPct)} · incl. ${usd(c[c.length - 1].smartCash)} unspent`} tone={main.smart.pnl >= 0} />
          <Kpi k="Difference" v={pct(edge, 2)} s={`max drawdown ${pct(-main.smart.maxDD)} vs ${pct(-main.plain.maxDD)}`} tone={edge >= 0} />
        </div>
        <Chart
          x={c.map((p) => p.t)}
          height={280}
          fmt={(v) => usd(v, 0)}
          fmtRight={(v) => v.toFixed(0)}
          lines={[
            { name: "Contributed", color: "#6b7890", data: c.map((p) => p.contributed), dash: true },
            { name: "Plain DCA", color: "#f5b942", data: c.map((p) => p.plainValue) },
            { name: "RiskPilot agent", color: "#3ddc97", data: c.map((p) => p.smartValue), area: true },
            { name: "Risk score (right)", color: "#ff5c6c55", data: c.map((p) => p.score), axis: "right" },
          ]}
        />
      </div>

      <details className="advanced">
      <summary>Details: average price paid, every style, and does the score predict anything?</summary>
      <div className="grid g2" style={{ marginTop: 14 }}>
        <div className="card">
          <h3>Average cost per asset</h3>
          <table>
            <thead><tr><th>Asset</th><th className="r">Plain DCA</th><th className="r">RiskPilot</th><th className="r">Difference</th></tr></thead>
            <tbody>
              {cfg.holdings.map((h) => {
                const a = main.plain.avgCost[h.id], b = main.smart.avgCost[h.id];
                return <tr key={h.id}><td>{h.symbol}</td><td className="r num">{usd(a)}</td><td className="r num">{usd(b)}</td><td className={`r num ${b <= a ? "up" : "down"}`}>{pct(b / a - 1, 2)}</td></tr>;
              })}
            </tbody>
          </table>
          <p className="small muted">Lower average cost = the agent bought more of the cheap days and less of the stretched ones.</p>
        </div>
        <div className="card">
          <h3>All profiles, same capital</h3>
          <table>
            <thead><tr><th>Strategy</th><th className="r">Final</th><th className="r">Return</th><th className="r">Max DD</th><th className="r">Deployed</th></tr></thead>
            <tbody>
              <tr><td>Plain DCA</td><td className="r num">{usd(main.plain.finalValue)}</td><td className="r num">{pct(main.plain.pnlPct)}</td><td className="r num">{pct(-main.plain.maxDD)}</td><td className="r num">100%</td></tr>
              {res.all.map(({ p, r }) => (
                <tr key={p}><td>{STYLES.find((s) => s.p === p)?.name} · {PROFILES[p].label.split(" · ")[1]}</td><td className="r num">{usd(r.smart.finalValue)}</td><td className="r num">{pct(r.smart.pnlPct)}</td><td className="r num">{pct(-r.smart.maxDD)}</td><td className="r num">{num((r.smart.invested / r.smart.contributed) * 100, 0)}%</td></tr>
              ))}
            </tbody>
          </table>
          <p className="small muted">
            Same money, different timing: plain DCA spreads the starting reserve evenly over every cycle, the agent deploys it when the score is low.
            Both pay {feeBps} bps per buy. Honest limits: daily closes, and no funding factor because CoinGecko serves live funding only, so the
            backtest scores on price factors. A higher return in one window is not a promise for the next.
          </p>
        </div>
      </div>
      <ScoreCheck market={market} />
      </details>
      <div style={{ marginTop: 10 }}><Attribution what="Historical prices" /></div>
    </>
  );
}

function Kpi({ k, v, s, tone }: { k: string; v: string; s?: string; tone?: boolean }) {
  return <div className="stat card" style={{ padding: 12 }}><div className="k">{k}</div><div className={`v ${tone == null ? "" : tone ? "up" : "down"}`}>{v}</div>{s && <div className="s">{s}</div>}</div>;
}

/** Out-of-sample check of the score itself: what happened after each score band. */
function ScoreCheck({ market }: { market: any }) {
  const [h, setH] = useState(90);
  const r = useMemo(() => validateScore(market.assets.map((a: any) => a.series.p), h), [market, h]);
  const days = market.assets[0].series.p.length;
  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="row between">
        <h3 style={{ margin: 0 }}>Does the score work? Forward returns by score band</h3>
        <div className="seg">{[30, 90].map((d) => <button key={d} className={h === d ? "on" : ""} onClick={() => setH(d)}>next {d} days</button>)}</div>
      </div>
      <p className="small muted">
        Every past day of BTC, ETH and SOL is scored with the data available that day (price factors only), then compared with the price {h} days later.
        Correlation between score and forward return: <b>{r.corr == null ? "–" : r.corr.toFixed(2)}</b> (negative = low scores were followed by better returns).
      </p>
      <table>
        <thead><tr><th>Score band</th><th className="r">Days</th><th className="r">Average return</th><th className="r">Median</th><th className="r">Up after {h}d</th><th style={{ width: "30%" }} /></tr></thead>
        <tbody>
          {r.bands.map((b) => (
            <tr key={b.label}>
              <td>{b.label}</td>
              <td className="r num">{b.n}</td>
              <td className={`r num ${b.avg == null ? "muted" : b.avg >= 0 ? "up" : "down"}`}>{b.avg == null ? "–" : pct(b.avg)}</td>
              <td className="r num">{b.median == null ? "–" : pct(b.median)}</td>
              <td className="r num">{b.hit == null ? "–" : `${Math.round(b.hit * 100)}%`}</td>
              <td>{b.avg != null && <div className="bar-mini"><div style={{ width: `${Math.min(100, Math.abs(b.avg) * 200)}%`, background: b.avg >= 0 ? "var(--good)" : "var(--bad)" }} /></div>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">
        Read with care: {days} days of history ({r.samples} overlapping samples, so far fewer independent ones), one market cycle, three correlated assets. It shows
        the score is not noise over this window; it does not prove it will hold. With an Analyst key the history extends to three years.
      </p>
    </div>
  );
}
