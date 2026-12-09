# RiskPilot: a risk-aware DCA agent for Solana

**Buy more when the market is washed out, less when it's overheated, and never blindly.**
RiskPilot reads the market through the CoinGecko API, rates each asset's entry risk from 0 to 100, and runs a
non-custodial DCA agent that sizes every buy from that score. The agent executes on Solana through Jupiter and
checks each route against the CoinGecko price before you sign.

Built for the *Long Tail: Trading & Financial Markets with CoinGecko Data* track (Superteam Earn × CoinGecko).
The whole project was built from 1 December 2026 onwards.

> Live app (live CoinGecko data): https://riskpilot-roan.vercel.app · Blink: `https://riskpilot-roan.vercel.app/api/actions/dca?budget=100&reserve=800` · Telegram bot: [@Coingcko_Risk_Pilotbot](https://t.me/Coingcko_Risk_Pilotbot) · Demo video (3 min): `<link>`

## The problem

Most retail traders DCA a fixed amount every week. They buy the same at the top of a euphoric run as at
the bottom of a crash. They don't watch funding, they don't know when corporate treasuries are buying, and they
have no idea whether the long-tail token they hold could be sold without moving its pool. The data exists in
five different places. RiskPilot puts it in one screen and turns it into a buy size.

## What it does

| Tab | What you get |
|---|---|
| **Home** | **Solana today**, for everyone: SOL price, 30-day sparkline and its score in plain words ("SOL is on sale"), Fear & Greed, a daily **community vibe check** (bullish or bearish on SOL, one vote per device), **trending tokens on Solana** (CoinGecko on-chain trending pools, without tokens under $5M, $250k of liquidity or 3 days of age), a **memecoin board** with the meme mood of the day, **ecosystem movers** above $50M, **stocks on Solana** that moved, and Solana headlines. Every buyable asset has a **＋ DCA** button that adds it to the plan. |
| **Markets** | The deep data. **Mood:** the RiskPilot entry score (0–100), the crypto **Fear & Greed** index with yesterday / last week / last month, total market cap and **24h volume**, BTC dominance and the stablecoin share. **One card per asset** (BTC, ETH, SOL) with a 6-month chart, its **EMA 50 and EMA 200**, and signals in plain words: trend (**EMA 50/200 cross**), **RSI 14**, **volume vs its 30-day average**, drop from the 1-year high, perp **funding**, **options put/call ratio** and **implied volatility**. "How the score is built" opens the five score components, VaR, max drawdown and funding per venue. Then **US spot ETF flows** for BTC, ETH and SOL (daily net flow, streak, 5 and 30 days, assets held) and the **latest headlines**, filterable by BTC, ETH or SOL. |
| **DCA** | Three steps. **1. Your plan:** amount, frequency, style (Careful 0.5×–1.5×, Balanced 0.25×–2×, Bold 0×–3×), split between assets, and a **cushion** for dips (money the agent may spend when prices are low; what it does not spend goes back to it). **2. This week's buy:** the amount, how it compares with your usual amount and why, per asset. **3. Buy:** one click to buy with your wallet (each route checked against CoinGecko, signed by you, recorded only after on-chain confirmation) or to practise with no real money at real Jupiter prices. The result of each order shows under it. Also: sign from a phone through the **Blink**, or get the cycle on **Telegram**. **Advanced** holds tokenized stocks, autopilot, wallet rebalancing, guardrails and step-by-step execution with the full journal. **Does it work?** replays the same agent on CoinGecko history against a plain DCA with the same money and the same fees, and checks what followed each score band. |
| **Institutions** | Bitcoin, Ether and Solana corporate and government treasuries: holdings, % of supply, unrealised P&L, the share of holders below their cost basis, the latest on-record buys and sells with sources, and 30-day net flow. |
| **Stocks** | xStocks (tokenized stocks and ETFs on Solana): price, 24h/7d change, volume, **on-chain pool liquidity**, **premium vs the cross-issuer tokenized price** and an execution-risk flag. Any of them can be added to the agent. |
| **Wallet** | Connect Phantom, Solflare or Backpack. RiskPilot reads your SPL and Token-2022 balances, prices them with CoinGecko on-chain data, and computes portfolio VaR 95 %, annualised volatility, concentration (HHI), stablecoin share and the **hard-to-exit share** (positions worth more than 2 % of their pool liquidity). |

