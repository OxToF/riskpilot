"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_GUARDS, PROFILES, decide, type AssetView, type Plan, type Profile } from "@/lib/agent.ts";
import { riskScore, band } from "@/lib/indicators.ts";
import { executeSwap, quote, type Provider, type Quote } from "@/lib/solana-client.ts";
import { Attribution, Chg, compact, num, pct, usd } from "./ui";

export type AgentAsset = { id: string; symbol: string; target: number; mint: string; decimals: number };
export type AgentConfig = { budget: number; everyDays: number; profile: Profile; holdings: AgentAsset[]; mode: "paper" | "live"; maxDeviation: number; autopilot: boolean; rebalance: boolean };
type Fill = { t: number; id: string; symbol: string; usd: number; units: number; price: number; ref: number; mode: "paper" | "live"; sig?: string };
type Cycle = { t: number; plan: Plan; filled: Record<string, number>; done: Record<string, boolean>; closed?: boolean };
type State = { reserve: number; lastRun: number; fills: Fill[]; journal: string[]; cycle: Cycle | null };

export const DEFAULT_CONFIG: AgentConfig = {
  budget: 100,
  everyDays: 7,
  profile: "balanced",
  mode: "paper",
  maxDeviation: 0.015,
  autopilot: false,
  rebalance: false,
  holdings: [
    { id: "bitcoin", symbol: "BTC", target: 0.5, mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", decimals: 8 },
    { id: "ethereum", symbol: "ETH", target: 0.2, mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", decimals: 8 },
    { id: "solana", symbol: "SOL", target: 0.3, mint: "So11111111111111111111111111111111111111112", decimals: 9 },
  ],
};
const EMPTY: State = { reserve: 0, lastRun: 0, fills: [], journal: [], cycle: null };

function useStored<T>(key: string, init: T): [T, (v: T | ((p: T) => T)) => void] {
  const [v, setV] = useState<T>(init);
  // Write only once the stored value has been read back into state; writing
  // earlier would overwrite what was saved with the defaults.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    try {
      const s = localStorage.getItem(key);
      if (s) setV({ ...init, ...JSON.parse(s) });
    } catch {}
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (hydrated) localStorage.setItem(key, JSON.stringify(v));
  }, [key, v, hydrated]);
  return [v, setV];
}

