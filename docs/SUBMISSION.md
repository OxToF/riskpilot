# Superteam Earn submission: RiskPilot

Track: Long Tail: Trading & Financial Markets with CoinGecko Data

## Submission text (paste as is, replace [X])

RiskPilot is a risk-aware DCA agent for Solana. Most traders DCA a fixed amount every week, buying as much at the top of a euphoric run as at the bottom of a crash. RiskPilot reads the market through the CoinGecko API, scores each asset's entry risk from 0 to 100 (trend vs 200d average, RSI, drawdown from the 1y high, volatility percentile, OI-weighted perp funding) and sizes every buy from that score: up to 2x when the market is washed out, down to 0.25x when it is stretched, paused above 85. A reserve of dry powder (plus any budget it did not spend) is what lets it really buy more of the dip, and it never spends more than you put in. With a connected wallet it also tilts buys toward the assets you are under-weight in.

The agent runs observe, decide, act. It executes on Solana through Jupiter: cbBTC, ETH, SOL and xStocks (tokenized stocks and ETFs) bought with USDC and signed in your own wallet. Before anything is signed, the route price is checked against the CoinGecko price and blocked above a deviation you set. xStock orders are capped at 0.5 % of on-chain pool liquidity and skipped under $250K. Paper mode fills at real Jupiter quotes; live fills are recorded only after on-chain confirmation, from the balances that actually changed. Every cycle is also a Solana Action: open it as a Blink and sign it from your phone. A Telegram bot (@Coingcko_Risk_Pilotbot) sends the cycle on your day with a "Sign in Phantom" button that opens that Blink in the wallet, plus an alert when an asset changes risk band or drops 15 % in a day; it holds no key and no funds. Every decision goes into a journal.

Around it: funding, open interest and basis per venue from /derivatives; corporate and government treasuries for BTC, ETH and SOL with their latest buys and sells (source documents linked); xStocks with on-chain liquidity and premium versus the cross-issuer tokenized price; and a wallet scanner (SPL + Token-2022) that gives portfolio VaR 95 %, concentration and the share of holdings you could not exit without moving the pool. A backtest replays the exact same policy code on CoinGecko history against a plain DCA with the same capital and the same swap cost, and a validation table, recomputed daily from live CoinGecko history, shows what happened after each score band: on 7 Dec 2026, days of the past year scored under 25 had been followed by +25.7 % on average over 90 days (80 % up), days scored 45 to 75 by -25 % to -32 % (none up). One cycle, overlapping samples: the app says so next to the numbers. The live app runs on live CoinGecko data; a recorded snapshot, labelled with its date, is used only when no API key is configured, so anyone can run the repo in seconds.

CoinGecko endpoints: /coins/markets, /coins/{id}/market_chart, /derivatives, /global, /companies and /governments public_treasury, /entities/list, /public_treasury/{entity}/transaction_history, /rwas/markets, /coins/list with platforms, /onchain/networks/solana/tokens/multi.

Live app: https://riskpilot-roan.vercel.app
Repo: https://github.com/OxToF/riskpilot
Telegram bot: https://t.me/Coingcko_Risk_Pilotbot
Demo: [X]

## 3-minute demo script

**0:00 to 0:20, the problem.** "Fixed DCA buys the same at the top as at the bottom. Today BTC is 45 % under its high, funding is negative and corporate treasuries are under water. RiskPilot reads that and turns it into a buy size."

**0:20 to 0:55, the Market tab.** The regime score sits in Accumulate. Open the BTC card and show the five components. Scroll to Derivatives: OI-weighted funding and each venue. Mention that every number comes from CoinGecko and is attributed on screen.

**0:55 to 1:45, the Agent tab (the core).** Start from the decision card on Today, then open Agent. Set the budget, the reserve and the profile, then show the multiplier per asset. Add NVDAx from xStocks and show the liquidity cap. Click "Run cycle", then "Quote": point out the Jupiter route price next to the CoinGecko price and the deviation guardrail. Paper fill, then show the journal and the portfolio. Switch to Live and connect Phantom: the wallet signs, the fill is read back from the chain. Click "Open as Blink" to show the same cycle signed from dial.to, then show the same cycle arriving in Telegram and tap "Sign in Phantom" on the phone.

**1:45 to 2:15, Backtest.** Same policy code and same deposits as a plain DCA. Show the average cost per asset, the three profiles, then the "Does the score work?" table. Read out the honest limits.

**2:15 to 2:45, Institutions, Stocks and Wallet.** Show Strategy's latest buy with its 8-K source and the 30-day net flow. Show an xStock premium and the "thin: agent skips" flag. Paste an address into Wallet: VaR, HHI and the hard-to-exit share.

**2:45 to 3:00, close.** "CoinGecko data drives every decision, Solana executes it, and the risk is visible before you sign."

## Checklist before submitting

- [ ] Analyst key requested at https://tally.so/r/4arjxO (deadline 12 Dec, 23:59 UTC), then put in `.env.local` and in Vercel
- [x] Public GitHub repo (`.env.local` is gitignored, so no key gets committed)
- [x] Vercel deploy with `COINGECKO_API_KEY`, `COINGECKO_API_PLAN=pro` and a Solana RPC (Helius key restricted to the domain)
- [x] Telegram bot: @BotFather token, `TELEGRAM_WEBHOOK_SECRET`, `CRON_SECRET`, `APP_URL`, Upstash Redis in Vercel, then the `curl` to `/api/telegram/setup` (README, "Telegram bot"); add the bot's @handle to the submission text
- [ ] Screenshots retaken with the key (data loads in seconds instead of a minute)
- [ ] Video of 3 minutes or less, viewable by anyone with the link
- [ ] Optional: build-in-public tweet tagging @coingecko_api and @superteam
