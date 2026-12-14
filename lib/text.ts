/** First sentences of a CoinGecko description, without its HTML. */
export function shortDescription(html: string | null | undefined, max = 2): string | null {
  if (!html) return null;
  const text = html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const parts = text.match(/[^.!?]+[.!?]+(\s|$)/g) || [text];
  return parts.slice(0, max).join("").trim();
}
