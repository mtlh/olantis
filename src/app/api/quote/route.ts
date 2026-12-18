import { fetchQuotes } from "@/lib/yahoo";
import { getUserId } from "@/lib/auth";
import { isListedSymbol } from "@/lib/format";
import { rateLimited } from "@/lib/rate-limit";
import { withTelemetryFlush } from "@/lib/telemetry-route";

const EXCHANGE = /^[A-Z0-9 .-]{0,16}$/i;

async function POST_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const limited = rateLimited(req, {
    scope: "quote:batch",
    limit: 30,
    windowMs: 60_000,
    key: userId,
  });
  if (limited) return limited;
  let body: { symbols?: Array<{ symbol?: string; exchange?: string } | null> };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }
  const { symbols } = body;
  if (!Array.isArray(symbols) || !symbols.length) return Response.json({});
  if (symbols.length > 500)
    return Response.json({ error: "maximum 500 symbols per request" }, { status: 413 });
  const valid = symbols
    .filter(
      (s): s is { symbol: string; exchange?: string } =>
        typeof s?.symbol === "string" && isListedSymbol(s.symbol),
    )
    .map((s) => ({
      symbol: s.symbol,
      exchange: s.exchange && EXCHANGE.test(s.exchange) ? s.exchange : undefined,
    }));
  if (!valid.length) return Response.json({});
  return Response.json(await fetchQuotes(valid, { disambiguate: true }));
}

async function GET_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const limited = rateLimited(req, {
    scope: "quote:single",
    limit: 60,
    windowMs: 60_000,
    key: userId,
  });
  if (limited) return limited;
  const { searchParams } = new URL(req.url);
  const s = searchParams.get("symbol");
  const exchangeParam = searchParams.get("exchange") ?? undefined;
  if (!s || !isListedSymbol(s))
    return Response.json({ error: "valid symbol required" }, { status: 400 });
  const exchange = exchangeParam && EXCHANGE.test(exchangeParam) ? exchangeParam : undefined;
  const withPreviousClose = searchParams.get("withPreviousClose") === "1";
  return Response.json(
    await fetchQuotes([{ symbol: s, exchange }], {
      disambiguate: true,
      requirePreviousClose: withPreviousClose,
    }),
  );
}

export const GET = withTelemetryFlush(GET_unwrapped);
export const POST = withTelemetryFlush(POST_unwrapped);
