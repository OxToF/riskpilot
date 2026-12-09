"use client";
// The home page: Solana today, for everyone. What moves, what people talk
// about, how the community feels, and one tap to start a DCA. The deep data
// (perps, funding, options, ETF flows) lives in the Markets tab.
import { useEffect, useMemo, useState } from "react";
import { band } from "@/lib/indicators.ts";
import type { MarketData } from "@/lib/types.ts";
import { NewsFeed } from "./Market";
import { Attribution, Chg, compact, usd, useApi, safeHref } from "./ui";

type Row = { id: string; symbol: string; name: string; image: string | null; price: number; change24h: number | null; marketCap?: number; volume24h?: number };
type Trend = Row & { coingeckoId: string | null; liquidityUsd: number; ageDays: number | null };
type SolanaHome = { memes: Row[]; memeMood: number | null; movers: { up: Row[]; down: Row[] }; trending: Trend[] };
type Fg = { fearGreed: null | { value: number; label: string } };

const fgEmoji = (v: number) => (v < 25 ? "😱" : v < 45 ? "😟" : v < 55 ? "😐" : v < 75 ? "😏" : "🤑");
const priceFmt = (p: number) => (p > 0 && p < 0.01 ? "$" + p.toPrecision(3) : usd(p, p < 1 ? 4 : 2));

