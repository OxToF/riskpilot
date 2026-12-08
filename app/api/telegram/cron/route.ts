// Daily job (vercel.json). On each subscriber's day: the full cycle with the
// Blink to sign it. Other days: a message only if an asset changed risk band
// or crashed 15% in 24h.

import { alertsFor, paramsOf } from "@/lib/telegram.ts";
import { allSubs, appUrl, delSub, putSub, send } from "@/lib/telegram-io.ts";
import { authorized, isGone, loadData, sendCycle } from "@/lib/telegram-bot.ts";
import { planFrom } from "@/lib/plan.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  if (!authorized(req)) return new Response("unauthorized", { status: 401 });
  const data = await loadData();
  const today = new Date().getUTCDay();
  const force = new URL(req.url).searchParams.get("force") === "cycle";
  const out = { subscribers: 0, cycles: 0, alerts: 0, removed: 0, errors: 0 };
  for (const s of await allSubs()) {
    out.subscribers++;
    try {
      if (force || s.day === today) {
        await putSub(await sendCycle(s, data, appUrl(req)));
        out.cycles++;
      } else {
        const { ok } = planFrom(paramsOf(s), data.market, data.stocks, data.cryptos);
        const a = alertsFor(s, ok.map((x) => x.view));
        if (a.text) {
          await send(s.chatId, a.text);
          out.alerts++;
        }
        await putSub({ ...s, bands: a.bands });
      }
    } catch (e: any) {
      if (isGone(e)) {
        await delSub(s.chatId);
        out.removed++;
      } else {
        out.errors++;
        console.error("telegram cron", s.chatId, e?.message);
      }
    }
    await new Promise((r) => setTimeout(r, 40)); // stay well under Telegram's 30 messages/s
  }
  return Response.json(out);
}
