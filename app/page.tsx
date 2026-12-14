"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Market } from "@/components/Market";
import { Home as SolanaHome } from "@/components/Home";
import { Agent, DEFAULT_CONFIG, type AgentConfig } from "@/components/Agent";
import { Backtest } from "@/components/Backtest";
import { Institutions, Stocks, Wallet } from "@/components/Panels";
import { Attribution, ErrorBox, Skel, useApi } from "@/components/ui";
import { type Provider } from "@/lib/solana-client.ts";
import { WalletModal, eagerConnect } from "@/components/WalletModal";
import { registerMobileWallet } from "@/lib/solana-client.ts";
import { AssetSheet } from "@/components/AssetSheet";
import { SearchPalette, type CatalogItem } from "@/components/Search";
import { DEFAULT_GUARDS } from "@/lib/agent.ts";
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
  const [asset, setAsset] = useState<string | null>(null);
  const [search, setSearch] = useState(false);
  // Every asset the app can show a page for: BTC/ETH/SOL, the DCA cryptos, the xStocks.
  const catalog: CatalogItem[] = useMemo(() => [
    ...(market.data?.assets || []).map((a: any) => ({ id: a.id, symbol: a.symbol, name: a.name, image: a.image, price: a.price, change24h: a.change24h, kind: "crypto" as const, score: a.risk.score, buyable: true })),
    ...((cryptos.data?.rows || []) as any[]).map((r) => ({ ...r, kind: "crypto" as const, buyable: true })),
    ...((stocks.data?.rows || []) as any[]).map((r) => ({ ...r, kind: "stock" as const, buyable: !!r.mint && r.decimals != null && (r.liquidityUsd ?? 0) >= DEFAULT_GUARDS.minLiquidityUsd })),
  ], [market.data, cryptos.data, stocks.data]);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  // Asset pages live in the URL (#asset/<id>) so they can be shared and the back button closes them.
  const openAsset = useCallback((id: string) => {
    setAsset(id);
    history.pushState({ asset: id }, "", `#asset/${id}`);
  }, []);
  const closeAsset = useCallback(() => {
    if (history.state?.asset) history.back();
    else { setAsset(null); history.replaceState(null, "", `#${tabRef.current}`); }
  }, []);
  // Everything the DCA can buy, so the home feed only offers "+ DCA" where a buy is possible.
  const buyable = new Set<string>([...(market.data?.assets || []).map((a: any) => a.id), ...((cryptos.data?.rows || []) as any[]).map((r) => r.id), ...((stocks.data?.rows || []) as any[]).filter((r) => r.mint && r.decimals != null && (r.liquidityUsd ?? 0) >= 250_000).map((r) => r.id)]);
  const go = (t: Tab) => {
    setAsset(null);
    setTab(t);
    history.replaceState(null, "", `#${t}`);
  };

  useEffect(() => {
    const read = () => {
      const h = decodeURIComponent(location.hash.slice(1));
      if (h.startsWith("asset/")) return setAsset(h.slice(6) || null);
      setAsset(null);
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

  // The DCA plan is saved in this browser: read it at once so Home and Markets follow it.
  useEffect(() => {
    try {
      const saved = localStorage.getItem("rp.agent.cfg");
      if (saved) setCfg((c) => ({ ...c, ...JSON.parse(saved) }));
    } catch {}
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
          <button className="search-btn" onClick={() => setSearch(true)} aria-label="Search an asset">🔍<span> Search</span></button>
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
      {search && <SearchPalette items={catalog} onOpen={openAsset} onClose={() => setSearch(false)} />}
      {asset && (
        <AssetSheet id={asset} inPlan={cfg.holdings.some((h) => h.id === asset)} onClose={closeAsset}
          onAdd={(id) => { setPendingAdd(id); go("DCA"); window.scrollTo(0, 0); }}
          onOpenDca={() => { go("DCA"); window.scrollTo(0, 0); }} />
      )}
      {picker && <WalletModal onClose={closePicker} onConnected={(p, o) => { setProvider(p); setOwner(o); setPicker(false); }} />}
      <main className="wrap">
        {snapshot && (
          <div className="note" style={{ marginTop: 12 }}>
            Demo mode: real CoinGecko data recorded on {new Date(snapshot).toLocaleString()}, served as is because no API key is configured. Jupiter quotes and wallet reads stay live. Set COINGECKO_API_KEY for live market data.
          </div>
        )}
        {market.error && !market.data && <div style={{ marginTop: 20 }}><ErrorBox error={market.error} retry={market.reload} /></div>}
        {tab === "Home" && (market.data ? <SolanaHome m={market.data} stocks={stocks.data} buyable={buyable} onOpen={openAsset} onSearch={() => setSearch(true)} planIds={cfg.holdings.map((h) => h.id)} onMarkets={() => { go("Markets"); window.scrollTo(0, 0); }} onDca={(id) => { if (id) setPendingAdd(id); go("DCA"); window.scrollTo(0, 0); }} /> : !market.error && <Loading />)}
        {tab === "Markets" && (market.data ? <Market m={market.data} onOpenDca={() => go("DCA")} onOpen={openAsset} planIds={cfg.holdings.map((h) => h.id)} catalog={catalog} /> : !market.error && <Loading />)}
        {tab === "DCA" && (market.data ? (
          <>
            <Agent market={market.data} stocks={stocks.data} cryptos={cryptos.data} pendingAdd={pendingAdd} onAdded={() => setPendingAdd(null)} wallet={{ provider, owner, connect: () => setPicker(true) }} onConfig={setCfg} onOpenAsset={openAsset} />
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
