// Market context from free, keyless public sources, shown next to the CoinGecko
// data and always attributed: crypto Fear & Greed (alternative.me), options
// put/call ratios and implied volatility (Deribit), and headlines from public
// RSS feeds (titles and links only). Parsers are pure and unit-tested.

const UA = { "user-agent": "RiskPilot/1.0 (+https://github.com/OxToF/riskpilot)" };
const inNext = !!process.env.NEXT_RUNTIME;

async function get(url: string, revalidate: number, as: "json" | "text" = "json"): Promise<any> {
  const r = await fetch(url, { headers: UA, ...(inNext ? { next: { revalidate } } : {}), signal: AbortSignal.timeout(10_000) } as RequestInit);
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return as === "json" ? r.json() : r.text();
}
const safe = async <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

// --- Fear & Greed ----------------------------------------------------------

export function parseFearGreed(j: any) {
  const d = (j?.data || []) as { value: string; value_classification: string; timestamp: string }[];
  if (!d.length) return null;
  const pts = d.map((x) => ({ t: Number(x.timestamp) * 1000, v: Number(x.value), label: x.value_classification })).sort((a, b) => a.t - b.t);
  const now = pts[pts.length - 1];
  const at = (days: number) => pts[pts.length - 1 - days]?.v ?? null;
  return { value: now.v, label: now.label, yesterday: at(1), weekAgo: at(7), monthAgo: at(30), history: pts };
}

// --- Options (Deribit) -----------------------------------------------------

/** Put/call ratios from Deribit book summaries. `prefix` picks the underlying among USDC-settled options. */
export function putCall(rows: { instrument_name: string; open_interest?: number; volume?: number }[], prefix?: string) {
  let pOi = 0, cOi = 0, pV = 0, cV = 0, n = 0;
  for (const r of rows) {
    if (prefix && !r.instrument_name.startsWith(prefix)) continue;
    const put = r.instrument_name.endsWith("-P");
    if (!put && !r.instrument_name.endsWith("-C")) continue;
    n++;
    if (put) { pOi += r.open_interest || 0; pV += r.volume || 0; } else { cOi += r.open_interest || 0; cV += r.volume || 0; }
  }
  if (!n || !cOi) return null;
  return { oi: pOi / cOi, volume: cV ? pV / cV : null, contracts: n };
}

const DERIBIT = "https://www.deribit.com/api/v2/public";

export async function sentiment() {
  const now = Date.now();
  const dvol = (c: string) =>
    safe(get(`${DERIBIT}/get_volatility_index_data?currency=${c}&resolution=86400&start_timestamp=${now - 40 * 86400_000}&end_timestamp=${now}`, 1800)).then((j) => {
      const d = (j?.result?.data || []) as number[][];
      if (!d.length) return null;
      const close = d.map((x) => x[4]);
      return { value: close[close.length - 1], monthAvg: close.slice(-30).reduce((a, b) => a + b, 0) / Math.min(30, close.length) };
    });
  const book = (c: string) => safe(get(`${DERIBIT}/get_book_summary_by_currency?currency=${c}&kind=option`, 900)).then((j) => (j?.result || []) as any[]);
  const [fng, btc, eth, usdc, dBtc, dEth] = await Promise.all([
    safe(get("https://api.alternative.me/fng/?limit=31", 1800)).then(parseFearGreed),
    book("BTC"),
    book("ETH"),
    book("USDC"),
    dvol("BTC"),
    dvol("ETH"),
  ]);
  return {
    updatedAt: now,
    fearGreed: fng,
    options: {
      BTC: btc ? { ...putCall(btc), iv: dBtc } : null,
      ETH: eth ? { ...putCall(eth), iv: dEth } : null,
      SOL: usdc ? { ...putCall(usdc, "SOL_USDC-"), iv: null } : null,
    } as Record<string, null | { oi?: number; volume?: number | null; contracts?: number; iv: { value: number; monthAvg: number } | null }>,
  };
}

// --- News (RSS) ------------------------------------------------------------

const FEEDS = [
  { source: "Cointelegraph", url: "https://cointelegraph.com/rss" },
  { source: "Decrypt", url: "https://decrypt.co/feed" },
  { source: "The Block", url: "https://www.theblock.co/rss.xml" },
  { source: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss/" },
];

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .trim();

/** Which core assets a headline is about. Tickers are matched in capitals only ("sol" is also a word). */
export function tagAssets(title: string): string[] {
  const tags: string[] = [];
  if (/\bbitcoin\b/i.test(title) || /\bBTC\b/.test(title)) tags.push("BTC");
  if (/\bether(eum)?\b/i.test(title) || /\bETH\b/.test(title)) tags.push("ETH");
  if (/\bsolana\b/i.test(title) || /\bSOL\b/.test(title)) tags.push("SOL");
  return tags;
}

export type NewsItem = { title: string; link: string; source: string; t: number; assets: string[] };

export function parseRss(xml: string, source: string): NewsItem[] {
  const out: NewsItem[] = [];
  for (const m of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)) {
    const it = m[1];
    const title = decode(it.match(/<title\b[^>]*>([\s\S]*?)<\/title>/)?.[1] || "");
    const link = decode(it.match(/<link\b[^>]*>([\s\S]*?)<\/link>/)?.[1] || "");
    const t = Date.parse(decode(it.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || ""));
    if (!title || !/^https:\/\//.test(link)) continue;
    out.push({ title, link, source, t: Number.isFinite(t) ? t : 0, assets: tagAssets(title) });
  }
  return out;
}

/** Newest first, near-duplicate titles across outlets collapsed. */
export function mergeNews(lists: NewsItem[][], limit = 40): NewsItem[] {
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(" ").filter((w) => w.length > 3).slice(0, 6).join(" ");
  const seen = new Set<string>();
  return lists
    .flat()
    .sort((a, b) => b.t - a.t)
    .filter((n) => {
      const k = key(n.title);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, limit);
}

export async function news() {
  const lists = await Promise.all(FEEDS.map((f) => safe(get(f.url, 600, "text")).then((x) => (x ? parseRss(x, f.source) : []))));
  return { updatedAt: Date.now(), sources: FEEDS.filter((_, k) => lists[k].length).map((f) => f.source), items: mergeNews(lists) };
}
