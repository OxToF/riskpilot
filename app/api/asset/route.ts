import { assetDetail } from "@/lib/asset.ts";
import { json, bad } from "@/lib/http.ts";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!/^[a-z0-9-]{1,80}$/.test(id)) return bad("invalid coin id");
  return json(async () => {
    const d = await assetDetail(id);
    if (!d) throw Object.assign(new Error("asset not listed in RiskPilot"), { status: 404 });
    return d;
  }, 600);
}
