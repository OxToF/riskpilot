import { wallet } from "@/lib/data.ts";
import { json, bad } from "@/lib/http.ts";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: Request) {
  const owner = new URL(req.url).searchParams.get("owner") || "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(owner)) return bad("invalid Solana address");
  return json(() => wallet(owner), 0);
}
