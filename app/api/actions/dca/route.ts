// Solana Action (Blink) for one DCA cycle.
// GET  -> this cycle's plan, one button per order, sized by the live risk score
// POST -> a Jupiter swap transaction for the chosen order, built for the
//         signer's account, after checking the route price against CoinGecko.
// Spec: https://solana.com/docs/advanced/actions

import { PROFILES } from "@/lib/agent.ts";
import { dataMode, loadCryptos, loadMarket, loadStocks } from "@/lib/source.ts";
import { cgSafe } from "@/lib/cg.ts";
import { parseParams, planFrom, type PlanParams } from "@/lib/plan.ts";
import { checkQuote, checkSwapTx, feeBps, feeSwapFields, outBeforeFee, quoteQuery } from "@/lib/txcheck.ts";
import { VersionedTransaction } from "@solana/web3.js";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const JUP = process.env.NEXT_PUBLIC_JUPITER_API || "https://lite-api.jup.ag/swap/v1";
const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": "2.4",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });
const fail = (message: string, status = 400) => reply({ message }, status);
const parse = (url: URL) => parseParams(url.searchParams);

async function context(p: PlanParams) {
  const [m, st, cr] = await Promise.all([loadMarket(), loadStocks().catch(() => ({ rows: [] })), loadCryptos().catch(() => ({ rows: [] }))]);
  return planFrom(p, m, st, cr);
}

export async function OPTIONS() {
  return new Response(null, { headers: HEADERS });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const p = parse(url);
  if (typeof p === "string") return fail(p);
  try {
    const { ok, plan, source } = await context(p);
    const qs = url.searchParams.toString();
    const actions = plan.orders
      .filter((o) => o.usd >= 1)
      .map((o) => ({
        type: "transaction",
        label: `Buy $${o.usd.toFixed(2)} ${ok.find((a) => a.h.id === o.id)!.h.symbol}`,
        href: `/api/actions/dca?${qs}&asset=${o.id}&usd=${o.usd.toFixed(2)}`,
      }));
    const lines = plan.orders.map((o) => `${ok.find((a) => a.h.id === o.id)!.h.symbol}: risk ${o.score.toFixed(0)}/100 -> ${o.multiplier.toFixed(2)}x -> $${o.usd.toFixed(2)}`);
    return reply({
      type: "action",
      icon: new URL("/blink.svg", url.origin).toString(),
      title: `RiskPilot DCA: $${plan.spend.toFixed(2)} this cycle`,
      description: `${lines.join(" · ")}. Sized from CoinGecko market risk (${PROFILES[p.profile].label}). Each route is checked against the CoinGecko price before you sign.${feeBps() ? ` RiskPilot fee: ${(feeBps() / 100).toFixed(2)}% per buy, in USDC.` : ""}${source?.mode === "snapshot" ? " Demo data snapshot." : ""}`,
      label: "Buy",
      disabled: actions.length === 0,
      ...(actions.length === 0 ? { error: { message: "Risk is above the pause line: no buy this cycle." } } : {}),
      links: { actions },
    });
  } catch (e: any) {
    return fail(e.message || "could not build the plan", 502);
  }
}

export async function POST(req: Request) {
  const url = new URL(req.url);
  const p = parse(url);
  if (typeof p === "string") return fail(p);
  let account = "";
  try {
    account = String((await req.json()).account || "");
  } catch {}
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(account)) return fail("invalid account");
  const asset = url.searchParams.get("asset") || "";
  const usd = Number(url.searchParams.get("usd"));
  try {
    const { ok, plan } = await context(p);
    const a = ok.find((x) => x.h.id === asset);
    const order = plan.orders.find((o) => o.id === asset);
    if (!a || !order) return fail("asset not in this plan");
    // Never more than the plan allows right now, even if the link was edited.
    if (!(usd > 0) || usd > order.usd + 0.01) return fail(`amount above this cycle's plan ($${order.usd.toFixed(2)})`);
    // The price check must use a live CoinGecko price, never the recorded demo snapshot.
    let ref = a.view.price;
    if (dataMode() === "snapshot") {
      const live = await cgSafe<Record<string, { usd: number }>>(`/simple/price?ids=${a.h.id}&vs_currencies=usd`, 30);
      if (!live?.[a.h.id]?.usd) return fail("Live CoinGecko price unavailable, so the route cannot be checked. Try again in a minute.", 503);
      ref = live[a.h.id].usd;
    }
    const amount = Math.floor(usd * 1e6);
    const qr = await fetch(`${JUP}/quote?${quoteQuery(a.mint, amount)}`);
    const quote = await qr.json();
    if (!qr.ok || quote.error) return fail(`no route: ${quote.error || qr.status}`, 502);
    checkQuote(quote, a.mint, amount);
    const out = Number(quote.outAmount) / 10 ** a.decimals;
    const exec = usd / (outBeforeFee(quote) / 10 ** a.decimals);
    const dev = exec / ref - 1;
    if (dev > p.maxDev) return fail(`Blocked: route price $${exec.toFixed(2)} is ${(dev * 100).toFixed(2)}% above CoinGecko $${ref}.`, 422);
    const sr = await fetch(`${JUP}/swap`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ quoteResponse: quote, userPublicKey: account, dynamicComputeUnitLimit: true, prioritizationFeeLamports: "auto", ...feeSwapFields() }),
    });
    const swap = await sr.json();
    if (!sr.ok || !swap.swapTransaction) return fail(swap.error || "Jupiter could not build the swap", 502);
    checkSwapTx(VersionedTransaction.deserialize(Buffer.from(swap.swapTransaction, "base64")), account);
    return reply({
      type: "transaction",
      transaction: swap.swapTransaction,
      message: `Buying ${out.toFixed(6)} ${a.h.symbol} for $${usd.toFixed(2)} USDC at $${exec.toFixed(2)} (CoinGecko $${ref}, ${(dev * 100).toFixed(2)}%)${feeBps() ? `, RiskPilot fee ${(feeBps() / 100).toFixed(2)}% included` : ""}.`,
    });
  } catch (e: any) {
    return fail(e.message || "error", 502);
  }
}
