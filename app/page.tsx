"use client";
import { useCallback, useEffect, useState } from "react";
import { Market } from "@/components/Market";
import { Home as SolanaHome } from "@/components/Home";
import { Agent, DEFAULT_CONFIG, type AgentConfig } from "@/components/Agent";
import { Backtest } from "@/components/Backtest";
import { Institutions, Stocks, Wallet } from "@/components/Panels";
import { Attribution, ErrorBox, Skel, useApi } from "@/components/ui";
import { type Provider } from "@/lib/solana-client.ts";
import { WalletModal, eagerConnect } from "@/components/WalletModal";
import { registerMobileWallet } from "@/lib/solana-client.ts";
import type { CryptosData, MarketData, StocksData, TreasuryData } from "@/lib/types.ts";

const TABS = ["Home", "DCA", "Markets", "Stocks", "Institutions", "Wallet"] as const;
// Old links (#Today, #Agent, #Backtest) still land on the right tab.
const LEGACY: Record<string, Tab> = { Today: "Home", Market: "Markets", Agent: "DCA", agent: "DCA", Backtest: "DCA" };
type Tab = (typeof TABS)[number];

export default function Home() {
  const [tab, setTab] = useState<Tab>("Home");
  const [pendingAdd, setPendingAdd] = useState<string | null>(null);
  const market = useApi<MarketData>("/api/market", 120_000);
  const stocks = useApi<StocksData>("/api/stocks", 300_000);
  const treasury = useApi<TreasuryData>("/api/treasury", 600_000);
  const cryptos = useApi<CryptosData>("/api/cryptos", 600_000);
  const snapshot = market.data?.source?.mode === "snapshot" ? market.data.source.at || market.data.updatedAt : null;
  const [provider, setProvider] = useState<Provider | null>(null);
  const [owner, setOwner] = useState<string | null>(null);
  const [cfg, setCfg] = useState<AgentConfig>(DEFAULT_CONFIG);
  const [picker, setPicker] = useState(false);
  // Everything the DCA can buy, so the home feed only offers "+ DCA" where a buy is possible.
  const buyable = new Set<string>([...(market.data?.assets || []).map((a: any) => a.id), ...((cryptos.data?.rows || []) as any[]).map((r) => r.id), ...((stocks.data?.rows || []) as any[]).filter((r) => r.mint && r.decimals != null && (r.liquidityUsd ?? 0) >= 250_000).map((r) => r.id)]);
  const go = (t: Tab) => {
    setTab(t);
    history.replaceState(null, "", `#${t}`);
  };

  useEffect(() => {
    const read = () => {
      const h = location.hash.slice(1);
      if (TABS.includes(h as Tab)) setTab(h as Tab);
      else if (LEGACY[h]) setTab(LEGACY[h]);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  useEffect(() => {
    registerMobileWallet().catch(() => {});
  }, []);

  useEffect(() => {
    // Wallets inject after load: give them a moment, then reconnect if this site was already approved.
    const t = setTimeout(() => eagerConnect().then((r) => { if (r) { setProvider(r.p); setOwner(r.owner); } }), 400);
    return () => clearTimeout(t);
  }, []);
  const closePicker = useCallback(() => setPicker(false), []);

  return (
    <>
      <header className="top">
        <div className="bar">
          <div className="logo"><i />RiskPilot</div>
          <nav className="tabs">
            {TABS.map((t) => <button key={t} className={tab === t ? "on" : ""} onClick={() => go(t)}>{t}</button>)}
          </nav>
          <div className="spacer" />
          {market.data && (snapshot ? <span className="pill warn" title="Recorded CoinGecko data, no API key configured">Demo data</span> : <span className="live" title={`CoinGecko API, ${market.data.plan} plan`}><i />Live data</span>)}
          {owner ? (
            <button onClick={async () => { await provider?.disconnect?.(); setOwner(null); setProvider(null); }} title="Disconnect">
              ◎ {owner.slice(0, 4)}…{owner.slice(-4)}
            </button>
          ) : (
            <button className="primary" onClick={() => setPicker(true)}>Connect wallet</button>
          )}
        </div>
      </header>
      {picker && <WalletModal onClose={closePicker} onConnected={(p, o) => { setProvider(p); setOwner(o); setPicker(false); }} />}
      <main className="wrap">
        {snapshot && (
          <div className="note" style={{ marginTop: 12 }}>
            Demo mode: real CoinGecko data recorded on {new Date(snapshot).toLocaleString()}, served as is because no API key is configured. Jupiter quotes and wallet reads stay live. Set COINGECKO_API_KEY for live market data.
          </div>
        )}
        {market.error && !market.data && <div style={{ marginTop: 20 }}><ErrorBox error={market.error} retry={market.reload} /></div>}
        {tab === "Home" && (market.data ? <SolanaHome m={market.data} stocks={stocks.data} buyable={buyable} onDca={(id) => { if (id) setPendingAdd(id); go("DCA"); window.scrollTo(0, 0); }} /> : !market.error && <Loading />)}
        {tab === "Markets" && (market.data ? <Market m={market.data} onOpenDca={() => go("DCA")} /> : !market.error && <Loading />)}
        {tab === "DCA" && (market.data ? (
          <>
            <Agent market={market.data} stocks={stocks.data} cryptos={cryptos.data} pendingAdd={pendingAdd} onAdded={() => setPendingAdd(null)} wallet={{ provider, owner, connect: () => setPicker(true) }} onConfig={setCfg} />
            <Backtest market={market.data} cfg={cfg} />
          </>
        ) : !market.error && <Loading />)}
        {tab === "Institutions" && <Institutions data={treasury.data} error={treasury.error} reload={treasury.reload} />}
        {tab === "Stocks" && <Stocks data={stocks.data} error={stocks.error} reload={stocks.reload} />}
        {tab === "Wallet" && <Wallet owner={owner} />}
        <footer className="row between">
          <span>RiskPilot is a risk tool, not financial advice. Non-custodial: every live trade is signed in your own wallet. Swaps routed by Jupiter on Solana. <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></span>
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
