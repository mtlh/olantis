import { asc, eq } from "drizzle-orm";
import { after } from "next/server";
import { getDb } from "@/lib/db";
import { ownedHoldingsQuery } from "@/lib/ownership";
import {
  accounts,
  type holdings as holdingsTable,
  goals as goalsTable,
  portfolios as portfoliosTable,
  providers as providersTable,
  snapshots as snapshotsTable,
  holdingSnapshots,
  retirementPlanProfiles,
  transactions as transactionsTable,
  userSettings,
} from "@/lib/db/schema";
import {
  latestFxRatesFromRows,
  latestFxRatesQuery,
  rememberLatestFxRates,
  type LatestFxRateRow,
} from "@/lib/fx";
import { windowSeries } from "@/lib/snapshot-window";
import { isDemoUserId } from "@/lib/auth";
import { hasDemoSeedPlaceholders, refreshDemoSeedPrices } from "@/lib/demo-prices";
import { ensureDemoMarketHistory } from "@/lib/demo-history-store";
import { demoBootstrapRepairMode, demoHistoryNeedsDailyRebuild } from "@/lib/demo-history";
import {
  buildReturnSeries,
  emptyReturnSeriesMap,
  transactionsForHolding,
  type ReturnHoldingInput,
  type ReturnSeriesMap,
  type ReturnTransaction,
} from "@/lib/returns";
import {
  holdingValueGBP,
  valueChangeOverRange,
  todayISODate,
  withDefaultFxRates,
} from "@/lib/format";
import type {
  Account,
  Holding,
  Portfolio,
  Provider,
  SnapResponse,
  Snapshot,
  WorkspaceBootstrap,
} from "@/lib/store";

/**
 * First-paint workspace data (the `WorkspaceBootstrap` type lives in
 * lib/store with the client hooks that consume it), resolved on the server in
 * AuthenticatedDashboardLayout before the page HTML is sent. The payload is
 * trimmed for FCP: accounts/providers/
 * portfolios/holdings, settings, fx, goals, the windowed total series and
 * precomputed moverChanges travel in the first HTML. Full per-portfolio /
 * per-holding history and transactions are fetched client-side after
 * paint via the existing /api routes. Goals ride along (a handful of small
 * rows) because the goals page's metric band changes shape with them: leaving
 * them to a client fetch painted the empty variant first and shifted the
 * chart card down when the real one landed (CLS 0.08 on /goals).
 */
