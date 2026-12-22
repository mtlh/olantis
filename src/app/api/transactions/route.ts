import { getDb } from "@/lib/db";
import { holdings, portfolios, transactions } from "@/lib/db/schema";
import { and, desc, eq, sql } from "drizzle-orm";
import { loadOwnedHolding, ownedHoldingsQuery } from "@/lib/ownership";
import {
  cleanText,
  isIsoDate,
  MAX_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  normalizeSymbol,
  parseHoldingCurrency,
} from "@/lib/validation";
import {
  badRequest,
  forbidden,
  jsonError,
  notFound,
  parseJsonBody,
  withUser,
} from "@/lib/api-route";

async function GET_unwrapped(req: Request, userId: string) {
  const { searchParams } = new URL(req.url);
  const portfolioId = searchParams.get("portfolioId");
  const holdingId = searchParams.get("holdingId");
  const symbol = searchParams.get("symbol");
  const limitParam = searchParams.get("limit");
  let limit = 1000;
  if (limitParam) {
    const n = Number(limitParam);
    if (Number.isFinite(n) && n > 0) limit = Math.min(Math.floor(n), 5000);
  }
  const db = getDb();
  const conds = [eq(transactions.userId, userId)];
  if (portfolioId) conds.push(eq(transactions.portfolioId, portfolioId));
  if (holdingId) conds.push(eq(transactions.holdingId, holdingId));
  if (symbol) conds.push(eq(transactions.symbol, symbol.toUpperCase()));
  const rows = await db
    .select()
    .from(transactions)
    .where(and(...conds))
    .orderBy(desc(transactions.date), desc(transactions.createdAt))
    .limit(limit);
  return Response.json(rows);
}

