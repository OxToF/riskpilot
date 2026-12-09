"use client";
import { useState } from "react";
import { Attribution, Chg, ErrorBox, Skel, compact, num, pct, usd, useApi, safeHref } from "./ui";

const COIN = { bitcoin: "BTC", ethereum: "ETH", solana: "SOL" } as Record<string, string>;

export function Institutions({ data, error, reload }: { data: any; error: string | null; reload: () => void }) {
  if (error && !data) return <ErrorBox error={error} retry={reload} />;
  if (!data) return <div className="grid g3">{[0, 1, 2].map((k) => <div className="card" key={k}><Skel h={160} /></div>)}</div>;
  return (
    <>
      <div className="section-title"><h2>Institutional flows</h2><p>Corporate and government treasuries holding BTC, ETH and SOL, and their latest on-record buys and sells.</p></div>
      <div className="grid g3">
        {data.coins.map((c: any) => (
          <div className="card" key={c.coin}>
            <h3>{COIN[c.coin]} treasuries {data.net30[c.coin] != null && <span className={`pill ${data.net30[c.coin] >= 0 ? "good" : "bad"}`}>30d net {data.net30[c.coin] >= 0 ? "buying" : "selling"} {compact(Math.abs(data.net30[c.coin]))}</span>}</h3>
            <div className="row between" style={{ marginBottom: 10 }}>
              <div className="stat"><div className="k">Held by {c.companies.count} companies</div><div className="v">{num(c.companies.holdings, 0)} {COIN[c.coin]}</div><div className="s">{compact(c.companies.valueUsd)} · {c.companies.dominance ?? "–"}% of supply</div></div>
              <div className="stat" style={{ textAlign: "right" }}><div className="k">Governments ({c.governments.count})</div><div className="v">{num(c.governments.holdings, 0)}</div><div className="s">{compact(c.governments.valueUsd)}</div></div>
            </div>
            <div className="row between small" style={{ marginBottom: 8 }}>
              <span className="muted">Corporate unrealised P&L (disclosed cost)</span>
              <b className={c.companies.unrealizedPnl >= 0 ? "up" : "down"}>{compact(c.companies.unrealizedPnl)}</b>
            </div>
            <div className="row between small" style={{ marginBottom: 10 }} title="Share of corporate holders whose position is worth less than they paid: the pool of potential forced sellers.">
              <span className="muted">Holders under their cost basis</span>
              <b className={c.companies.underwaterShare > 0.5 ? "down" : ""}>{c.companies.underwaterShare == null ? "–" : `${Math.round(c.companies.underwaterShare * 100)}% of ${c.companies.knownCost}`}</b>
            </div>
            <table>
              <thead><tr><th>Top holders</th><th className="r">Holdings</th><th className="r">vs cost</th></tr></thead>
              <tbody>
                {c.companies.top.slice(0, 6).map((t: any) => (
                  <tr key={t.name}><td className="small">{t.name} <span className="muted">{t.symbol}</span></td><td className="r num">{num(t.holdings, 0)}</td><td className="r">{t.entryUsd ? <Chg v={(t.valueUsd / t.entryUsd - 1) * 100} d={0} /> : "–"}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Latest treasury transactions (90 days, largest holders)</h3>
        {data.feed.length === 0 ? <p className="muted">No transactions reported in the window.</p> : (
          <table>
            <thead><tr><th>Date</th><th>Entity</th><th>Side</th><th className="r">Amount</th><th className="r">Value</th><th className="r">Balance after</th><th /></tr></thead>
            <tbody>
              {data.feed.map((f: any, k: number) => (
                <tr key={k}>
                  <td className="small">{new Date(f.date).toLocaleDateString()}</td>
                  <td>{f.entity}</td>
                  <td><span className={`pill ${f.type === "sell" ? "bad" : "good"}`}>{f.type}</span></td>
                  <td className="r num">{num(Math.abs(f.amount), 2)} {COIN[f.coin] || f.coin}</td>
                  <td className="r num" title={f.usdEstimated ? "Not reported: estimated at today's price" : undefined}>{f.usd ? compact(Math.abs(f.usd)) + (f.usdEstimated ? "*" : "") : "–"}</td>
                  <td className="r num">{num(f.balance, 0)}</td>
                  <td>{safeHref(f.source) && <a className="small" href={safeHref(f.source)} target="_blank" rel="noreferrer">source</a>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="row between" style={{ marginTop: 10 }}>
          <span className="small muted">* value not reported, estimated at today&apos;s price. CoinGecko has no spot-ETF flow endpoint, so this tracks the treasury dataset (companies + governments). Tokenized ETFs are in the Stocks tab.</span>
          <Attribution />
        </div>
      </div>
    </>
  );
}

export function Stocks({ data, error, reload }: { data: any; error: string | null; reload: () => void }) {
  if (error && !data) return <ErrorBox error={error} retry={reload} />;
  if (!data) return <div className="card"><Skel h={300} /></div>;
  const rows: any[] = data.rows;
  return (
    <>
      <div className="section-title"><h2>Tokenized stocks & ETFs on Solana</h2><p>xStocks prices, 24/7 moves, on-chain liquidity and premium versus the cross-issuer tokenized price.</p></div>
      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead>
            <tr><th>Asset</th><th className="r">Price</th><th className="r">24h</th><th className="r">7d</th><th className="r">Volume 24h</th><th className="r">On-chain liquidity</th><th className="r">Premium</th><th>Execution risk</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const liq = r.liquidityUsd;
              const risk = liq == null ? { t: "unknown", c: "" } : liq < 250_000 ? { t: "thin: agent skips", c: "bad" } : liq < 2_000_000 ? { t: `max ${usd(liq * 0.005, 0)}/order`, c: "warn" } : { t: "deep", c: "good" };
              return (
                <tr key={r.id}>
                  <td><div className="asset-head">{r.image && <img src={r.image} alt="" style={{ width: 20, height: 20 }} />}<div><b>{r.symbol}</b> <span className="muted small">{r.name}{r.assetType === "etf" && " · ETF"}</span></div></div></td>
                  <td className="r num">{usd(r.price)}</td>
                  <td className="r"><Chg v={r.change24h} /></td>
                  <td className="r"><Chg v={r.change7d} /></td>
                  <td className="r num">{compact(r.volume24h)}</td>
                  <td className="r num">{compact(liq)}</td>
                  <td className={`r num ${r.premium == null ? "muted" : Math.abs(r.premium) > 0.01 ? "down" : ""}`}>{r.premium == null ? "–" : pct(r.premium, 2)}</td>
                  <td><span className={`pill ${risk.c}`}>{risk.t}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="row between" style={{ marginTop: 10 }}>
          <span className="small muted">Premium = on-chain xStock price vs CoinGecko&apos;s aggregate tokenized price for the same underlying (all issuers). Gaps over 1% flag dislocations, often outside US market hours. Add any of these to the agent from the Agent tab.</span>
          <Attribution />
        </div>
      </div>
    </>
  );
}

export function Wallet({ owner: connected }: { owner: string | null }) {
  const [typed, setTyped] = useState("");
  const [watched, setWatched] = useState<string | null>(null);
  const owner = connected || watched;
  const { data, error, loading, reload } = useApi<any>(owner ? `/api/wallet?owner=${owner}` : null);
  if (!owner)
    return (
      <div className="card" style={{ marginTop: 22 }}>
        <h3>Wallet risk</h3>
        <p className="muted">Connect a Solana wallet (top right) to price your holdings with CoinGecko and measure portfolio risk. Read-only: nothing is signed here.</p>
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(typed.trim())) setWatched(typed.trim()); }}>
          <input placeholder="…or paste any Solana address to analyse it" value={typed} onChange={(e) => setTyped(e.target.value)} style={{ flex: 1, minWidth: 280 }} />
          <button className="primary" type="submit">Analyse</button>
        </form>
      </div>
    );
  if (error && !data) return <ErrorBox error={error} retry={reload} />;
  if (!data) return <div className="card" style={{ marginTop: 22 }}><p className="muted">Reading balances on Solana and pricing them with CoinGecko…</p><Skel h={200} /></div>;
  const r = data.risk;
  const conc = r.hhi > 0.5 ? ["Concentrated", "bad"] : r.hhi > 0.25 ? ["Moderate", "warn"] : ["Diversified", "good"];
  return (
    <>
      <div className="section-title"><h2>Wallet risk</h2><p className="num">{owner.slice(0, 4)}…{owner.slice(-4)} {loading && "· refreshing"} {!connected && <button className="ghost small" onClick={() => setWatched(null)}>change</button>}</p></div>
      <div className="grid g4">
        <div className="card stat"><div className="k">Portfolio value</div><div className="v">{usd(data.total)}</div><div className="s">{data.positions.length} priced positions</div></div>
        <div className="card stat"><div className="k">1-day VaR 95%</div><div className="v down">{r.var95Usd != null ? usd(r.var95Usd) : "–"}</div><div className="s">{r.var95 != null ? `${pct(-r.var95)} · vol ${pct(r.vol, 0)}/yr` : "needs CoinGecko history"}</div></div>
        <div className="card stat"><div className="k">Concentration (HHI)</div><div className="v">{r.hhi.toFixed(2)}</div><div className="s"><span className={`pill ${conc[1]}`}>{conc[0]}</span> · stables {pct(r.stableShare, 0)}</div></div>
        <div className="card stat"><div className="k">Hard-to-exit share</div><div className={`v ${r.thinShare > 0.2 ? "down" : ""}`}>{pct(r.thinShare, 0)}</div><div className="s">positions over 2% of their pool liquidity · unpriced {pct(r.unpricedShare, 0)}</div></div>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <table>
          <thead><tr><th>Token</th><th className="r">Amount</th><th className="r">Price</th><th className="r">Value</th><th className="r">Weight</th><th className="r">Pool liquidity</th><th>Flags</th></tr></thead>
          <tbody>
            {data.positions.map((p: any) => {
              const flags = [];
              if (p.stable) flags.push(["stable", "good"]);
              if (!p.stable && p.liquidityUsd != null && p.value > p.liquidityUsd * 0.02) flags.push(["exit > 2% of liquidity", "bad"]);
              if (!p.stable && !p.coingeckoId) flags.push(["no CoinGecko history", "warn"]);
              return (
                <tr key={p.mint}>
                  <td><b>{p.symbol}</b> <span className="muted small">{p.name}</span></td>
                  <td className="r num">{num(p.amount, 4)}</td>
                  <td className="r num">{usd(p.price)}</td>
                  <td className="r num">{usd(p.value)}</td>
                  <td className="r num">{pct(p.value / data.total, 1)}</td>
                  <td className="r num">{compact(p.liquidityUsd)}</td>
                  <td>{flags.map(([t, c]) => <span key={t} className={`pill ${c}`} style={{ marginRight: 4 }}>{t}</span>)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="row between" style={{ marginTop: 10 }}>
          <span className="small muted">Balances from Solana RPC (SPL + Token-2022). Prices and pool liquidity from CoinGecko on-chain; VaR from one year of CoinGecko daily history at today&apos;s weights.</span>
          <Attribution />
        </div>
      </div>
    </>
  );
}
