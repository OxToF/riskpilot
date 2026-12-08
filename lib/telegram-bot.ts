// Glue between the bot logic, the market data and Telegram.

import { planFrom } from "./plan.ts";
import { loadCryptos, loadMarket, loadStocks } from "./source.ts";
import { blinkLinks, cycleText, paramsOf, type Sub } from "./telegram.ts";
import { send } from "./telegram-io.ts";
import { band } from "./indicators.ts";

export async function loadData() {
  const [market, stocks, cryptos] = await Promise.all([loadMarket(), loadStocks().catch(() => ({ rows: [] })), loadCryptos().catch(() => ({ rows: [] }))]);
  return { market, stocks, cryptos };
}

/** Sends the cycle to one subscriber and returns the subscription with the cycle recorded. */
export async function sendCycle(s: Sub, data: { market: any; stocks: any; cryptos?: any }, appUrl: string): Promise<Sub> {
  const p = paramsOf(s);
  const { plan, ok } = planFrom(p, data.market, data.stocks, data.cryptos);
  const { buttons } = blinkLinks(appUrl, p);
  await send(s.chatId, cycleText(s, plan, data.market.source?.mode === "snapshot"), plan.spend >= 1 ? buttons : buttons.slice(1).map((r) => r.slice(1)));
  const bands = Object.fromEntries(ok.map((a) => [a.h.id, band(a.view.score).label]));
  return { ...s, bands, last: { at: new Date().toISOString(), reserveAfter: plan.reserveAfter, spend: plan.spend } };
}

/** Telegram answers 403 when the user blocked the bot: that subscriber is gone. */
export const isGone = (e: any) => e?.code === 403 || (e?.code === 400 && /chat not found/i.test(e?.message || ""));

/** Bearer check for the cron and setup routes. Open only in local dev without a secret. */
export function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  return req.headers.get("authorization") === `Bearer ${secret}`;
}