export function Home({ m, stocks, buyable, onDca }: { m: MarketData; stocks: any; buyable: Set<string>; onDca: (id?: string) => void }) {
  const sol = m.assets.find((a) => a.id === "solana")!;
  const h = useApi<SolanaHome>("/api/solana", 300_000);
  const s = useApi<Fg>("/api/sentiment", 600_000);
  const fg = s.data?.fearGreed;
  const b = band(sol.risk.score);
  const mood = sol.risk.score < 35 ? { e: "🟢", t: "SOL is on sale" } : sol.risk.score < 60 ? { e: "🟡", t: "SOL is fairly priced" } : { e: "🔥", t: "SOL is running hot" };
  const spark = useMemo(() => [...sol.series.p.slice(-30), sol.price], [sol]);
  const stockMovers = useMemo(() => {
    const rows = ((stocks?.rows || []) as any[]).filter((r) => r.change24h != null && r.mint);
    return [...rows].sort((a, b) => Math.abs(b.change24h) - Math.abs(a.change24h)).slice(0, 6);
  }, [stocks]);
  const Dca = ({ id }: { id: string | null }) => (id && buyable.has(id) ? <button className="ghost tiny" onClick={() => onDca(id)} title="Add to my DCA plan">＋ DCA</button> : <span />);

  return (
    <>
      <div className="hero">
        <div>
          <div className="gm">gm ☀️ Solana today</div>
          <div className="row" style={{ alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
            <span className="price-big">{usd(sol.price, 2)}</span>
            <span>24h <Chg v={sol.change24h} /></span>
            <span>7d <Chg v={sol.change7d} /></span>
          </div>
          <Spark p={spark} />
          <p className="mood">{mood.e} <b>{mood.t}</b> <span className="muted">· RiskPilot score {sol.risk.score.toFixed(0)}/100, {b.label.toLowerCase()}</span></p>
          <div className="row">
            <button className="primary big" onClick={() => onDca("solana")}>Start a DCA on SOL →</button>
            {fg && <span className="fg" title="Crypto Fear & Greed index (alternative.me)">{fgEmoji(fg.value)} Fear &amp; Greed <b>{fg.value}</b> · {fg.label}</span>}
          </div>
        </div>
        <Vibe />
      </div>

      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card">
          <h2 className="feed-h">🔥 Trending on Solana</h2>
          <p className="muted small">The most active pools on-chain right now, without the tiny or brand-new ones. Hype moves both ways: young tokens can drop to zero.</p>
          {!h.data ? <p className="muted">{h.error ? "Unavailable right now." : "Loading…"}</p> : (
            <ul className="feed">
              {h.data.trending.map((t) => (
                <li key={t.symbol + t.name}>
                  <Coin r={t} />
                  <span className="num">{priceFmt(t.price)}</span>
                  <Chg v={t.change24h} />
                  <span className="muted small">vol {compact(t.volume24h)}</span>
                  <Dca id={t.coingeckoId} />
                </li>
              ))}
              {!h.data.trending.length && <li className="muted">Nothing big enough trending right now.</li>}
            </ul>
          )}
        </div>

        <div className="card">
          <div className="row between">
            <h2 className="feed-h">🐸 Memecoin board</h2>
            {h.data?.memeMood != null && <span className={`chip ${h.data.memeMood >= 0 ? "good" : "bad"}`}>{h.data.memeMood >= 3 ? "Memes are pumping 🚀" : h.data.memeMood <= -3 ? "Memes are bleeding 🩸" : h.data.memeMood >= 0 ? "Memes up a bit" : "Memes down a bit"}</span>}
          </div>
          <p className="muted small">The largest Solana memecoins by market cap, last 24 hours.</p>
          {!h.data ? <p className="muted">Loading…</p> : (
            <ul className="feed">
              {h.data.memes.slice(0, 8).map((r) => (
                <li key={r.id}>
                  <Coin r={r} />
                  <span className="num">{priceFmt(r.price)}</span>
                  <Chg v={r.change24h} />
                  <span className="muted small">mcap {compact(r.marketCap)}</span>
                  <Dca id={r.id} />
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <h2 className="feed-h">🚀 Ecosystem movers</h2>
          <p className="muted small">Solana tokens above $50M market cap that moved most in 24 hours.</p>
          {!h.data ? <p className="muted">Loading…</p> : (
            <div className="grid g2 movers">
              {(["up", "down"] as const).map((k) => (
                <ul key={k} className="feed">
                  {h.data!.movers[k].map((r) => (
                    <li key={r.id}><Coin r={r} /><Chg v={r.change24h} /><Dca id={r.id} /></li>
                  ))}
                  {!h.data!.movers[k].length && <li className="muted small">{k === "up" ? "No gainer today." : "No loser today."}</li>}
                </ul>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <h2 className="feed-h">📈 Stocks on Solana</h2>
          <p className="muted small">Tokenized stocks and ETFs (xStocks) that track the share price, tradable 24/7 with USDC.</p>
          {!stocks ? <p className="muted">Loading…</p> : (
            <ul className="feed">
              {stockMovers.map((r: any) => (
                <li key={r.id}><Coin r={r} /><span className="num">{usd(r.price, 2)}</span><Chg v={r.change24h} /><span className="muted small" /><Dca id={r.id} /></li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <NewsFeed initial="SOL" title="📰 What people are reading" />

      <div className="cta row between" style={{ marginTop: 16 }}>
        <span>Want the deep stuff? Perps, funding rates, options, ETF flows and on-chain treasuries are in Markets.</span>
        <a className="btn" href="#Markets">Open Markets →</a>
      </div>
      <div style={{ marginTop: 10 }}><Attribution what="Prices, memecoins, trending pools and movers" /> <span className="small muted">· Fear &amp; Greed: alternative.me · not financial advice</span></div>
    </>
  );
}

function Coin({ r }: { r: { symbol: string; name: string; image?: string | null } }) {
  const img = safeHref(r.image);
  return (
    <span className="coin">
      {img ? <img src={img} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <i />}
      <b>{r.symbol}</b>
      <span className="muted small name">{r.name}</span>
    </span>
  );
}

function Spark({ p }: { p: number[] }) {
  if (p.length < 2) return null;
  const min = Math.min(...p), max = Math.max(...p);
  const pts = p.map((v, i) => `${(i / (p.length - 1)) * 300},${48 - ((v - min) / (max - min || 1)) * 44}`).join(" ");
  const up = p[p.length - 1] >= p[0];
  return (
    <svg className="spark" viewBox="0 0 300 50" preserveAspectRatio="none" aria-label="SOL price, last 30 days">
      <polyline points={pts} fill="none" stroke={up ? "var(--good)" : "var(--bad)"} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Daily community poll, one vote per device per day. */
function Vibe() {
  const [c, setC] = useState<{ day: string; bull: number; bear: number } | null>(null);
  const [mine, setMine] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  useEffect(() => {
    setMine(localStorage.getItem(`rp.vibe.${today}`));
    fetch("/api/vibe").then((r) => r.json()).then((j) => (j.error ? setErr(true) : setC(j))).catch(() => setErr(true));
  }, [today]);
  async function vote(v: "bull" | "bear") {
    let device = localStorage.getItem("rp.device");
    if (!device) {
      device = crypto.randomUUID();
      localStorage.setItem("rp.device", device);
    }
    setMine(v);
    localStorage.setItem(`rp.vibe.${today}`, v);
    try {
      const j = await (await fetch("/api/vibe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ vote: v, device }) })).json();
      if (!j.error) setC(j);
    } catch {}
  }
  const total = c ? c.bull + c.bear : 0;
  const bullPct = total ? Math.round((c!.bull / total) * 100) : 50;
  return (
    <div className="vibe">
      <div className="k">Community vibe check</div>
      <div className="q">Bullish or bearish on SOL today?</div>
      {!mine ? (
        <div className="row">
          <button className="vote bull" onClick={() => vote("bull")}>🐂 Bullish</button>
          <button className="vote bear" onClick={() => vote("bear")}>🐻 Bearish</button>
        </div>
      ) : (
        <>
          <div className="vibe-bar"><i style={{ width: `${bullPct}%` }} /></div>
          <div className="row between small"><span>🐂 {bullPct}%</span><span className="muted">{total} vote{total === 1 ? "" : "s"} today</span><span>{100 - bullPct}% 🐻</span></div>
          <div className="small muted">You voted {mine === "bull" ? "bullish 🐂" : "bearish 🐻"}. Come back tomorrow.</div>
        </>
      )}
      {err && <div className="small muted">Votes are unavailable right now.</div>}
    </div>
  );
}
