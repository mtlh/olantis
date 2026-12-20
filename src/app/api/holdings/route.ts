import { getDb } from "@/lib/db";
import { holdings, portfolios, accounts, providers, transactions } from "@/lib/db/schema";
import { eq, sql } from "drizzle-orm";
import { after } from "next/server";
import { getUserId } from "@/lib/auth";
import { serverError } from "@/lib/api-error";
import {
  loadOwnedHolding,
  loadOwnedHoldings,
  ownedHoldingQuery,
  ownedHoldingsQuery,
} from "@/lib/ownership";
import { isCashSymbol } from "@/lib/format";
import {
  isIsoDate,
  normalizeSymbol,
  parseHoldingCurrency,
  parsePriceUpdates,
} from "@/lib/validation";
import { refreshAggregatesForUser } from "@/lib/backfill";
import { withTelemetryFlush } from "@/lib/telemetry-route";

async function GET_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json([]);
  const { searchParams } = new URL(req.url);
  const portfolioId = searchParams.get("portfolioId");
  const providerId = searchParams.get("providerId");
  const accountId = searchParams.get("accountId");
  const db = getDb();
  let rows: Array<typeof holdings.$inferSelect> = [];
  try {
    rows = await loadOwnedHoldings(db, userId, { portfolioId, providerId, accountId });
  } catch (error) {
    return serverError("holdings:list", error, { message: "Unable to load holdings" });
  }
  return Response.json(rows);
}

