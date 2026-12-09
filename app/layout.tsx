import "./globals.css";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "RiskPilot · smart DCA for Solana",
  description: "What moves on Solana today (trending tokens, memecoins, stocks, news) and a non-custodial DCA that buys more when prices are down. Data by CoinGecko, swaps by Jupiter.",
};
export const viewport: Viewport = { themeColor: "#0a0e17", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
