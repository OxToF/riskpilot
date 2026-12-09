// The Solana home feed: what the community talks about today. Memecoins, the
// ecosystem's biggest movers, the pools trending on-chain and the tokenized
// stocks that moved, all from CoinGecko (on-chain data via GeckoTerminal when
// no key is set). Read-only and informational: nothing here is a buy button.

import { cg, cgSafe, cgPlan } from "./cg.ts";

const STABLE = /usd|eur|dai|wrapped|staked|bridged|restaked/i;
const isStable = (c: any) => STABLE.test(`${c.symbol} ${c.name}`) || Math.abs((c.current_price ?? 0) - 1) < 0.03;

const row = (c: any) => ({
  id: c.id as string,
  symbol: String(c.symbol).toUpperCase(),
  name: String(c.name),
  image: c.image as string,
  price: c.current_price as number,
  change24h: (c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h) as number | null,
  change7d: (c.price_change_percentage_7d_in_currency ?? null) as number | null,
  marketCap: c.market_cap as number,
  volume24h: c.total_volume as number,
});

/** Pure: the best and worst 24h performers among coins big enough to matter. */
export function movers(list: any[], minCap = 50_000_000, n = 5) {
  const ok = list.filter((c) => !isStable(c) && (c.market_cap ?? 0) >= minCap && c.price_change_percentage_24h != null).map(row);
  const sorted = [...ok].sort((a, b) => (b.change24h ?? 0) - (a.change24h ?? 0));
  return { up: sorted.slice(0, n).filter((r) => (r.change24h ?? 0) > 0), down: sorted.slice(-n).reverse().filter((r) => (r.change24h ?? 0) < 0) };
}

/** Pure: trending pools reduced to one line per token, without the tiny or brand-new ones. */
export function trendingTokens(resp: any, now = Date.now(), n = 8) {
  const tokens = new Map<string, any>();
  for (const t of resp?.included || []) if (t.type === "token") tokens.set(t.id, t.attributes);
  const out: any[] = [];
  const seen = new Set<string>();
  for (const p of resp?.data || []) {
    const a = p.attributes || {};
    const tid = p.relationships?.base_token?.data?.id;
    const tok = tokens.get(tid);
    if (!tok || seen.has(tok.address)) continue;
    const cap = Number(a.market_cap_usd) || Number(a.fdv_usd) || 0;
    const liq = Number(a.reserve_in_usd) || 0;
    const ageDays = a.pool_created_at ? (now - Date.parse(a.pool_created_at)) / 86400_000 : null;
    // A consumer feed should not push a two-hour-old $200k token: keep what has some depth and history.
    if (cap < 5_000_000 || liq < 250_000 || (ageDays != null && ageDays < 3)) continue;
    if (/^(SOL|WSOL|USDC|USDT)$/i.test(tok.symbol)) continue;
    seen.add(tok.address);
    out.push({
      symbol: String(tok.symbol).toUpperCase(),
      name: tok.name,
      image: tok.image_url && !/missing/.test(tok.image_url) ? tok.image_url : null,
      coingeckoId: tok.coingecko_coin_id || null,
      mint: tok.address,
      price: Number(a.base_token_price_usd),
      change24h: Number(a.price_change_percentage?.h24),
      volume24h: Number(a.volume_usd?.h24),
      liquidityUsd: liq,
      marketCap: cap,
      ageDays,
    });
    if (out.length >= n) break;
  }
  return out;
}

export async function solanaHome() {
  const trendingPath = `/networks/solana/trending_pools?include=base_token&page=1`;
  const [memes, eco, trending] = await Promise.all([
    cgSafe<any[]>(`/coins/markets?vs_currency=usd&category=solana-meme-coins&order=market_cap_desc&per_page=30&price_change_percentage=24h,7d`, 300),
    cgSafe<any[]>(`/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=150&price_change_percentage=24h,7d`, 300),
    cgPlan() === "public"
      ? fetch(`https://api.geckoterminal.com/api/v2${trendingPath}`, { next: { revalidate: 300 } } as any).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      : cgSafe<any>(`/onchain${trendingPath}`, 300),
  ]);
  const memeRows = (memes || []).filter((c) => !isStable(c)).map(row);
  return {
    updatedAt: Date.now(),
    memes: memeRows.slice(0, 12),
    memeMood: memeRows.length ? memeRows.slice(0, 20).reduce((a, r) => a + (r.change24h ?? 0), 0) / Math.min(20, memeRows.length) : null,
    movers: movers(eco || []),
    trending: trendingTokens(trending),
  };
}
