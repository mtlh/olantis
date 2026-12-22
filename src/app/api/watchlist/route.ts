import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { watchlistItems } from "@/lib/db/schema";
import { isListedSymbol } from "@/lib/format";
import { cleanText, MAX_NAME_LENGTH, parseHoldingCurrency } from "@/lib/validation";
import { badRequest, jsonError, parseJsonBody, withUser } from "@/lib/api-route";

async function GET_unwrapped(_req: Request, userId: string) {
  const rows = await getDb()
    .select()
    .from(watchlistItems)
    .where(eq(watchlistItems.userId, userId))
    .orderBy(desc(watchlistItems.createdAt));
  return Response.json(rows);
}

async function POST_unwrapped(req: Request, userId: string) {
  const parsed = await parseJsonBody<{
    symbol?: string;
    name?: string;
    exchange?: string;
    currency?: string;
  }>(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const symbol = body.symbol?.trim().toUpperCase() ?? "";
  if (!isListedSymbol(symbol)) return badRequest("valid symbol required");
  const db = getDb();
  const id = crypto.randomUUID();
  const name = cleanText(body.name, MAX_NAME_LENGTH);
  const exchange = cleanText(body.exchange, 16);
  const currency = parseHoldingCurrency(body.currency) ?? "";
  // Let the (user_id, symbol) unique index decide membership in one statement
  // instead of a SELECT followed by an INSERT — the old order also raced two
  // concurrent adds of the same symbol.
  const inserted = await db
    .insert(watchlistItems)
    .values({
      id,
      userId,
      symbol,
      name: name || symbol,
      exchange: exchange || null,
      currency: currency || null,
      createdAt: Math.floor(Date.now() / 1000),
    })
    .onConflictDoNothing({ target: [watchlistItems.userId, watchlistItems.symbol] })
    .returning({ id: watchlistItems.id });
  if (!inserted.length) return jsonError(`${symbol} is already on your watchlist`, 409);
  return Response.json({ id });
}

async function DELETE_unwrapped(req: Request, userId: string) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return badRequest("id required");
  await getDb()
    .delete(watchlistItems)
    .where(and(eq(watchlistItems.id, id), eq(watchlistItems.userId, userId)));
  return Response.json({ ok: true });
}

export const GET = withUser(GET_unwrapped, {
  error: { scope: "watchlist:list", message: "Unable to load watchlist" },
});
export const POST = withUser(POST_unwrapped, {
  error: { scope: "watchlist:add", message: "Unable to add symbol" },
});
export const DELETE = withUser(DELETE_unwrapped, {
  error: { scope: "watchlist:remove", message: "Unable to remove symbol" },
});
