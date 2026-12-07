// One-time setup after deploying: points the bot's webhook at this deployment
// and registers the command menu. Call with: curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<app>/api/telegram/setup

import { appUrl, tg } from "@/lib/telegram-io.ts";
import { authorized } from "@/lib/telegram-bot.ts";

export const dynamic = "force-dynamic";

const COMMANDS = [
  ["now", "This cycle's plan, with the Blink to sign it"],
  ["settings", "Your current settings"],
  ["budget", "Base amount per cycle in USDC, e.g. /budget 200"],
  ["profile", "conservative, balanced or aggressive"],
  ["reserve", "Dry powder for dips, e.g. /reserve 800"],
  ["assets", "Target weights, e.g. /assets bitcoin:60,solana:40"],
  ["day", "Day of the weekly message, e.g. /day monday"],
  ["maxdev", "Max route deviation from CoinGecko in %"],
  ["done", "I signed the last cycle: update the reserve"],
  ["help", "How it works"],
  ["stop", "Unsubscribe"],
];

export async function POST(req: Request) {
  if (!authorized(req)) return new Response("unauthorized", { status: 401 });
  const url = appUrl(req);
  if (!url.startsWith("https://")) return Response.json({ error: `Telegram needs a public https URL, got "${url}". Set APP_URL.` }, { status: 400 });
  if (!process.env.TELEGRAM_WEBHOOK_SECRET) return Response.json({ error: "Set TELEGRAM_WEBHOOK_SECRET first." }, { status: 400 });
  const webhook = await tg("setWebhook", {
    url: `${url}/api/telegram/webhook`,
    secret_token: process.env.TELEGRAM_WEBHOOK_SECRET,
    allowed_updates: ["message"],
    drop_pending_updates: true,
  });
  const commands = await tg("setMyCommands", { commands: COMMANDS.map(([command, description]) => ({ command, description })) });
  const me = await tg("getMe", {});
  return Response.json({ webhook: `${url}/api/telegram/webhook`, ok: webhook.ok && commands.ok, bot: (me as any).result?.username ?? null });
}
