import { fetchChart } from "@/lib/yahoo";
import { isListedSymbol } from "@/lib/format";
import { badRequest, notFound, withUser } from "@/lib/api-route";

const RANGES = new Set(["1M", "3M", "1Y", "MAX"]);
const EXCHANGE = /^[A-Z0-9 .-]{0,16}$/i;

async function GET_unwrapped(req: Request) {
  const { searchParams } = new URL(req.url);
  const s = searchParams.get("symbol");
  if (!s || !isListedSymbol(s)) return badRequest("valid symbol required");
  const exchangeParam = searchParams.get("exchange");
  const exchange = exchangeParam && EXCHANGE.test(exchangeParam) ? exchangeParam : undefined;
  const rangeParam = searchParams.get("range") ?? "1Y";
  const range = RANGES.has(rangeParam) ? rangeParam : "1Y";
  const chart = await fetchChart(s, exchange, range);
  if (!chart.length) return notFound("no chart data");
  return Response.json(
    { chart },
    { headers: { "Cache-Control": "private, max-age=300, stale-while-revalidate=3600" } },
  );
}

export const GET = withUser(GET_unwrapped, {
  rateLimit: { scope: "chart", limit: 60, windowMs: 60_000 },
  error: { scope: "chart:fetch", message: "Unable to load chart" },
});
