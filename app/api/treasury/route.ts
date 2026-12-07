import { loadTreasury } from "@/lib/source.ts";
import { json } from "@/lib/http.ts";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET() {
  return json(() => loadTreasury(), 600);
}
