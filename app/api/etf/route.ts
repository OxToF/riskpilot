import { etfFlows } from "@/lib/etf.ts";
import { json } from "@/lib/http.ts";
export const dynamic = "force-dynamic";
export async function GET() {
  return json(() => etfFlows(), 1800);
}