export async function loadWorkspaceBootstrap(userId: string): Promise<WorkspaceBootstrap> {
  const db = getDb();

  // One wave, one round trip. Neon is HTTP-based, so each await is a network
  // round trip; holdings used to need a *second* wave because its ownership
  // predicate was built from the account/provider/portfolio ids from the first.
  // `ownedHoldingsQuery` expresses that as `IN (subquery)` instead, so every
  // read the workspace needs now travels in a single `db.batch()`.
  type AccountRow = typeof accounts.$inferSelect;
  type ProviderRow = typeof providersTable.$inferSelect;
  type PortfolioRow = typeof portfoliosTable.$inferSelect;
  type SettingsRow = typeof userSettings.$inferSelect;
  type RetirementPlanRow = typeof retirementPlanProfiles.$inferSelect;
  type HoldingRow = typeof holdingsTable.$inferSelect;

  // First-paint payload only: accounts/providers/portfolios/holdings/settings
  // + windowed total series + moverChanges. Deferred to client fetch after
  // paint (smaller first HTML, fewer Neon round trips before streaming):
  // - byPortfolio full series -> /api/snapshots (useSnapshots refresh)
  // - byHolding full series -> /api/snapshots or ?holdingId= (on demand)
  // - transactions -> /api/transactions (useTransactions refresh)
  const batchRes = await db.batch([
    db.select().from(accounts).where(eq(accounts.userId, userId)),
    db.select().from(providersTable).where(eq(providersTable.userId, userId)),
    db.select().from(portfoliosTable).where(eq(portfoliosTable.userId, userId)),
    db
      .select({ date: snapshotsTable.date, value: snapshotsTable.value })
      .from(snapshotsTable)
      .where(eq(snapshotsTable.userId, userId)),
    db
      .select({
        holdingId: holdingSnapshots.holdingId,
        date: holdingSnapshots.date,
        value: holdingSnapshots.value,
      })
      .from(holdingSnapshots)
      .where(eq(holdingSnapshots.userId, userId)),
    db.select().from(userSettings).where(eq(userSettings.userId, userId)),
    db
      .select()
      .from(retirementPlanProfiles)
      .where(eq(retirementPlanProfiles.userId, userId))
      .orderBy(asc(retirementPlanProfiles.sortOrder), asc(retirementPlanProfiles.createdAt)),
    ownedHoldingsQuery(db, userId),
    db
      .select({
        id: goalsTable.id,
        name: goalsTable.name,
        targetValue: goalsTable.targetValue,
        targetDate: goalsTable.targetDate,
      })
      .from(goalsTable)
      .where(eq(goalsTable.userId, userId)),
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
    latestFxRatesQuery(),
  ]);
  const typed = batchRes as unknown as [
    AccountRow[],
    ProviderRow[],
    PortfolioRow[],
    Array<{ date: string; value: number }>,
    Array<{ holdingId: string; date: string; value: number }>,
    SettingsRow[],
    RetirementPlanRow[],
    HoldingRow[],
    Array<{ id: string; name: string; targetValue: string | number; targetDate: string }>,
    ReturnTransaction[],
    LatestFxRateRow[],
  ];
  const fx = rememberLatestFxRates(latestFxRatesFromRows(typed[10]));
  const accountRows = typed[0];
  const providerRows = typed[1];
  const portfolioRows = typed[2];
  let totalSnapshots = typed[3];
  let perHoldingSnapshots = typed[4];
  const settingsRows = typed[5];
  const retirementRows = typed[6];
  // Already restricted to `shares > 0` by the query, so no second filter pass.
  let holdingRows = typed[7];
  const transactionRows = typed[9];

  // Older demo tenants may carry hardcoded seed prices, synthetic curves
  // unrelated to each symbol, or the old weekly-thinned history. Repairs that
  // change the chart's shape (sparse totals or missing per-holding history)
  // are awaited and re-read here, so a direct /dashboard visit shows daily
  // points on the very first load instead of racing /api/snapshots against a
  // background rewrite. A tenant whose stored series is already complete only
  // needs prices/completion markers refreshed; that Yahoo work stays off the
  // render path in `after()` so slow quotes/history cannot delay first paint.
  if (isDemoUserId(userId)) {
    const demoRates = withDefaultFxRates(fx.rates);
    const sparseDemoHistory = demoHistoryNeedsDailyRebuild(totalSnapshots.length);
    const holdingPoints = new Map<string, number>();
    for (const row of perHoldingSnapshots) {
      holdingPoints.set(row.holdingId, (holdingPoints.get(row.holdingId) ?? 0) + 1);
    }
    const repairMode = demoBootstrapRepairMode({
      totalPoints: totalSnapshots.length,
      holdings: holdingRows,
      holdingPoints,
      hasPlaceholders: hasDemoSeedPlaceholders(holdingRows),
    });
    if (repairMode !== "none") {
      const repair = async () => {
        let repairedRows = holdingRows;
        if (hasDemoSeedPlaceholders(repairedRows)) {
          const priceRepair = await refreshDemoSeedPrices(repairedRows).catch(() => null);
          if (priceRepair?.patches.size) {
            repairedRows = repairedRows.map((holding) => {
              const patch = priceRepair.patches.get(holding.id);
              return patch ? { ...holding, ...patch } : holding;
            });
          }
        }
        const existingSeries = new Map<string, Array<{ date: string; value: number }>>();
        for (const row of perHoldingSnapshots) {
          const list = existingSeries.get(row.holdingId) ?? [];
          list.push({ date: row.date, value: row.value });
          existingSeries.set(row.holdingId, list);
        }
        for (const list of existingSeries.values())
          list.sort((a, b) => a.date.localeCompare(b.date));
        const repaired = await ensureDemoMarketHistory(userId, repairedRows, {
          rates: demoRates,
          force: sparseDemoHistory,
          previousSeries: existingSeries,
        }).catch(() => null);
        if (repaired?.changed) {
          repairedRows = repairedRows.map((holding) => {
            const patch = repaired.patches.get(holding.id);
            return patch ? { ...holding, ...patch } : holding;
          });
        }
        return { changed: Boolean(repaired?.changed), rows: repairedRows };
      };
      if (repairMode === "blocking") {
        const result = await repair();
        holdingRows = result.rows;
        if (result.changed) {
          const [freshTotal, freshHoldingRows] = await db.batch([
            db
              .select({ date: snapshotsTable.date, value: snapshotsTable.value })
              .from(snapshotsTable)
              .where(eq(snapshotsTable.userId, userId)),
            db
              .select({
                holdingId: holdingSnapshots.holdingId,
                date: holdingSnapshots.date,
                value: holdingSnapshots.value,
              })
              .from(holdingSnapshots)
              .where(eq(holdingSnapshots.userId, userId)),
          ]);
          totalSnapshots = freshTotal;
          perHoldingSnapshots = freshHoldingRows;
        }
      } else {
        const run = () => {
          void repair();
        };
        try {
          after(run);
        } catch {
          // Outside a request (no `after`): run unawaited.
          run();
        }
      }
    }
  }
  const liveHoldings = holdingRows as unknown as Holding[];

  const holdingsByPortfolio = new Map<string, Holding[]>();
  for (const h of liveHoldings) {
    if (!h.portfolioId) continue;
    const list = holdingsByPortfolio.get(h.portfolioId) ?? [];
    list.push(h);
    holdingsByPortfolio.set(h.portfolioId, list);
  }

  // Per-holding history is the bulk of the old payload — one long series per
  // holding. The first paint only needs the strongest/weakest movers (four
  // numbers per holding), so reduce every series to moverChanges here and drop
  // the series themselves. Full byPortfolio/byHolding history arrives via
  // /api/snapshots after paint (see snapshotsDeferred below).
  const holdingById = new Map(holdingRows.map((h) => [h.id, h]));
  const fxRates = withDefaultFxRates(fx.rates);
  const allByHolding: NonNullable<SnapResponse["byHolding"]> = {};
  for (const row of perHoldingSnapshots) {
    const entry = (allByHolding[row.holdingId] ??= { symbol: "", name: "", data: [] });
    entry.data.push({ date: row.date, value: row.value });
  }
  const moverChanges: NonNullable<SnapResponse["moverChanges"]> = {};
  for (const [id, entry] of Object.entries(allByHolding)) {
    const h = holdingById.get(id);
    entry.data = windowSeries(entry.data);
    if (!h || !(h.shares > 0)) continue;
    entry.symbol = h.symbol;
    entry.name = h.name;
    const currentValue = holdingValueGBP(h, fxRates);
    moverChanges[id] = {
      change1M: valueChangeOverRange(entry.data, "1M", currentValue),
      change3M: valueChangeOverRange(entry.data, "3M", currentValue),
      change1Y: valueChangeOverRange(entry.data, "1Y", currentValue),
      changeMax: valueChangeOverRange(entry.data, "MAX", currentValue),
    };
  }

  const valuesByHolding = new Map<string, Array<{ date: string; value: number }>>();
  for (const row of perHoldingSnapshots) {
    const list = valuesByHolding.get(row.holdingId) ?? [];
    list.push({ date: row.date, value: row.value });
    valuesByHolding.set(row.holdingId, list);
  }
  const portfolioById = new Map(portfolioRows.map((portfolio) => [portfolio.id, portfolio]));
  const providerById = new Map(providerRows.map((provider) => [provider.id, provider]));
  const returnHoldings: ReturnHoldingInput[] = holdingRows.map((holding) => {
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
      transactions: transactionsForHolding(holding, transactionRows),
      values: valuesByHolding.get(holding.id) ?? [],
    };
  });
  const returns: ReturnSeriesMap = emptyReturnSeriesMap();
  const builtReturns = buildReturnSeries(returnHoldings, { includeHoldingSeries: false });
  returns.total = windowSeries(builtReturns.total);

  const total: Snapshot[] = windowSeries(
    totalSnapshots.map((row) => ({ date: row.date, value: row.value })),
  );

  const today = todayISODate();
  const snapshotsFresh = totalSnapshots.some((row) => row.date === today);

  const goalRows = typed[8];

  return {
    goals: goalRows.map((row) => ({
      id: row.id,
      name: row.name,
      targetValue: Number(row.targetValue),
      targetDate: row.targetDate,
    })),
    accounts: accountRows as unknown as Account[],
    providers: providerRows as unknown as Provider[],
    portfolios: portfolioRows.map((p) => ({
      ...p,
      holdings: holdingsByPortfolio.get(p.id) ?? [],
    })) as unknown as Portfolio[],
    holdings: liveHoldings,
    snapshots: { total, byPortfolio: {}, moverChanges, returns },
    retirementPlans: retirementRows.map((row) => ({
      id: row.id,
      name: row.name,
      isActive: row.isActive === 1,
      sortOrder: row.sortOrder,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      currentAge: row.currentAge,
      retireAge: row.retireAge,
      planToAge: row.planToAge,
      monthlyContribution: row.monthlyContribution,
      growthRate: row.growthRate,
      inflationRate: row.inflationRate,
      withdrawalRate: row.withdrawalRate,
      targetIncomeMonthly: row.targetIncomeMonthly,
      includeStatePension: row.includeStatePension === 1,
      statePensionMonthly: row.statePensionMonthly,
      rulesetVersion: row.rulesetVersion,
    })),
    settings: settingsRows[0] ?? {},
    fx: { date: fx.date, rates: fx.rates },
    snapshotsFresh,
    snapshotsDeferred: true,
  };
}
