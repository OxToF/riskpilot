"use client";
import { Attribution, Chart, Chg, Gauge, compact, pct, usd } from "./ui";
import { band } from "@/lib/indicators.ts";
import type { MarketData, MarketAsset } from "@/lib/types.ts";

export function Pulse({ m }: { m: MarketData }) {
  const assets = m.assets;
  const avg = assets.reduce((a, x) => a + x.risk.score, 0) / assets.length;
  const b = band(avg);
  const g = m.global;
  return (
    <>
      <div className="hero">
        <div className="card">
          <h3>Market risk regime <span className={`pill ${b.tone}`}>{b.label}</span></h3>
          <div className="row" style={{ alignItems: "flex-end", gap: 18 }}>
            <div className="big-score">{avg.toFixed(0)}<span className="muted" style={{ fontSize: 18 }}>/100</span></div>
            <div style={{ flex: 1, minWidth: 220 }}>
              <Gauge score={avg} />
              <div className="row between small muted" style={{ marginTop: 6 }}>
                <span>0 · washed out</span><span>50 · neutral</span><span>100 · overheated</span>
              </div>
            </div>
          </div>
          <p className="muted small" style={{ marginBottom: 0 }}>
            Average entry-risk score of BTC, ETH and SOL, built from trend, momentum, drawdown, volatility and perp funding. Low score = historically better
            time to accumulate. The DCA agent scales each buy from this score.
          </p>
        </div>
        <div className="card grid g2" style={{ gap: 10 }}>
          <Stat k="Total crypto market cap" v={compact(g?.marketCap)} s={<Chg v={g?.mcapChange24h} />} />
          <Stat k="24h volume" v={compact(g?.volume)} s={g ? `${((g.volume / g.marketCap) * 100).toFixed(1)}% of market cap` : ""} />
          <Stat k="BTC dominance" v={g ? g.btcDominance.toFixed(1) + "%" : "–"} s={g ? `ETH ${g.ethDominance.toFixed(1)}%` : ""} />
          <Stat k="Stablecoin share" v={g ? g.stableShare.toFixed(1) + "%" : "–"} s="USDT+USDC of total cap · rises in risk-off" />
        </div>
      </div>

      <div className="grid g3" style={{ marginTop: 14 }}>
        {assets.map((a) => <AssetCard key={a.id} a={a} />)}
      </div>

      <div className="section-title"><h2>Derivatives</h2><p>Perpetual funding, open interest and basis by venue (CoinGecko /derivatives)</p></div>
      <div className="grid g3">
        {assets.map((a) => (
          <div className="card" key={a.id}>
            <h3>{a.symbol} perps</h3>
            <div className="row between" style={{ marginBottom: 8 }}>
              <div className="stat"><div className="k">OI-weighted funding</div><div className={`v ${(a.funding?.per8h ?? 0) > 0 ? "up" : "down"}`}>{a.funding ? (a.funding.per8h * 100).toFixed(4) + "%" : "–"}</div><div className="s">per 8h · {a.funding ? pct(a.funding.annual) : "–"} / yr</div></div>
              <div className="stat" style={{ textAlign: "right" }}><div className="k">Open interest (top venues)</div><div className="v">{compact(a.funding?.oi)}</div><div className="s">basis {a.basis != null ? a.basis.toFixed(3) + "%" : "–"}</div></div>
            </div>
            <table>
              <thead><tr><th>Venue</th><th className="r">Funding/8h</th><th className="r">OI</th></tr></thead>
              <tbody>
                {a.venues.slice(0, 6).map((v: any) => (
                  <tr key={v.market + v.symbol}>
                    <td className="small">{v.market.replace(/ ?\((Futures|Derivatives)\)/, "")} <span className="muted">{v.symbol}</span></td>
                    <td className={`r num ${v.funding >= 0 ? "up" : "down"}`}>{(v.funding * 100).toFixed(4)}%</td>
                    <td className="r num">{compact(v.oi)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
      <div className="row between" style={{ marginTop: 10 }}>
        <span className="muted small">Funding: CoinGecko reports a percent per funding interval; annualised as ×3×365 (8-hour venues). Positive = longs pay shorts.</span>
        <Attribution />
      </div>
    </>
  );
}

function Stat({ k, v, s }: { k: string; v: React.ReactNode; s?: React.ReactNode }) {
  return <div className="stat"><div className="k">{k}</div><div className="v">{v}</div><div className="s">{s}</div></div>;
}

function AssetCard({ a }: { a: MarketAsset }) {
  const b = a.risk.band;
  const N = 180;
  const t = a.series.t.slice(-N);
  const p = a.series.p.slice(-N);
  const sma50 = p.map((_: number, i: number) => {
    const all = a.series.p;
    const idx = all.length - N + i;
    if (idx < 49) return null;
    let s = 0;
    for (let k = idx - 49; k <= idx; k++) s += all[k];
    return s / 50;
  });
  return (
    <div className="card">
      <div className="row between">
        <div className="asset-head">{a.image && <img src={a.image} alt="" />}<div><b>{a.name}</b> <span className="muted">{a.symbol}</span><div className="small muted">buys {a.via} on Solana</div></div></div>
        <span className={`pill ${b.tone}`}>{a.risk.score.toFixed(0)} · {b.label}</span>
      </div>
      <div className="row" style={{ margin: "10px 0 4px", gap: 14 }}>
        <span style={{ fontSize: 24, fontWeight: 700 }}>{usd(a.price)}</span>
        <span className="small">24h <Chg v={a.change24h} /> · 7d <Chg v={a.change7d} /> · 30d <Chg v={a.change30d} /></span>
      </div>
      <Gauge score={a.risk.score} />
      <div style={{ marginTop: 10 }}>
        <Chart x={t} height={150} fmt={(v) => usd(v, 0)} lines={[{ name: "Price", color: "#5b8cff", data: p, area: true }, { name: "50d avg", color: "#f5b942", data: sma50, dash: true }]} />
      </div>
      <table style={{ marginTop: 8 }}>
        <tbody>
          {a.risk.components.map((c: any) => (
            <tr key={c.key} title={c.note}>
              <td className="small">{c.label}</td>
              <td className="r num">{c.value}</td>
              <td style={{ width: 90 }}><div className="bar-mini"><div style={{ width: `${c.risk * 100}%`, background: c.risk > 0.66 ? "var(--bad)" : c.risk > 0.4 ? "var(--warn)" : "var(--good)" }} /></div></td>
            </tr>
          ))}
          <tr><td className="small">1-day VaR 95% (1y history)</td><td className="r num">{pct(-a.var95)}</td><td /></tr>
          <tr><td className="small">Max drawdown, last year</td><td className="r num">{pct(-a.maxDD1y)}</td><td /></tr>
          <tr><td className="small">Volume 7d vs 30d avg</td><td className="r num">{pct(a.volumeTrend)}</td><td /></tr>
          <tr><td className="small">24h volume · market cap</td><td className="r num">{compact(a.volume24h)} · {compact(a.marketCap)}</td><td /></tr>
        </tbody>
      </table>
    </div>
  );
}
