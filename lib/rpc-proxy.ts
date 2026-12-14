// Same-origin relay for the few RPC calls the browser makes after a swap.
// The public mainnet RPC answers 403 to any request carrying a browser Origin,
// and a provider key in NEXT_PUBLIC_ would be readable by everyone. The browser
// posts here instead; the server forwards to SOLANA_RPC_URL.

export const RPC_METHODS = new Set([
  "sendTransaction",
  "getSignatureStatuses",
  "getBlockHeight",
  "getTransaction",
  "getLatestBlockhash",
]);

export const MAX_RPC_BODY = 16_000; // a signed transaction is at most 1232 bytes, base64 ~1.7 KB

/** Returns the request to forward, or an error message. Single JSON-RPC calls only, no batches. */
export function checkRpcRequest(raw: string): { ok: true; body: string } | { ok: false; error: string } {
  if (raw.length > MAX_RPC_BODY) return { ok: false, error: "Request too large" };
  let req: any;
  try {
    req = JSON.parse(raw);
  } catch {
    return { ok: false, error: "Invalid JSON" };
  }
  if (!req || typeof req !== "object" || Array.isArray(req)) return { ok: false, error: "Single JSON-RPC requests only" };
  if (req.jsonrpc !== "2.0" || typeof req.method !== "string") return { ok: false, error: "Not a JSON-RPC 2.0 request" };
  if (!RPC_METHODS.has(req.method)) return { ok: false, error: `Method not allowed: ${req.method}` };
  if (req.params !== undefined && !Array.isArray(req.params)) return { ok: false, error: "params must be an array" };
  return { ok: true, body: JSON.stringify({ jsonrpc: "2.0", id: req.id ?? null, method: req.method, params: req.params ?? [] }) };
}