export function Agent({ market, stocks, wallet }: { market: any; stocks: any; wallet: { provider: Provider | null; owner: string | null } }) {
  const [cfg, setCfg] = useStored<AgentConfig>("rp.agent.cfg", DEFAULT_CONFIG);
  const [st, setSt] = useStored<State>("rp.agent.state", EMPTY);
  const [extraSeries, setExtraSeries] = useState<Record<string, number[]>>({});
  const [quotes, setQuotes] = useState<Record<string, Quote | { error: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const stockRows: any[] = stocks?.rows || [];
  // In demo mode prices come from a recorded snapshot: fine for paper, never for signing real trades.
  const snapshot = market.source?.mode === "snapshot";
  const [held, setHeld] = useState<Record<string, number> | null>(null);
  // Rebalance through buys: read the connected wallet and value each agent asset it already holds.
  useEffect(() => {
    if (!cfg.rebalance || !wallet.owner) return setHeld(null);
    fetch(`/api/wallet?owner=${wallet.owner}`).then((r) => r.json()).then((w) => {
      if (!w.positions) return;
      const m: Record<string, number> = {};
      for (const h of cfg.holdings) m[h.id] = w.positions.filter((p: any) => p.mint === h.mint).reduce((a: number, p: any) => a + p.value, 0);
      setHeld(m);
    }).catch(() => setHeld(null));
  }, [cfg.rebalance, cfg.holdings, wallet.owner]);
  const log = (line: string) => setSt((s) => ({ ...s, journal: [`${new Date().toLocaleString()}  ${line}`, ...s.journal].slice(0, 200) }));

  // Load daily history for any non-core asset so it can be scored the same way.
  useEffect(() => {
    for (const h of cfg.holdings) {
      if (market.assets.find((a: any) => a.id === h.id) || extraSeries[h.id]) continue;
      fetch(`/api/series?id=${h.id}`).then((r) => r.json()).then((s) => s.p && setExtraSeries((x) => ({ ...x, [h.id]: s.p })));
    }
  }, [cfg.holdings, market, extraSeries]);

  const views: AssetView[] = useMemo(() => cfg.holdings.map((h) => {
    const core = market.assets.find((a: any) => a.id === h.id);
    if (core) return { id: h.id, symbol: h.symbol, price: core.price, score: core.risk.score, change24h: core.change24h, liquidityUsd: null };
    const row = stockRows.find((r) => r.id === h.id);
    const s = extraSeries[h.id];
    const price = row?.price ?? (s ? s[s.length - 1] : NaN);
    const score = s && s.length > 30 ? riskScore([...s, price], s.length).score : NaN;
    return { id: h.id, symbol: h.symbol, price, score, change24h: row?.change24h ?? null, liquidityUsd: row?.liquidityUsd ?? null };
  }), [cfg.holdings, market, stockRows, extraSeries]);

  const ready = views.every((v) => Number.isFinite(v.score) && Number.isFinite(v.price));
  const preview = ready ? decide(views, cfg.holdings, cfg.budget, st.reserve, cfg.profile, DEFAULT_GUARDS, cfg.rebalance ? held : null) : null;
  const blinkUrl = typeof window === "undefined" ? "" : `${location.origin}/api/actions/dca?budget=${cfg.budget}&profile=${cfg.profile}&reserve=${Math.round(st.reserve)}&maxdev=${(cfg.maxDeviation * 100).toFixed(1)}&w=${cfg.holdings.map((h) => `${h.id}:${Math.round(h.target * 100)}`).join(",")}`;
  const due = st.lastRun + cfg.everyDays * 86400_000;
  const isDue = Date.now() >= due;
  const totalTarget = cfg.holdings.reduce((a, h) => a + h.target, 0);

  function runCycle(auto = false) {
    if (!preview) return;
    const c: Cycle = { t: Date.now(), plan: preview, filled: {}, done: {} };
    preview.orders.forEach((o) => { if (o.usd <= 0) c.done[o.id] = true; });
    setSt((s) => ({ ...s, cycle: c, lastRun: c.t }));
    setQuotes({});
    log(`${auto ? "[autopilot] " : ""}Cycle started. ${preview.journal.join(" ")}`);
    preview.orders.forEach((o) => log(`  ${o.symbol}: ${o.usd > 0 ? usd(o.usd) : "skip"} · ${o.reasons.join(" ")}`));
  }

  function closeIfDone(c: Cycle, s: State): State {
    if (!c.plan.orders.every((o) => c.done[o.id])) return { ...s, cycle: c };
    const spent = Object.values(c.filled).reduce((a, b) => a + b, 0);
    const reserve = c.plan.budget + s.reserve - spent;
    return { ...s, cycle: { ...c, closed: true }, reserve, journal: [`${new Date().toLocaleString()}  Cycle closed: spent ${usd(spent)}, reserve now ${usd(reserve)}.`, ...s.journal] };
  }

  async function getQuote(o: Plan["orders"][number]) {
    const h = cfg.holdings.find((x) => x.id === o.id)!;
    const v = views.find((x) => x.id === o.id)!;
    try {
      const q = await quote(h.mint, h.decimals, o.usd, v.price);
      setQuotes((x) => ({ ...x, [o.id]: q }));
      return q;
    } catch (e: any) {
      setQuotes((x) => ({ ...x, [o.id]: { error: e.message } }));
      return null;
    }
  }

  async function fill(o: Plan["orders"][number], mode: "paper" | "live") {
    setBusy(o.id);
    try {
      const q = (quotes[o.id] && !("error" in quotes[o.id]) ? quotes[o.id] : await getQuote(o)) as Quote | null;
      if (!q) throw new Error("No route");
      if (q.deviation > cfg.maxDeviation) {
        log(`  ${o.symbol}: BLOCKED. Route price ${usd(q.execPrice)} is ${pct(q.deviation, 2)} above CoinGecko ${usd(q.refPrice)} (limit ${pct(cfg.maxDeviation, 1)}).`);
        return;
      }
      let sig: string | undefined;
      let real = { inUsd: q.inUsd, outUnits: q.outUnits, execPrice: q.execPrice, deviation: q.deviation };
      if (mode === "live") {
        if (!wallet.provider || !wallet.owner) throw new Error("Connect a wallet first");
        const h = cfg.holdings.find((x) => x.id === o.id)!;
        log(`  ${o.symbol}: signed, waiting for on-chain confirmation…`);
        const ex = await executeSwap(wallet.provider, wallet.owner, q, h.mint, h.decimals);
        sig = ex.signature;
        real = ex;
      }
      const f: Fill = { t: Date.now(), id: o.id, symbol: o.symbol, usd: real.inUsd, units: real.outUnits, price: real.execPrice, ref: q.refPrice, mode, sig };
      setSt((s) => {
        const c = s.cycle!;
        const nc = { ...c, filled: { ...c.filled, [o.id]: real.inUsd }, done: { ...c.done, [o.id]: true } };
        return closeIfDone(nc, { ...s, fills: [f, ...s.fills], journal: [`${new Date().toLocaleString()}    ${mode === "live" ? "Confirmed on-chain" : "Paper fill"} ${o.symbol}: ${usd(real.inUsd)} -> ${num(real.outUnits, 6)} @ ${usd(real.execPrice)} (CoinGecko ${usd(q.refPrice)}, ${pct(real.deviation, 2)})${sig ? " tx " + sig : ""}`, ...s.journal] });
      });
    } catch (e: any) {
      log(`  ${o.symbol}: failed: ${e.message}${mode === "live" ? " · If you signed, check your wallet history before retrying, to avoid buying twice." : ""}`);
    } finally {
      setBusy(null);
    }
  }

  function skip(o: Plan["orders"][number]) {
    setSt((s) => closeIfDone({ ...s.cycle!, done: { ...s.cycle!.done, [o.id]: true } }, { ...s, journal: [`${new Date().toLocaleString()}    ${o.symbol}: skipped by user, amount kept in reserve.`, ...s.journal] }));
  }

  // Autopilot: when a cycle is due and the page is open, run it. Paper mode fills
  // on its own; live mode stops at the signature (the agent never holds keys).
  const autoRef = useRef(false);
  useEffect(() => {
    if (!cfg.autopilot || !ready || autoRef.current) return;
    const tick = () => {
      if (Date.now() < st.lastRun + cfg.everyDays * 86400_000 || (st.cycle && !st.cycle.closed)) return;
      autoRef.current = true;
      runCycle(true);
      if (cfg.mode === "live" && "Notification" in window && Notification.permission === "granted") new Notification("RiskPilot: DCA cycle ready to sign");
      setTimeout(() => (autoRef.current = false), 2000);
    };
    tick();
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.autopilot, ready, st.lastRun, st.cycle?.closed]);

  useEffect(() => {
    if (!cfg.autopilot || cfg.mode !== "paper" || !st.cycle || st.cycle.closed || busy) return;
    const next = st.cycle.plan.orders.find((o) => !st.cycle!.done[o.id] && o.usd > 0);
    if (next) fill(next, "paper");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.autopilot, cfg.mode, st.cycle, busy]);

  const positions = useMemo(() => {
    const m = new Map<string, { symbol: string; units: number; cost: number }>();
    for (const f of st.fills.filter((f) => f.mode === cfg.mode)) {
      const p = m.get(f.id) || { symbol: f.symbol, units: 0, cost: 0 };
      p.units += f.units;
      p.cost += f.usd;
      m.set(f.id, p);
    }
    return [...m.entries()].map(([id, p]) => {
      const price = views.find((v) => v.id === id)?.price ?? market.assets.find((a: any) => a.id === id)?.price ?? NaN;
      return { id, ...p, avg: p.cost / p.units, value: p.units * price, price };
    });
  }, [st.fills, cfg.mode, views, market]);
  const invested = positions.reduce((a, p) => a + p.cost, 0);
  const value = positions.reduce((a, p) => a + (Number.isFinite(p.value) ? p.value : 0), 0);

  const setH = (i: number, patch: Partial<AgentAsset>) => setCfg((c) => ({ ...c, holdings: c.holdings.map((h, k) => (k === i ? { ...h, ...patch } : h)) }));
  const addStock = (id: string) => {
    const r = stockRows.find((x) => x.id === id);
    if (!r?.mint || cfg.holdings.find((h) => h.id === id)) return;
    setCfg((c) => ({ ...c, holdings: [...c.holdings, { id, symbol: r.symbol, target: 0.1, mint: r.mint, decimals: r.decimals ?? 8 }] }));
  };
  const cycle = st.cycle && !st.cycle.closed ? st.cycle : null;

  return (
    <>
      <div className="section-title"><h2>DCA agent</h2><p>Observe the market, size each buy from its risk score, execute on Solana through Jupiter. You keep the keys.</p></div>
      <div className="grid g2">
        <div className="card">
          <h3>Strategy</h3>
          <div className="row" style={{ gap: 14, alignItems: "flex-end" }}>
            <label className="f">Base budget / cycle (USDC)<input type="number" min={1} value={cfg.budget} onChange={(e) => setCfg({ ...cfg, budget: Math.max(1, +e.target.value) })} style={{ width: 130 }} /></label>
            <label className="f">Every<select value={cfg.everyDays} onChange={(e) => setCfg({ ...cfg, everyDays: +e.target.value })}>{[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d === 1 ? "day" : `${d} days`}</option>)}</select></label>
            <label className="f" title="USDC set aside for the agent to deploy when risk is low. Without it the agent can only scale buys down, never up.">Reserve (dry powder)<input type="number" min={0} step={50} value={Math.round(st.reserve * 100) / 100} onChange={(e) => setSt((x) => ({ ...x, reserve: Math.max(0, +e.target.value) }))} style={{ width: 110 }} /></label>
            <label className="f">Risk profile<select value={cfg.profile} onChange={(e) => setCfg({ ...cfg, profile: e.target.value as Profile })}>{(Object.keys(PROFILES) as Profile[]).map((p) => <option key={p} value={p}>{PROFILES[p].label}</option>)}</select></label>
          </div>
          <table style={{ marginTop: 12 }}>
            <thead><tr><th>Asset</th><th className="r">Target</th><th className="r">Risk</th><th className="r">Multiplier</th><th /></tr></thead>
            <tbody>
              {cfg.holdings.map((h, i) => {
                const v = views[i];
                const o = preview?.orders.find((x) => x.id === h.id);
                return (
                  <tr key={h.id}>
                    <td><b>{h.symbol}</b></td>
                    <td className="r"><input type="number" step={5} min={0} max={100} value={Math.round(h.target * 100)} onChange={(e) => setH(i, { target: Math.max(0, +e.target.value) / 100 })} style={{ width: 64 }} />%</td>
                    <td className="r">{Number.isFinite(v?.score) ? <span className={`pill ${band(v.score).tone}`}>{v.score.toFixed(0)}</span> : <span className="muted small">loading…</span>}</td>
                    <td className="r num">{o ? o.multiplier.toFixed(2) + "x" : "–"}</td>
                    <td className="r">{i > 2 && <button className="ghost" onClick={() => setCfg((c) => ({ ...c, holdings: c.holdings.filter((_, k) => k !== i) }))}>✕</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {st.reserve < cfg.budget && preview && preview.orders.some((o) => o.multiplier > 1) && (
            <div className="note" style={{ marginTop: 8 }}>
              The score says buy more than usual, but there is no reserve to draw from, so buys are capped at the base budget.{" "}
              <button className="ghost small" onClick={() => setSt((x) => ({ ...x, reserve: cfg.budget * 8 }))}>Set reserve to 8 cycles ({usd(cfg.budget * 8, 0)})</button>
            </div>
          )}
          {Math.abs(totalTarget - 1) > 0.001 && <div className="note" style={{ marginTop: 8 }}>Targets add up to {(totalTarget * 100).toFixed(0)}%. Base spend per cycle is {usd(cfg.budget * totalTarget)} before risk scaling.</div>}
          <div className="row" style={{ marginTop: 10 }}>
            <select defaultValue="" onChange={(e) => { addStock(e.target.value); e.target.value = ""; }}>
              <option value="" disabled>+ Add a tokenized stock / ETF (xStocks)</option>
              {stockRows.filter((r) => r.mint && !cfg.holdings.find((h) => h.id === r.id)).map((r) => <option key={r.id} value={r.id}>{r.symbol} · {r.name} · liq {compact(r.liquidityUsd)}</option>)}
            </select>
          </div>
          <div className="row" style={{ marginTop: 14, gap: 14 }}>
            <div className="seg">
              <button className={cfg.mode === "paper" ? "on" : ""} onClick={() => setCfg({ ...cfg, mode: "paper" })}>Paper (real Jupiter quotes)</button>
              <button className={cfg.mode === "live" ? "on" : ""} onClick={() => setCfg({ ...cfg, mode: "live" })}>Live (wallet signs)</button>
            </div>
            <label className="row small muted" title="Uses your connected wallet's holdings to tilt buys toward under-weight assets"><input type="checkbox" checked={cfg.rebalance} onChange={(e) => setCfg({ ...cfg, rebalance: e.target.checked })} /> Rebalance via wallet{cfg.rebalance && !wallet.owner && " (connect a wallet)"}</label>
            <label className="row small muted"><input type="checkbox" checked={cfg.autopilot} onChange={(e) => { setCfg({ ...cfg, autopilot: e.target.checked }); if (e.target.checked && "Notification" in window) Notification.requestPermission(); }} /> Autopilot</label>
            <label className="row small muted">Max route deviation vs CoinGecko <input type="number" step={0.1} min={0.1} value={(cfg.maxDeviation * 100).toFixed(1)} onChange={(e) => setCfg({ ...cfg, maxDeviation: +e.target.value / 100 })} style={{ width: 64 }} />%</label>
          </div>
          {snapshot && <div className="note" style={{ marginTop: 12 }}>Demo snapshot: paper mode compares live Jupiter routes with recorded CoinGecko prices, so deviations reflect the time gap. Live signing is disabled until a CoinGecko key is set; the Blink fetches a fresh CoinGecko price before building any transaction.</div>}
          <div className="note" style={{ marginTop: 12 }}>
            Guardrails: buys pause above score {PROFILES[cfg.profile].pauseAbove}; a 24h drop over {DEFAULT_GUARDS.crashPct * 100}% splits the buy in two cycles; xStock orders are capped at {DEFAULT_GUARDS.maxLiqShare * 100}% of on-chain pool liquidity and skipped under {compact(DEFAULT_GUARDS.minLiquidityUsd)}; every route is checked against the CoinGecko price before signing; max {usd(DEFAULT_GUARDS.maxOrderUsd)} per order. Unspent budget goes to a reserve the agent deploys when risk is low.
          </div>
        </div>

        <div className="card">
          <div className="row between">
            <h3 style={{ margin: 0 }}>Agent cycle</h3>
            <span className="small muted">Reserve <b className="num">{usd(st.reserve)}</b> · {st.lastRun ? (isDue ? <span className="up">cycle due</span> : <>next in {Math.ceil((due - Date.now()) / 3600_000)}h</>) : "never run"}</span>
          </div>
          {!cycle && preview && (
            <>
              <p className="muted small">Preview of what the agent would do right now. Available cash: {usd(cfg.budget + st.reserve)}.</p>
              {preview.orders.map((o) => <OrderBox key={o.id} o={o} />)}
              <div className="journal" style={{ marginTop: 8 }}>{preview.journal.map((l, k) => <div key={k}>{l}</div>)}</div>
              <div className="row" style={{ marginTop: 12 }}>
                <button className="primary" onClick={() => runCycle()} disabled={!ready}>Run cycle now · {usd(preview.spend)}</button>
                <a className="small" href={`https://dial.to/?action=solana-action:${encodeURIComponent(blinkUrl)}`} target="_blank" rel="noreferrer" title="Solana Action: sign this cycle from any Blink client, phone included. Needs the deployed URL.">Open as Blink ↗</a>
                <button className="ghost small" onClick={() => navigator.clipboard.writeText(blinkUrl)}>Copy Action URL</button>
                {st.lastRun > 0 && !isDue && <span className="small muted">Running early is fine; the next due date moves.</span>}
              </div>
            </>
          )}
          {!preview && <p className="muted">Scoring assets…</p>}
          {cycle && (
            <>
              <p className="muted small">Cycle started {new Date(cycle.t).toLocaleString()}. {cfg.mode === "live" ? "Each order: get a Jupiter route, compare with CoinGecko, sign in your wallet." : "Paper mode fills at the real Jupiter route price."}</p>
              {cycle.plan.orders.map((o) => {
                const q = quotes[o.id];
                const done = cycle.done[o.id];
                return (
                  <OrderBox key={o.id} o={o} done={done} filled={cycle.filled[o.id]}>
                    {q && !("error" in q) && (
                      <div className="small" style={{ marginTop: 6 }}>
                        Route <b>{q.route || "direct"}</b>: {num(q.outUnits, 6)} {o.symbol} @ {usd(q.execPrice)} vs CoinGecko {usd(q.refPrice)} ·{" "}
                        <span className={q.deviation > cfg.maxDeviation ? "down" : "up"}>{pct(q.deviation, 2)}</span> · impact {pct(q.impact, 3)}
                      </div>
                    )}
                    {q && "error" in q && <div className="small err">{q.error}</div>}
                    {!done && o.usd > 0 && (
                      <div className="row" style={{ marginTop: 8 }}>
                        <button onClick={() => getQuote(o)} disabled={!!busy}>Quote</button>
                        <button className="primary" disabled={!!busy || (cfg.mode === "live" && (!wallet.owner || snapshot))} title={cfg.mode === "live" && snapshot ? "Live trading needs live CoinGecko prices: set an API key" : undefined} onClick={() => fill(o, cfg.mode)}>
                          {busy === o.id ? "…" : cfg.mode === "live" ? (wallet.owner ? "Sign & execute" : "Connect wallet") : "Paper fill"}
                        </button>
                        <button className="ghost" onClick={() => skip(o)}>Skip</button>
                      </div>
                    )}
                  </OrderBox>
                );
              })}
              <button className="ghost small" style={{ marginTop: 8 }} onClick={() => setSt((s) => ({ ...s, cycle: null }))}>Abandon cycle</button>
            </>
          )}
        </div>
      </div>

      <div className="grid g2" style={{ marginTop: 14 }}>
        <div className="card">
          <h3>{cfg.mode === "paper" ? "Paper" : "Live"} portfolio built by the agent</h3>
          {positions.length === 0 ? <p className="muted">No fills yet. Run a cycle.</p> : (
            <>
              <div className="row" style={{ gap: 24, marginBottom: 8 }}>
                <div className="stat"><div className="k">Invested</div><div className="v">{usd(invested)}</div></div>
                <div className="stat"><div className="k">Value</div><div className="v">{usd(value)}</div></div>
                <div className="stat"><div className="k">P&L</div><div className={`v ${value >= invested ? "up" : "down"}`}>{usd(value - invested)} <span className="small">{pct(value / invested - 1)}</span></div></div>
              </div>
              <table>
                <thead><tr><th>Asset</th><th className="r">Units</th><th className="r">Avg cost</th><th className="r">Price</th><th className="r">P&L</th></tr></thead>
                <tbody>{positions.map((p) => <tr key={p.id}><td>{p.symbol}</td><td className="r num">{num(p.units, 6)}</td><td className="r num">{usd(p.avg)}</td><td className="r num">{usd(p.price)}</td><td className="r"><Chg v={(p.value / p.cost - 1) * 100} /></td></tr>)}</tbody>
              </table>
            </>
          )}
          {st.fills.length > 0 && (
            <details style={{ marginTop: 10 }}>
              <summary className="small muted">Fills ({st.fills.length})</summary>
              <table><tbody>{st.fills.slice(0, 50).map((f, k) => (
                <tr key={k}><td className="small">{new Date(f.t).toLocaleString()}</td><td>{f.symbol}</td><td className="r num">{usd(f.usd)}</td><td className="r num">@ {usd(f.price)}</td><td className="small">{f.mode}{f.sig && <> · <a href={`https://solscan.io/tx/${f.sig}`} target="_blank" rel="noreferrer">tx</a></>}</td></tr>
              ))}</tbody></table>
            </details>
          )}
          <div className="row" style={{ marginTop: 10 }}>
            <button className="ghost small" onClick={() => confirm("Reset agent state (reserve, fills, journal)?") && setSt(EMPTY)}>Reset agent</button>
          </div>
        </div>
        <div className="card">
          <h3>Decision journal</h3>
          <div className="journal">{st.journal.length ? st.journal.map((l, k) => <div key={k}>{l}</div>) : <span className="muted">Every observation, decision and execution is logged here.</span>}</div>
          <div style={{ marginTop: 8 }}><Attribution what="Prices and risk inputs" /> <span className="small muted">· routes by Jupiter</span></div>
        </div>
      </div>
    </>
  );
}

function OrderBox({ o, done, filled, children }: { o: Plan["orders"][number]; done?: boolean; filled?: number; children?: React.ReactNode }) {
  return (
    <div className="order" style={{ marginTop: 8, opacity: done && !filled ? 0.6 : 1 }}>
      <div className="row between">
        <b>{o.symbol}</b>
        <span className="num">
          {o.usd > 0 ? usd(o.usd, 2) : "no buy"} {o.status === "reduced" && <span className="pill warn">reduced</span>}
          {done && (filled ? <span className="pill good">filled {usd(filled, 2)}</span> : <span className="pill">skipped</span>)}
        </span>
      </div>
      <ul>{o.reasons.map((r, k) => <li key={k}>{r}</li>)}</ul>
      {children}
    </div>
  );
}
