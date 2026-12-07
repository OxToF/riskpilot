"use client";
import { useEffect, useState } from "react";
import { decide, PROFILES } from "@/lib/agent.ts";
import { band } from "@/lib/indicators.ts";
import { DEFAULT_CONFIG, type AgentConfig } from "./Agent";
import { compact, pct, usd } from "./ui";
import type { MarketData, TreasuryData } from "@/lib/types.ts";

/** The first thing a user sees: what the agent would buy this cycle, and why. */
export function ThisWeek({ market, treasury, onOpenAgent }: { market: MarketData; treasury: TreasuryData | null; onOpenAgent: () => void }) {
  const [cfg, setCfg] = useState<AgentConfig>(DEFAULT_CONFIG);
  const [reserve, setReserve] = useState(0);
  useEffect(() => {
    try {
      const c = localStorage.getItem("rp.agent.cfg");
      if (c) setCfg({ ...DEFAULT_CONFIG, ...JSON.parse(c) });
      const s = localStorage.getItem("rp.agent.state");
      if (s) setReserve(JSON.parse(s).reserve || 0);
    } catch {}
  }, []);

  const core = cfg.holdings.filter((h) => market.assets.find((a: any) => a.id === h.id));
  const views = core.map((h) => {
    const a = market.assets.find((x: any) => x.id === h.id)!;
    return { id: h.id, symbol: h.symbol, price: a.price, score: a.risk.score, change24h: a.change24h, liquidityUsd: null };
  });
  const plan = decide(views, core, cfg.budget, reserve, cfg.profile);
  const avg = market.assets.reduce((a: number, x: any) => a + x.risk.score, 0) / market.assets.length;
  const b = band(avg);
  const fundings = market.assets.filter((a: any) => a.funding).map((a: any) => `${a.symbol} ${pct(a.funding.annual, 0)}`);
  const net = treasury?.net30 ? Object.values(treasury.net30 as Record<string, number>).reduce((a, x) => a + x, 0) : null;
  const deep = market.assets.filter((a: any) => a.risk.components.find((c: any) => c.key === "dd")?.value && parseFloat(a.risk.components.find((c: any) => c.key === "dd").value) > 30);
  const skipped = cfg.holdings.length - core.length;

  const why = [
    `Market regime ${avg.toFixed(0)}/100 (${b.label}).`,
    deep.length ? `${deep.map((a: any) => a.symbol).join(", ")} more than 30% under their 1-year high.` : null,
    fundings.length ? `Perp funding, annualised: ${fundings.join(", ")}.` : null,
    net != null ? `Corporate treasuries net ${net >= 0 ? "buying" : "selling"} ${compact(Math.abs(net))} over 30 days.` : null,
  ].filter(Boolean) as string[];

  return (
    <div className="card this-week">
      <div className="row between">
        <h3 style={{ margin: 0 }}>This cycle&apos;s decision <span className={`pill ${b.tone}`}>{b.label}</span></h3>
        <span className="small muted">{PROFILES[cfg.profile].label} · base {usd(cfg.budget, 0)} every {cfg.everyDays === 1 ? "day" : `${cfg.everyDays} days`} · reserve {usd(reserve, 0)}</span>
      </div>
      <div className="row" style={{ alignItems: "baseline", gap: 14, marginTop: 10 }}>
        <div className="big-score">{usd(plan.spend, 0)}</div>
        <div className="muted">
          {plan.spend > cfg.budget + 0.5 ? `${(plan.spend / cfg.budget).toFixed(2)}x the base: buying more, drawing on the reserve` : plan.spend < cfg.budget - 0.5 ? `${(plan.spend / cfg.budget).toFixed(2)}x the base: buying less, ${usd(plan.reserveAfter - reserve, 0)} added to the reserve` : "the base amount"}
        </div>
      </div>
      <div className="row" style={{ gap: 8, margin: "10px 0" }}>
        {plan.orders.map((o) => (
          <span key={o.id} className={`pill ${band(o.score).tone}`} title={`Score ${o.score.toFixed(0)} asks for ${o.multiplier.toFixed(2)}x`}>
            {o.symbol} {usd(o.usd, 0)} · {(o.usd / (cfg.budget * (core.find((h) => h.id === o.id)?.target || 1))).toFixed(2)}x
            {o.usd + 0.5 < cfg.budget * (core.find((h) => h.id === o.id)?.target || 0) * o.multiplier && <span className="muted"> (wants {o.multiplier.toFixed(2)}x)</span>}
          </span>
        ))}
        {skipped > 0 && <span className="pill">+{skipped} tokenized stock(s): see Agent</span>}
      </div>
      <ul className="why">{why.map((w) => <li key={w}>{w}</li>)}</ul>
      {plan.journal.some((j) => j.startsWith("Decide: wanted")) && (
        <div className="note" style={{ marginBottom: 10 }}>The score asks for more than the cash available. Fund a reserve in the Agent tab so the agent can actually buy the dip.</div>
      )}
      <div className="row">
        <button className="primary" onClick={onOpenAgent}>Review and execute</button>
        <span className="small muted">Paper or live. Live orders are signed in your wallet, after a price check against CoinGecko.</span>
      </div>
    </div>
  );
}
