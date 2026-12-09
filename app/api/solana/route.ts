import { solanaHome } from "@/lib/solana-home.ts";
import { json } from "@/lib/http.ts";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET() {
  return json(() => solanaHome(), 300);
}
