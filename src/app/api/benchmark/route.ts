import {
  BENCHMARKS,
  earliestPortfolioDate,
  ensureBenchmarkSeries,
  isBenchmarkSymbol,
} from "@/lib/benchmark";
import { badRequest, withUser } from "@/lib/api-route";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Daily benchmark closes, served from the database and topped up from Yahoo
 * when a new trading day has closed. The chart anchors the series to the first
 * portfolio snapshot, so `from` is the caller's earliest history date.
 */
async function GET_unwrapped(req: Request) {
  const { searchParams } = new URL(req.url);
  const symbol = searchParams.get("symbol") ?? "";
  if (!isBenchmarkSymbol(symbol)) return badRequest("unknown benchmark");

  const fromParam = searchParams.get("from");
  // Never fetch earlier than the oldest portfolio history in the database: the
  // chart cannot show it, and it keeps the upstream window bounded.
  const earliest = await earliestPortfolioDate();
  const requested = fromParam && ISO_DAY.test(fromParam) ? fromParam : earliest;
  const from = requested > earliest ? requested : earliest;

  const prices = await ensureBenchmarkSeries(symbol, from);
  return Response.json(
    { symbol, name: BENCHMARKS[symbol].name, currency: BENCHMARKS[symbol].currency, prices },
    { headers: { "Cache-Control": "private, max-age=300, stale-while-revalidate=3600" } },
  );
}

export const GET = withUser(GET_unwrapped, {
  rateLimit: { scope: "benchmark", limit: 60, windowMs: 60_000 },
  error: { scope: "benchmark:list", message: "benchmark unavailable", status: 502 },
});
