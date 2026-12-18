import { searchSymbols, fetchQuotes } from "@/lib/yahoo";
import { getUserId } from "@/lib/auth";
import { isListedSymbol } from "@/lib/format";
import { rateLimited } from "@/lib/rate-limit";
import { withTelemetryFlush } from "@/lib/telemetry-route";

async function GET_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const limited = rateLimited(req, { scope: "search", limit: 60, windowMs: 60_000, key: userId });
  if (limited) return limited;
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

export const GET = withTelemetryFlush(GET_unwrapped);
