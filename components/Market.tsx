"use client";
import { useMemo, useState } from "react";
import { band, signals, type Tone } from "@/lib/indicators.ts";
import type { MarketAsset, MarketData } from "@/lib/types.ts";
import { Attribution, Chart, Chg, Gauge, compact, pct, usd, useApi } from "./ui";

type Sentiment = {
  fearGreed: null | { value: number; label: string; yesterday: number | null; weekAgo: number | null; monthAgo: number | null; history: { t: number; v: number }[] };
  options: Record<string, null | { oi?: number; volume?: number | null; iv: { value: number; monthAvg: number } | null }>;
};
type News = { sources: string[]; items: { title: string; link: string; source: string; t: number; assets: string[] }[] };

const fgTone = (v: number): Tone => (v < 25 ? "good" : v < 45 ? "neutral" : v < 75 ? "warn" : "bad");

/** The market at a glance: mood, one card per asset with plain-language signals, then the news. */
export function Market({ m, onOpenDca }: { m: MarketData; onOpenDca: () => void }) {
  const sent = useApi<Sentiment>("/api/sentiment", 600_000);
  const avg = m.assets.reduce((a, x) => a + x.risk.score, 0) / m.assets.length;
  const b = band(avg);
  const g = m.global;
  const fg = sent.data?.fearGreed;

  return (
    <>
      <div className="page-head">
        <h1>Market today</h1>
        <p>Is it a good moment to buy crypto? The scores below summarise trend, momentum, sentiment and leverage for Bitcoin, Ether and Solana.</p>
      </div>

      <div className="grid g4 tiles">
        <div className="tile">
          <div className="k">RiskPilot entry score</div>
          <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
            <span className="v">{avg.toFixed(0)}</span><span className="muted">/100</span>
            <span className={`pill ${b.tone}`}>{b.label}</span>
          </div>
          <Gauge score={avg} />
          <div className="s">{avg < 45 ? "Prices are discounted: historically a good time to accumulate." : avg < 60 ? "Nothing stretched, nothing cheap." : "Prices are stretched: buy less, keep cash."}</div>
        </div>
        <div className="tile">
          <div className="k">Fear &amp; Greed</div>
          {fg ? (
            <>
              <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
                <span className="v">{fg.value}</span><span className="muted">/100</span>
                <span className={`pill ${fgTone(fg.value)}`}>{fg.label}</span>
              </div>
              <Gauge score={fg.value} />
              <div className="s">Yesterday {fg.yesterday ?? "–"} · last week {fg.weekAgo ?? "–"} · last month {fg.monthAgo ?? "–"}. Extreme fear has often been a buying zone.</div>
            </>
          ) : <div className="s">{sent.error ? "Unavailable right now." : "Loading…"}</div>}
        </div>
        <div className="tile">
          <div className="k">Crypto market cap</div>
          <div className="v">{compact(g?.marketCap)}</div>
          <div className="s"><Chg v={g?.mcapChange24h} /> in 24h</div>
          <div className="k" style={{ marginTop: 10 }}>24h trading volume</div>
          <div className="v sm">{compact(g?.volume)}</div>
          <div className="s">{g ? `${((g.volume / g.marketCap) * 100).toFixed(1)}% of the market cap changed hands` : ""}</div>
        </div>
        <div className="tile">
          <div className="k">Bitcoin dominance</div>
          <div className="v">{g ? g.btcDominance.toFixed(1) + "%" : "–"}</div>
          <div className="s">Share of the market in BTC. Rising = money hiding in the safest coin.</div>
          <div className="k" style={{ marginTop: 10 }}>Stablecoins</div>
          <div className="v sm">{g ? g.stableShare.toFixed(1) + "%" : "–"}</div>
          <div className="s">Cash waiting on the sidelines.</div>
        </div>
      </div>

      <div className="cta row between">
        <span>The DCA agent turns these scores into this week&apos;s buy: more when cheap, less when stretched.</span>
        <button className="primary" onClick={onOpenDca}>Plan my DCA →</button>
      </div>

      <div className="grid g3" style={{ marginTop: 16 }}>
        {m.assets.map((a) => <AssetCard key={a.id} a={a} opt={sent.data?.options?.[a.symbol] ?? null} />)}
      </div>
      <div className="row between small muted" style={{ marginTop: 10 }}>
        <span>Sentiment: <a href="https://alternative.me/crypto/fear-and-greed-index/" target="_blank" rel="noreferrer">alternative.me</a> · Options and implied volatility: <a href="https://www.deribit.com" target="_blank" rel="noreferrer">Deribit</a></span>
        <Attribution what="Prices, volumes and funding" />
      </div>

      <NewsFeed />
    </>
  );
}

