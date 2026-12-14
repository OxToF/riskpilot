"use client";
// Everything about one asset, opened from anywhere in the app: the search, the
// home feed, the DCA picker or the plan. It answers three questions in order:
// is it a good time to buy, how much can it swing, and what is it.
import { useEffect, useMemo, useState } from "react";
import { band, signals } from "@/lib/indicators.ts";
import { multiplier, type Profile } from "@/lib/agent.ts";
import { planRisk } from "@/lib/planrisk.ts";
import { Attribution, Chart, Chg, Gauge, Skel, compact, num, pct, usd, safeHref } from "./ui";
import { useAssets, type AssetDetail } from "./useAssets";

type Detail = AssetDetail;

const VERDICT: Record<string, string> = {
  Accumulate: "Cheap compared with its own history. Historically one of the better moments to buy.",
  Favorable: "Below its usual level: a reasonable moment to add.",
  Neutral: "Neither cheap nor stretched right now.",
  Caution: "Stretched: the price ran up fast. Buying smaller is wiser.",
  Overheated: "Overheated: buying at levels like this has often been followed by drops.",
};
const STYLE_NAMES: [Profile, string][] = [["conservative", "Careful"], ["balanced", "Balanced"], ["aggressive", "Bold"]];
const RANGES = [["1M", 30], ["3M", 90], ["1Y", 365], ["All", 0]] as const;
const price = (p: number | null | undefined) => (p != null && p > 0 && p < 0.01 ? "$" + p.toPrecision(3) : usd(p, p != null && p < 1 ? 4 : 2));

