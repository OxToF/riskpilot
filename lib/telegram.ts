// Telegram bot logic, pure (no network, no storage) so it is unit-tested.
// The bot never holds keys or funds: it sends the cycle's plan with a link to
// the Blink, and the user signs in their own wallet.

import { PROFILES, type Plan, type Profile } from "./agent.ts";
import { band } from "./indicators.ts";
import { DEFAULT_WEIGHTS, parseWeights, toQuery, validate, type PlanParams } from "./plan.ts";

export type Sub = {
  chatId: number;
  budget: number;
  profile: Profile;
  reserve: number;
  w: string; // "bitcoin:50,solana:50"
  maxDev: number; // percent
  day: number; // 0 = Sunday ... 6 = Saturday, day of the weekly cycle message
  bands?: Record<string, string>; // last risk band seen per asset, for change alerts
  last?: { at: string; reserveAfter: number; spend: number }; // last cycle sent
};

export const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export const newSub = (chatId: number): Sub => ({ chatId, budget: 100, profile: "balanced", reserve: 0, w: DEFAULT_WEIGHTS, maxDev: 1.5, day: 1 });

export function paramsOf(s: Sub): PlanParams {
  const holdings = parseWeights(s.w);
  if (typeof holdings === "string") throw new Error(holdings);
  return { budget: s.budget, profile: s.profile, reserve: s.reserve, holdings, maxDev: s.maxDev / 100 };
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const $ = (n: number, d = 2) => `$${n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;

export const HELP = [
  "<b>RiskPilot</b> sizes a weekly DCA from CoinGecko market risk. You sign each buy in your own wallet: the bot holds no key and no funds.",
  "",
  "/now  this cycle's plan, with the Blink to sign it",
  "/settings  your current settings",
  "/budget 200  base amount per cycle, in USDC",
  "/profile conservative | balanced | aggressive",
  "/reserve 800  dry powder the agent may deploy on dips",
  "/assets bitcoin:50,jupiter-exchange-solana:20,sp500-xstock:30  target weights by CoinGecko id: BTC, ETH, SOL, Solana tokens (JUP, BONK, JTO…) and xStocks (sp500-xstock, tesla-xstock…)",
  "/day monday  day of the weekly message",
  "/maxdev 1.5  max route deviation from CoinGecko, in %",
  "/done  I signed the last cycle: set the reserve to what it left",
  "/stop  unsubscribe",
].join("\n");

export function settingsText(s: Sub): string {
  return [
    "<b>Your settings</b>",
    `Budget ${$(s.budget, 0)} every ${DAYS[s.day]}, ${PROFILES[s.profile].label}`,
    `Reserve ${$(s.reserve, 0)}, max route deviation ${s.maxDev}%`,
    `Assets ${esc(s.w)}`,
  ].join("\n");
}

export type Outcome = { sub: Sub | null; text?: string; cycle?: boolean; remove?: boolean };

/** Applies one chat message to the subscription. `sub` is null when the chat is not subscribed. */
export function handle(sub: Sub | null, chatId: number, input: string): Outcome {
  const [rawCmd, ...rest] = input.trim().split(/\s+/);
  const cmd = (rawCmd || "").toLowerCase().replace(/@.*$/, "");
  const arg = rest.join(" ").trim();

  if (cmd === "/start") {
    const s = sub ?? newSub(chatId);
    return { sub: s, text: `${sub ? "You are already subscribed." : `Subscribed. You will get the cycle every ${DAYS[s.day]}, and an alert when an asset changes risk band or drops 15% in a day.`}\n\n${HELP}`, cycle: true };
  }
  if (cmd === "/help") return { sub, text: HELP };
  if (!sub) return { sub, text: "Send /start to subscribe first." };
  if (cmd === "/stop") return { sub: null, remove: true, text: "Unsubscribed. Send /start to come back." };
  if (cmd === "/now") return { sub, cycle: true };
  if (cmd === "/settings") return { sub, text: settingsText(sub) };
  if (cmd === "/done") {
    if (!sub.last) return { sub, text: "No cycle sent yet: send /now first." };
    const s = { ...sub, reserve: Math.round(sub.last.reserveAfter * 100) / 100 };
    return { sub: s, text: `Reserve set to ${$(s.reserve)}, what the last cycle left if every buy was signed.` };
  }

  const num = Number(arg.replace(/[$,]/g, ""));
  let next: Sub | null = null;
  if (cmd === "/budget") next = { ...sub, budget: num };
  else if (cmd === "/reserve") next = { ...sub, reserve: num };
  else if (cmd === "/maxdev") next = { ...sub, maxDev: num };
  else if (cmd === "/profile") next = { ...sub, profile: arg.toLowerCase() as Profile };
  else if (cmd === "/day") {
    const d = DAYS.findIndex((x) => x.startsWith(arg.toLowerCase().slice(0, 3)));
    if (!arg || d < 0) return { sub, text: "Usage: /day monday" };
    next = { ...sub, day: d };
  } else if (cmd === "/assets") {
    const h = parseWeights(arg.toLowerCase().replace(/\s+/g, ""));
    if (typeof h === "string") return { sub, text: `${esc(h)}. Usage: /assets bitcoin:50,ethereum:20,solana:30` };
    next = { ...sub, w: arg.toLowerCase().replace(/\s+/g, ""), bands: {} };
  } else return { sub, text: `Unknown command.\n\n${HELP}` };

  if (!arg) return { sub, text: `Usage: ${cmd} <value>` };
  const err = validate({ budget: next.budget, reserve: next.reserve, profile: next.profile, maxDev: next.maxDev / 100 });
  if (err) return { sub, text: esc(err[0].toUpperCase() + err.slice(1)) + "." };
  return { sub: next, text: `Saved.\n\n${settingsText(next)}`, cycle: cmd === "/assets" };
}

export type Button = { text: string; url: string };

/** dial.to renders any Solana Action; Phantom's universal link opens it inside the wallet on a phone. */
export function blinkLinks(appUrl: string, p: PlanParams): { action: string; buttons: Button[][] } {
  const action = `${appUrl}/api/actions/dca?${toQuery(p)}`;
  if (!appUrl.startsWith("https://")) return { action, buttons: [] }; // Telegram only accepts public https links
  const dial = `https://dial.to/?action=solana-action:${encodeURIComponent(action)}`;
  return {
    action,
    buttons: [
      [{ text: "Sign in Phantom (phone)", url: `https://phantom.app/ul/browse/${encodeURIComponent(dial)}?ref=${encodeURIComponent(appUrl)}` }],
      [{ text: "Open the Blink", url: dial }, { text: "Open RiskPilot", url: `${appUrl}/#agent` }],
    ],
  };
}

