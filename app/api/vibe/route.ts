import { counts, vote } from "@/lib/vibe.ts";
import { createHash } from "node:crypto";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return Response.json(await counts(), { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
}

export async function POST(req: Request) {
  let body: any = {};
  try { body = await req.json(); } catch {}
  const v = body.vote;
  const device = String(body.device || "");
  if ((v !== "bull" && v !== "bear") || !/^[a-z0-9-]{16,64}$/i.test(device)) return Response.json({ error: "bad vote" }, { status: 400 });
  // Only a hash of the IP is stored, and only for two days.
  const ip = createHash("sha256").update((req.headers.get("x-forwarded-for") || "").split(",")[0].trim() + "rp").digest("hex").slice(0, 16);
  try {
    const ok = await vote(v, device, ip);
    return Response.json({ ok, ...(await counts()) });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
}
