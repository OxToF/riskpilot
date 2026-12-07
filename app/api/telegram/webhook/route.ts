// Telegram webhook: one update per chat message. Always answers 200, otherwise
// Telegram retries the same update again and again.

import { handle } from "@/lib/telegram.ts";
import { appUrl, delSub, getSub, putSub, send } from "@/lib/telegram-io.ts";
import { isGone, loadData, sendCycle } from "@/lib/telegram-bot.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret && process.env.NODE_ENV === "production") return new Response("webhook secret not configured", { status: 503 });
  if (secret && req.headers.get("x-telegram-bot-api-secret-token") !== secret) return new Response("forbidden", { status: 403 });

  let update: any;
  try {
    update = await req.json();
  } catch {
    return new Response("ok");
  }
  const msg = update?.message;
  const chatId = Number(msg?.chat?.id);
  if (!msg?.text || !Number.isSafeInteger(chatId)) return new Response("ok");

  try {
    const before = await getSub(chatId);
    const out = handle(before, chatId, String(msg.text).slice(0, 500));
    if (out.remove) await delSub(chatId);
    if (out.text) await send(chatId, out.text);
    if (out.sub && out.cycle) {
      try {
        out.sub = await sendCycle(out.sub, await loadData(), appUrl(req));
      } catch (e: any) {
        await send(chatId, `Could not build the plan right now (${String(e?.message || "error").slice(0, 120)}). Try /now again in a minute.`);
      }
    }
    if (out.sub && !out.remove) await putSub(out.sub);
  } catch (e: any) {
    console.error("telegram webhook", e?.message);
    if (isGone(e)) await delSub(chatId).catch(() => {});
  }
  return new Response("ok");
}
