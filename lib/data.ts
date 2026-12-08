// Server-side data assembly. Each function maps to one API route and returns
// plain JSON already shaped for the UI, so the browser never sees the API key
// and never re-derives numbers differently from the server.

import { cg, cgSafe, cgPlan } from "./cg.ts";
import { aggregateFunding, riskScore, realizedVol, var95, maxDrawdown, logReturns, stdev } from "./indicators.ts";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";

/** Core assets and the Solana mint the agent buys for each (bridged BTC/ETH). */
export const CORE = [
  { id: "bitcoin", symbol: "BTC", name: "Bitcoin", mint: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", decimals: 8, via: "cbBTC" },
  { id: "ethereum", symbol: "ETH", name: "Ether", mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", decimals: 8, via: "Wormhole ETH" },
  { id: "solana", symbol: "SOL", name: "Solana", mint: WSOL_MINT, decimals: 9, via: "SOL" },
];

const HISTORY_DAYS = () => (cgPlan() === "pro" ? 1095 : 365);

export type Series = { t: number[]; p: number[]; v: number[] };

export async function series(id: string): Promise<Series> {
  const d = await cg<{ prices: [number, number][]; total_volumes: [number, number][] }>(
    `/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${HISTORY_DAYS()}&interval=daily`,
    3600,
  );
  // CoinGecko appends a live "now" point after the last daily close: drop it so every step is one day.
  const prices = d.prices.slice();
  const vols = d.total_volumes.slice();
  if (prices.length > 2 && prices[prices.length - 1][0] - prices[prices.length - 2][0] < 86_000_000) {
    prices.pop(); // the live point is the last one; the daily close before it stays
    vols.pop();
  }
  return { t: prices.map((x) => x[0]), p: prices.map((x) => x[1]), v: vols.map((x) => x[1]) };
}

function avg(a: number[]) {
  return a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
}

export async function market() {
  const ids = CORE.map((c) => c.id).join(",");
  const [global, markets, deriv, ...hist] = await Promise.all([
    cgSafe(`/global`, 300),
    cg<any[]>(`/coins/markets?vs_currency=usd&ids=${ids}&price_change_percentage=24h,7d,30d`, 120),
    cgSafe<any[]>(`/derivatives?coin_ids=${ids}&contract_type=perpetual&order=open_interest_desc&per_page=250`, 300),
    ...CORE.map((c) => series(c.id)),
  ]);

  const assets = CORE.map((c, k) => {
    const m = markets.find((x) => x.id === c.id) || {};
    const s = hist[k] as Series;
    // Score on closes plus today's live price so the number matches the ticker.
    const p = [...s.p, m.current_price ?? s.p[s.p.length - 1]];
    const i = p.length - 1;
    const perps = (deriv || []).filter((d) => d.coin_id === c.id && d.contract_type === "perpetual");
    const funding = aggregateFunding(perps);
    const r = riskScore(p, i, funding?.annual ?? null);
    const v7 = avg(s.v.slice(-7));
    const v30 = avg(s.v.slice(-30));
    const basisW = perps.reduce((a, d) => a + (Number(d.open_interest) || 0), 0);
    const basis = basisW ? perps.reduce((a, d) => a + (Number(d.basis) || 0) * (Number(d.open_interest) || 0), 0) / basisW : null;
    return {
      ...c,
      image: m.image,
      price: m.current_price,
      change24h: m.price_change_percentage_24h_in_currency ?? m.price_change_percentage_24h,
      change7d: m.price_change_percentage_7d_in_currency,
      change30d: m.price_change_percentage_30d_in_currency,
      marketCap: m.market_cap,
      volume24h: m.total_volume,
      ath: m.ath,
      athChange: m.ath_change_percentage,
      volumeTrend: v30 ? v7 / v30 - 1 : null,
      risk: { score: r.score, band: r.band, components: r.components },
      vol30: realizedVol(p, i),
      var95: var95(p, i),
      maxDD1y: maxDrawdown(p.slice(-365)),
      funding: funding ? { per8h: funding.per8h, annual: funding.annual, oi: funding.oi } : null,
      basis,
      venues: perps.slice(0, 8).map((d) => ({
        market: d.market,
        symbol: d.symbol,
        funding: Number(d.funding_rate) / 100,
        oi: Number(d.open_interest),
        volume: Number(d.volume_24h),
        basis: Number(d.basis),
      })),
      series: { t: s.t, p: s.p, v: s.v },
    };
  });

  const g = global?.data;
  const pct = g?.market_cap_percentage || {};
  return {
    plan: cgPlan(),
    updatedAt: Date.now(),
    global: g && {
      marketCap: g.total_market_cap?.usd,
      volume: g.total_volume?.usd,
      mcapChange24h: g.market_cap_change_percentage_24h_usd,
      btcDominance: pct.btc,
      ethDominance: pct.eth,
      stableShare: (pct.usdt || 0) + (pct.usdc || 0),
    },
    assets,
  };
}

// ---------------------------------------------------------------------------
// Institutional flows: corporate + government treasuries (CoinGecko has no
// spot-ETF flow endpoint, so we use the treasury dataset and say so).

const TREASURY_COINS = ["bitcoin", "ethereum", "solana"] as const;

export async function treasury() {
  const lists = await Promise.all(
    TREASURY_COINS.flatMap((coin) => [
      cgSafe<any>(`/companies/public_treasury/${coin}`, 3600),
      cgSafe<any>(`/governments/public_treasury/${coin}`, 3600),
    ]),
  );
  const coins = TREASURY_COINS.map((coin, k) => {
    const comp = lists[k * 2];
    const gov = lists[k * 2 + 1];
    const companies = (comp?.companies || []) as any[];
    // Only holders with a disclosed cost basis count towards P&L, or missing costs would read as pure profit.
    const known = companies.filter((c) => c.total_entry_value_usd > 0 && c.total_current_value_usd > 0);
    const entry = known.reduce((a, c) => a + c.total_entry_value_usd, 0);
    const current = known.reduce((a, c) => a + c.total_current_value_usd, 0);
    return {
      coin,
      companies: {
        holdings: comp?.total_holdings ?? null,
        valueUsd: comp?.total_value_usd ?? null,
        dominance: comp?.market_cap_dominance ?? null,
        count: companies.length,
        unrealizedPnl: entry ? current - entry : null,
        // Share of corporate holders sitting under their cost basis: a stress gauge for forced selling.
        underwaterShare: known.length ? known.filter((c) => c.total_current_value_usd < c.total_entry_value_usd).length / known.length : null,
        knownCost: known.length,
        top: companies.slice(0, 8).map((c) => ({
          name: c.name,
          symbol: c.symbol,
          country: c.country,
          holdings: c.total_holdings,
          valueUsd: c.total_current_value_usd,
          entryUsd: c.total_entry_value_usd,
          supplyPct: c.percentage_of_total_supply,
        })),
      },
      governments: {
        holdings: gov?.total_holdings ?? null,
        valueUsd: gov?.total_value_usd ?? null,
        count: (gov?.governments || []).length,
      },
    };
  });

  // Recent buys/sells by the largest holders, from the transaction history endpoint.
  const entities = await cgSafe<any[]>(`/entities/list?entity_type=company&per_page=250`, 86400);
  const bySymbol = new Map<string, string>();
  (entities || []).forEach((e) => e.symbol && bySymbol.set(String(e.symbol).toUpperCase(), e.id));
  const leaders: { name: string; id: string }[] = [];
  for (const c of coins) for (const t of c.companies.top.slice(0, 3)) {
    const id = bySymbol.get(String(t.symbol || "").toUpperCase());
    if (id && !leaders.find((l) => l.id === id)) leaders.push({ name: t.name, id });
  }
  const tx = await Promise.all(
    leaders.slice(0, 8).map((l) => cgSafe<any>(`/public_treasury/${encodeURIComponent(l.id)}/transaction_history?per_page=8`, 3600)),
  );
  // Spot price per coin from the treasury totals, to value transactions reported without a USD amount.
  const px: Record<string, number> = {};
  coins.forEach((c) => c.companies.holdings && c.companies.valueUsd && (px[c.coin] = c.companies.valueUsd / c.companies.holdings));
  const ms = (d: number) => (d > 1e12 ? d : d * 1000); // the API has returned both seconds and milliseconds
  const since = Date.now() - 90 * 86400_000;
  const feed = tx
    .flatMap((r, k) => ((r?.transactions || []) as any[]).map((t) => ({ ...t, entity: leaders[k].name, date: ms(t.date) })))
    .filter((t) => t.date >= since)
    .sort((a, b) => b.date - a.date)
    .slice(0, 25)
    .map((t) => {
      const reported = Number(t.transaction_value_usd) || 0;
      const estimated = !reported && px[t.coin_id] ? Math.abs(t.holding_net_change) * px[t.coin_id] : 0;
      return {
        date: t.date,
        entity: t.entity,
        coin: t.coin_id,
        type: t.type,
        amount: t.holding_net_change,
        usd: reported || estimated,
        usdEstimated: !reported && !!estimated,
        balance: t.holding_balance,
        source: t.source_url,
      };
    });
  const net30: Record<string, number> = {};
  const cut30 = Date.now() - 30 * 86400_000;
  for (const f of feed) if (f.date >= cut30) net30[f.coin] = (net30[f.coin] || 0) + (f.type === "sell" ? -1 : 1) * Math.abs(f.usd || 0);
  return { updatedAt: Date.now(), coins, feed, net30 };
}

// ---------------------------------------------------------------------------
// Tokenized stocks & ETFs on Solana (xStocks).

let platformMap: Promise<Map<string, string>> | null = null;
let platformAt = 0;
/** coingecko id -> Solana mint, from /coins/list?include_platform=true (one call, cached a day). */
export function solanaMints(): Promise<Map<string, string>> {
  if (!platformMap || Date.now() - platformAt > 86400_000) {
    platformAt = Date.now();
    platformMap = cg<any[]>(`/coins/list?include_platform=true`, 86400)
      .then((l) => {
        const m = new Map<string, string>();
        for (const c of l) if (c.platforms?.solana) m.set(c.id, c.platforms.solana);
        return m;
      })
      .catch((e) => {
        platformMap = null;
        throw e;
      });
  }
  return platformMap;
}

export async function onchainTokens(mints: string[]) {
  const out = new Map<string, { price: number; reserve: number; volume24h: number; decimals: number; symbol: string; name: string }>();
  for (let k = 0; k < mints.length; k += 30) {
    const chunk = mints.slice(k, k + 30);
    // CoinGecko on-chain needs a key; without one, fall back to GeckoTerminal's public API (same CoinGecko on-chain data).
    const r =
      cgPlan() === "public"
        ? await fetch(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/multi/${chunk.join(",")}`, { next: { revalidate: 300 } } as any)
            .then((x) => (x.ok ? x.json() : null))
            .catch(() => null)
        : await cgSafe<any>(`/onchain/networks/solana/tokens/multi/${chunk.join(",")}`, 300);
    for (const d of r?.data || []) {
      const a = d.attributes || {};
      out.set(a.address, {
        price: Number(a.price_usd),
        reserve: Number(a.total_reserve_in_usd),
        volume24h: Number(a.volume_usd?.h24),
        decimals: Number(a.decimals),
        symbol: a.symbol,
        name: a.name,
      });
    }
  }
  return out;
}

export async function stocks() {
  const [list, rwas, mints] = await Promise.all([
    cg<any[]>(`/coins/markets?vs_currency=usd&category=xstocks-ecosystem&order=volume_desc&per_page=40&price_change_percentage=24h,7d`, 300),
    cgSafe<any[]>(`/rwas/markets?per_page=250`, 600),
    solanaMints().catch(() => new Map<string, string>()),
  ]);
  const withMint = list.map((c) => ({ c, mint: mints.get(c.id) || null }));
  const onchain = await onchainTokens(withMint.filter((x) => x.mint).map((x) => x.mint!));
  const rwaBySymbol = new Map<string, any>();
  for (const r of rwas || []) rwaBySymbol.set(String(r.symbol).toLowerCase(), r);

  const rows = withMint.map(({ c, mint }) => {
    const oc = mint ? onchain.get(mint) : undefined;
    const under = String(c.symbol).toLowerCase().replace(/x$/, "");
    const rwa = rwaBySymbol.get(under);
    const ref = rwa?.tokenized_market_data?.current_price;
    return {
      id: c.id,
      symbol: String(c.symbol).toUpperCase().replace(/X$/, "x"),
      name: String(c.name).replace(/ ?xStock$/i, ""),
      image: c.image,
      price: c.current_price,
      change24h: c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h,
      change7d: c.price_change_percentage_7d_in_currency,
      volume24h: c.total_volume,
      marketCap: c.market_cap,
      mint,
      decimals: oc?.decimals ?? null,
      onchainPrice: oc?.price ?? null,
      liquidityUsd: oc?.reserve ?? null,
      onchainVolume24h: oc?.volume24h ?? null,
      assetType: rwa?.asset_type ?? null,
      // Premium vs the all-issuer tokenized reference price for the same underlying.
      refPrice: ref ?? null,
      premium: ref && oc?.price ? oc.price / ref - 1 : ref && c.current_price ? c.current_price / ref - 1 : null,
    };
  });
  return { updatedAt: Date.now(), rows };
}

// ---------------------------------------------------------------------------
// Other cryptos the agent can buy: the largest coins by market cap that have a
// Solana mint on CoinGecko and enough on-chain liquidity to route a buy.

const SKIP = /usd|eur|dai|wrapped|staked|bridged|liquid staking|restaked|bitcoin|ether|solana|xstock/i;

export async function cryptos() {
  const core = new Set(CORE.map((c) => c.id));
  const [list, mints] = await Promise.all([
    cg<any[]>(`/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&price_change_percentage=24h,7d`, 600),
    solanaMints(),
  ]);
  const picked = list
    .filter((c) => !core.has(c.id) && !SKIP.test(`${c.symbol} ${c.name}`) && mints.get(c.id))
    // Stablecoins are what the agent pays with, not what it buys.
    .filter((c) => !(Math.abs((c.current_price ?? 0) - 1) < 0.03))
    .map((c) => ({ c, mint: mints.get(c.id)! }));
  const onchain = await onchainTokens(picked.map((x) => x.mint));
  const rows = picked
    .map(({ c, mint }) => {
      const oc = onchain.get(mint);
      return {
        id: c.id as string,
        symbol: String(c.symbol).toUpperCase(),
        name: String(c.name),
        image: c.image as string,
        price: c.current_price as number,
        change24h: (c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h) as number | null,
        change7d: c.price_change_percentage_7d_in_currency as number | null,
        marketCap: c.market_cap as number,
        mint,
        decimals: oc?.decimals ?? null,
        liquidityUsd: oc?.reserve ?? null,
      };
    })
    // Only what a USDC buy can actually be routed into without moving the price.
    .filter((r) => r.decimals != null && (r.liquidityUsd ?? 0) >= 250_000)
    .slice(0, 40);
  return { updatedAt: Date.now(), rows };
}

// ---------------------------------------------------------------------------
// Wallet: Solana RPC balances priced and risk-scored with CoinGecko.

const RPC = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const TOKEN_PROGRAMS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];
const STABLES = new Set([USDC_MINT, "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA"]);

async function rpc(method: string, params: unknown[]) {
  const r = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
  });
  const j = await r.json();
  if (j.error) throw new Error(`RPC ${method}: ${j.error.message}`);
  return j.result;
}

export async function wallet(owner: string) {
  const [lamports, ...accs] = await Promise.all([
    rpc("getBalance", [owner, { commitment: "confirmed" }]),
    ...TOKEN_PROGRAMS.map((pid) => rpc("getTokenAccountsByOwner", [owner, { programId: pid }, { encoding: "jsonParsed", commitment: "confirmed" }])),
  ]);
  const bal = new Map<string, number>();
  bal.set(WSOL_MINT, lamports.value / 1e9);
  for (const a of accs) for (const v of a.value) {
    const info = v.account.data.parsed.info;
    const ui = Number(info.tokenAmount.uiAmountString);
    if (ui > 0) bal.set(info.mint, (bal.get(info.mint) || 0) + ui);
  }
  const mints = [...bal.keys()].slice(0, 90);
  const oc = await onchainTokens(mints);
  const idByMint = new Map<string, string>();
  try {
    for (const [id, m] of await solanaMints()) idByMint.set(m, id);
  } catch {}
  idByMint.set(WSOL_MINT, "solana");

  const positions = mints
    .map((mint) => {
      const o = oc.get(mint);
      const amount = bal.get(mint)!;
      const price = o?.price ?? 0;
      return {
        mint,
        symbol: mint === WSOL_MINT ? "SOL" : o?.symbol || mint.slice(0, 4) + "…",
        name: mint === WSOL_MINT ? "Solana" : o?.name || "Unknown token",
        amount,
        price,
        value: amount * price,
        liquidityUsd: o?.reserve ?? null,
        stable: STABLES.has(mint),
        coingeckoId: idByMint.get(mint) || null,
      };
    })
    .filter((p) => p.value >= 0.5)
    .sort((a, b) => b.value - a.value);

  const total = positions.reduce((a, p) => a + p.value, 0);
  const weights = positions.map((p) => (total ? p.value / total : 0));
  const hhi = weights.reduce((a, w) => a + w * w, 0);
  const stableShare = positions.filter((p) => p.stable).reduce((a, p) => a + p.value, 0) / (total || 1);
  // "Thin" = you would be more than 2 % of the on-chain liquidity if you had to exit.
  const thin = positions.filter((p) => !p.stable && (p.liquidityUsd == null || p.value > p.liquidityUsd * 0.02));
  const thinShare = thin.reduce((a, p) => a + p.value, 0) / (total || 1);

  // Historical portfolio VaR from CoinGecko daily history of the priced, non-stable holdings.
  const risky = positions.filter((p) => !p.stable && p.coingeckoId).slice(0, 8);
  const hist = await Promise.all(risky.map((p) => series(p.coingeckoId!).catch(() => null)));
  let pVar: number | null = null;
  let pVol: number | null = null;
  const usable = risky.map((p, k) => ({ p, s: hist[k] })).filter((x) => x.s && x.s.p.length > 60);
  if (usable.length) {
    const L = Math.min(...usable.map((x) => x.s!.p.length), 366);
    const rets: number[] = [];
    for (let d = 1; d < L; d++) {
      let r = 0;
      for (const x of usable) {
        const s = x.s!.p.slice(-L);
        r += (x.p.value / total) * (s[d] / s[d - 1] - 1);
      }
      rets.push(r);
    }
    const sorted = [...rets].sort((a, b) => a - b);
    pVar = -sorted[Math.floor(sorted.length * 0.05)];
    pVol = stdev(rets) * Math.sqrt(365);
  }
  const unpricedShare = positions.filter((p) => !p.stable && !p.coingeckoId).reduce((a, p) => a + p.value, 0) / (total || 1);

  return {
    owner,
    total,
    positions,
    risk: { hhi, stableShare, thinShare, var95: pVar, var95Usd: pVar != null ? pVar * total : null, vol: pVol, unpricedShare },
  };
}

export { logReturns };
