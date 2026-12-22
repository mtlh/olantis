import { asc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { ownedHoldingsQuery } from "@/lib/ownership";
import {
  accounts,
  type holdings as holdingsTable,
  goals as goalsTable,
  portfolios as portfoliosTable,
  providers as providersTable,
  retirementPlanProfiles,
  transactions as transactionsTable,
  userSettings,
} from "@/lib/db/schema";
import { getLatestFxRates } from "@/lib/fx";
import { windowSeries } from "@/lib/snapshot-window";
import {
  windowedHoldingSnapshotsQuery,
  windowedTotalSnapshotsQuery,
  type HoldingSnapshotRow,
  type TotalSnapshotRow,
} from "@/lib/snapshot-queries";
import { applyDemoBootstrapRepair, type DemoBootstrapHistory } from "@/lib/demo-bootstrap";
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
import { FULL_WORKSPACE_BOOTSTRAP_NEEDS, type WorkspaceBootstrapNeeds } from "@/lib/workspace-data";
import type { Holding, SnapResponse, WorkspaceBootstrap } from "@/lib/store";

/**
 * First-paint workspace data (the `WorkspaceBootstrap` type lives in
 * lib/store with the client hooks that consume it), resolved on the server in
 * AuthenticatedDashboardLayout before the page HTML is sent.
 *
 * The payload is route-scoped: accounts/providers/portfolios/holdings,
 * settings, fx, goals and retirement plans always travel in the first HTML.
 * Windowed total history, precomputed moverChanges and flow-adjusted returns
 * load only on sections that draw them (dashboard/performance/dashboards, and
 * totals-only for goals). Routes without snapshots receive
 * `snapshotsOmitted: true` so the client hooks fetch /api/snapshots if the
 * user later soft-navigates to a charting section.
 *
 * Full per-portfolio / per-holding history and transactions are fetched
 * client-side after paint via the existing /api routes. Goals ride along (a
 * handful of small rows) because the goals page's metric band changes shape
 * with them: leaving them to a client fetch painted the empty variant first
 * and shifted the chart card down when the real one landed (CLS 0.08 on
 * /goals).
 */
export async function loadWorkspaceBootstrap(
  userId: string,
  needs: WorkspaceBootstrapNeeds = FULL_WORKSPACE_BOOTSTRAP_NEEDS,
): Promise<WorkspaceBootstrap> {
  const [rows, fx] = await Promise.all([
    loadBootstrapRows(userId, needs),
    getLatestFxRates().catch(() => ({ date: null, rates: {} })),
  ]);

  const fxRates = withDefaultFxRates(fx.rates);
  const history: DemoBootstrapHistory | null = rows.snapshotsOmitted
    ? null
    : {
        totalSnapshots: rows.totalSnapshots,
        perHoldingSnapshots: rows.perHoldingSnapshots,
      };
  const demo = await applyDemoBootstrapRepair({
    userId,
    fxRates,
    holdings: rows.holdingRows,
    history,
  });
  const holdingRows = demo.holdings;
  const totalSnapshots = demo.history?.totalSnapshots ?? rows.totalSnapshots;
  const perHoldingSnapshots = demo.history?.perHoldingSnapshots ?? rows.perHoldingSnapshots;

  const liveHoldings: Holding[] = holdingRows.map((holding) => ({
    id: holding.id,
    symbol: holding.symbol,
    name: holding.name,
    shares: holding.shares,
    avgPrice: holding.avgPrice,
    currentPrice: holding.currentPrice,
    currency: holding.currency ?? "GBP",
    sector: holding.sector,
    purchaseDate: holding.purchaseDate ?? "",
    exchange: holding.exchange ?? undefined,
    portfolioId: holding.portfolioId,
    providerId: holding.providerId,
    accountId: holding.accountId,
    userId: holding.userId,
    lastRefreshedAt: holding.lastRefreshedAt,
  }));

  const holdingsByPortfolio = new Map<string, Holding[]>();
  for (const h of liveHoldings) {
    if (!h.portfolioId) continue;
    const list = holdingsByPortfolio.get(h.portfolioId) ?? [];
    list.push(h);
    holdingsByPortfolio.set(h.portfolioId, list);
  }

  const snapshotsOmitted = rows.snapshotsOmitted;
  const snapshots: SnapResponse = {
    total: [],
    byPortfolio: {},
    moverChanges: {},
    returns: emptyReturnSeriesMap(),
  };
  if (!snapshotsOmitted) {
    snapshots.total = windowSeries(
      totalSnapshots.map((row) => ({ date: row.date, value: row.value })),
    );
    if (needs.snapshotDetails) {
      // Per-holding history is the bulk of the old payload — one long series per
      // holding. The first paint only needs the strongest/weakest movers (four
      // numbers per holding), so reduce every series to moverChanges here and
      // drop the series themselves. Full byPortfolio/byHolding history arrives
      // via /api/snapshots after paint (see snapshotsDeferred below).
      const holdingById = new Map(holdingRows.map((h) => [h.id, h]));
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
      const portfolioById = new Map(
        rows.portfolioRows.map((portfolio) => [portfolio.id, portfolio]),
      );
      const providerById = new Map(rows.providerRows.map((provider) => [provider.id, provider]));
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
          transactions: transactionsForHolding(holding, rows.transactionRows),
          values: valuesByHolding.get(holding.id) ?? [],
        };
      });
      const returns: ReturnSeriesMap = emptyReturnSeriesMap();
      const builtReturns = buildReturnSeries(returnHoldings, { includeHoldingSeries: false });
      returns.total = windowSeries(builtReturns.total);
      snapshots.moverChanges = moverChanges;
      snapshots.returns = returns;
    }
  }

  const today = todayISODate();
  const snapshotsFresh = !snapshotsOmitted && totalSnapshots.some((row) => row.date === today);

  return {
    goals: rows.goalRows.map((row) => ({
      id: row.id,
      name: row.name,
      targetValue: Number(row.targetValue),
      targetDate: row.targetDate,
    })),
    accounts: rows.accountRows,
    providers: rows.providerRows,
    portfolios: rows.portfolioRows.map((p) => ({
      id: p.id,
      userId: p.userId,
      accountId: p.accountId,
      providerId: p.providerId,
      name: p.name,
      type: p.type === "manual" ? "manual" : "live",
      color: p.color,
      sortOrder: p.sortOrder,
      createdAt: p.createdAt,
      holdings: holdingsByPortfolio.get(p.id) ?? [],
    })),
    holdings: liveHoldings,
    snapshots,
    retirementPlans: rows.retirementRows.map((row) => ({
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
    settings: rows.settingsRows[0] ?? {},
    fx: { date: fx.date, rates: fx.rates },
    snapshotsFresh,
    snapshotsDeferred: true,
    snapshotsOmitted,
  };
}

type AccountRow = typeof accounts.$inferSelect;
type ProviderRow = typeof providersTable.$inferSelect;
type PortfolioRow = typeof portfoliosTable.$inferSelect;
type SettingsRow = typeof userSettings.$inferSelect;
type RetirementPlanRow = typeof retirementPlanProfiles.$inferSelect;
type HoldingRow = typeof holdingsTable.$inferSelect;
type GoalRow = { id: string; name: string; targetValue: number; targetDate: string };

type BootstrapRows = {
  accountRows: AccountRow[];
  providerRows: ProviderRow[];
  portfolioRows: PortfolioRow[];
  settingsRows: SettingsRow[];
  retirementRows: RetirementPlanRow[];
  holdingRows: HoldingRow[];
  goalRows: GoalRow[];
  totalSnapshots: TotalSnapshotRow[];
  perHoldingSnapshots: HoldingSnapshotRow[];
  transactionRows: ReturnTransaction[];
  snapshotsOmitted: boolean;
};

/**
 * One wave, one round trip. Neon is HTTP-based, so each await is a network
 * round trip; `ownedHoldingsQuery` expresses ownership as `IN (subquery)` so
 * every read travels in a single `db.batch()`. Snapshot queries are only added
 * to the batch when the route renders history, and each snapshot query carries
 * the SQL window predicate instead of selecting the user's entire history.
 */
async function loadBootstrapRows(
  userId: string,
  needs: WorkspaceBootstrapNeeds,
): Promise<BootstrapRows> {
  const db = getDb();

  const accountQuery = db.select().from(accounts).where(eq(accounts.userId, userId));
  const providerQuery = db.select().from(providersTable).where(eq(providersTable.userId, userId));
  const portfolioQuery = db
    .select()
    .from(portfoliosTable)
    .where(eq(portfoliosTable.userId, userId));
  const settingsQuery = db.select().from(userSettings).where(eq(userSettings.userId, userId));
  const retirementQuery = db
    .select()
    .from(retirementPlanProfiles)
    .where(eq(retirementPlanProfiles.userId, userId))
    .orderBy(asc(retirementPlanProfiles.sortOrder), asc(retirementPlanProfiles.createdAt));
  const holdingsQuery = ownedHoldingsQuery(db, userId);
  const goalQuery = db
    .select({
      id: goalsTable.id,
      name: goalsTable.name,
      targetValue: goalsTable.targetValue,
      targetDate: goalsTable.targetDate,
    })
    .from(goalsTable)
    .where(eq(goalsTable.userId, userId));

  const baseQueries = [
    accountQuery,
    providerQuery,
    portfolioQuery,
    settingsQuery,
    retirementQuery,
    holdingsQuery,
    goalQuery,
  ] as const;

  if (needs.snapshots && needs.snapshotDetails) {
    const transactionQuery = db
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
      .where(eq(transactionsTable.userId, userId));
    const [
      accountRows,
      providerRows,
      portfolioRows,
      settingsRows,
      retirementRows,
      holdingRows,
      goalRows,
      totalSnapshots,
      perHoldingSnapshots,
      transactionRows,
    ] = await db.batch([
      ...baseQueries,
      windowedTotalSnapshotsQuery(db, userId),
      windowedHoldingSnapshotsQuery(db, userId),
      transactionQuery,
    ] as const);
    return {
      accountRows,
      providerRows,
      portfolioRows,
      settingsRows,
      retirementRows,
      holdingRows,
      goalRows,
      totalSnapshots,
      perHoldingSnapshots,
      transactionRows,
      snapshotsOmitted: false,
    };
  }

  if (needs.snapshots) {
    const [
      accountRows,
      providerRows,
      portfolioRows,
      settingsRows,
      retirementRows,
      holdingRows,
      goalRows,
      totalSnapshots,
    ] = await db.batch([...baseQueries, windowedTotalSnapshotsQuery(db, userId)] as const);
    return {
      accountRows,
      providerRows,
      portfolioRows,
      settingsRows,
      retirementRows,
      holdingRows,
      goalRows,
      totalSnapshots,
      perHoldingSnapshots: [],
      transactionRows: [],
      snapshotsOmitted: false,
    };
  }

  const [
    accountRows,
    providerRows,
    portfolioRows,
    settingsRows,
    retirementRows,
    holdingRows,
    goalRows,
  ] = await db.batch(baseQueries);
  return {
    accountRows,
    providerRows,
    portfolioRows,
    settingsRows,
    retirementRows,
    holdingRows,
    goalRows,
    totalSnapshots: [],
    perHoldingSnapshots: [],
    transactionRows: [],
    snapshotsOmitted: true,
  };
}