### Agent guardrails (risk is visible and enforced)

- Buys **pause** above a score of 85 (Balanced), 90 (Conservative) or 80 (Aggressive).
- When an asset drops more than 15 % in 24 hours, the agent buys half now and keeps half in reserve.
- The agent never spends more than the budget it received plus the reserve it saved.
- Tokenized-stock orders are capped at 0.5 % of on-chain pool liquidity. Pools under $250K are skipped.
- **Route check:** before anything is signed, the Jupiter execution price is compared with the CoinGecko price.
  The order is blocked above a deviation you set (default 1.5 %).
- No order goes over $5,000.
- Non-custodial: the agent never holds keys. In live mode, autopilot prepares the cycle and your wallet signs it.

### Solana Action (Blink)

`/api/actions/dca` is a Solana Action, discoverable through `/actions.json`. `GET` returns this cycle's plan with
one button per order, sized by the live score. `POST` builds the Jupiter swap for the signer's account, after
checking the route price against CoinGecko (blocked above `maxdev`), and refuses any amount above the current plan
even if the link was edited. The DCA tab links to it ("from your phone (Blink)", via dial.to) and can copy it, so a cycle can be
signed from a phone or any Blink client.

```
/api/actions/dca?budget=100&profile=balanced&reserve=800&maxdev=1.5&w=bitcoin:50,ethereum:20,solana:30
```

### The risk score

All the maths is in [`lib/indicators.ts`](lib/indicators.ts). It has no dependencies, is unit-tested, and each
calculation reads only data up to the day being scored, so the backtest has no look-ahead.

| Component | Weight | 0 risk | 100 risk |
|---|---|---|---|
| Price / 200d average (Mayer multiple) | 30 % | ≤ 0.8x | ≥ 1.6x |
| RSI 14d | 20 % | ≤ 25 | ≥ 80 |
| Drawdown from 1y high | 20 % | ≥ 50 % | 0 % |
| 30d realised volatility, percentile over 1y | 15 % | lowest | highest |
| Perp funding, annualised, OI-weighted (live only) | 15 % | ≤ −10 % | ≥ +30 % |

Spend multiplier = `maxM` at score 0 → `1x` at 50 → `minM` at 100, and 0 above the pause line.

On the one-year snapshot in this repo (BTC, ETH and SOL, price factors only), days scored under 25 were followed by
an average +24.5 % over 90 days (78 % of them up). Days scored 45 to 75 were followed by -25 % to -30 % (none up).
The live app recomputes the table every day from live CoinGecko history (on 7 Dec 2026: +25.7 %, 80 % up).
The window holds a single market cycle and its samples overlap, so the app shows this with its sample size and these
limits.

## How the CoinGecko API is used

The API key stays on the server. Every route goes through [`lib/cg.ts`](lib/cg.ts). It caches each response in
memory and in Next.js's shared data cache, so serverless instances don't each call the API again. It also shares
duplicate in-flight requests, retries after a 429, and spaces calls out on the Demo and keyless plans.

**Demo mode:** with no key configured, the app serves a real CoinGecko snapshot recorded by `npm run snapshot`
(`data/demo/`), as is, with a banner giving the time it was taken. Jupiter quotes and wallet reads stay live. A
judge can open the app in seconds without a key, and `lib/snapshot.test.ts` checks that every score and risk
metric in the snapshot can be recomputed from its raw series.

| Endpoint | Used for |
|---|---|
| `/coins/markets` | Live price, 24h/7d/30d change, volume, market cap, ATH for the core assets. The `category=xstocks-ecosystem` filter lists tokenized stocks and ETFs. |
| `/coins/{id}/market_chart` (daily) | Risk score history, volatility, VaR, drawdown, backtest series, wallet VaR |
| `/derivatives` | Perpetual funding rate, open interest, basis and volume for each venue |
| `/global` | Total market cap, volume, BTC/ETH dominance, stablecoin share |
| `/companies/public_treasury/{coin}` · `/governments/public_treasury/{coin}` | Institutional holdings, cost basis and holders under water |
| `/entities/list` · `/public_treasury/{entity}/transaction_history` | Latest institutional buys and sells, and 30-day net flow |
| `/rwas/markets` | Cross-issuer tokenized reference price, used to compute the xStock premium |
| `/coins/list?include_platform=true` | Maps a CoinGecko coin to its Solana mint, and back |
| `/coins/markets?category=solana-meme-coins` · `category=solana-ecosystem` | Home: memecoin board and ecosystem movers |
| `/onchain/networks/solana/trending_pools` | Home: trending tokens on Solana |
| `/onchain/networks/solana/tokens/multi/{mints}` | On-chain price, pool liquidity (reserve), decimals and volume of Solana tokens, for the wallet and xStocks |

