import { fetchChart } from "@/lib/yahoo";
import { getUserId } from "@/lib/auth";
import { isListedSymbol } from "@/lib/format";
import { rateLimited } from "@/lib/rate-limit";
import { withTelemetryFlush } from "@/lib/telemetry-route";

const RANGES = new Set(["1M", "3M", "1Y", "MAX"]);
const EXCHANGE = /^[A-Z0-9 .-]{0,16}$/i;

async function GET_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const limited = rateLimited(req, { scope: "chart", limit: 60, windowMs: 60_000, key: userId });
  if (limited) return limited;
  const { searchParams } = new URL(req.url);
  const s = searchParams.get("symbol");
  if (!s || !isListedSymbol(s))
    return Response.json({ error: "valid symbol required" }, { status: 400 });
  const exchangeParam = searchParams.get("exchange");
  const exchange = exchangeParam && EXCHANGE.test(exchangeParam) ? exchangeParam : undefined;
  const rangeParam = searchParams.get("range") ?? "1Y";
  const range = RANGES.has(rangeParam) ? rangeParam : "1Y";
  const chart = await fetchChart(s, exchange, range);
  if (!chart.length) return Response.json({ error: "no chart data" }, { status: 404 });
  return Response.json(
    { chart },
    { headers: { "Cache-Control": "private, max-age=300, stale-while-revalidate=3600" } },
  );
}

export const GET = withTelemetryFlush(GET_unwrapped);
