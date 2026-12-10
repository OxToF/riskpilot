# Superteam Earn submission: RiskPilot

Track: Long Tail: Trading & Financial Markets with CoinGecko Data

## Submission text (paste as is, replace [X])

RiskPilot is a risk-aware DCA agent for Solana. Most people DCA a fixed amount every week, buying as much at the top of a euphoric run as at the bottom of a crash. RiskPilot reads the market through the CoinGecko API, scores each asset's entry risk from 0 to 100 (trend vs 200d average, RSI, drawdown from the 1y high, volatility percentile, OI-weighted perp funding) and sizes every buy from that score: up to 2x when the market is washed out, down to 0.25x when it is stretched, paused above 85. A cushion of dry powder (plus any budget it did not spend) is what lets it really buy more of the dip, and it never spends more than you put in.

You can DCA into any of 24 main Solana assets or into xStocks (tokenized stocks and ETFs), bought with USDC through Jupiter and signed in your own wallet. Before anything is signed, every transaction is checked: the quote spends USDC and buys exactly the planned token and amount, your wallet pays the fee and is the only signer, only Jupiter and token programs are called, and the route price is within the deviation you set from the CoinGecko price. xStock orders are capped at 0.5 % of on-chain pool liquidity and skipped under $250K. Practice mode fills at real Jupiter quotes; live fills are recorded only after on-chain confirmation, from the balances that actually changed. Every cycle is also a Solana Action: open it as a Blink and sign it from your phone. A Telegram bot (@Coingcko_Risk_Pilotbot) sends the cycle on your day with a "Sign in Phantom" button, plus an alert when an asset changes risk band or drops 15 % in a day; it holds no key and no funds.

"Does it work?" replays the exact same policy code on CoinGecko history against a plain DCA with the same capital and the same swap cost, and a validation table shows what followed each score band: on 7 Dec 2026, days of the past year scored under 25 had been followed by +25.7 % on average over 90 days (80 % up), days scored 45 to 75 by -25 % to -32 % (none up). One cycle, overlapping samples: the app says so next to the numbers.

Around the agent: Home is "Solana today" in plain words (SOL and its score, Fear & Greed, trending Solana pools filtered for size, liquidity and age, memecoins, ecosystem movers, xStocks that moved, a ＋DCA button on each). Markets reads each asset in plain words (EMA 50/200 cross, RSI, volume vs 30d, funding and open interest per venue, options put/call and implied volatility). Institutions shows corporate and government treasuries with their latest buys and sells (source documents linked). Stocks shows xStocks with on-chain liquidity and premium vs the cross-issuer tokenized price. Wallet scans any address (SPL + Token-2022) for VaR 95 %, concentration and the share of holdings you could not exit without moving the pool. Sentiment, options and news come from free public sources (alternative.me, Deribit, publisher RSS), credited on screen and kept out of the score.

CoinGecko endpoints: /coins/markets (incl. xstocks-ecosystem, solana-meme-coins, solana-ecosystem categories), /coins/{id}/market_chart, /derivatives, /global, /companies and /governments public_treasury, /entities/list, /public_treasury/{entity}/transaction_history, /rwas/markets, /coins/list with platforms, /onchain/networks/solana/trending_pools, /onchain/networks/solana/tokens/multi.

Live app: https://riskpilot-roan.vercel.app
Repo: https://github.com/OxToF/riskpilot
Telegram bot: https://t.me/Coingcko_Risk_Pilotbot
Demo: [X]

## 3-minute demo script

**0:00 to 0:20, the problem.** "Fixed DCA buys the same at the top as at the bottom. RiskPilot reads the market through CoinGecko and turns it into a buy size, with the risk visible before you sign."

**0:20 to 0:45, Home.** SOL and its score in plain words, Fear & Greed, trending Solana pools (say why some are hidden: under $5M, thin liquidity, too young). Tap ＋DCA on SOL.

**0:45 to 1:40, DCA (the core).** Step 1: 100 USDC every week, Balanced, add BTC and an xStock (NVDAx) from the picker, set the cushion. Step 2: the buy jumps above 1× because prices are discounted; show the reason per asset and the liquidity cap on NVDAx. Step 3: "Practice" fills at real Jupiter prices. Then connect the wallet and "Buy with my wallet": say what is checked before the wallet opens (token, amount, fee payer, programs, price vs CoinGecko), sign, the fill is read back from the chain. Then "from your phone (Blink)" and the same cycle arriving in Telegram.

**1:40 to 2:15, Does it work?** Same policy code and same money as a plain DCA. The four numbers, the curve, the average price paid, then the "Does the score work?" table and its honest limits.

**2:15 to 2:45, Markets, Institutions, Wallet.** One asset card (trend, RSI, funding per venue). Strategy's latest buy with its 8-K source. Paste an address into Wallet: VaR, concentration, the hard-to-exit share.

**2:45 to 3:00, close.** "CoinGecko data drives every decision, Solana executes it, and the risk is checked before you sign."

## Checklist before submitting

- [ ] Analyst key requested at https://tally.so/r/4arjxO (deadline 12 Dec, 23:59 UTC), then put in `.env.local` and in Vercel
- [x] Public GitHub repo (`.env.local` is gitignored, so no key gets committed)
- [x] Vercel deploy with `COINGECKO_API_KEY`, `COINGECKO_API_PLAN=pro` and a Solana RPC (Helius key restricted to the domain)
- [x] Telegram bot: @BotFather token, `TELEGRAM_WEBHOOK_SECRET`, `CRON_SECRET`, `APP_URL`, Upstash Redis in Vercel, then the `curl` to `/api/telegram/setup` (README, "Telegram bot"); add the bot's @handle to the submission text
- [ ] Screenshots retaken with the key and the new tabs (Home, DCA picker) (data loads in seconds instead of a minute)
- [ ] Video of 3 minutes or less, viewable by anyone with the link
- [ ] Optional: build-in-public tweet tagging @coingecko_api and @superteam
