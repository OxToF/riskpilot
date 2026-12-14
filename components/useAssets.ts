"use client";
// Loads /api/asset for a list of ids, with one cache for the whole page so the
// home, the comparator and the asset page never fetch the same asset twice.
import { useEffect, useState } from "react";

export type AssetDetail = {
  id: string; symbol: string; name: string; image: string | null; kind: "crypto" | "stock";
  price: number; change24h: number | null; change7d: number | null; change30d: number | null; change1y: number | null;
  marketCap: number | null; volume24h: number | null; rank: number | null; ath: number | null; athChange: number | null; athDate: string | null;
  circulating: number | null; maxSupply: number | null; description: string | null; homepage: string | null; categories: string[];
  mint: string | null; via: string | null; liquidityUsd: number | null; premium: number | null; refPrice: number | null;
  buyable: boolean; whyNot: string | null; funding: { annual: number } | null;
  risk: { score: number; band: { label: string; tone: string }; components: { key: string; label: string; value: string; risk: number; note: string }[] } | null;
  vol30: number | null; var95: number | null; maxDD1y: number | null;
  series: { t: number[]; p: number[]; v: number[] };
};

const cache = new Map<string, { at: number; p: Promise<AssetDetail> }>();
const TTL = 10 * 60_000;

export function fetchAsset(id: string): Promise<AssetDetail> {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < TTL) return hit.p;
  const p = fetch(`/api/asset?id=${encodeURIComponent(id)}`).then(async (r) => {
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j as AssetDetail;
  });
  cache.set(id, { at: Date.now(), p });
  p.catch(() => cache.delete(id));
  return p;
}

export function useAssets(ids: string[]) {
  const key = ids.join(",");
  const [data, setData] = useState<Record<string, AssetDetail>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    for (const id of ids) {
      fetchAsset(id)
        .then((d) => live && setData((x) => (x[id] === d ? x : { ...x, [id]: d })))
        .catch((e) => live && setErrors((x) => ({ ...x, [id]: e.message })));
    }
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { data, errors, retry: (id: string) => { cache.delete(id); setErrors(({ [id]: _, ...rest }) => rest); fetchAsset(id).then((d) => setData((x) => ({ ...x, [id]: d }))).catch((e) => setErrors((x) => ({ ...x, [id]: e.message }))); } };
}
