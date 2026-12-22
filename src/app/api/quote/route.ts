import { fetchQuotes } from "@/lib/yahoo";
import { isListedSymbol } from "@/lib/format";
import { badRequest, jsonError, parseJsonBody, withUser } from "@/lib/api-route";

const EXCHANGE = /^[A-Z0-9 .-]{0,16}$/i;

async function POST_unwrapped(req: Request) {
  const parsed = await parseJsonBody<{
    symbols?: Array<{ symbol?: string; exchange?: string } | null>;
  }>(req);
  if (!parsed.ok) return parsed.response;
  const { symbols } = parsed.body;
  if (!Array.isArray(symbols) || !symbols.length) return Response.json({});
  if (symbols.length > 500) return jsonError("maximum 500 symbols per request", 413);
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
  const { searchParams } = new URL(req.url);
  const s = searchParams.get("symbol");
  const exchangeParam = searchParams.get("exchange") ?? undefined;
  if (!s || !isListedSymbol(s)) return badRequest("valid symbol required");
  const exchange = exchangeParam && EXCHANGE.test(exchangeParam) ? exchangeParam : undefined;
  const withPreviousClose = searchParams.get("withPreviousClose") === "1";
  return Response.json(
    await fetchQuotes([{ symbol: s, exchange }], {
      disambiguate: true,
      requirePreviousClose: withPreviousClose,
    }),
  );
}

export const GET = withUser(GET_unwrapped, {
  rateLimit: { scope: "quote:single", limit: 60, windowMs: 60_000 },
  error: { scope: "quote:single", message: "Unable to load quote" },
});
export const POST = withUser(POST_unwrapped, {
  rateLimit: { scope: "quote:batch", limit: 30, windowMs: 60_000 },
  error: { scope: "quote:batch", message: "Unable to load quotes" },
});
