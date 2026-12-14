import { checkRpcRequest } from "@/lib/rpc-proxy.ts";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const RPC = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";

export async function POST(req: Request) {
  const c = checkRpcRequest(await req.text());
  if (!c.ok) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: c.error } }, { status: 400 });
  try {
    const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: c.body, cache: "no-store" });
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "RPC unreachable" } }, { status: 502 });
  }
}
