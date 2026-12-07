import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "RiskPilot · risk-aware DCA agent for Solana",
  description: "Market risk score, funding, institutional flows and tokenized stocks from CoinGecko, driving a non-custodial DCA agent that executes on Solana via Jupiter.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