function capStr(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

async function POST_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json()) as {
    id?: string;
    portfolioId?: string | null;
    providerId?: string | null;
    accountId?: string | null;
    symbol?: string;
    name?: string;
    shares?: number;
    avgPrice?: number;
    currentPrice?: number;
    currency?: string;
    sector?: string | null;
    purchaseDate?: string;
    exchange?: string;
  };
  const {
    id,
    portfolioId,
    providerId,
    accountId,
    symbol,
    name,
    shares,
    avgPrice,
    currentPrice,
    currency,
    sector,
    purchaseDate,
    exchange,
  } = body;
  const rawSymbol = typeof symbol === "string" ? symbol.trim() : "";
  if (rawSymbol && !normalizeSymbol(rawSymbol)) {
    return Response.json({ error: "invalid symbol" }, { status: 400 });
  }
  const symbolStr = normalizeSymbol(rawSymbol) ?? "";
  if (purchaseDate != null && !isIsoDate(purchaseDate)) {
    return Response.json({ error: "purchaseDate must be YYYY-MM-DD" }, { status: 400 });
  }
  const sharesNum = Number(shares);
  const avgPriceNum = Number(avgPrice);
  const currentPriceNum = currentPrice == null ? avgPriceNum : Number(currentPrice);
  const nameStr = capStr(name, 80).trim();
  // CASH is a base-currency balance, not a quoted security; ignore whatever
  // currency a quote lookup put on it (Yahoo's CASH ticker is USD).
  const currencyStr = isCashSymbol(symbolStr) ? "GBP" : (parseHoldingCurrency(currency) ?? "GBP");
  const exchangeStr = exchange != null ? capStr(exchange, 16) || null : null;
  const db = getDb();
  if (id) {
    // Resolve ownership and the (independent) destination portfolio together:
    // one wave instead of holding -> owner table -> destination portfolio.
    const [ownedRows, destinationRows] = await db.batch([
      ownedHoldingQuery(db, userId, id),
      db
        .select()
        .from(portfolios)
        .where(eq(portfolios.id, portfolioId ?? "")),
    ]);
    const h = ownedRows.at(0);
    if (!h) {
      const exists = await db.select({ id: holdings.id }).from(holdings).where(eq(holdings.id, id));
      return exists.length
        ? Response.json({ error: "forbidden" }, { status: 403 })
        : Response.json({ error: "holding not found" }, { status: 404 });
    }
    const patch: Partial<typeof holdings.$inferInsert> = {};
    if (symbolStr) {
      if (!Number.isFinite(sharesNum) || sharesNum <= 0)
        return Response.json({ error: "shares must be > 0" }, { status: 400 });
      if (!Number.isFinite(avgPriceNum) || avgPriceNum <= 0)
        return Response.json({ error: "avgPrice must be > 0" }, { status: 400 });
      if (!Number.isFinite(currentPriceNum))
        return Response.json({ error: "currentPrice must be a finite number" }, { status: 400 });
      patch.symbol = symbolStr;
      patch.name = nameStr || symbolStr;
      patch.shares = sharesNum;
      patch.avgPrice = avgPriceNum;
      patch.currentPrice = currentPriceNum;
      patch.currency = currencyStr;
      patch.sector = typeof sector === "string" ? capStr(sector, 48).trim() || null : null;
      patch.purchaseDate = purchaseDate;
      patch.exchange = exchangeStr;
    }
    if (portfolioId !== undefined && portfolioId !== h.portfolioId) {
      if (portfolioId) {
        const p = destinationRows.at(0);
        if (p?.userId !== userId)
          return Response.json({ error: "portfolio not found" }, { status: 404 });
        patch.portfolioId = portfolioId;
        patch.accountId = p.accountId;
        patch.providerId = p.providerId;
      } else {
        patch.portfolioId = null;
      }
    }
    if (Object.keys(patch).length === 0)
      return Response.json({ error: "nothing to update" }, { status: 400 });
    // Any edit can change the reconstructed past (shares, dates, symbol, portfolio).
    patch.historyBackfilledAt = null;
    const updates: Array<Promise<unknown>> = [
      db.update(holdings).set(patch).where(eq(holdings.id, id)),
    ];
    if (patch.portfolioId !== undefined) {
      updates.push(
        db
          .update(transactions)
          .set({ portfolioId: patch.portfolioId })
          .where(eq(transactions.holdingId, id)),
      );
    }
    await Promise.all(updates);
    return Response.json({ id });
  }
  if (!symbolStr) return Response.json({ error: "symbol required" }, { status: 400 });
  if (!Number.isFinite(sharesNum) || sharesNum <= 0)
    return Response.json({ error: "shares must be > 0" }, { status: 400 });
  if (!Number.isFinite(avgPriceNum) || avgPriceNum <= 0)
    return Response.json({ error: "avgPrice must be > 0" }, { status: 400 });
  if (!Number.isFinite(currentPriceNum))
    return Response.json({ error: "currentPrice must be a finite number" }, { status: 400 });
  const hasPortfolio = portfolioId != null;
  const hasProvider = providerId != null;
  const hasAccount = accountId != null;
  if (!hasPortfolio && !hasProvider && !hasAccount)
    return Response.json(
      { error: "portfolioId, providerId or accountId required" },
      { status: 400 },
    );
  const nid = crypto.randomUUID();
  const sectorStr = typeof sector === "string" ? capStr(sector, 48).trim() || null : null;
  // Conditional INSERT: the ownership checks ride inside the statement's WHERE
  // clause, so creating a holding is one round trip instead of one read wave
  // (portfolio/provider/account, in sequence) plus the insert.
  const inserted = (await db.execute(sql`
    INSERT INTO holdings (
      id, portfolio_id, provider_id, account_id, user_id, symbol, name,
      shares, avg_price, current_price, currency, sector, purchase_date,
      exchange, last_refreshed_at
    )
    SELECT
      ${nid}::text, ${portfolioId ?? null}::text, ${providerId ?? null}::text,
      ${accountId ?? null}::text, ${userId}::text, ${symbolStr}::text,
      ${nameStr || symbolStr}::text, ${sharesNum}::numeric, ${avgPriceNum}::numeric,
      ${currentPriceNum}::numeric, ${currencyStr}::text, ${sectorStr}::text,
      ${purchaseDate ?? null}::text, ${exchangeStr}::text, NULL::integer
    WHERE
      (${portfolioId == null} OR EXISTS (
        SELECT 1 FROM portfolios WHERE id = ${portfolioId ?? null} AND user_id = ${userId}
      ))
      AND (${providerId == null} OR EXISTS (
        SELECT 1 FROM providers WHERE id = ${providerId ?? null} AND user_id = ${userId}
      ))
      AND (${accountId == null} OR EXISTS (
        SELECT 1 FROM accounts WHERE id = ${accountId ?? null} AND user_id = ${userId}
      ))
    RETURNING id
  `)) as unknown as { rows?: Array<{ id?: string }> };
  if (!inserted.rows?.length) {
    const [pRows, prRows, aRows] = await Promise.all([
      hasPortfolio
        ? db
            .select({ userId: portfolios.userId })
            .from(portfolios)
            .where(eq(portfolios.id, portfolioId))
        : Promise.resolve([]),
      hasProvider
        ? db
            .select({ userId: providers.userId })
            .from(providers)
            .where(eq(providers.id, providerId))
        : Promise.resolve([]),
      hasAccount
        ? db.select({ userId: accounts.userId }).from(accounts).where(eq(accounts.id, accountId))
        : Promise.resolve([]),
    ]);
    if (hasPortfolio && pRows[0]?.userId !== userId)
      return Response.json({ error: "portfolio not found" }, { status: 404 });
    if (hasProvider && prRows[0]?.userId !== userId)
      return Response.json({ error: "provider not found" }, { status: 404 });
    if (hasAccount && aRows[0]?.userId !== userId)
      return Response.json({ error: "account not found" }, { status: 404 });
    return serverError("holdings:create", new Error("conditional insert returned no row"), {
      message: "Unable to add holding",
    });
  }
  return Response.json({ id: nid });
}

