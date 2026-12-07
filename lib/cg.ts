// Server-side CoinGecko client: the API key never reaches the browser.
// - plan "pro"   -> pro-api.coingecko.com + x-cg-pro-api-key  (Analyst / Lite / Pro)
// - plan "demo"  -> api.coingecko.com     + x-cg-demo-api-key
// - no key       -> api.coingecko.com keyless (dev only, heavily rate limited)
// Every response is cached in memory with a TTL and identical in-flight
// requests are shared, so a page load never fans out duplicate calls.

type Entry = { at: number; ttl: number; data: unknown };
const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();

const KEY = process.env.COINGECKO_API_KEY?.trim() || "";
const PLAN = (process.env.COINGECKO_API_PLAN || "pro").toLowerCase();
const IS_PRO = !!KEY && PLAN !== "demo";
const BASE = IS_PRO ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";

// Keyless and Demo access share low per-minute limits: space calls out.
const MIN_GAP_MS = IS_PRO ? 0 : KEY ? 2100 : 6500;
let nextSlot = 0;
async function throttle() {
  if (!MIN_GAP_MS) return;
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + MIN_GAP_MS;
  if (wait) await new Promise((r) => setTimeout(r, wait));
}

export function cgPlan() {
  return IS_PRO ? "pro" : KEY ? "demo" : "public";
}

export class CgError extends Error {
  status: number;
  constructor(status: number, msg: string) {
    super(msg);
    this.status = status;
  }
}

export async function cg<T = any>(path: string, ttlSec = 120): Promise<T> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < hit.ttl * 1000) return hit.data as T;
  const running = inflight.get(path);
  if (running) return running as Promise<T>;

  const p = (async () => {
    const headers: Record<string, string> = { accept: "application/json" };
    if (KEY) headers[IS_PRO ? "x-cg-pro-api-key" : "x-cg-demo-api-key"] = KEY;
    let lastErr: unknown;
    for (let attempt = 0; attempt < 4; attempt++) {
      await throttle();
      try {
        // Inside Next.js, also use its persistent data cache so every serverless
        // instance shares responses (the in-memory map only lives per instance).
        // Responses over Next's 2 MB item limit (coins/list) simply stay in memory.
        const init: RequestInit & { next?: { revalidate: number } } = process.env.NEXT_RUNTIME
          ? { headers, cache: "force-cache", next: { revalidate: ttlSec } }
          : { headers };
        const res = await fetch(BASE + path, init);
        if (res.status === 429) {
          lastErr = new CgError(429, "CoinGecko rate limit");
          await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
          continue;
        }
        if (!res.ok) throw new CgError(res.status, `CoinGecko ${res.status} on ${path.split("?")[0]}`);
        const data = await res.json();
        cache.set(path, { at: Date.now(), ttl: ttlSec, data });
        return data;
      } catch (e) {
        lastErr = e;
        if (e instanceof CgError && e.status !== 429 && e.status < 500) break;
      }
    }
    // Serve stale data rather than nothing when the API is briefly unavailable.
    if (hit) return hit.data;
    throw lastErr;
  })();
  inflight.set(path, p);
  try {
    return (await p) as T;
  } finally {
    inflight.delete(path);
  }
}

/** Run a call and return null instead of throwing (for optional panels). */
export async function cgSafe<T = any>(path: string, ttlSec = 120): Promise<T | null> {
  try {
    return await cg<T>(path, ttlSec);
  } catch {
    return null;
  }
}
