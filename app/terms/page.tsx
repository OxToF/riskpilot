import type { Metadata } from "next";
import { Legal } from "../legal";

export const metadata: Metadata = { title: "Terms · RiskPilot" };

export default function Terms() {
  return (
    <Legal title="Terms of use" updated="9 December 2026">
      <h2>Information, not advice</h2>
      <p>RiskPilot shows market data and a rules-based score. It is not financial, investment or tax advice, and past behaviour of a score says nothing certain about the future. Crypto assets, memecoins and tokenized stocks can lose most or all of their value. Trending tokens in particular are shown because they are active, not because they are safe.</p>
      <h2>You stay in control</h2>
      <p>RiskPilot is non-custodial: it never holds your funds or keys, and nothing is bought unless you sign it in your wallet. Before you sign, RiskPilot checks that the transaction spends the planned USDC amount on the planned token, is paid by your wallet alone and calls only swap programs. When it is on, RiskPilot takes a fee of 0.25% of each buy, in USDC, inside the swap transaction; the app and the Blink show it before you sign. Read what your wallet shows before approving. You are responsible for your transactions and for the laws that apply to you.</p>
      <h2>Third parties</h2>
      <p>Prices come from CoinGecko and other sources, routes from Jupiter, execution from the Solana network. They can be wrong, late or unavailable, and RiskPilot cannot reverse a confirmed transaction.</p>
      <h2>No warranty</h2>
      <p>The app is provided as is, free of charge, without warranty of any kind. To the extent the law allows, its authors are not liable for losses arising from its use.</p>
      <h2>Contact</h2>
      <p><a href="https://github.com/OxToF/riskpilot/issues" target="_blank" rel="noreferrer">github.com/OxToF/riskpilot/issues</a></p>
    </Legal>
  );
}
