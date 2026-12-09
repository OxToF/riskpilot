// US spot ETF flows (BTC, ETH, SOL) from SoSoValue's API. CoinGecko has no ETF
// flow endpoint, so this is the one source with a key of its own; without
// SOSOVALUE_API_KEY the section simply says it is not connected.

const BASE = "https://openapi.sosovalue.com/openapi/v1";
export const ETF_ASSETS = ["BTC", "ETH", "SOL"] as const;

export type EtfDay = { date: string; netInflow: number; valueTraded: number; netAssets: number; cumNetInflow: number };

/** Pure: the API's rows (newest first) -> oldest-first days plus the headline numbers. */
export function summarize(rows: any[]) {
  const days: EtfDay[] = (Array.isArray(rows) ? rows : [])
    .map((r) => ({ date: String(r.date), netInflow: Number(r.total_net_inflow), valueTraded: Number(r.total_value_traded), netAssets: Number(r.total_net_assets), cumNetInflow: Number(r.cum_net_inflow) }))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && Number.isFinite(d.netInflow))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (!days.length) return null;
  const last = days[days.length - 1];
  const sum = (n: number) => days.slice(-n).reduce((a, d) => a + d.netInflow, 0);
  let streak = 0;
  for (let i = days.length - 1; i >= 0 && Math.sign(days[i].netInflow) === Math.sign(last.netInflow) && last.netInflow !== 0; i--) streak++;
  return { last, week: sum(5), month: sum(days.length), streak, days };
}

export async function etfFlows() {
  const key = process.env.SOSOVALUE_API_KEY?.trim();
  if (!key) return { configured: false as const, assets: {} };
  const out: Record<string, ReturnType<typeof summarize>> = {};
  await Promise.all(
    ETF_ASSETS.map(async (s) => {
      try {
        const r = await fetch(`${BASE}/etfs/summary-history?symbol=${s}&country_code=US&limit=30`, { headers: { "x-soso-api-key": key, accept: "application/json" }, next: { revalidate: 3600 } } as any);
        const j = await r.json();
        out[s] = r.ok ? summarize(Array.isArray(j) ? j : j?.data) : null;
      } catch {
        out[s] = null;
      }
    }),
  );
  return { configured: true as const, updatedAt: Date.now(), assets: out };
}
