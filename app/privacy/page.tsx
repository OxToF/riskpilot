import type { Metadata } from "next";
import { Legal } from "../legal";

export const metadata: Metadata = { title: "Privacy · RiskPilot" };

export default function Privacy() {
  return (
    <Legal title="Privacy policy" updated="9 December 2026">
      <p>RiskPilot has no accounts, no cookies, no ads and no analytics. Here is everything it handles, and why.</p>
      <h2>On your device</h2>
      <p>Your DCA settings, practice buys, journal, a random device identifier and your daily vote are kept in your browser&apos;s local storage. They never leave your device except as described below. Clearing the site data deletes them.</p>
      <h2>Your wallet</h2>
      <p>When you connect a wallet, RiskPilot only receives your public address. It never sees or stores your keys. Your address is sent to our server to read your balances from the Solana blockchain (public data), and to Jupiter to build the swaps you ask for. Every transaction is signed in your own wallet.</p>
      <h2>The community vote</h2>
      <p>A vote stores the random device identifier and a one-way hash of your IP address, for two days, only to allow one vote per device and limit abuse. The daily totals are kept three days.</p>
      <h2>The Telegram bot</h2>
      <p>If you use @Coingcko_Risk_Pilotbot, your Telegram chat id and the settings you send it are stored until you send /stop.</p>
      <h2>Services RiskPilot calls</h2>
      <p>Market data: CoinGecko, alternative.me, Deribit, SoSoValue and public news feeds (called by our server, with no data about you). Swaps: Jupiter. Blockchain reads and transactions: a Solana RPC provider. Hosting: Vercel, which keeps standard request logs. Votes and bot settings: Upstash Redis.</p>
      <h2>Contact</h2>
      <p>Questions or deletion requests: open an issue on <a href="https://github.com/OxToF/riskpilot/issues" target="_blank" rel="noreferrer">github.com/OxToF/riskpilot</a>.</p>
    </Legal>
  );
}
