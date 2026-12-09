"use client";
import { useEffect, useState } from "react";
import { connect, isWebShell, providers, registerMobileWallet, type Provider } from "@/lib/solana-client.ts";

const WALLETS = [
  { name: "Phantom", install: "https://phantom.com/download", browse: (u: string, r: string) => `https://phantom.app/ul/browse/${encodeURIComponent(u)}?ref=${encodeURIComponent(r)}` },
  { name: "Solflare", install: "https://solflare.com/download", browse: (u: string, r: string) => `https://solflare.com/ul/v1/browse/${encodeURIComponent(u)}?ref=${encodeURIComponent(r)}` },
  { name: "Backpack", install: "https://backpack.app/download", browse: (u: string, r: string) => `https://backpack.app/ul/v1/browse/${encodeURIComponent(u)}?ref=${encodeURIComponent(r)}` },
];

const isMobile = () => typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/**
 * Wallet picker. Desktop: the browser extensions found on the page. Phone: a
 * mobile browser has no extension, so it offers to reopen RiskPilot inside the
 * wallet app's own browser, where the wallet is injected and connects directly.
 */
export function WalletModal({ onClose, onConnected }: { onClose: () => void; onConnected: (p: Provider, owner: string) => void }) {
  const [found, setFound] = useState<Provider[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const mobile = isMobile();

  useEffect(() => {
    registerMobileWallet().then(() => setFound(providers())).catch(() => {});
    setFound(providers());
    // Some extensions inject a moment after the page loads.
    const t = setTimeout(() => setFound(providers()), 600);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => { clearTimeout(t); window.removeEventListener("keydown", esc); };
  }, [onClose]);

  async function pick(p: Provider) {
    setErr(null);
    setBusy(p.name);
    try {
      onConnected(p, await connect(p));
    } catch (e: any) {
      setErr(/reject|denied|cancel/i.test(e?.message || "") ? "Connection refused in the wallet. Try again and approve it." : e?.message || "Could not connect.");
    } finally {
      setBusy(null);
    }
  }

  const here = typeof location !== "undefined" ? location.href : "";
  const origin = typeof location !== "undefined" ? location.origin : "";

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal card" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Connect a wallet">
        <div className="row between">
          <h2 style={{ margin: 0 }}>Connect a wallet</h2>
          <button className="link" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {found.length > 0 && (
          <>
            <p className="muted small">Wallets found in this browser:</p>
            <div className="col">
              {found.map((p) => (
                <button key={p.name} className="wallet-btn" disabled={!!busy} onClick={() => pick(p)}>
                  <span className="row" style={{ gap: 10 }}>{p.icon && <img src={p.icon} alt="" width={24} height={24} style={{ borderRadius: 6 }} />}<b>{p.name === "Mobile Wallet Adapter" ? "Wallet on this phone" : p.name}</b></span><span className="muted small">{busy === p.name ? "Approve in your wallet…" : "Connect"}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {mobile && !isWebShell() && !found.some((p) => p.name !== "Mobile Wallet Adapter") && (
          <>
            <p className="muted small">{found.length ? "Or open RiskPilot inside your wallet app:" : "A phone browser cannot see your wallet. Open RiskPilot inside your wallet app instead: it connects in one tap."}</p>
            <div className="col">
              {WALLETS.map((w) => (
                <a key={w.name} className="wallet-btn" href={w.browse(here, origin)}><b>Open in {w.name}</b><span className="muted small">↗</span></a>
              ))}
            </div>
          </>
        )}
        {found.length === 0 && !mobile && (
          <>
            <p className="muted small">No Solana wallet was found in this browser. If you have one, unlock it and reload this page. Otherwise install one:</p>
            <div className="col">
              {WALLETS.map((w) => (
                <a key={w.name} className="wallet-btn" href={w.install} target="_blank" rel="noreferrer"><b>Install {w.name}</b><span className="muted small">↗</span></a>
              ))}
            </div>
            <p className="muted small">Using an embedded or in-app browser (Telegram, X, an editor preview)? Open the page in Chrome, Brave, Edge or Firefox with the extension.</p>
          </>
        )}
        {err && <div className="hint warn">{err}</div>}
        <p className="muted small" style={{ marginBottom: 0 }}>RiskPilot never holds your keys: the wallet only shares your address, and you approve every transaction.</p>
      </div>
    </div>
  );
}

/** Reconnects silently on load when the user already approved this site in Phantom or Solflare. */
export async function eagerConnect(): Promise<{ p: Provider; owner: string } | null> {
  // Only wallets known to honour a silent connect, so no popup opens on page load.
  for (const p of providers().filter((x) => x.name === "Phantom" || x.name === "Solflare")) {
    try {
      const r = await p.connect({ onlyIfTrusted: true });
      const pk = r?.publicKey || p.publicKey;
      if (pk) return { p, owner: pk.toString() };
    } catch {}
  }
  return null;
}
