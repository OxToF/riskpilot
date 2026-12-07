import { loadMarket } from "@/lib/source.ts";
import { json } from "@/lib/http.ts";
export const dynamic = "force-dynamic";
export async function GET() {
  return json(() => loadMarket(), 60);
}
