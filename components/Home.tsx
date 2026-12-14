"use client";
// The home page: Solana today, for everyone. What moves, what people talk
// about, how the community feels, and one tap to start a DCA. The deep data
// (perps, funding, options, ETF flows) lives in the Markets tab.
import { useEffect, useMemo, useState } from "react";
import { band } from "@/lib/indicators.ts";
import type { MarketData } from "@/lib/types.ts";
import { NewsFeed } from "./Market";
import { Attribution, Chg, Gauge, compact, usd, useApi, safeHref } from "./ui";
import { useAssets } from "./useAssets";

const tone = (score: number) => { const t = band(score).tone; return t === "ok" ? "good" : t; };

type Row = { id: string; symbol: string; name: string; image: string | null; price: number; change24h: number | null; marketCap?: number; volume24h?: number };
type Trend = Row & { coingeckoId: string | null; liquidityUsd: number; ageDays: number | null };
type SolanaHome = { memes: Row[]; memeMood: number | null; movers: { up: Row[]; down: Row[] }; trending: Trend[] };
type Fg = { fearGreed: null | { value: number; label: string } };

const fgEmoji = (v: number) => (v < 25 ? "😱" : v < 45 ? "😟" : v < 55 ? "😐" : v < 75 ? "😏" : "🤑");
const priceFmt = (p: number) => (p > 0 && p < 0.01 ? "$" + p.toPrecision(3) : usd(p, p < 1 ? 4 : 2));

