// Network side of the Telegram bot: the Bot API and the subscriber store.
// Subscribers live in Redis over its REST API (Upstash, or Vercel's KV which is
// the same API). Without Redis credentials they live in memory, which is enough
// to try the bot locally but not for the scheduled messages on Vercel.

import type { Button, Sub } from "./telegram.ts";

const KEY = "riskpilot:tg:subs";
const redisUrl = () => process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
const redisToken = () => process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
export const storeKind = () => (redisUrl() && redisToken() ? "redis" : "memory");

const mem = ((globalThis as any).__rpSubs ??= new Map<number, Sub>()) as Map<number, Sub>;

export async function redis(cmd: (string | number)[]) {
  const r = await fetch(redisUrl(), {
    method: "POST",
    headers: { authorization: `Bearer ${redisToken()}`, "content-type": "application/json" },
    body: JSON.stringify(cmd),
    cache: "no-store",
  });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(`redis: ${j.error || r.status}`);
  return j.result;
}

export async function getSub(chatId: number): Promise<Sub | null> {
  if (storeKind() === "memory") return mem.get(chatId) ?? null;
  const v = await redis(["HGET", KEY, chatId]);
  return v ? (JSON.parse(v) as Sub) : null;
}

export async function putSub(s: Sub) {
  if (storeKind() === "memory") return void mem.set(s.chatId, s);
  await redis(["HSET", KEY, s.chatId, JSON.stringify(s)]);
}

export async function delSub(chatId: number) {
  if (storeKind() === "memory") return void mem.delete(chatId);
  await redis(["HDEL", KEY, chatId]);
}

export async function allSubs(): Promise<Sub[]> {
  if (storeKind() === "memory") return [...mem.values()];
  const flat: string[] = (await redis(["HGETALL", KEY])) || [];
  const out: Sub[] = [];
  for (let i = 1; i < flat.length; i += 2) out.push(JSON.parse(flat[i]));
  return out;
}

const token = () => process.env.TELEGRAM_BOT_TOKEN?.trim() || "";

/** Calls the Bot API. Without a token (local dev) it logs instead, so the flow can be tried offline. */
export async function tg(method: string, body: Record<string, unknown>) {
  if (!token()) {
    console.log(`[telegram dry-run] ${method}`, JSON.stringify(body));
    return { ok: true, dryRun: true };
  }
  const r = await fetch(`https://api.telegram.org/bot${token()}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const j = await r.json();
  if (!j.ok) throw Object.assign(new Error(`telegram ${method}: ${j.description}`), { code: j.error_code });
  return j;
}

export const send = (chatId: number, text: string, buttons: Button[][] = []) =>
  tg("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...(buttons.length ? { reply_markup: { inline_keyboard: buttons } } : {}),
  });

/** Public https origin of the app, used for the Blink links (Telegram refuses http and localhost). */
export function appUrl(req?: Request): string {
  const env = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  return (env || (req ? new URL(req.url).origin : "")).replace(/\/$/, "");
}
