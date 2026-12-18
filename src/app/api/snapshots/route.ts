import { getDb } from "@/lib/db";
import {
  snapshots,
  portfolioSnapshots,
  holdingSnapshots,
  portfolios,
  holdings,
  providers,
  accounts,
  transactions as transactionsTable,
} from "@/lib/db/schema";
import { eq, inArray, and, gte, sql } from "drizzle-orm";
import { getUserId } from "@/lib/auth";
import {
  holdingValueGBP,
  todayISODate,
  rangeCutoff,
  valueChangeOverRange,
  withDefaultFxRates,
} from "@/lib/format";
import {
  buildReturnSeries,
  emptyReturnSeriesMap,
  transactionsForHolding,
  type ReturnHoldingInput,
  type ReturnSeriesMap,
  type ReturnTransaction,
} from "@/lib/returns";
import { getLatestFxRates } from "@/lib/fx";
import { windowSeries } from "@/lib/snapshot-window";
import type { HoldingMoverChanges } from "@/lib/store";
import { isIsoDate } from "@/lib/validation";
import { withTelemetryFlush } from "@/lib/telemetry-route";

const MAX_SNAPSHOT_HOLDINGS = 5_000;
const MAX_SNAPSHOT_PORTFOLIOS = 1_000;

async function GET_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId)
    return Response.json({
      total: [],
      byPortfolio: {},
      byHolding: {},
      moverChanges: {},
      returns: emptyReturnSeriesMap(),
    });
  const db = getDb();
  const { searchParams } = new URL(req.url);
  const holdingId = searchParams.get("holdingId");
  const range = searchParams.get("range");
  const cutoff = range ? rangeCutoff(range) : null;
  const applyWindow = cutoff == null;

  if (holdingId) {
    const totalConds = [eq(snapshots.userId, userId)];
    if (cutoff) totalConds.push(gte(snapshots.date, cutoff));
    const holdingConds = [
      eq(holdingSnapshots.userId, userId),
      eq(holdingSnapshots.holdingId, holdingId),
    ];
    if (cutoff) holdingConds.push(gte(holdingSnapshots.date, cutoff));

    const [totalRows, holdingRows, hRows, txRows] = await db.batch([
      db
        .select({ date: snapshots.date, value: snapshots.value })
        .from(snapshots)
        .where(and(...totalConds))
        .orderBy(snapshots.date),
      db
        .select({
          date: holdingSnapshots.date,
          value: holdingSnapshots.value,
          holdingId: holdingSnapshots.holdingId,
        })
        .from(holdingSnapshots)
        .where(and(...holdingConds))
        .orderBy(holdingSnapshots.date),
      db
        .select({
          id: holdings.id,
          symbol: holdings.symbol,
          name: holdings.name,
          shares: holdings.shares,
          purchaseDate: holdings.purchaseDate,
          portfolioId: holdings.portfolioId,
        })
        .from(holdings)
        .where(eq(holdings.id, holdingId)),
      db
        .select({
          holdingId: transactionsTable.holdingId,
          portfolioId: transactionsTable.portfolioId,
          symbol: transactionsTable.symbol,
          type: transactionsTable.type,
          shares: transactionsTable.shares,
          date: transactionsTable.date,
          createdAt: transactionsTable.createdAt,
        })
        .from(transactionsTable)
        .where(eq(transactionsTable.userId, userId)),
    ]);

    const total = (totalRows as Array<{ date: string; value: number }>).map((r) => ({
      date: r.date,
      value: r.value,
    }));
    const finalTotal = applyWindow ? windowSeries(total) : total;

    const byHolding: Partial<
      Record<string, { symbol: string; name: string; data: Array<{ date: string; value: number }> }>
    > = {};
    for (const r of holdingRows as Array<{ date: string; value: number; holdingId: string }>) {
      const key = r.holdingId;
      const entry = byHolding[key] ?? { symbol: "", name: "", data: [] };
      entry.data.push({ date: r.date, value: r.value });
      byHolding[key] = entry;
    }
    const h = (
      hRows as Array<{
        id: string;
        symbol: string;
        name: string;
        shares: number;
        purchaseDate: string | null;
        portfolioId: string | null;
      }>
    ).at(0);
    for (const entry of Object.values(byHolding)) {
      if (!entry) continue;
      if (h) {
        entry.symbol = h.symbol;
        entry.name = h.name;
      }
      if (applyWindow) entry.data = windowSeries(entry.data);
    }

    const returns = emptyReturnSeriesMap();
    const holdingEntry = byHolding[holdingId];
    if (h && holdingEntry?.data.length) {
      const transactions = txRows as ReturnTransaction[];
      const holdingReturn = buildReturnSeries(
        [
          {
            id: h.id,
            portfolioId: h.portfolioId,
            shares: h.shares,
            purchaseDate: h.purchaseDate,
            transactions: transactionsForHolding(
              { id: h.id, symbol: h.symbol, portfolioId: h.portfolioId },
              transactions,
            ),
            values: holdingRows,
          },
        ],
        { holdingIds: new Set([h.id]) },
      );
      returns.total = applyWindow
        ? windowSeries(holdingReturn.byHolding[h.id] ?? [])
        : (holdingReturn.byHolding[h.id] ?? []);
      for (const [key, series] of Object.entries(holdingReturn.byHolding)) {
        if (!series) continue;
        returns.byHolding[key] = applyWindow ? windowSeries(series) : series;
      }
    }

    return Response.json(
      { total: finalTotal, byPortfolio: {}, byHolding, returns },
      { headers: { "Cache-Control": "private, max-age=30, stale-while-revalidate=300" } },
    );
  }

  const totalConds = [eq(snapshots.userId, userId)];
  if (cutoff) totalConds.push(gte(snapshots.date, cutoff));
  const portConds = [eq(portfolioSnapshots.userId, userId)];
  if (cutoff) portConds.push(gte(portfolioSnapshots.date, cutoff));
  const holdConds = [eq(holdingSnapshots.userId, userId)];
  if (cutoff) holdConds.push(gte(holdingSnapshots.date, cutoff));

  const [[totalRows, perPort, portfolioRows, perHolding, hs, providerRows, txRows], fx] =
    await Promise.all([
      db.batch([
        db
          .select({ date: snapshots.date, value: snapshots.value })
          .from(snapshots)
          .where(and(...totalConds))
          .orderBy(snapshots.date),
        db
          .select({
            portfolioId: portfolioSnapshots.portfolioId,
            date: portfolioSnapshots.date,
            value: portfolioSnapshots.value,
          })
          .from(portfolioSnapshots)
          .where(and(...portConds))
          .orderBy(portfolioSnapshots.portfolioId, portfolioSnapshots.date),
        db
          .select({
            id: portfolios.id,
            name: portfolios.name,
            accountId: portfolios.accountId,
            providerId: portfolios.providerId,
          })
          .from(portfolios)
          .where(eq(portfolios.userId, userId)),
        db
          .select({
            holdingId: holdingSnapshots.holdingId,
            date: holdingSnapshots.date,
            value: holdingSnapshots.value,
          })
          .from(holdingSnapshots)
          .where(and(...holdConds))
          .orderBy(holdingSnapshots.holdingId, holdingSnapshots.date),
        db
          .select({
            id: holdings.id,
            symbol: holdings.symbol,
            name: holdings.name,
            shares: holdings.shares,
            currentPrice: holdings.currentPrice,
            currency: holdings.currency,
            portfolioId: holdings.portfolioId,
            providerId: holdings.providerId,
            accountId: holdings.accountId,
            purchaseDate: holdings.purchaseDate,
          })
          .from(holdings)
          .where(eq(holdings.userId, userId)),
        db
          .select({ id: providers.id, accountId: providers.accountId })
          .from(providers)
          .where(eq(providers.userId, userId)),
        db
          .select({
            holdingId: transactionsTable.holdingId,
            portfolioId: transactionsTable.portfolioId,
            symbol: transactionsTable.symbol,
            type: transactionsTable.type,
            shares: transactionsTable.shares,
            date: transactionsTable.date,
            createdAt: transactionsTable.createdAt,
          })
          .from(transactionsTable)
          .where(eq(transactionsTable.userId, userId)),
      ]),
      getLatestFxRates().catch(() => ({ date: null, rates: {} })),
    ]);

  type PortfolioMetaRow = {
    id: string;
    name: string;
    accountId: string | null;
    providerId: string | null;
  };
  const portfolioMetaRows = portfolioRows as PortfolioMetaRow[];
  const nameById = new Map(portfolioMetaRows.map((p) => [p.id, p.name]));
  const portfolioById = new Map(portfolioMetaRows.map((p) => [p.id, p]));
  const providerById = new Map(
    (providerRows as Array<{ id: string; accountId: string }>).map((p) => [p.id, p]),
  );
  const byPortfolio: Partial<
    Record<string, { name: string; data: Array<{ date: string; value: number }> }>
  > = {};
  for (const r of perPort as Array<{ portfolioId: string; date: string; value: number }>) {
    const key = r.portfolioId;
    const entry = byPortfolio[key] ?? { name: nameById.get(key) ?? key.slice(0, 6), data: [] };
    entry.data.push({ date: r.date, value: r.value });
    byPortfolio[key] = entry;
  }
  for (const entry of Object.values(byPortfolio)) {
    if (!entry) continue;
    if (applyWindow) entry.data = windowSeries(entry.data);
  }

  type HoldingRow = {
    id: string;
    symbol: string;
    name: string;
    shares: number;
    currentPrice: number;
    currency: string;
    portfolioId: string | null;
    providerId: string | null;
    accountId: string | null;
    purchaseDate: string | null;
  };
  const holdingById = new Map((hs as HoldingRow[]).map((h) => [h.id, h]));
  const allByHolding: Partial<
    Record<string, { symbol: string; name: string; data: Array<{ date: string; value: number }> }>
  > = {};
  for (const r of perHolding as Array<{ holdingId: string; date: string; value: number }>) {
    const key = r.holdingId;
    const entry = allByHolding[key] ?? { symbol: "", name: "", data: [] };
    entry.data.push({ date: r.date, value: r.value });
    allByHolding[key] = entry;
  }
  // Mirror lib/bootstrap.ts: only direct holdings keep a full series, and every
  // holding gets its mover changes precomputed so the client never has to scan
  // a per-holding series for the dashboard movers.
  const fxRates = withDefaultFxRates(fx.rates);
  const byHolding: Record<
    string,
    { symbol: string; name: string; data: Array<{ date: string; value: number }> }
  > = {};
  const moverChanges: Record<string, HoldingMoverChanges> = {};
  for (const key of Object.keys(allByHolding)) {
    const entry = allByHolding[key];
    if (!entry) continue;
    const h = holdingById.get(key);
    if (applyWindow) entry.data = windowSeries(entry.data);
    if (!h || !(h.shares > 0)) continue;
    entry.symbol = h.symbol;
    entry.name = h.name;
    if (!h.portfolioId) byHolding[key] = entry;
    const currentValue = holdingValueGBP(h, fxRates);
    moverChanges[key] = {
      change1M: valueChangeOverRange(entry.data, "1M", currentValue),
      change3M: valueChangeOverRange(entry.data, "3M", currentValue),
      change1Y: valueChangeOverRange(entry.data, "1Y", currentValue),
      changeMax: valueChangeOverRange(entry.data, "MAX", currentValue),
    };
  }

  const valuesByHolding = new Map<string, Array<{ date: string; value: number }>>();
  for (const r of perHolding as Array<{ holdingId: string; date: string; value: number }>) {
    const list = valuesByHolding.get(r.holdingId) ?? [];
    list.push({ date: r.date, value: r.value });
    valuesByHolding.set(r.holdingId, list);
  }
  const returnTransactions = txRows as ReturnTransaction[];
  const returnHoldings: ReturnHoldingInput[] = (hs as HoldingRow[]).map((holding) => {
    const portfolio = holding.portfolioId ? portfolioById.get(holding.portfolioId) : undefined;
    const providerId = holding.providerId ?? portfolio?.providerId ?? null;
    const provider = providerId ? providerById.get(providerId) : undefined;
    const accountId = holding.accountId ?? portfolio?.accountId ?? provider?.accountId ?? null;
    return {
      id: holding.id,
      portfolioId: holding.portfolioId,
      providerId,
      accountId,
      shares: holding.shares,
      purchaseDate: holding.purchaseDate,
      transactions: transactionsForHolding(holding, returnTransactions),
      values: valuesByHolding.get(holding.id) ?? [],
    };
  });
  const returns: ReturnSeriesMap = buildReturnSeries(returnHoldings, {
    includeHoldingSeries: false,
  });
  if (applyWindow) {
    returns.total = windowSeries(returns.total);
    for (const key of Object.keys(returns.byPortfolio)) {
      returns.byPortfolio[key] = windowSeries(returns.byPortfolio[key] ?? []);
    }
    for (const key of Object.keys(returns.byAccount)) {
      returns.byAccount[key] = windowSeries(returns.byAccount[key] ?? []);
    }
    for (const key of Object.keys(returns.byProvider)) {
      returns.byProvider[key] = windowSeries(returns.byProvider[key] ?? []);
    }
  }

  const totalArr = (totalRows as Array<{ date: string; value: number }>).map((r) => ({
    date: r.date,
    value: r.value,
  }));
  const finalTotal = applyWindow ? windowSeries(totalArr) : totalArr;

  return Response.json(
    { total: finalTotal, byPortfolio, byHolding, moverChanges, returns },
    { headers: { "Cache-Control": "private, max-age=30, stale-while-revalidate=300" } },
  );
}

