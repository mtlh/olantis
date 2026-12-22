import { searchSymbols, fetchQuotes } from "@/lib/yahoo";
import { isListedSymbol } from "@/lib/format";
import { withUser } from "@/lib/api-route";

async function GET_unwrapped(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") ?? searchParams.get("query") ?? "").slice(0, 50);
  if (!q.trim()) return Response.json([]);
  const results = (await searchSymbols(q)).filter((result) => isListedSymbol(result.symbol));
  if (results.length === 0) return Response.json([]);
  const top5 = results.slice(0, 5);
  let quotes: Awaited<ReturnType<typeof fetchQuotes>> = {};
  try {
    quotes = await fetchQuotes(
      top5.map((r) => ({ symbol: r.symbol, exchange: r.exchange })),
      { disambiguate: true },
    );
  } catch {
    quotes = {};
  }
  const enriched = top5.map((r) => {
    const hit = quotes[r.symbol] ?? quotes[`${r.symbol}:${r.exchange}`];
    return { ...r, price: hit?.price ?? null, currency: hit?.currency ?? null };
  });
  return Response.json(enriched);
}

export const GET = withUser(GET_unwrapped, {
  rateLimit: { scope: "search", limit: 60, windowMs: 60_000 },
  error: { scope: "search:query", message: "Unable to search symbols" },
});
