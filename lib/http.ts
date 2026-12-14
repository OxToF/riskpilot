export async function json(fn: () => Promise<unknown>, sMaxAge: number) {
  try {
    const data = await fn();
    return Response.json(data, {
      headers: { "cache-control": sMaxAge ? `public, s-maxage=${sMaxAge}, stale-while-revalidate=${sMaxAge * 5}` : "no-store" },
    });
  } catch (e: any) {
    const status = e?.status === 429 ? 429 : e?.status === 404 ? 404 : 502;
    if (/string longer than/i.test(e?.message || "")) e.message = "This address holds too many token accounts to read in one RPC call.";
    return Response.json({ error: e?.message || "upstream error" }, { status });
  }
}
export const bad = (msg: string) => Response.json({ error: msg }, { status: 400 });
