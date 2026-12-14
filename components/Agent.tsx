"use client";
import { feeBps } from "@/lib/txcheck.ts";
import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_GUARDS, PROFILES, decide, type AssetView, type Plan, type Profile } from "@/lib/agent.ts";
import { riskScore, band } from "@/lib/indicators.ts";
import { executeSwap, quote, type Provider, type Quote } from "@/lib/solana-client.ts";
import { Attribution, Chg, compact, num, pct, usd } from "./ui";
import { planRisk } from "@/lib/planrisk.ts";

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
export const STYLES: { p: Profile; name: string; desc: string }[] = [
  { p: "conservative", name: "Careful", desc: "Buys 0.5× to 1.5× the amount. Small swings." },
  { p: "balanced", name: "Balanced", desc: "0.25× to 2×. Pauses when the market is overheated." },
  { p: "aggressive", name: "Bold", desc: "0× to 3×. Waits for dips, then buys hard." },
];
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

export function Agent({ market, stocks, cryptos, wallet, onConfig, pendingAdd, onAdded, onOpenAsset }: { market: any; stocks: any; cryptos?: any; pendingAdd?: string | null; onAdded?: () => void; wallet: { provider: Provider | null; owner: string | null; connect?: () => void }; onConfig?: (c: AgentConfig) => void; onOpenAsset?: (id: string) => void }) {
  const [cfg, setCfg] = useStored<AgentConfig>("rp.agent.cfg", DEFAULT_CONFIG);
  useEffect(() => onConfig?.(cfg), [cfg, onConfig]);
  const [st, setSt] = useStored<State>("rp.agent.state", EMPTY);
  const [extraSeries, setExtraSeries] = useState<Record<string, number[]>>({});
  const [quotes, setQuotes] = useState<Record<string, Quote | { error: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [running, setRunning] = useState<"paper" | "live" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // Outcome of each order of the last one-click buy, shown under the decision.
  const [result, setResult] = useState<Record<string, { ok: boolean; text: string }>>({});
  const note = (id: string, ok: boolean, text: string) => setResult((r) => ({ ...r, [id]: { ok, text } }));

  const stockRows: any[] = stocks?.rows || [];
  const cryptoRows: any[] = cryptos?.rows || [];
  // Everything the agent can buy with USDC on Solana, in the picker's two groups.
  const catalog = useMemo(() => ({
    crypto: [
      ...market.assets.map((a: any) => ({ id: a.id, symbol: a.symbol, name: a.name, image: a.image, price: a.price, change24h: a.change24h, mint: a.mint, decimals: a.decimals, liquidityUsd: null })),
      ...cryptoRows,
    ],
    stock: stockRows.filter((r) => r.mint && r.decimals != null && (r.liquidityUsd ?? 0) >= DEFAULT_GUARDS.minLiquidityUsd),
  }), [market, cryptoRows, stockRows]);
  const [picking, setPicking] = useState(false);
  const [kind, setKind] = useState<"crypto" | "stock">("crypto");
  const [q, setQ] = useState("");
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
    const row = stockRows.find((r) => r.id === h.id) || cryptoRows.find((r) => r.id === h.id);
    const s = extraSeries[h.id];
    const price = row?.price ?? (s ? s[s.length - 1] : NaN);
    const score = s && s.length > 30 ? riskScore([...s, price], s.length).score : NaN;
    return { id: h.id, symbol: h.symbol, price, score, change24h: row?.change24h ?? null, liquidityUsd: row?.liquidityUsd ?? null };
  }), [cfg.holdings, market, stockRows, cryptoRows, extraSeries]);

  // Risk of the whole mix, from the same daily history the scores use.
  const risk = useMemo(() => planRisk(cfg.holdings.map((h) => {
    const core = market.assets.find((a: any) => a.id === h.id);
    const v = views.find((x) => x.id === h.id);
    const hist: number[] | undefined = core ? core.series.p : extraSeries[h.id];
    return { id: h.id, symbol: h.symbol, weight: h.target, prices: hist ? [...hist, v?.price ?? hist[hist.length - 1]] : [], score: v && Number.isFinite(v.score) ? v.score : null };
  })), [cfg.holdings, market, views, extraSeries]);
  const loadingRisk = cfg.holdings.some((h) => !market.assets.find((a: any) => a.id === h.id) && !extraSeries[h.id]);
  const imageOf = (id: string) => [...catalog.crypto, ...catalog.stock].find((r: any) => r.id === id)?.image as string | undefined;
  const nameOf = (id: string) => [...catalog.crypto, ...catalog.stock].find((r: any) => r.id === id)?.name as string | undefined;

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

  // The mint comes from the server's catalog at buy time; the stored config is only a fallback for BTC/ETH/SOL.
  const listedMint = (id: string) => [...catalog.crypto, ...stockRows].find((r: any) => r.id === id);
  function assetOf(id: string) {
    const h = cfg.holdings.find((x) => x.id === id)!;
    const r = listedMint(id);
    if (!r) throw new Error(`${h.symbol} is not listed right now: remove it or reload.`);
    return { ...h, mint: r.mint as string, decimals: r.decimals as number };
  }

  async function getQuote(o: Plan["orders"][number]) {
    const v = views.find((x) => x.id === o.id)!;
    try {
      const h = assetOf(o.id);
      const q = await quote(h.mint, h.decimals, o.usd, v.price);
      setQuotes((x) => ({ ...x, [o.id]: q }));
      return q;
    } catch (e: any) {
      setQuotes((x) => ({ ...x, [o.id]: { error: e.message } }));
      return null;
    }
  }

  async function fill(o: Plan["orders"][number], mode: "paper" | "live", fresh = false) {
    setBusy(o.id);
    try {
      const q = (!fresh && quotes[o.id] && !("error" in quotes[o.id]) ? quotes[o.id] : await getQuote(o)) as Quote | null;
      if (!q) throw new Error("No route");
      if (q.deviation > cfg.maxDeviation) {
        log(`  ${o.symbol}: BLOCKED. Route price ${usd(q.execPrice)} is ${pct(q.deviation, 2)} above CoinGecko ${usd(q.refPrice)} (limit ${pct(cfg.maxDeviation, 1)}).`);
        note(o.id, false, `Blocked: the best route costs ${pct(q.deviation, 2)} more than the CoinGecko price (your limit is ${pct(cfg.maxDeviation, 1)}).`);
        return;
      }
      let sig: string | undefined;
      let real = { inUsd: q.inUsd, outUnits: q.outUnits, execPrice: q.execPrice, deviation: q.deviation };
      if (mode === "live") {
        if (!wallet.provider || !wallet.owner) throw new Error("Connect a wallet first");
        const h = assetOf(o.id);
        log(`  ${o.symbol}: signed, waiting for on-chain confirmation…`);
        const ex = await executeSwap(wallet.provider, wallet.owner, q, h.mint, h.decimals);
        sig = ex.signature;
        real = ex;
      }
      note(o.id, true, `${mode === "live" ? "Bought" : "Practice buy:"} ${num(real.outUnits, 6)} ${o.symbol} at ${usd(real.execPrice)}`);
      const f: Fill = { t: Date.now(), id: o.id, symbol: o.symbol, usd: real.inUsd, units: real.outUnits, price: real.execPrice, ref: q.refPrice, mode, sig };
      setSt((s) => {
        const c = s.cycle!;
        const nc = { ...c, filled: { ...c.filled, [o.id]: real.inUsd }, done: { ...c.done, [o.id]: true } };
        return closeIfDone(nc, { ...s, fills: [f, ...s.fills], journal: [`${new Date().toLocaleString()}    ${mode === "live" ? "Confirmed on-chain" : "Paper fill"} ${o.symbol}: ${usd(real.inUsd)} -> ${num(real.outUnits, 6)} @ ${usd(real.execPrice)} (CoinGecko ${usd(q.refPrice)}, ${pct(real.deviation, 2)})${sig ? " tx " + sig : ""}`, ...s.journal] });
      });
    } catch (e: any) {
      note(o.id, false, `Failed: ${e.message}`);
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
  const addAsset = (r: any) => {
    if (!r?.mint || r.decimals == null || cfg.holdings.find((h) => h.id === r.id)) return;
    // Make room for the newcomer: everyone shares 100% equally, then the user adjusts.
    setCfg((c) => {
      if (c.holdings.some((h) => h.id === r.id) || c.holdings.length >= 8) return c;
      const hs = [...c.holdings, { id: r.id, symbol: r.symbol, target: 0, mint: r.mint, decimals: r.decimals }];
      return { ...c, holdings: evenSplit(hs) };
    });
  };
  // "+ DCA" from the home feed: add the asset once its catalog entry is loaded, then show the plan.
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    if (!pendingAdd) return;
    const r = [...catalog.crypto, ...catalog.stock].find((x: any) => x.id === pendingAdd);
    if (!r) return;
    if (!cfg.holdings.find((h) => h.id === r.id)) {
      if (cfg.holdings.length >= 8) setFlash(`Your plan already has 8 assets: remove one to add ${r.symbol}.`);
      else { addAsset(r); setFlash(`${r.symbol} added to your plan. Adjust the split below.`); }
    } else setFlash(`${r.symbol} is already in your plan.`);
    onAdded?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAdd, catalog]);
  const removeAsset = (i: number) => setCfg((c) => ({ ...c, holdings: c.holdings.filter((_, k) => k !== i) }));
  const held_ = new Set(cfg.holdings.map((h) => h.id));
  const query = q.trim().toLowerCase();
  const choices = catalog[kind].filter((r: any) => !held_.has(r.id) && (!query || r.symbol.toLowerCase().includes(query) || r.name.toLowerCase().includes(query)));
  const cycle = st.cycle && !st.cycle.closed ? st.cycle : null;

  async function executeAll(mode: "paper" | "live") {
    if (!preview || running) return;
    if (mode === "live" && !wallet.owner) return setMsg("Connect your wallet first (top right).");
    if (mode === "live" && snapshot) return setMsg("Real buys need live CoinGecko prices: set an API key.");
    setMsg(null);
    setResult({});
    setRunning(mode);
    setCfg((c) => ({ ...c, mode }));
    runCycle();
    try {
      for (const o of preview.orders) if (o.usd > 0) await fill(o, mode, true);
    } finally {
      setRunning(null);
    }
  }

  const style = STYLES.find((s) => s.p === cfg.profile)!;
  const spend = preview?.spend ?? 0;
  const ratio = spend / cfg.budget;
  const capped = !!preview?.journal.some((j) => j.startsWith("Decide: wanted"));
  const lastCycle = st.cycle;
  const fillsOf = (id: string) => lastCycle?.filled[id];

  return (
    <>
      <div className="page-head">
        <h1>Smart DCA</h1>
        <p>Invest a fixed amount on a schedule, and let the market decide how much: more when prices are discounted, less when they are stretched. Non-custodial: you sign every buy.</p>
      </div>

      <div className="dca">
        <div className="card">
          <h2 className="step"><i>1</i>Your plan</h2>
          <div className="field">
            <label>Amount each time</label>
            <div className="row">
              <span className="input-usd"><input type="number" min={1} value={cfg.budget} onChange={(e) => setCfg({ ...cfg, budget: Math.max(1, +e.target.value) })} /> USDC</span>
              <div className="seg">{[[1, "Every day"], [7, "Every week"], [14, "Every 2 weeks"], [30, "Every month"]].map(([d, l]) => <button key={d} className={cfg.everyDays === d ? "on" : ""} onClick={() => setCfg({ ...cfg, everyDays: d as number })}>{l}</button>)}</div>
            </div>
          </div>
          <div className="field">
            <label>Style</label>
            <div className="choices">
              {STYLES.map((s) => (
                <button key={s.p} className={`choice ${cfg.profile === s.p ? "on" : ""}`} onClick={() => setCfg({ ...cfg, profile: s.p })}>
                  <b>{s.name}</b><span>{s.desc}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label>What to buy</label>
            <div className="plan-list">
              {cfg.holdings.map((h, i) => {
                const v = views.find((x) => x.id === h.id);
                const sc = v && Number.isFinite(v.score) ? v.score : null;
                const b = sc != null ? band(sc) : null;
                const img = imageOf(h.id);
                return (
                  <div key={h.id} className="plan-row">
                    <button className="coin linkish" onClick={() => onOpenAsset?.(h.id)} title={`Open ${h.symbol}: chart, risk, facts`}>
                      {img ? <img src={img} alt="" referrerPolicy="no-referrer" /> : <i />}<b>{h.symbol}</b><span className="muted small name">{nameOf(h.id) || ""} ›</span>
                    </button>
                    {b ? <span className={`chip ${b.tone === "ok" ? "good" : b.tone}`} title="Entry score: 0 = cheap, 100 = overheated">{sc!.toFixed(0)} · {b.label}</span> : <span className="chip neutral">scoring…</span>}
                    <span className="w"><input type="number" step={5} min={0} max={100} value={Math.round(h.target * 100)} onChange={(e) => setH(i, { target: Math.max(0, +e.target.value) / 100 })} aria-label={`${h.symbol} share`} /> %</span>
                    {cfg.holdings.length > 1 ? <button className="link" title={`Remove ${h.symbol}`} onClick={() => removeAsset(i)}>✕</button> : <span />}
                  </div>
                );
              })}
            </div>
            {cfg.holdings.length < 8 && <button className={`ghost small add-asset ${picking ? "on" : ""}`} style={{ marginTop: 8 }} onClick={() => setPicking(!picking)}>{picking ? "Done" : "+ Add an asset"}</button>}
            {flash && <div className="hint up">{flash}</div>}
            {Math.abs(totalTarget - 1) > 0.001 && <div className="hint warn">The split adds up to {(totalTarget * 100).toFixed(0)}%, so the base buy is {usd(cfg.budget * totalTarget)}. <button className="link" onClick={() => setCfg((c) => ({ ...c, holdings: evenSplit(c.holdings) }))}>Split evenly</button></div>}
            {picking && (
              <div className="picker">
                <div className="row">
                  <div className="seg">
                    <button className={kind === "crypto" ? "on" : ""} onClick={() => setKind("crypto")}>Crypto ({catalog.crypto.length})</button>
                    <button className={kind === "stock" ? "on" : ""} onClick={() => setKind("stock")}>Stocks &amp; ETFs ({catalog.stock.length})</button>
                  </div>
                  <input className="search" placeholder="Search a name or ticker" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                <div className="pick-list">
                  {choices.length === 0 && <div className="muted small" style={{ padding: 10 }}>{kind === "stock" && !stocks ? "Loading stocks…" : kind === "crypto" && !cryptos ? "Loading cryptos…" : "Nothing matches."}</div>}
                  {choices.map((r: any) => (
                    <button key={r.id} className="pick" onClick={() => addAsset(r)} disabled={cfg.holdings.length >= 8}>
                      {r.image ? <img src={r.image} alt="" /> : <i />}
                      <b>{r.symbol}</b>
                      <span className="name">{r.name}</span>
                      <span className="num">{usd(r.price, r.price < 1 ? 4 : 2)}</span>
                      <Chg v={r.change24h} />
                      {(() => { const sc = market.assets.find((a: any) => a.id === r.id)?.risk.score ?? (extraSeries[r.id] ? riskScore([...extraSeries[r.id], r.price], extraSeries[r.id].length).score : null); return sc != null ? <span className={`chip ${band(sc).tone === "ok" ? "good" : band(sc).tone}`}>{sc.toFixed(0)}</span> : <span />; })()}
                    </button>
                  ))}
                </div>
                <div className="hint">Bought with USDC on Solana through Jupiter. {kind === "stock" ? "Stocks and ETFs are xStocks: tokens that track the share price, tradable 24/7." : "Bitcoin and Ether are bought as cbBTC and Wormhole ETH. Only tokens with enough on-chain liquidity are listed."} Up to 8 assets. Once added, each one shows its risk score in your plan; tap its name for the full page.</div>
              </div>
            )}
          </div>
          <div className="plan-risk">
            <div className="row between">
              <b>Risk of your plan</b>
              {risk ? <span className={`pill ${risk.level.tone}`}>{risk.level.label} swings</span> : <span className="muted small">{loadingRisk ? "Loading history…" : "–"}</span>}
            </div>
            {risk && (
              <>
                <div className="grid g2">
                  <div className="stat"><div className="k">Entry score</div><div className="v">{risk.score != null ? <>{risk.score.toFixed(0)} <span className={`chip ${band(risk.score).tone === "ok" ? "good" : band(risk.score).tone}`}>{band(risk.score).label}</span></> : "–"}</div></div>
                  <div className="stat"><div className="k">A bad day (1 in 20)</div><div className="v down">{pct(-(risk.var95 ?? 0))}</div></div>
                  <div className="stat"><div className="k">Worst fall, {risk.days >= 360 ? "1 year" : `${risk.days} days`}</div><div className="v down">{pct(-risk.maxDD, 0)}</div></div>
                  <div className="stat"><div className="k">Volatility / year</div><div className="v">{(risk.vol * 100).toFixed(0)}%</div></div>
                </div>
                <ul>
                  <li>{risk.level.text} With {usd(cfg.budget * 10, 0)} in this mix, a bad day would cost about {usd(cfg.budget * 10 * (risk.var95 ?? 0), 0)}.</li>
                  {cfg.holdings.length > 1 && <li>Most of the swings come from <b>{risk.wildest.symbol}</b> ({(risk.wildest.vol * 100).toFixed(0)}% a year){risk.legs.length > 1 ? `; the calmest is ${risk.legs.reduce((a, b) => (b.vol < a.vol ? b : a)).symbol}` : ""}.</li>}
                  {risk.top.w >= 0.7 && cfg.holdings.length > 1 && <li className="warn-t">{risk.top.symbol} is {(risk.top.w * 100).toFixed(0)}% of the plan: the plan moves almost like {risk.top.symbol} alone.</li>}
                  {risk.score != null && risk.score >= 60 && <li className="warn-t">The mix is expensive right now: the agent buys less and keeps the rest in your cushion.</li>}
                  {risk.score != null && risk.score < 45 && <li>The mix is discounted right now: the agent buys more, from your cushion if you set one.</li>}
                </ul>
              </>
            )}
            <div className="hint">Measured on the last year of daily prices from CoinGecko. Past swings, not a forecast. Tap an asset for its full page.</div>
          </div>
          <div className="field">
            <label>Cushion for dips</label>
            <div className="row">
              <span className="input-usd"><input type="number" min={0} step={50} value={Math.round(st.reserve * 100) / 100} onChange={(e) => setSt((x) => ({ ...x, reserve: Math.max(0, +e.target.value) }))} /> USDC</span>
              {st.reserve < cfg.budget * 4 && <button className="ghost small" onClick={() => setSt((x) => ({ ...x, reserve: cfg.budget * 8 }))}>Use 8× = {usd(cfg.budget * 8, 0)}</button>}
            </div>
            <div className="hint">Money set aside that the agent may spend when prices are low. Without it, it can only buy less, never more. What it does not spend goes back here.</div>
          </div>
        </div>

        <div className="card decision">
          <h2 className="step"><i>2</i>{cfg.everyDays === 1 ? "Today" : cfg.everyDays === 7 ? "This week" : "This cycle"}&apos;s buy</h2>
          {!preview ? <p className="muted">Scoring assets…</p> : (
            <>
              <div className="amount">{usd(spend, 0)}</div>
              <p className="lead">
                {spend < 1 ? "Prices are too stretched: the agent skips this cycle and keeps the money."
                  : ratio > 1.02 ? <>That is <b>{ratio.toFixed(2)}×</b> your usual amount: prices are discounted, so the agent buys more, using {usd(spend - cfg.budget, 0)} from your cushion.</>
                  : ratio < 0.98 ? <>That is <b>{ratio.toFixed(2)}×</b> your usual amount: prices are stretched, so {usd(cfg.budget - spend, 0)} goes to your cushion.</>
                  : capped ? <>Prices are discounted and the agent would buy more, but your cushion is empty. Add one to buy the dip.</>
                  : <>Your usual amount: the market is neither cheap nor stretched.</>}
              </p>
              <div className="bars">
                {preview.orders.map((o) => {
                  const max = Math.max(...preview.orders.map((x) => x.usd), 1);
                  const f = fillsOf(o.id);
                  return (
                    <div key={o.id} className="bar-row" title={o.reasons.join(" ")}>
                      <b>{o.symbol}</b>
                      <div className="bar-track"><div style={{ width: `${(o.usd / max) * 100}%`, background: `var(--${band(o.score).tone === "bad" ? "bad" : band(o.score).tone === "warn" ? "warn" : "good"})` }} /></div>
                      <span className="num">{o.usd >= 0.01 ? usd(o.usd) : "skip"}</span>
                      <span className={`chip ${band(o.score).tone === "good" || band(o.score).tone === "ok" ? "good" : band(o.score).tone}`}>{Number.isFinite(o.score) ? `${o.score.toFixed(0)} · ${band(o.score).label}` : "–"}</span>
                      {f != null && <span className="chip good">✓ {usd(f)}</span>}
                      {result[o.id] && <div className={`bar-result ${result[o.id].ok ? "up" : "warn-t"}`}>{result[o.id].ok ? "✓ " : "⚠ "}{result[o.id].text}</div>}
                    </div>
                  );
                })}
              </div>
              <div className="hint">Every route is checked against the CoinGecko price before you sign (max {pct(cfg.maxDeviation, 1)} off).{feeBps() > 0 && <> RiskPilot fee: {(feeBps() / 100).toFixed(2)}% per buy, taken in USDC inside the swap.</>} The agent&apos;s reasoning per asset is in Advanced, below.</div>

              <h2 className="step" style={{ marginTop: 18 }}><i>3</i>Buy</h2>
              {st.lastRun > 0 && !isDue && <div className="hint" style={{ marginTop: -6, marginBottom: 10 }}>Already done this cycle on {new Date(st.lastRun).toLocaleDateString()}. Next buy due {new Date(due).toLocaleDateString()}: you can still buy now, the schedule moves.</div>}
              <div className="row">
                {wallet.owner ? (
                  <button className="primary big" disabled={!ready || !!running || spend < 1 || snapshot} onClick={() => executeAll("live")} title={snapshot ? "Needs live CoinGecko prices" : undefined}>
                    {running === "live" ? "Waiting for your wallet…" : `Buy ${usd(spend, 0)} with my wallet`}
                  </button>
                ) : (
                  <button className="primary big" onClick={() => wallet.connect?.()}>Connect a wallet to buy</button>
                )}
                <button disabled={!ready || !!running || spend < 1} onClick={() => executeAll("paper")}>{running === "paper" ? "Simulating…" : "Practice (no real money)"}</button>
              </div>
              {!wallet.owner && <div className="hint">Connect a Solana wallet (Phantom, Solflare, Backpack) to buy for real. Swaps go through Jupiter with USDC.</div>}
              {snapshot && <div className="hint warn">Demo data: prices are from a recorded snapshot, so live routes often differ by more than the limit and get blocked. With a CoinGecko key everything is live.</div>}
              {msg && <div className="hint warn">{msg}</div>}
              <div className="other-ways small">
                Other ways to sign:{" "}
                <a href={`https://dial.to/?action=solana-action:${encodeURIComponent(blinkUrl)}`} target="_blank" rel="noreferrer">from your phone (Blink) ↗</a>
                {" · "}
                <button className="link" onClick={() => navigator.clipboard.writeText(blinkUrl)}>copy the Blink link</button>
                {" · "}
                <a href="https://t.me/Coingcko_Risk_Pilotbot" target="_blank" rel="noreferrer">{cfg.everyDays === 1 ? "reminder on Telegram (weekly)" : "weekly reminder on Telegram"} ↗</a>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card">
          <div className="row between">
            <h2 style={{ margin: 0 }}>What you own</h2>
            <div className="seg">
              <button className={cfg.mode === "paper" ? "on" : ""} onClick={() => setCfg({ ...cfg, mode: "paper" })}>Practice</button>
              <button className={cfg.mode === "live" ? "on" : ""} onClick={() => setCfg({ ...cfg, mode: "live" })}>Real</button>
            </div>
          </div>
          {positions.length === 0 ? <p className="muted">Nothing yet. Make a {cfg.mode === "paper" ? "practice" : "real"} buy above.</p> : (
            <>
              <div className="row" style={{ gap: 28, margin: "10px 0" }}>
                <div className="stat"><div className="k">Invested</div><div className="v">{usd(invested)}</div></div>
                <div className="stat"><div className="k">Worth now</div><div className="v">{usd(value)}</div></div>
                <div className="stat"><div className="k">Gain / loss</div><div className={`v ${value >= invested ? "up" : "down"}`}>{pct(value / invested - 1)}</div></div>
              </div>
              <table>
                <thead><tr><th>Asset</th><th className="r">Amount</th><th className="r">Avg price paid</th><th className="r">Price now</th><th className="r">Gain</th></tr></thead>
                <tbody>{positions.map((p) => <tr key={p.id}><td>{p.symbol}</td><td className="r num">{num(p.units, 6)}</td><td className="r num">{usd(p.avg)}</td><td className="r num">{usd(p.price)}</td><td className="r"><Chg v={(p.value / p.cost - 1) * 100} /></td></tr>)}</tbody>
              </table>
            </>
          )}
        </div>
        <div className="card">
          <h2 style={{ margin: "0 0 10px" }}>Activity</h2>
          {st.journal.length ? (
            <ul className="activity">{st.journal.slice(0, 8).map((l, k) => <li key={k}>{l}</li>)}</ul>
          ) : <p className="muted">Every decision and every buy is logged here, with the prices used.</p>}
          {st.journal.length > 8 && <div className="small muted">Full journal in Advanced below.</div>}
        </div>
      </div>

      <details className="advanced">
        <summary>Advanced: autopilot, guardrails, step-by-step execution</summary>
        <div className="grid g2" style={{ marginTop: 12 }}>
          <div className="card">
            <h3>Settings</h3>
            <div className="row" style={{ gap: 14 }}>
              <label className="row small muted">Every <select value={cfg.everyDays} onChange={(e) => setCfg({ ...cfg, everyDays: +e.target.value })}>{[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d === 1 ? "day" : `${d} days`}</option>)}</select></label>
            </div>
            <div className="col" style={{ marginTop: 12 }}>
              <label className="row small" title="Uses your connected wallet's holdings to tilt buys toward under-weight assets"><input type="checkbox" checked={cfg.rebalance} onChange={(e) => setCfg({ ...cfg, rebalance: e.target.checked })} /> Rebalance with my wallet: buy more of what I am under-weight in{cfg.rebalance && !wallet.owner && " (connect a wallet)"}</label>
              <label className="row small"><input type="checkbox" checked={cfg.autopilot} onChange={(e) => { setCfg({ ...cfg, autopilot: e.target.checked }); if (e.target.checked && "Notification" in window) Notification.requestPermission(); }} /> Autopilot: run the cycle when due while this page is open (practice fills on its own, real buys wait for your signature)</label>
              <label className="row small">Block a buy if the route price is more than <input type="number" step={0.1} min={0.1} value={(cfg.maxDeviation * 100).toFixed(1)} onChange={(e) => setCfg({ ...cfg, maxDeviation: +e.target.value / 100 })} style={{ width: 64 }} />% above CoinGecko</label>
            </div>
            <div className="note" style={{ marginTop: 12 }}>
              Guardrails: buys pause above score {PROFILES[cfg.profile].pauseAbove} ({style.name}); a 24h drop over {DEFAULT_GUARDS.crashPct * 100}% splits the buy in two cycles; orders other than BTC, ETH and SOL are capped at {DEFAULT_GUARDS.maxLiqShare * 100}% of on-chain pool liquidity and skipped under {compact(DEFAULT_GUARDS.minLiquidityUsd)}; max {usd(DEFAULT_GUARDS.maxOrderUsd)} per order.
            </div>
            {snapshot && <div className="note" style={{ marginTop: 8 }}>Demo snapshot: real buys are disabled until a CoinGecko key is set.</div>}
            <div className="row" style={{ marginTop: 12 }}>
              <span className="small muted">Last cycle: {st.lastRun ? new Date(st.lastRun).toLocaleString() : "never"}{st.lastRun ? (isDue ? " · next one is due" : ` · next in ${Math.ceil((due - Date.now()) / 3600_000)} h`) : ""}</span>
              <button className="ghost small" onClick={() => confirm("Reset the agent (cushion, fills, journal)?") && setSt(EMPTY)}>Reset agent</button>
            </div>
          </div>

          <div className="card">
            <h3>Step-by-step execution</h3>
            {!cycle && preview && (
              <>
                {preview.orders.map((o) => <OrderBox key={o.id} o={o} />)}
                <div className="row" style={{ marginTop: 10 }}>
                  <button onClick={() => runCycle()} disabled={!ready}>Start a cycle · {usd(preview.spend)}</button>
                  <span className="small muted">Then quote, fill or skip each order.</span>
                </div>
              </>
            )}
            {cycle && (
              <>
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
                          <button className="primary" disabled={!!busy || (cfg.mode === "live" && (!wallet.owner || snapshot))} onClick={() => fill(o, cfg.mode)}>
                            {busy === o.id ? "…" : cfg.mode === "live" ? "Sign & execute" : "Practice fill"}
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
            <h3 style={{ marginTop: 16 }}>Full journal</h3>
            <div className="journal">{st.journal.length ? st.journal.map((l, k) => <div key={k}>{l}</div>) : <span className="muted">Empty.</span>}</div>
            {st.fills.length > 0 && (
              <details style={{ marginTop: 10 }}>
                <summary className="small muted">All fills ({st.fills.length})</summary>
                <table><tbody>{st.fills.slice(0, 50).map((f, k) => (
                  <tr key={k}><td className="small">{new Date(f.t).toLocaleString()}</td><td>{f.symbol}</td><td className="r num">{usd(f.usd)}</td><td className="r num">@ {usd(f.price)}</td><td className="small">{f.mode === "paper" ? "practice" : "real"}{f.sig && <> · <a href={`https://solscan.io/tx/${f.sig}`} target="_blank" rel="noreferrer">tx</a></>}</td></tr>
                ))}</tbody></table>
              </details>
            )}
          </div>
        </div>
      </details>
      <div style={{ marginTop: 10 }}><Attribution what="Prices and risk inputs" /> <span className="small muted">· swaps routed by Jupiter</span></div>
    </>
  );
}

/** Equal weights summing to 100% (whole percents, the remainder on the first asset). */
function evenSplit<T extends { target: number }>(hs: T[]): T[] {
  const each = Math.floor(100 / hs.length);
  return hs.map((h, k) => ({ ...h, target: (k === 0 ? 100 - each * (hs.length - 1) : each) / 100 }));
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
