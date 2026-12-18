import { and, desc, eq } from "drizzle-orm";
import { getUserId } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { watchlistItems } from "@/lib/db/schema";
import { isListedSymbol } from "@/lib/format";
import { cleanText, MAX_NAME_LENGTH, parseHoldingCurrency } from "@/lib/validation";
import { serverError } from "@/lib/api-error";
import { withTelemetryFlush } from "@/lib/telemetry-route";

async function GET_unwrapped() {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    const rows = await getDb()
      .select()
      .from(watchlistItems)
      .where(eq(watchlistItems.userId, userId))
      .orderBy(desc(watchlistItems.createdAt));
    return Response.json(rows);
  } catch (error) {
    return serverError("watchlist:list", error, { message: "Unable to load watchlist" });
  }
}

async function POST_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  let body: { symbol?: string; name?: string; exchange?: string; currency?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }
  const symbol = body.symbol?.trim().toUpperCase() ?? "";
  if (!isListedSymbol(symbol))
    return Response.json({ error: "valid symbol required" }, { status: 400 });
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
  if (!inserted.length)
    return Response.json({ error: `${symbol} is already on your watchlist` }, { status: 409 });
  return Response.json({ id });
}

async function DELETE_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });
  await getDb()
    .delete(watchlistItems)
    .where(and(eq(watchlistItems.id, id), eq(watchlistItems.userId, userId)));
  return Response.json({ ok: true });
}

export const GET = withTelemetryFlush(GET_unwrapped);
export const POST = withTelemetryFlush(POST_unwrapped);
export const DELETE = withTelemetryFlush(DELETE_unwrapped);
