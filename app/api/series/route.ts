import { loadCryptos, loadSeries, loadStocks } from "@/lib/source.ts";
import { CORE } from "@/lib/data.ts";
import { json, bad } from "@/lib/http.ts";
export const dynamic = "force-dynamic";

// Only assets the app lists: an open id would let anyone spend the CoinGecko quota.
async function listed(id: string) {
  if (CORE.some((c) => c.id === id)) return true;
  const [s, c] = await Promise.all([loadStocks().catch(() => ({ rows: [] })), loadCryptos().catch(() => ({ rows: [] }))]);
  return [...s.rows, ...c.rows].some((r: any) => r.id === id);
}

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!/^[a-z0-9-]{1,80}$/.test(id)) return bad("invalid coin id");
  if (!(await listed(id))) return bad("asset not listed in RiskPilot");
  return json(() => loadSeries(id), 1800);
}