function finiteNumber(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function POST_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  let body: {
    value?: unknown;
    date?: unknown;
    portfolios?: unknown;
    portfolioId?: unknown;
    portfolioValue?: unknown;
    holdings?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }
  const d = typeof body.date === "string" && body.date ? body.date : todayISODate();
  if (!isIsoDate(d)) return Response.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  const db = getDb();

  // Ownership checks and the holding rows they gate are independent reads, so
  // one Neon round trip covers all four instead of four sequential ones.
  const holdingValues = (Array.isArray(body.holdings) ? body.holdings : []) as Array<{
    id?: unknown;
    value?: unknown;
  } | null>;
  if (holdingValues.length > MAX_SNAPSHOT_HOLDINGS) {
    return Response.json(
      { error: `maximum ${MAX_SNAPSHOT_HOLDINGS} holdings per request` },
      { status: 413 },
    );
  }
  const portfoliosBody = (Array.isArray(body.portfolios) ? body.portfolios : []) as Array<{
    id?: unknown;
    value?: unknown;
  } | null>;
  if (portfoliosBody.length > MAX_SNAPSHOT_PORTFOLIOS) {
    return Response.json(
      { error: `maximum ${MAX_SNAPSHOT_PORTFOLIOS} portfolios per request` },
      { status: 413 },
    );
  }
  const holdingIds = holdingValues
    .map((h) => h?.id)
    .filter((x): x is string => typeof x === "string");

  const [ownedPf, ownedPr, ownedAcc, holdingRows] = await db.batch([
    db.select({ id: portfolios.id }).from(portfolios).where(eq(portfolios.userId, userId)),
    db.select({ id: providers.id }).from(providers).where(eq(providers.userId, userId)),
    db.select({ id: accounts.id }).from(accounts).where(eq(accounts.userId, userId)),
    db.select().from(holdings).where(inArray(holdings.id, holdingIds)),
  ]);
  const ownedPids = new Set(ownedPf.map((p) => p.id));
  const ownedPrids = new Set(ownedPr.map((p) => p.id));
  const ownedAids = new Set(ownedAcc.map((a) => a.id));

  const topValue = finiteNumber(body.value);
  const writes: Array<Promise<unknown>> = [];
  if (topValue != null) {
    writes.push(
      db
        .insert(snapshots)
        .values({ userId, date: d, value: topValue })
        .onConflictDoUpdate({
          target: [snapshots.userId, snapshots.date],
          set: { value: topValue, origin: "recorded" },
        }),
    );
  }

  const batch: Array<{ portfolioId: string; value: number }> = [];
  if (Array.isArray(body.portfolios)) {
    for (const p of portfoliosBody) {
      if (!p?.id || typeof p.id !== "string" || !ownedPids.has(p.id)) continue;
      const v = finiteNumber(p.value);
      if (v == null) continue;
      batch.push({ portfolioId: p.id, value: v });
    }
  }
  if (typeof body.portfolioId === "string" && body.portfolioId && ownedPids.has(body.portfolioId)) {
    const v = finiteNumber(body.portfolioValue ?? body.value);
    if (v != null) batch.push({ portfolioId: body.portfolioId, value: v });
  }
  if (batch.length) {
    writes.push(
      db
        .insert(portfolioSnapshots)
        .values(batch.map((b) => ({ userId, portfolioId: b.portfolioId, date: d, value: b.value })))
        .onConflictDoUpdate({
          target: [
            portfolioSnapshots.userId,
            portfolioSnapshots.portfolioId,
            portfolioSnapshots.date,
          ],
          set: { value: sql`excluded.value`, origin: "recorded" },
        }),
    );
  }

  if (holdingIds.length) {
    // Map lookup: the loop below used to scan `holdingValues` per row, which is
    // quadratic on a large holdings list.
    const valueById = new Map<string, number>();
    for (const h of holdingValues) {
      if (typeof h?.id !== "string") continue;
      const v = finiteNumber(h.value);
      if (v != null) valueById.set(h.id, v);
    }
    const holdingBatch: Array<{ holdingId: string; value: number }> = [];
    for (const h of holdingRows) {
      const owned =
        (h.portfolioId != null && ownedPids.has(h.portfolioId)) ||
        (h.providerId != null && ownedPrids.has(h.providerId)) ||
        (h.accountId != null && ownedAids.has(h.accountId)) ||
        h.userId === userId;
      if (!owned) continue;
      const v = valueById.get(h.id);
      if (v == null) continue;
      holdingBatch.push({ holdingId: h.id, value: v });
    }
    if (holdingBatch.length) {
      writes.push(
        db
          .insert(holdingSnapshots)
          .values(
            holdingBatch.map((b) => ({ userId, holdingId: b.holdingId, date: d, value: b.value })),
          )
          .onConflictDoUpdate({
            target: [holdingSnapshots.userId, holdingSnapshots.holdingId, holdingSnapshots.date],
            set: { value: sql`excluded.value`, origin: "recorded" },
          }),
      );
    }
  }
  // Independent table writes: run them together rather than awaiting each.
  if (writes.length) await Promise.all(writes);
  return Response.json({ ok: true });
}

export const GET = withTelemetryFlush(GET_unwrapped);
export const POST = withTelemetryFlush(POST_unwrapped);
