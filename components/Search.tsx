"use client";
// Find any crypto or stock the app knows and open its page.
import { useEffect, useMemo, useRef, useState } from "react";
import { band } from "@/lib/indicators.ts";
import { Chg, usd } from "./ui";

export type CatalogItem = { id: string; symbol: string; name: string; image?: string | null; price?: number | null; change24h?: number | null; kind: "crypto" | "stock"; score?: number | null; buyable: boolean };

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
// "S&P" means the index, not the SPX6900 memecoin.
const boost = (q: string, r: { name: string }) => (/s\s*&\s*p|^sp\s*5/i.test(q.trim()) && norm(r.name).includes("sp500") ? 1 : 0);

export function SearchPalette({ items, onOpen, onClose, hint }: { items: CatalogItem[]; onOpen: (id: string) => void; onClose: () => void; hint?: string }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"all" | "crypto" | "stock">("all");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const list = useMemo(() => {
    const s = norm(q);
    return items
      .filter((r) => kind === "all" || r.kind === kind)
      // "s&p", "S&P 500" and "sp500" all find the same thing.
      .filter((r) => !s || norm(r.symbol).includes(s) || norm(r.name).includes(s) || norm(r.id).includes(s))
      // Exact ticker first, then names that start with the query.
      .sort((a, b) => (s ? boost(q, b) - boost(q, a) || Number(norm(b.symbol) === s) - Number(norm(a.symbol) === s) || Number(norm(b.name).startsWith(s)) - Number(norm(a.name).startsWith(s)) : 0));
  }, [items, q, kind]);
  const pick = (id: string) => { onOpen(id); onClose(); };

  return (
    <div className="modal-bg sheet-bg" onClick={onClose}>
      <div className="sheet card search-pal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Search">
        <div className="row" style={{ gap: 8 }}>
          <input ref={input} className="search" style={{ flex: 1 }} placeholder="Search Bitcoin, JUP, Tesla, NVDA…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && list[0] && pick(list[0].id)} />
          <button className="link" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="seg" style={{ marginTop: 10, alignSelf: "flex-start" }}>
          {([["all", "All"], ["crypto", "Crypto"], ["stock", "Stocks & ETFs"]] as const).map(([k, l]) => <button key={k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{l} ({items.filter((r) => k === "all" || r.kind === k).length})</button>)}
        </div>
        <div className="search-list">
          {list.map((r) => <AssetRow key={r.id} r={r} onClick={() => pick(r.id)} />)}
          {!list.length && <div className="muted small" style={{ padding: 12 }}>{items.length ? "Nothing matches. RiskPilot lists the main cryptos and stocks tradable on Solana." : "Loading the list…"}</div>}
        </div>
        <div className="hint">{hint || "Tap an asset to see its risk score, chart, swings and facts."}</div>
      </div>
    </div>
  );
}

export function AssetRow({ r, onClick, extra }: { r: CatalogItem; onClick: () => void; extra?: React.ReactNode }) {
  const b = r.score != null && Number.isFinite(r.score) ? band(r.score) : null;
  return (
    <button className="pick" onClick={onClick}>
      {r.image ? <img src={r.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <i />}
      <b>{r.symbol}</b>
      <span className="name">{r.name}</span>
      <span className="num">{r.price != null ? usd(r.price, r.price < 1 ? 4 : 2) : ""}</span>
      <Chg v={r.change24h} />
      {extra ?? (b ? <span className={`chip ${b.tone === "ok" ? "good" : b.tone}`} title="RiskPilot entry score">{r.score!.toFixed(0)}</span> : <span className="chip neutral" title="Open to score it">›</span>)}
    </button>
  );
}
