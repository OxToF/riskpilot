import { loadSeries } from "@/lib/source.ts";
import { json, bad } from "@/lib/http.ts";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!/^[a-z0-9-]{1,80}$/.test(id)) return bad("invalid coin id");
  return json(() => loadSeries(id), 1800);
}