export function Home({ m, stocks, buyable, onDca, onOpen, onSearch, planIds, onMarkets }: { m: MarketData; stocks: any; buyable: Set<string>; onDca: (id?: string) => void; onOpen: (id: string) => void; onSearch: () => void; planIds: string[]; onMarkets: () => void }) {
  const h = useApi<SolanaHome>("/api/solana", 300_000);
  const s = useApi<Fg>("/api/sentiment", 600_000);
  const fg = s.data?.fearGreed;
  const g = m.global;
  // Market-wide entry score: the average of the three largest coins, same number as in Markets.
  const mScore = m.assets.reduce((a, x) => a + x.risk.score, 0) / m.assets.length;
  const mb = band(mScore);
  const mood = mScore < 35 ? { e: "🟢", t: "The market is on sale" } : mScore < 60 ? { e: "🟡", t: "The market is fairly priced" } : { e: "🔥", t: "The market is running hot" };
  const others = planIds.filter((id) => !m.assets.some((a) => a.id === id));
  const extra = useAssets(others);
  const mine = planIds.map((id) => {
    const a = m.assets.find((x) => x.id === id);
    if (a) return { id, symbol: a.symbol, name: a.name, image: a.image, price: a.price, change24h: a.change24h, score: a.risk.score };
    const d = extra.data[id];
    return d ? { id, symbol: d.symbol, name: d.name, image: d.image, price: d.price, change24h: d.change24h, score: d.risk?.score ?? null } : { id, symbol: id, name: "", image: null, price: null, change24h: null, score: null, loading: !extra.errors[id] };
  });
  const stockMovers = useMemo(() => {
    const rows = ((stocks?.rows || []) as any[]).filter((r) => r.change24h != null && r.mint);
    return [...rows].sort((a, b) => Math.abs(b.change24h) - Math.abs(a.change24h)).slice(0, 6);
  }, [stocks]);
  const Dca = ({ id }: { id: string | null }) => (id && buyable.has(id) ? <button className="ghost tiny" onClick={() => onDca(id)} title="Add to my DCA plan">＋ DCA</button> : <span />);

  return (
    <>
      <div className="hero">
        <div>
          <div className="gm">gm ☀️ The market today</div>
          <div className="row" style={{ alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
            <span className="price-big">{compact(g?.marketCap)}</span>
            <span>24h <Chg v={g?.mcapChange24h} /></span>
            <span className="muted small">all crypto</span>
          </div>
          <p className="mood">{mood.e} <b>{mood.t}</b> <span className="muted">· entry score {mScore.toFixed(0)}/100, {mb.label.toLowerCase()}</span></p>
          <div className="mkt-tiles">
            <div><div className="k">Entry score</div><div className="v">{mScore.toFixed(0)} <span className={`chip ${tone(mScore)}`}>{mb.label}</span></div><Gauge score={mScore} /></div>
            <div><div className="k">Fear &amp; Greed</div><div className="v">{fg ? <>{fgEmoji(fg.value)} {fg.value}</> : "–"}</div>{fg && <div className="small muted">{fg.label}</div>}</div>
            <div><div className="k">Bitcoin dominance</div><div className="v">{g ? g.btcDominance.toFixed(1) + "%" : "–"}</div></div>
            <div><div className="k">Stablecoins waiting</div><div className="v">{g ? g.stableShare.toFixed(1) + "%" : "–"}</div></div>
          </div>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="primary big" onClick={() => onDca()}>Plan my DCA →</button>
            <button className="big" onClick={onMarkets}>Compare assets</button>
          </div>
        </div>
        <Vibe />
      </div>

      <div className="explore">
        <button className="search-big" onClick={onSearch}>🔍 <span>Search any crypto or stock: Bitcoin, JUP, Tesla, Nvidia…</span></button>
        <div className="row between" style={{ margin: "14px 0 0" }}>
          <h2 className="feed-h">Your DCA assets</h2>
          <button className="link small" onClick={() => onDca()}>Edit my plan ›</button>
        </div>
        <div className="mine-cards">
          {mine.map((a: any) => (
            <button key={a.id} className="core-card" onClick={() => onOpen(a.id)}>
              <span className="coin">{safeHref(a.image) ? <img src={a.image} alt="" referrerPolicy="no-referrer" /> : <i />}<b>{a.symbol}</b><span className="muted small name">{a.name}</span></span>
              <span className="num">{a.price != null ? usd(a.price, a.price < 10 ? 2 : 0) : "…"} <Chg v={a.change24h} /></span>
              {a.score != null ? <span className={`chip ${tone(a.score)}`} title="RiskPilot entry score: 0 = cheap, 100 = overheated">{a.score.toFixed(0)} · {band(a.score).label}</span> : <span className="chip neutral">{a.loading ? "scoring…" : "–"}</span>}
            </button>
          ))}
        </div>
        <div className="hint">Tap any asset, here or in the lists below, to see whether it is a good time to buy, how much it swings and what it is.</div>
      </div>

      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card">
          <h2 className="feed-h">🔥 Trending on Solana</h2>
          <p className="muted small">The most active pools on-chain right now, without the tiny or brand-new ones. Hype moves both ways: young tokens can drop to zero.</p>
          {!h.data ? <p className="muted">{h.error ? "Unavailable right now." : "Loading…"}</p> : (
            <ul className="feed">
              {h.data.trending.map((t) => (
                <li key={t.symbol + t.name}>
                  <Coin r={t} onOpen={t.coingeckoId ? () => onOpen(t.coingeckoId!) : undefined} />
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
                  <Coin r={r} onOpen={() => onOpen(r.id)} />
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
                    <li key={r.id}><Coin r={r} onOpen={() => onOpen(r.id)} /><Chg v={r.change24h} /><Dca id={r.id} /></li>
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
                <li key={r.id}><Coin r={r} onOpen={() => onOpen(r.id)} /><span className="num">{usd(r.price, 2)}</span><Chg v={r.change24h} /><span className="muted small" /><Dca id={r.id} /></li>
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

function Coin({ r, onOpen }: { r: { symbol: string; name: string; image?: string | null }; onOpen?: () => void }) {
  const img = safeHref(r.image);
  const inner = (
    <>
      {img ? <img src={img} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <i />}
      <b>{r.symbol}</b>
      <span className="muted small name">{r.name}</span>
    </>
  );
  return onOpen ? <button className="coin linkish" onClick={onOpen} title={`Open ${r.name}`}>{inner}</button> : <span className="coin">{inner}</span>;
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
      <div className="q">Bullish or bearish on crypto today?</div>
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
