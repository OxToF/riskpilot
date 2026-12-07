"use client";
import { useEffect, useState } from "react";
import { Pulse } from "@/components/Pulse";
import { ThisWeek } from "@/components/ThisWeek";
import { Agent, DEFAULT_CONFIG, type AgentConfig } from "@/components/Agent";
import { Backtest } from "@/components/Backtest";
import { Institutions, Stocks, Wallet } from "@/components/Panels";
import { Attribution, ErrorBox, Skel, useApi } from "@/components/ui";
import { connect, providers, type Provider } from "@/lib/solana-client.ts";
import type { MarketData, StocksData, TreasuryData } from "@/lib/types.ts";

const TABS = ["Today", "Agent", "Backtest", "Institutions", "Stocks", "Wallet"] as const;
type Tab = (typeof TABS)[number];

export default function Home() {
  const [tab, setTab] = useState<Tab>("Today");
  const market = useApi<MarketData>("/api/market", 120_000);
  const stocks = useApi<StocksData>("/api/stocks", 300_000);
  const treasury = useApi<TreasuryData>("/api/treasury", 600_000);
  const snapshot = market.data?.source?.mode === "snapshot" ? market.data.source.at || market.data.updatedAt : null;
  const [provider, setProvider] = useState<Provider | null>(null);
  const [owner, setOwner] = useState<string | null>(null);
  const [cfg, setCfg] = useState<AgentConfig>(DEFAULT_CONFIG);
  const [walletErr, setWalletErr] = useState<string | null>(null);
  const go = (t: Tab) => {
    setTab(t);
    history.replaceState(null, "", `#${t}`);
  };

  useEffect(() => {
    const read = () => {
      const h = location.hash.slice(1);
      if (TABS.includes(h as Tab)) setTab(h as Tab);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  useEffect(() => {
    // The backtest reads the agent's saved strategy.
    try {
      const s = localStorage.getItem("rp.agent.cfg");
      if (s) setCfg({ ...DEFAULT_CONFIG, ...JSON.parse(s) });
    } catch {}
  }, [tab]);

  async function onConnect() {
    setWalletErr(null);
    const ps = providers();
    if (!ps.length) {
      setWalletErr("No Solana wallet found. Install Phantom, Solflare or Backpack.");
      return;
    }
    try {
      const p = ps[0];
      setOwner(await connect(p));
      setProvider(p);
    } catch (e: any) {
      setWalletErr(e.message);
    }
  }

  return (
    <>
      <header className="top">
        <div className="bar">
          <div className="logo"><i />RiskPilot</div>
          <nav className="tabs">
            {TABS.map((t) => <button key={t} className={tab === t ? "on" : ""} onClick={() => go(t)}>{t}</button>)}
          </nav>
          <div className="spacer" />
          {market.data && (snapshot ? <span className="pill warn" title="Recorded CoinGecko data, no API key configured">CG snapshot</span> : <span className="pill good" title="CoinGecko API plan in use">CG live · {market.data.plan}</span>)}
          {owner ? (
            <button onClick={async () => { await provider?.disconnect?.(); setOwner(null); setProvider(null); }} title="Disconnect">
              ◎ {owner.slice(0, 4)}…{owner.slice(-4)}
            </button>
          ) : (
            <button className="primary" onClick={onConnect}>Connect wallet</button>
          )}
        </div>
      </header>
      <main className="wrap">
        {walletErr && <div className="note err" style={{ marginTop: 12 }}>{walletErr}</div>}
        {snapshot && (
          <div className="note" style={{ marginTop: 12 }}>
            Demo mode: real CoinGecko data recorded on {new Date(snapshot).toLocaleString()}, served as is because no API key is configured. Jupiter quotes and wallet reads stay live. Set COINGECKO_API_KEY for live market data.
          </div>
        )}
        {tab === "Today" && (market.data ? (
          <>
            <div style={{ marginTop: 18 }}><ThisWeek market={market.data} treasury={treasury.data} onOpenAgent={() => go("Agent")} /></div>
            <Pulse m={market.data} />
          </>
        ) : market.error ? <div style={{ marginTop: 20 }}><ErrorBox error={market.error} retry={market.reload} /></div> : <Loading />)}
        {tab === "Agent" && (market.data ? <Agent market={market.data} stocks={stocks.data} wallet={{ provider, owner }} /> : <Loading />)}
        {tab === "Backtest" && (market.data ? <Backtest market={market.data} cfg={cfg} /> : <Loading />)}
        {tab === "Institutions" && <Institutions data={treasury.data} error={treasury.error} reload={treasury.reload} />}
        {tab === "Stocks" && <Stocks data={stocks.data} error={stocks.error} reload={stocks.reload} />}
        {tab === "Wallet" && <Wallet owner={owner} />}
        <footer className="row between">
          <span>RiskPilot is a risk tool, not financial advice. Non-custodial: every live trade is signed in your own wallet. Swaps routed by Jupiter on Solana.</span>
          <Attribution what="Market data" />
        </footer>
      </main>
    </>
  );
}

function Loading() {
  return (
    <div className="grid g3" style={{ marginTop: 22 }}>
      {[0, 1, 2].map((k) => <div className="card" key={k}><Skel h={22} w="40%" /><div style={{ height: 12 }} /><Skel h={180} /></div>)}
      <p className="muted small">Loading CoinGecko data… the first load on a keyless/demo key takes longer because calls are spaced to respect the rate limit.</p>
    </div>
  );
}
