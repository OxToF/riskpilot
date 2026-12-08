# Superteam Earn submission: RiskPilot

Track: Long Tail: Trading & Financial Markets with CoinGecko Data

## Submission text (paste as is, replace [X])

RiskPilot is a risk-aware DCA agent for Solana. Most traders DCA a fixed amount every week, buying as much at the top of a euphoric run as at the bottom of a crash. RiskPilot reads the market through the CoinGecko API, scores each asset's entry risk from 0 to 100 (trend vs 200d average, RSI, drawdown from the 1y high, volatility percentile, OI-weighted perp funding) and sizes every buy from that score: up to 2x when the market is washed out, down to 0.25x when it is stretched, paused above 85. A reserve of dry powder (plus any budget it did not spend) is what lets it really buy more of the dip, and it never spends more than you put in. With a connected wallet it also tilts buys toward the assets you are under-weight in.

The agent runs observe, decide, act. It executes on Solana through Jupiter: cbBTC, ETH, SOL and xStocks (tokenized stocks and ETFs) bought with USDC and signed in your own wallet. Before anything is signed, the route price is checked against the CoinGecko price and blocked above a deviation you set. xStock orders are capped at 0.5 % of on-chain pool liquidity and skipped under $250K. Paper mode fills at real Jupiter quotes; live fills are recorded only after on-chain confirmation, from the balances that actually changed. Every cycle is also a Solana Action: open it as a Blink and sign it from your phone. A Telegram bot (@Coingcko_Risk_Pilotbot) sends the cycle on your day with a "Sign in Phantom" button that opens that Blink in the wallet, plus an alert when an asset changes risk band or drops 15 % in a day; it holds no key and no funds. Every decision goes into a journal.

Around it, the Market tab reads in plain words: Fear & Greed, 24h volume against its 30-day average, RSI 14, the EMA 50/200 trend cross, perp funding and open interest per venue from /derivatives, options put/call and implied volatility, and the latest headlines on BTC, ETH and SOL. The Institutions tab shows corporate and government treasuries for BTC, ETH and SOL with their latest buys and sells (source documents linked); Stocks shows xStocks with on-chain liquidity and premium versus the cross-issuer tokenized price; Wallet scans any address (SPL + Token-2022) for portfolio VaR 95 %, concentration and the share of holdings you could not exit without moving the pool. Under the DCA, "Does it work?" replays the exact same policy code on CoinGecko history against a plain DCA with the same capital and the same swap cost, and a validation table shows what happened after each score band: on 7 Dec 2026, days of the past year scored under 25 had been followed by +25.7 % on average over 90 days (80 % up), days scored 45 to 75 by -25 % to -32 % (none up). One cycle, overlapping samples: the app says so next to the numbers. The live app runs on live CoinGecko data; a recorded snapshot, labelled with its date, is used only when no API key is configured, so anyone can run the repo in seconds. Sentiment, options and news come from free public sources (alternative.me, Deribit, publisher RSS), credited on screen and kept out of the score.

CoinGecko endpoints: /coins/markets, /coins/{id}/market_chart, /derivatives, /global, /companies and /governments public_treasury, /entities/list, /public_treasury/{entity}/transaction_history, /rwas/markets, /coins/list with platforms, /onchain/networks/solana/tokens/multi.

Live app: https://riskpilot-roan.vercel.app
Repo: https://github.com/OxToF/riskpilot
Telegram bot: https://t.me/Coingcko_Risk_Pilotbot
Demo: [X]

## 3-minute demo script

**0:00 to 0:20, the problem.** "Fixed DCA buys the same at the top as at the bottom. Today BTC is 45 % under its high, funding is negative and corporate treasuries are under water. RiskPilot reads that and turns it into a buy size."

**0:20 to 0:55, the Market tab.** Fear & Greed in Extreme Fear next to the RiskPilot score in Accumulate. On the BTC card, read the signals out loud: downtrend (EMA 50 under EMA 200), RSI oversold, volume well above its 30-day average, funding balanced, put/call, implied volatility nervous. Open "How the score is built" for the five components and the venues. Scroll to the news, filter on SOL. Mention the CoinGecko attribution on every panel.

**0:55 to 1:45, the DCA tab (the core).** Click "Plan my DCA". Step 1: 100 USDC every week, Balanced, BTC/ETH/SOL split, then "Use 8×" for the cushion. Step 2: the buy jumps to about 1.6× because prices are discounted; hover an asset for the reasoning. Step 3: "Practice" fills all three at real Jupiter prices and shows each result under its asset, then "What you own" and "Activity". Connect Phantom and click "Buy with my wallet": the route is checked against CoinGecko, the wallet signs, the fill is read back from the chain. Then "from your phone (Blink)", and the same cycle arriving in Telegram with "Sign in Phantom". Open Advanced and add NVDAx to show the liquidity cap.

**1:45 to 2:15, Does it work?** Same policy code and same money as a plain DCA. Show the four numbers and the curve, then open the details: average price paid per asset, every style, and the "Does the score work?" table. Read out the honest limits.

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