Data is attributed to CoinGecko on every panel that shows it.

**Other free sources, shown next to the CoinGecko data and credited on screen** ([`lib/extras.ts`](lib/extras.ts)):
CoinGecko has no sentiment, options or news endpoint, so the Market tab adds the crypto Fear & Greed index from
[alternative.me](https://alternative.me/crypto/fear-and-greed-index/), options put/call ratios and implied volatility
(DVOL) from [Deribit](https://www.deribit.com)'s public API, and headlines from the public RSS feeds of Cointelegraph,
Decrypt, The Block and CoinDesk (titles and links to the original articles only). None of them needs a key, and none
feeds the risk score or the agent: they are context for the reader.

### Telegram bot

The agent also runs from Telegram ([@Coingcko_Risk_Pilotbot](https://t.me/Coingcko_Risk_Pilotbot)), so a user does not have to open the app every week. The bot holds no key and
no funds: each message carries the Blink, and the user signs in their own wallet.

- **Weekly cycle**, on the day the user picks: the amount, each asset's risk score and applied multiplier, what
  goes to or comes from the reserve, and three buttons: "Sign in Phantom" (opens the Blink inside the wallet on a
  phone), "Open the Blink" (dial.to) and "Open RiskPilot".
- **Daily alerts**, only when something changed: an asset moves to another risk band, or drops 15 % in 24 h.
- **Commands:** `/now`, `/settings`, `/budget 200`, `/profile balanced`, `/reserve 800`,
  `/assets bitcoin:60,solana:40`, `/day monday`, `/maxdev 1.5`, `/done` (sets the reserve to what the signed cycle
  left), `/stop`.

The plan comes from the same function as the Blink ([`lib/plan.ts`](lib/plan.ts)), so the message and the
transaction always agree; a test checks it. A Vercel Cron calls `/api/telegram/cron` once a day (`vercel.json`).

Setup, about 3 minutes:

1. Create a bot with [@BotFather](https://t.me/BotFather) (`/newbot`) and copy its token.
2. In Vercel, set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (any long random string), `CRON_SECRET`
   (another one) and `APP_URL` (the deployment's https URL). Add a Redis store from the Vercel Marketplace
   (Upstash): it sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`, where subscribers are kept.
3. Redeploy, then point Telegram at the deployment once:

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<your-app>/api/telegram/setup
```

Locally without a token, the bot logs each message instead of sending it, and keeps subscribers in memory, so the
whole flow can be tried with a fake update:

```bash
curl -X POST localhost:3210/api/telegram/webhook -H 'content-type: application/json' \
  -d '{"message":{"chat":{"id":1},"text":"/start"}}'
```

## Safety of what you sign

RiskPilot never holds keys or funds. Before any wallet is asked to sign, the web app and the Blink both check (`lib/txcheck.ts`, unit-tested and run against real Jupiter swaps):

- the quote spends **USDC**, buys **the token of your plan** (its mint is taken from the server catalog, never from stored settings) for **exactly the planned amount**;
- the transaction is **paid by your wallet**, needs **no other signer**, and calls **only** Jupiter, the token programs, associated token accounts, compute budget and the system program;
- the route price is within your limit of the CoinGecko price.

The site sends anti-framing, no-sniff, referrer and permissions headers, renders only `http(s)` links from third-party data, and serves price history only for listed assets.

## How Solana is used

- **Wallet:** Phantom, Solflare and Backpack connect through their injected providers.
- **On-chain reads:** `getBalance` and `getTokenAccountsByOwner` on both the SPL Token program and **Token-2022**
  (xStocks are Token-2022 mints). Holdings are priced with CoinGecko's Solana on-chain endpoints.
- **Execution:** the agent buys cbBTC, Wormhole ETH, SOL and xStocks with USDC through the **Jupiter** swap API. The
  transaction is built by Jupiter, deserialised as a `VersionedTransaction` and signed in the user's wallet.
  Paper mode uses the same live Jupiter quotes, so its fills are realistic.
- **Liquidity awareness:** CoinGecko's Solana pool reserves size and gate the orders.

## Run it

```bash
git clone https://github.com/OxToF/riskpilot && cd riskpilot
npm install
cp .env.example .env.local   # add your CoinGecko key (Analyst/Demo) and a Solana RPC
npm run dev                  # http://localhost:3210
npm test                     # indicators, policy, backtest, validation, snapshot, Telegram bot, news/options parsers
npm run snapshot             # re-record the demo snapshot (uses your key if set)
```

| Variable | |
|---|---|
| `COINGECKO_API_KEY` | Hackathon Analyst key (`COINGECKO_API_PLAN=pro`) or a free Demo key (`COINGECKO_API_PLAN=demo`). Without a key the app runs in demo mode on the recorded snapshot. |
| `RISKPILOT_DATA` | Optional: `live` or `snapshot`, to force a mode. |
| `SOLANA_RPC_URL` | Server-side mainnet RPC used to read wallet balances |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | Browser RPC used to send signed swaps. Use a domain-restricted key. |
| `NEXT_PUBLIC_JUPITER_API` | Optional. Defaults to `https://lite-api.jup.ag/swap/v1`. |
| `TELEGRAM_BOT_TOKEN` | Optional: the Telegram bot (see above). Without it the bot only logs. |
| `TELEGRAM_WEBHOOK_SECRET` | Required with the bot: Telegram sends it on every update, other callers are refused. |
| `SOSOVALUE_API_KEY` | Optional: US spot ETF flows in Markets (SoSoValue, CoinGecko has no ETF flow data). Without it the section says it is not connected. |
| `CRON_SECRET` | Protects `/api/telegram/cron` and `/api/telegram/setup`. Vercel Cron sends it automatically. |
| `APP_URL` | Public https URL used in the bot's Blink links. On Vercel it defaults to the production domain. |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Redis REST store for subscribers (Upstash names `UPSTASH_REDIS_REST_*` also work). |

Deploy: push to GitHub, import the repo in Vercel, set the same variables.

## Honest limits

- The backtest uses daily closes and a flat swap cost (20 bps by default, adjustable). It scores on price factors only, because CoinGecko serves live
  funding, not funding history. Live orders do show the real route price and price impact.
- CoinGecko has no spot-ETF flow endpoint, so institutional flow comes from the treasury dataset (companies +
  governments). Tokenized ETFs (SPYx, QQQx…) are covered in the Stocks tab.
- Funding: CoinGecko reports a percent per funding interval. RiskPilot annualises it as ×3×365, which assumes the
  8-hour interval most venues use.
- The bot cannot see whether you signed a cycle: `/done` updates the reserve to what the cycle left, otherwise the
  next plan assumes the reserve you last set.
- This is a risk tool, not financial advice.

## Screenshots

| Market today: entry score, Fear & Greed, volume | Plain-language signals per asset |
|---|---|
| ![Market](docs/market.jpg) | ![Signals](docs/signals.jpg) |
| **Smart DCA in three steps** | **Does it work? Same money, same fees** |
| ![DCA](docs/dca.jpg) | ![Backtest](docs/backtest.jpg) |

## Project layout

```
lib/cg.ts            CoinGecko client (server only): auth, cache, rate-limit handling
lib/indicators.ts    risk maths (RSI, vol, VaR, drawdown, funding, score)
lib/agent.ts         agent policy (decide) and backtest, pure and deterministic
lib/data.ts          API assembly: market, treasury, stocks, wallet
lib/validation.ts    forward-return check of the score by band
lib/source.ts        live CoinGecko or recorded snapshot (demo mode)
lib/solana-client.ts wallet providers, Jupiter quote, swap, signing, on-chain fill reading
lib/plan.ts          one cycle server-side, shared by the Blink and the bot
lib/telegram.ts      bot commands, messages and alerts (pure, unit-tested)
app/api/actions/dca  Solana Action (Blink) for one DCA cycle
app/api/telegram/*   bot webhook, daily cron, one-time setup
lib/extras.ts        Fear & Greed, Deribit options, news RSS (keyless, unit-tested parsers)
app/api/*            thin route handlers
scripts/snapshot.ts  records data/demo from CoinGecko
components/*         UI (dependency-free SVG charts)
```