async function POST_unwrapped(req: Request, userId: string) {
  const parsed = await parseJsonBody<{
    portfolioId?: string | null;
    holdingId?: string;
    symbol?: string;
    name?: string;
    type?: string;
    shares?: number;
    price?: number;
    date?: string;
    note?: string;
    currency?: string;
  }>(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const { holdingId, symbol, type, shares, price, date, note } = body;
  if (!type || !["buy", "sell"].includes(type)) return badRequest("type must be buy or sell");
  // Number.isFinite rejects NaN/Infinity as well as non-numeric input. A plain
  // `Number(x) <= 0` check passes `"abc"` (NaN) and `"1e400"` (Infinity), both
  // of which would otherwise be written into the money/quantity columns and
  // permanently corrupt the holding.
  const s = Number(shares);
  const pr = Number(price);
  if (!Number.isFinite(s) || s <= 0) return badRequest("shares must be a finite number > 0");
  if (!Number.isFinite(pr) || pr <= 0) return badRequest("price must be a finite number > 0");
  const db = getDb();
  let portfolioId: string | null = body.portfolioId ?? null;

  let holding: typeof holdings.$inferSelect | null = null;
  let targetSymbol = normalizeSymbol(symbol) ?? "";
  let targetName = cleanText(body.name, MAX_NAME_LENGTH);

  if (holdingId) {
    const owned = await loadOwnedHolding(db, userId, holdingId);
    if (!owned) {
      const exists = await db
        .select({ id: holdings.id })
        .from(holdings)
        .where(eq(holdings.id, holdingId));
      return exists.length ? forbidden() : notFound("holding not found");
    }
    if (portfolioId && portfolioId !== owned.portfolioId) return badRequest("holding mismatch");
    holding = owned;
    portfolioId = holding.portfolioId;
    targetSymbol = holding.symbol;
    targetName = holding.name;
  } else if (portfolioId) {
    // Ownership and the position list are independent reads, so fetch them in
    // one round trip and reject afterwards. Filter the position lookup to the
    // requested symbol instead of shipping every holding in the portfolio.
    const symbolMatch = targetSymbol ? eq(holdings.symbol, targetSymbol) : sql`false`;
    const [p, all] = await db.batch([
      db.select().from(portfolios).where(eq(portfolios.id, portfolioId)),
      db
        .select()
        .from(holdings)
        .where(and(eq(holdings.portfolioId, portfolioId), symbolMatch)),
    ]);
    if (p[0]?.userId !== userId) return notFound("portfolio not found");
    if (!targetSymbol) return badRequest("valid symbol required");
    holding = all.find((h) => h.symbol === targetSymbol) ?? null;
  } else {
    return badRequest("holdingId or portfolioId required");
  }

  const d = date?.trim() ? date.trim() : new Date().toISOString().split("T")[0];
  if (!isIsoDate(d)) return badRequest("date must be YYYY-MM-DD");

  if (type === "sell") {
    if (!holding) return badRequest("no holding to sell");
    if (s > holding.shares + 1e-6)
      return badRequest(`cannot sell ${s} — only ${holding.shares} shares held`);
  }

  let createdHoldingId: string | null = null;
  let createdHolding: typeof holdings.$inferSelect | null = null;
  if (type === "buy" && !holding) {
    createdHoldingId = crypto.randomUUID();
    const currency = parseHoldingCurrency(body.currency) ?? "GBP";
    createdHolding = {
      id: createdHoldingId,
      portfolioId,
      providerId: null,
      accountId: null,
      userId,
      symbol: targetSymbol,
      name: targetName || targetSymbol,
      shares: s,
      avgPrice: pr,
      currentPrice: pr,
      currency,
      sector: null,
      purchaseDate: d,
      exchange: null,
      lastRefreshedAt: null,
      historyBackfilledAt: null,
      historyBackfillAttempts: 0,
      historyBackfillError: null,
    };
  }

  const id = crypto.randomUUID();
  const transaction = {
    id,
    userId,
    portfolioId,
    holdingId: holding?.id ?? createdHoldingId,
    symbol: targetSymbol,
    name: targetName,
    type,
    shares: s,
    price: pr,
    date: d,
    note: cleanText(note, MAX_NOTE_LENGTH) || null,
    createdAt: Math.floor(Date.now() / 1000),
  };

  // The recalculated position travels back with the transaction so the client
  // can paint the new shares, totals and trade row without a follow-up read.
  // The transaction row and the holding write are independent statements once
  // the new position values are known, so one db.batch sends both in a single
  // round trip (and atomically: a failed insert cannot leave a half-applied
  // trade, unlike the old sequential awaits).
  let updatedHolding: typeof holdings.$inferSelect | null = createdHolding;
  let holdingUpdate: { shares: number; avgPrice?: number } | null = null;
  if (type === "buy" && holding) {
    const newShares = holding.shares + s;
    const newAvg = (holding.shares * holding.avgPrice + s * pr) / newShares;
    holdingUpdate = { shares: newShares, avgPrice: newAvg };
    updatedHolding = { ...holding, shares: newShares, avgPrice: newAvg };
  } else if (type === "sell" && holding) {
    const shares = Math.max(0, holding.shares - s);
    holdingUpdate = { shares };
    updatedHolding = { ...holding, shares };
  }

  if (createdHolding) {
    await db.batch([
      db.insert(holdings).values(createdHolding),
      db.insert(transactions).values(transaction),
    ]);
  } else if (holding && holdingUpdate) {
    await db.batch([
      db.insert(transactions).values(transaction),
      db
        .update(holdings)
        .set({ ...holdingUpdate, historyBackfilledAt: null })
        .where(eq(holdings.id, holding.id)),
    ]);
  } else {
    await db.insert(transactions).values(transaction);
  }

  return Response.json({ id, ok: true, transaction, holding: updatedHolding });
}

async function DELETE_unwrapped(req: Request, userId: string) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return badRequest("id required");
  const db = getDb();
  const tx = (
    await db
      .select()
      .from(transactions)
      .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
  ).at(0);
  if (!tx) return notFound();
  if (tx.type !== "buy" && tx.type !== "sell")
    return badRequest("Only buy/sell transactions affect holdings");

  // Candidate positions, the user's owned positions for that symbol, and the
  // symbol ledger are independent once the transaction is loaded, so one batch
  // resolves them together instead of walking ownership one candidate at a time.
  const [candidateRows, ownedRows, symbolLedger] = await db.batch([
    db.select().from(holdings).where(eq(holdings.symbol, tx.symbol)),
    ownedHoldingsQuery(db, userId, { symbol: tx.symbol, includeEmpty: true }),
    db
      .select()
      .from(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.symbol, tx.symbol))),
  ]);
  const candidates = candidateRows.filter(
    (h) => !tx.portfolioId || h.portfolioId === tx.portfolioId,
  );
  const ownedIds = new Set(ownedRows.map((h) => h.id));
  let holding = candidates.find((h) => tx.holdingId === h.id);
  if (holding) {
    if (!ownedIds.has(holding.id)) return forbidden();
  } else {
    holding = candidates.find((h) => ownedIds.has(h.id));
  }
  if (!holding) return jsonError("The position for this transaction no longer exists", 409);
  const resolvedHolding = holding;

  const ledger = symbolLedger.filter(
    (item) =>
      (item.type === "buy" || item.type === "sell") &&
      (tx.portfolioId
        ? item.portfolioId === tx.portfolioId
        : item.holdingId === resolvedHolding.id),
  );
  const ordered = [...ledger].sort(
    (a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt,
  );

  // Recover the opening position by reversing the complete weighted-average
  // ledger from today's state, then replay it without the deleted trade.
  let shares = holding.shares;
  let average = holding.avgPrice;
  for (const item of [...ordered].reverse()) {
    if (item.type === "sell") shares += item.shares;
    else {
      const priorShares = shares - item.shares;
      if (priorShares < -1e-6)
        return jsonError("Cannot safely reverse this transaction history", 409);
      const priorCost = shares * average - item.shares * item.price;
      shares = Math.max(0, priorShares);
      average = shares > 1e-6 ? Math.max(0, priorCost) / shares : 0;
    }
  }
  for (const item of ordered) {
    if (item.id === id) continue;
    if (item.type === "buy") {
      const next = shares + item.shares;
      average = next > 0 ? (shares * average + item.shares * item.price) / next : 0;
      shares = next;
    } else {
      if (item.shares > shares + 1e-6)
        return jsonError("Deleting this transaction would leave a later sale uncovered", 409);
      shares = Math.max(0, shares - item.shares);
      if (shares <= 1e-6) {
        shares = 0;
        average = 0;
      }
    }
  }
  await db.batch([
    db.delete(transactions).where(eq(transactions.id, id)),
    db
      .update(holdings)
      .set({ shares, avgPrice: average, historyBackfilledAt: null })
      .where(eq(holdings.id, resolvedHolding.id)),
  ]);
  // Return the recalculated position so the caller can update in place instead
  // of re-reading the holding after the delete.
  return Response.json({
    ok: true,
    id,
    holding: { ...resolvedHolding, shares, avgPrice: average },
  });
}

export const GET = withUser(GET_unwrapped, {
  unauthorized: () => Response.json([]),
  error: { scope: "transactions:list", message: "Unable to load transactions" },
});
export const POST = withUser(POST_unwrapped, {
  error: {
    scope: "transactions:create",
    message: "Unable to record transaction",
    status: 500,
  },
});
export const DELETE = withUser(DELETE_unwrapped, {
  error: { scope: "transactions:delete", message: "Unable to delete transaction" },
});