export function cycleText(s: Sub, plan: Plan, snapshot: boolean): string {
  const buys = plan.orders.filter((o) => o.usd >= 1);
  const ratio = plan.spend / s.budget;
  const capped = plan.journal.some((j) => j.startsWith("Decide: wanted"));
  const hs = paramsOf(s).holdings;
  const base = Object.fromEntries(hs.map((h) => [h.id, s.budget * h.target])); // as in decide()
  const lines = [
    `<b>RiskPilot cycle: ${$(plan.spend)}</b> (${ratio.toFixed(2)}x your ${$(s.budget, 0)} base)`,
    "",
    ...plan.orders.map((o) => {
      const applied = o.usd / (base[o.id] || 1);
      const asks = Math.abs(applied - o.multiplier) > 0.01 ? ` (score asks ${o.multiplier.toFixed(2)}x)` : "";
      return `${o.usd >= 1 ? "•" : "◦"} <b>${esc(o.symbol)}</b> ${o.usd >= 1 ? $(o.usd) : "no buy"}  risk ${o.score.toFixed(0)}/100, ${band(o.score).label}, ${applied.toFixed(2)}x${asks}`;
    }),
    "",
    ratio > 1.005
      ? `Low risk: buying more than the base, drawing ${$(plan.spend - s.budget)} from the reserve.`
      : ratio < 0.995
        ? `Stretched market: buying less, ${$(s.budget - plan.spend)} goes to the reserve.`
        : capped
          ? "Low risk, but capped at the cash you have: the base amount."
          : "Neutral market: the base amount.",
    `Reserve after this cycle: ${$(plan.reserveAfter)}. Send /done once you have signed.`,
  ];
  if (capped) lines.push("The score asks for more than your cash: a larger /reserve lets the agent really buy the dip.");
  if (!buys.length) lines.push("Every asset is above the pause line: nothing to sign this cycle.");
  else lines.push(`Each route is checked against the CoinGecko price before you sign (max ${s.maxDev}% above).`);
  if (snapshot) lines.push("<i>Demo: scores come from a recorded CoinGecko snapshot.</i>");
  lines.push("<i>Market data: CoinGecko</i>");
  return lines.join("\n");
}

/** Daily check: risk band changes and 24h crashes on the user's assets. */
export function alertsFor(s: Sub, views: { id: string; symbol: string; score: number; change24h: number | null }[], crashPct = 15) {
  const bands: Record<string, string> = {};
  const lines: string[] = [];
  for (const v of views) {
    const b = band(v.score).label;
    bands[v.id] = b;
    const before = s.bands?.[v.id];
    if (before && before !== b) lines.push(`<b>${esc(v.symbol)}</b> moved from ${before} to ${b} (risk ${v.score.toFixed(0)}/100).`);
    if (v.change24h != null && v.change24h <= -crashPct) lines.push(`<b>${esc(v.symbol)}</b> is down ${Math.abs(v.change24h).toFixed(1)}% in 24h: the agent would buy half now, half next cycle.`);
  }
  return { bands, text: lines.length ? `<b>RiskPilot alert</b>\n\n${lines.join("\n")}\n\nSend /now for the updated plan.\n<i>Market data: CoinGecko</i>` : null };
}
