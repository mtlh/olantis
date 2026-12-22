import { fetchChart } from "@/lib/yahoo";
import { parseChartBatchRequest } from "@/lib/chart-batch";
import { badRequest, parseJsonBody, withUser } from "@/lib/api-route";

/**
 * Batch sibling of `/api/chart` for the watchlist, which otherwise fires one
 * HTTP request (and one serverless invocation/cold cache) per watched symbol.
 * The response keeps the per-item `{ chart }` shape so existing parsers work.
 */
async function POST_unwrapped(req: Request) {
  const parsed = await parseJsonBody(req);
  if (!parsed.ok) return parsed.response;
  const { items, range } = parseChartBatchRequest(parsed.body);
  if (!items.length) return badRequest("valid symbols required");
  const entries = await Promise.all(
    items.map(async (item) => {
      const chart = await fetchChart(item.symbol, item.exchange, range);
      return [item.id, { chart }] as const;
    }),
  );
  return Response.json({ charts: Object.fromEntries(entries) });
}

export const POST = withUser(POST_unwrapped, {
  rateLimit: { scope: "charts", limit: 60, windowMs: 60_000 },
  error: { scope: "charts:fetch", message: "Unable to load charts" },
});
