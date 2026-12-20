import { fetchChart } from "@/lib/yahoo";
import { getUserId } from "@/lib/auth";
import { rateLimited } from "@/lib/rate-limit";
import { withTelemetryFlush } from "@/lib/telemetry-route";
import { parseChartBatchRequest } from "@/lib/chart-batch";

/**
 * Batch sibling of `/api/chart` for the watchlist, which otherwise fires one
 * HTTP request (and one serverless invocation/cold cache) per watched symbol.
 * The response keeps the per-item `{ chart }` shape so existing parsers work.
 */
async function POST_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const limited = rateLimited(req, {
    scope: "charts",
    limit: 60,
    windowMs: 60_000,
    key: userId,
  });
  if (limited) return limited;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }
  const { items, range } = parseChartBatchRequest(body);
  if (!items.length) return Response.json({ error: "valid symbols required" }, { status: 400 });
  const entries = await Promise.all(
    items.map(async (item) => {
      const chart = await fetchChart(item.symbol, item.exchange, range);
      return [item.id, { chart }] as const;
    }),
  );
  return Response.json({ charts: Object.fromEntries(entries) });
}

export const POST = withTelemetryFlush(POST_unwrapped);