export function AssetSheet({ id, inPlan, onClose, onAdd, onOpenDca }: { id: string; inPlan: boolean; onClose: () => void; onAdd: (id: string) => void; onOpenDca: () => void }) {
  const a = useAssets([id]);
  const d = a.data[id] || null;
  const err = a.errors[id];
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = ""; };
  }, [onClose]);

  return (
    <div className="modal-bg sheet-bg" onClick={onClose}>
      <div className="sheet card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Asset details">
        <div className="sheet-top row between">
          <button className="link" onClick={onClose}>← Back</button>
          <span className="small muted">{d ? (d.kind === "stock" ? "Stock on Solana (xStock)" : "Crypto") : ""}</span>
          <button className="link" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {!d ? (
          err ? <div className="note"><span className="err">Could not load this asset: {err}</span> <button className="ghost" onClick={() => a.retry(id)}>Retry</button></div>
            : <div className="col"><Skel h={34} w="60%" /><Skel h={90} /><Skel h={200} /><p className="muted small">Loading CoinGecko history and scoring…</p></div>
        ) : <Body d={d} />}
        {d && (
          <div className="sheet-cta">
            {inPlan ? (
              <><span className="up">✓ In your DCA plan</span><button className="primary" onClick={onOpenDca}>Open my DCA →</button></>
            ) : d.buyable ? (
              <><span className="small muted">Buy a little on a schedule, more when it is cheap.</span><button className="primary big" onClick={() => onAdd(d.id)}>＋ Add {d.symbol} to my DCA</button></>
            ) : (
              <span className="small muted">Not available in the DCA. {d.whyNot}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Body({ d }: { d: Detail }) {
  const [range, setRange] = useState<number>(365);
  const p = useMemo(() => [...d.series.p, d.price], [d]);
  const t = useMemo(() => [...d.series.t, Date.now()], [d]);
  const s = useMemo(() => (p.length > 30 ? signals(p, d.series.v.length ? [...d.series.v, d.volume24h ?? 0] : undefined) : null), [p, d]);
  const yr = useMemo(() => planRisk([{ id: d.id, symbol: d.symbol, weight: 1, prices: p, score: d.risk?.score ?? null }]), [d, p]);
  const n = range ? Math.min(range + 1, p.length) : p.length;
  const off = p.length - n;
  const b = d.risk ? band(d.risk.score) : null;
  const ranges = RANGES.filter(([, days]) => !days || days < p.length + 30);

  return (
    <div className="sheet-body">
      <div className="row" style={{ gap: 12, alignItems: "center" }}>
        {safeHref(d.image) && <img className="sheet-logo" src={d.image!} alt="" referrerPolicy="no-referrer" />}
        <div>
          <h2 style={{ margin: 0 }}>{d.name} <span className="muted" style={{ fontWeight: 500 }}>{d.symbol}</span></h2>
          {d.rank && <span className="small muted">#{d.rank} by market cap</span>}
        </div>
      </div>
      <div className="row" style={{ gap: 14, alignItems: "baseline", flexWrap: "wrap", margin: "10px 0 4px" }}>
        <span className="price-big">{price(d.price)}</span>
        <span className="small">24h <Chg v={d.change24h} /> · 7d <Chg v={d.change7d} /> · 30d <Chg v={d.change30d} />{d.change1y != null && <> · 1y <Chg v={d.change1y} /></>}</span>
      </div>

      {d.risk && b ? (
        <div className={`verdict ${b.tone}`}>
          <div className="row between">
            <div>
              <div className="k">Is it a good time to buy?</div>
              <div className="row" style={{ gap: 8, alignItems: "baseline" }}><span className="v">{d.risk.score.toFixed(0)}</span><span className="muted">/100</span><span className={`pill ${b.tone}`}>{b.label}</span></div>
            </div>
            <div className="small muted dca-effect">
              In a smart DCA this cycle:
              {STYLE_NAMES.map(([pr, name]) => <div key={pr}>{name} <b>{multiplier(d.risk!.score, pr).toFixed(2)}×</b> the usual amount</div>)}
            </div>
          </div>
          <Gauge score={d.risk.score} />
          <p style={{ margin: "8px 0 0" }}>{VERDICT[b.label]}</p>
          {yr && yr.vol >= 0.8 && <p className="warn-t small" style={{ margin: 0 }}>A low score is not a safety net: {d.symbol} swings wildly ({(yr.vol * 100).toFixed(0)}% a year) and can keep falling. Keep it a small part of your plan.</p>}
        </div>
      ) : <div className="note">Not enough price history yet to score this asset (needs 30 days).</div>}

      <div className="row between" style={{ marginTop: 16 }}>
        <h3 style={{ margin: 0 }}>Price</h3>
        <div className="seg">{ranges.map(([l, days]) => <button key={l} className={range === days ? "on" : ""} onClick={() => setRange(days)}>{l}</button>)}</div>
      </div>
      <Chart x={t.slice(off)} height={200} fmt={(v) => price(v)} xFmt={(x) => new Date(x).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(n > 200 ? { year: "2-digit" } : {}) })} lines={[
        { name: "Price", color: "#5b8cff", data: p.slice(off), area: true },
        ...(s ? [{ name: "50-day avg", color: "#f5b942", data: s.ema50.slice(off) }, { name: "200-day avg", color: "#c084fc", data: s.ema200.slice(off), dash: true }] : []),
      ]} />

      <h3 style={{ marginTop: 18 }}>How much can it swing?</h3>
      {yr ? (
        <>
          <div className="grid g3 mini-stats">
            <div className="stat"><div className="k">Swing level</div><div className="v"><span className={`pill ${yr.level.tone}`}>{yr.level.label}</span></div><div className="s">{yr.level.text}</div></div>
            <div className="stat"><div className="k">A bad day (1 in 20)</div><div className="v down">{pct(-(yr.var95 ?? 0))}</div><div className="s">${num((yr.var95 ?? 0) * 100, 2)} lost on every $100 held.</div></div>
            <div className="stat"><div className="k">Worst fall, last {yr.days >= 360 ? "year" : `${yr.days} days`}</div><div className="v down">{pct(-yr.maxDD)}</div><div className="s">From a high to the next low.</div></div>
          </div>
          <div className="hint">Volatility {pct(yr.vol, 0).replace("+", "")} a year. Past swings, not a forecast.</div>
        </>
      ) : <p className="muted small">Not enough history.</p>}

      {s && (
        <>
          <h3 style={{ marginTop: 18 }}>Signals</h3>
          <div className="signals">
            <Sig l="Trend" v={s.cross ? pct(s.cross.gap) : "–"} chip={s.cross ? (s.cross.state === "golden" ? "Uptrend" : "Downtrend") : "Too new"} tone={s.cross ? (s.cross.state === "golden" ? "good" : "bad") : "neutral"} hint="50-day average versus 200-day average." />
            <Sig l="Momentum (RSI 14 days)" v={s.rsi.value.toFixed(0)} chip={s.rsi.label} tone={s.rsi.tone} hint="Under 30 = sold too hard, over 70 = bought too hard." />
            <Sig l="Drop from 1-year high" v={pct(-s.drawdown, 0)} chip={s.drawdown > 0.3 ? "Discounted" : s.drawdown < 0.08 ? "Near the high" : "In between"} tone={s.drawdown > 0.3 ? "good" : s.drawdown < 0.08 ? "warn" : "neutral"} />
            {s.volume && <Sig l="Volume vs 30-day average" v={pct(s.volume.vs30, 0)} chip={Math.abs(s.volume.vs30) > 0.3 ? "Unusual" : "Normal"} tone={Math.abs(s.volume.vs30) > 0.3 ? "warn" : "neutral"} />}
            {d.funding && <Sig l="Leverage (perp funding)" v={`${pct(d.funding.annual, 1)}/yr`} chip={d.funding.annual > 0.15 ? "Crowded longs" : d.funding.annual < -0.03 ? "Shorts pay" : "Balanced"} tone={d.funding.annual > 0.15 ? "bad" : d.funding.annual < -0.03 ? "good" : "neutral"} />}
          </div>
        </>
      )}

      {d.risk && (
        <details className="score-parts">
          <summary className="small">How the score is built</summary>
          <table><tbody>
            {d.risk.components.map((c) => (
              <tr key={c.key} title={c.note}>
                <td className="small">{c.label}<div className="muted" style={{ fontSize: 11.5 }}>{c.note}</div></td>
                <td className="r num">{c.value}</td>
                <td style={{ width: 80 }}><div className="bar-mini"><div style={{ width: `${c.risk * 100}%`, background: c.risk > 0.66 ? "var(--bad)" : c.risk > 0.4 ? "var(--warn)" : "var(--good)" }} /></div></td>
              </tr>
            ))}
          </tbody></table>
        </details>
      )}

      <h3 style={{ marginTop: 18 }}>About</h3>
      {d.description && <p style={{ marginTop: 0 }}>{d.description}</p>}
      {d.kind === "stock" && <p className="muted small" style={{ marginTop: 0 }}>An xStock is a token on Solana that tracks the share price. You can buy it with USDC, any day, any hour.</p>}
      <table className="facts"><tbody>
        {d.marketCap ? <tr><td>Market cap</td><td className="r num">{compact(d.marketCap)}</td></tr> : null}
        {d.volume24h ? <tr><td>Traded in 24h</td><td className="r num">{compact(d.volume24h)}</td></tr> : null}
        {d.ath ? <tr><td>All-time high</td><td className="r num">{price(d.ath)} <span className="muted small">({pct(d.athChange, 0, true)} from it{d.athDate ? `, ${new Date(d.athDate).toLocaleDateString("en-US", { month: "short", year: "numeric" })}` : ""})</span></td></tr> : null}
        {d.circulating ? <tr><td>Supply in circulation</td><td className="r num">{compact(d.circulating, "")}{d.maxSupply ? <span className="muted small"> of {compact(d.maxSupply, "")} max</span> : null}</td></tr> : null}
        {d.liquidityUsd != null && <tr><td>Liquidity on Solana</td><td className="r num">{compact(d.liquidityUsd)} <span className="muted small">{d.liquidityUsd >= 1_000_000 ? "deep" : d.liquidityUsd >= 250_000 ? "enough for small buys" : "thin"}</span></td></tr>}
        {d.premium != null && <tr><td>Price vs the real share</td><td className="r num">{pct(d.premium, 2)} <span className="muted small">vs {usd(d.refPrice)}</span></td></tr>}
        {d.via && <tr><td>Bought on Solana as</td><td className="r">{d.via}</td></tr>}
        {d.mint && <tr><td>Solana token</td><td className="r"><a href={`https://solscan.io/token/${d.mint}`} target="_blank" rel="noreferrer">{d.mint.slice(0, 4)}…{d.mint.slice(-4)} ↗</a></td></tr>}
        {safeHref(d.homepage) && <tr><td>Website</td><td className="r"><a href={safeHref(d.homepage)} target="_blank" rel="noreferrer">{new URL(d.homepage!).hostname.replace(/^www\./, "")} ↗</a></td></tr>}
      </tbody></table>
      {d.categories.length > 0 && <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 8 }}>{d.categories.map((c) => <span key={c} className="chip neutral">{c}</span>)}</div>}
      <div style={{ marginTop: 12 }}><Attribution what="Prices, history and facts" /> <span className="small muted">· not financial advice</span></div>
    </div>
  );
}

function Sig({ l, v, chip, tone, hint }: { l: string; v: string; chip: string; tone: string; hint?: string }) {
  return (
    <div className="signal" title={hint}>
      <span className="l">{l}</span>
      <span className="val num">{v}</span>
      <span className={`chip ${tone}`}>{chip}</span>
    </div>
  );
}