function Signal({ label, value, verdict, tone, hint }: { label: string; value: React.ReactNode; verdict?: string; tone?: Tone; hint?: string }) {
  return (
    <div className="signal" title={hint}>
      <span className="l">{label}</span>
      <span className="val num">{value}</span>
      {verdict ? <span className={`chip ${tone || "neutral"}`}>{verdict}</span> : <span />}
    </div>
  );
}

function AssetCard({ a, opt }: { a: MarketAsset; opt: Sentiment["options"][string] }) {
  const [open, setOpen] = useState(false);
  const N = 180;
  const s = useMemo(() => signals([...a.series.p, a.price], [...a.series.v, a.volume24h]), [a]);
  const off = a.series.p.length + 1 - N;
  const x = [...a.series.t, Date.now()].slice(-N);
  const price = [...a.series.p, a.price].slice(-N);
  const e50 = s.ema50.slice(off);
  const e200 = s.ema200.slice(off);
  const f = a.funding?.annual;
  const fundTone: Tone = f == null ? "neutral" : f > 0.15 ? "bad" : f < -0.03 ? "good" : "neutral";
  const pc = opt?.oi;
  const iv = opt?.iv;
  const b = a.risk.band;

  return (
    <div className="card asset">
      <div className="row between">
        <div className="asset-head">
          {a.image && <img src={a.image} alt="" />}
          <div><b>{a.name}</b> <span className="muted">{a.symbol}</span></div>
        </div>
        <span className={`pill ${b.tone}`} title="RiskPilot entry score: 0 = washed out, 100 = overheated">Score {a.risk.score.toFixed(0)} · {b.label}</span>
      </div>
      <div className="row" style={{ margin: "8px 0 2px", gap: 12, alignItems: "baseline" }}>
        <span className="price">{usd(a.price)}</span>
        <span className="small"><Chg v={a.change24h} /> 24h · <Chg v={a.change7d} /> 7d · <Chg v={a.change30d} /> 30d</span>
      </div>
      <Chart x={x} height={140} fmt={(v) => usd(v, 0)} xFmt={(t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" })} lines={[
        { name: "Price", color: "#5b8cff", data: price, area: true },
        { name: "EMA 50", color: "#f5b942", data: e50 },
        { name: "EMA 200", color: "#c084fc", data: e200, dash: true },
      ]} />

      <div className="signals">
        <Signal
          label="Trend (EMA)"
          value={s.cross ? pct(s.cross.gap) : "–"}
          verdict={s.cross ? (s.cross.state === "golden" ? "Uptrend" : "Downtrend") : undefined}
          tone={s.cross ? (s.cross.state === "golden" ? "good" : "bad") : "neutral"}
          hint={s.cross ? `${s.cross.state === "golden" ? "Golden cross: the 50-day average is above the 200-day" : "Death cross: the 50-day average is below the 200-day"}${s.cross.daysAgo != null ? `, since ${s.cross.daysAgo} days` : ""}.` : ""}
        />
        <Signal label="RSI 14 days" value={s.rsi.value.toFixed(0)} verdict={s.rsi.label} tone={s.rsi.tone} hint="Momentum from 0 to 100. Under 30 = sold too hard, over 70 = bought too hard." />
        <Signal
          label="Volume 24h"
          value={compact(a.volume24h)}
          verdict={s.volume ? `${s.volume.vs30 >= 0 ? "+" : ""}${(s.volume.vs30 * 100).toFixed(0)}% vs 30d` : undefined}
          tone={s.volume && Math.abs(s.volume.vs30) > 0.3 ? "warn" : "neutral"}
          hint="Today's volume compared with its 30-day average. A big move on high volume is more meaningful."
        />
        <Signal label="Drop from 1y high" value={pct(-s.drawdown, 0)} verdict={s.drawdown > 0.3 ? "Discounted" : s.drawdown < 0.08 ? "Near the high" : undefined} tone={s.drawdown > 0.3 ? "good" : s.drawdown < 0.08 ? "warn" : "neutral"} />
        <Signal
          label="Perp funding"
          value={f == null ? "–" : `${pct(f, 1)}/yr`}
          verdict={f == null ? undefined : f > 0.15 ? "Crowded longs" : f < -0.03 ? "Shorts pay" : "Balanced"}
          tone={fundTone}
          hint="What leveraged traders pay to hold perpetual futures (CoinGecko /derivatives). High = too many leveraged longs."
        />
        <Signal
          label="Options put/call"
          value={pc == null ? "–" : pc.toFixed(2)}
          verdict={pc == null ? undefined : pc > 1 ? "Hedging" : pc < 0.7 ? "Calls favoured" : "Balanced"}
          tone={pc == null ? "neutral" : pc > 1 ? "warn" : "neutral"}
          hint="Open interest in puts divided by calls on Deribit. Above 1 = traders are buying protection."
        />
        {iv && (
          <Signal
            label="Implied volatility"
            value={iv.value.toFixed(0)}
            verdict={iv.value > iv.monthAvg * 1.15 ? "Nervous" : iv.value < iv.monthAvg * 0.85 ? "Calm" : "Normal"}
            tone={iv.value > iv.monthAvg * 1.15 ? "warn" : "neutral"}
            hint={`Deribit DVOL: the move options price in for the next 30 days, annualised. 30-day average ${iv.monthAvg.toFixed(0)}.`}
          />
        )}
      </div>

      <button className="link small" onClick={() => setOpen(!open)}>{open ? "Hide details" : "How the score is built, risk and venues"}</button>
      {open && (
        <div style={{ marginTop: 8 }}>
          <table>
            <tbody>
              {a.risk.components.map((c: any) => (
                <tr key={c.key} title={c.note}>
                  <td className="small">{c.label}</td>
                  <td className="r num">{c.value}</td>
                  <td style={{ width: 80 }}><div className="bar-mini"><div style={{ width: `${c.risk * 100}%`, background: c.risk > 0.66 ? "var(--bad)" : c.risk > 0.4 ? "var(--warn)" : "var(--good)" }} /></div></td>
                </tr>
              ))}
              <tr><td className="small">Worst normal day (VaR 95%)</td><td className="r num">{pct(-a.var95)}</td><td /></tr>
              <tr><td className="small">Max drawdown, last year</td><td className="r num">{pct(-a.maxDD1y)}</td><td /></tr>
              <tr><td className="small">Market cap</td><td className="r num">{compact(a.marketCap)}</td><td /></tr>
            </tbody>
          </table>
          <div className="small muted" style={{ margin: "10px 0 4px" }}>Perpetual futures by venue · open interest {compact(a.funding?.oi)}</div>
          <table>
            <thead><tr><th>Venue</th><th className="r">Funding/8h</th><th className="r">Open interest</th></tr></thead>
            <tbody>
              {a.venues.slice(0, 6).map((v: any) => (
                <tr key={v.market + v.symbol}>
                  <td className="small">{v.market.replace(/ ?\((Futures|Derivatives)\)/, "")}</td>
                  <td className={`r num ${v.funding >= 0 ? "up" : "down"}`}>{(v.funding * 100).toFixed(4)}%</td>
                  <td className="r num">{compact(v.oi)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="small muted" style={{ marginTop: 6 }}>On Solana the agent buys {a.via}.</div>
        </div>
      )}
    </div>
  );
}

function ago(t: number) {
  const m = Math.max(1, Math.round((Date.now() - t) / 60_000));
  return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
}

function NewsFeed() {
  const n = useApi<News>("/api/news", 600_000);
  const [f, setF] = useState<string>("All");
  const items = (n.data?.items || []).filter((i) => f === "All" || i.assets.includes(f));
  return (
    <div className="card" style={{ marginTop: 22 }}>
      <div className="row between">
        <h2 style={{ margin: 0 }}>Latest news</h2>
        <div className="seg">{["All", "BTC", "ETH", "SOL"].map((k) => <button key={k} className={f === k ? "on" : ""} onClick={() => setF(k)}>{k}</button>)}</div>
      </div>
      {!n.data && <p className="muted">{n.error ? "News unavailable right now." : "Loading headlines…"}</p>}
      <ul className="news">
        {items.slice(0, 14).map((i) => (
          <li key={i.link}>
            <a href={i.link} target="_blank" rel="noreferrer">{i.title}</a>
            <span className="small muted">{i.source} · {ago(i.t)}{i.assets.map((s) => <span key={s} className="chip neutral" style={{ marginLeft: 6 }}>{s}</span>)}</span>
          </li>
        ))}
        {n.data && !items.length && <li className="muted">No recent headline about {f}.</li>}
      </ul>
      {n.data && <div className="small muted">Headlines from {n.data.sources.join(", ")}, linked to the original articles.</div>}
    </div>
  );
}