async function DELETE_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });
  const db = getDb();
  const row = await loadOwnedHolding(db, userId, id);
  if (!row) {
    const exists = await db.select({ id: holdings.id }).from(holdings).where(eq(holdings.id, id));
    return exists.length
      ? Response.json({ error: "forbidden" }, { status: 403 })
      : Response.json({ error: "not found" }, { status: 404 });
  }
  await db.delete(holdings).where(eq(holdings.id, id));
  // The deleted position cascades out of holding_snapshots; rebuild the
  // aggregate series so the chart does not keep counting it. That rebuild
  // reads and rewrites the user's whole history, so it rides out after the
  // response instead of holding the delete open.
  const run = () => refreshAggregatesForUser(userId).catch(() => {});
  try {
    after(run);
  } catch {
    void run();
  }
  return Response.json({ ok: true });
}

async function PATCH_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json()) as { symbols?: unknown; force?: unknown };
  // A bulk refresh writes straight into numeric/currency columns, so each
  // entry is validated here: an unparseable price or a junk currency would
  // otherwise be stored and then break FX conversion and formatting.
  const updates = parsePriceUpdates(body.symbols);
  if (!updates.size) {
    return Response.json(
      { error: "symbols with a finite price and supported currency required" },
      { status: 400 },
    );
  }
  const force = body.force === true;
  const db = getDb();
  // Both reads depend only on the user id, so one batch covers them instead of
  // two sequential Neon round trips.
  let all: Array<typeof holdings.$inferSelect> = [];
  let portfolioTypes: Array<{ id: string; type: string }> = [];
  try {
    [all, portfolioTypes] = await db.batch([
      ownedHoldingsQuery(db, userId),
      db
        .select({ id: portfolios.id, type: portfolios.type })
        .from(portfolios)
        .where(eq(portfolios.userId, userId)),
    ]);
  } catch (error) {
    return serverError("holdings:price-refresh", error, { message: "Unable to load holdings" });
  }
  const manualIds = new Set(portfolioTypes.filter((p) => p.type === "manual").map((p) => p.id));
  const now = Math.floor(Date.now() / 1000);
  const DAY = 86400;
  let updated = 0;
  let skipped = 0;
  let manualSkipped = 0;
  let nextAllowedAt: number | null = null;
  const toUpdate: Array<{ id: string; price: number; currency: string; ts: number }> = [];
  const updatedRows: Array<typeof holdings.$inferSelect> = [];
  for (const h of all) {
    const upd = updates.get(h.symbol.trim().toUpperCase());
    if (!upd) continue;
    if (h.portfolioId && manualIds.has(h.portfolioId)) {
      manualSkipped++;
      continue;
    }
    if (isCashSymbol(h.symbol)) {
      skipped++;
      continue;
    }
    if (!force && h.lastRefreshedAt && now - h.lastRefreshedAt < DAY) {
      skipped++;
      const wait = h.lastRefreshedAt + DAY;
      if (nextAllowedAt === null || wait < nextAllowedAt) nextAllowedAt = wait;
      continue;
    }
    toUpdate.push({ id: h.id, price: upd.price, currency: upd.currency, ts: now });
    updatedRows.push({
      ...h,
      currentPrice: upd.price,
      currency: upd.currency,
      lastRefreshedAt: now,
    });
    updated++;
  }
  if (toUpdate.length) {
    await db.execute(
      sql`UPDATE holdings SET current_price = v.price, currency = v.currency, last_refreshed_at = v.ts FROM (VALUES ${sql.join(
        toUpdate.map(
          (u) => sql`(${u.id}::text, ${u.price}::numeric, ${u.currency}::text, ${u.ts}::integer)`,
        ),
        sql`, `,
      )}) AS v(id, price, currency, ts) WHERE holdings.id = v.id`,
    );
  }
  if (!force && updated === 0 && skipped > 0) {
    return Response.json(
      {
        ok: false,
        error: "daily limit",
        message: "Prices already refreshed within 24h",
        nextAllowedAt,
        skipped,
      },
      { status: 429 },
    );
  }
  return Response.json({
    ok: true,
    updated,
    skipped,
    manualSkipped,
    nextAllowedAt,
    holdings: updatedRows,
  });
}

export const GET = withTelemetryFlush(GET_unwrapped);
export const POST = withTelemetryFlush(POST_unwrapped);
export const PATCH = withTelemetryFlush(PATCH_unwrapped);
export const DELETE = withTelemetryFlush(DELETE_unwrapped);
