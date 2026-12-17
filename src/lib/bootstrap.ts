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
  userSettings,
} from "@/lib/db/schema";
import { getLatestFxRates } from "@/lib/fx";
import { windowSeries } from "@/lib/snapshot-window";
import { isDemoUserId } from "@/lib/auth";
import { hasDemoSeedPlaceholders, refreshDemoSeedPrices } from "@/lib/demo-prices";
import { pointsByHolding as countPointsByHolding, rebaseDemoHistory, topUpDemoHistory } from "@/lib/demo-history-store";
import { holdingValueGBP, valueChangeOverRange, todayISODate, withDefaultFxRates } from "@/lib/format";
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
 * lib/store with the client hooks that consume it), resolved on the server
 * inside a Suspense boundary (see AuthenticatedDashboardLayout) so the shell
 * streams instantly. The payload is trimmed for FCP: accounts/providers/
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
  const [batchRes, fx] = await Promise.all([
    db.batch([
      db.select().from(accounts).where(eq(accounts.userId, userId)),
      db.select().from(providersTable).where(eq(providersTable.userId, userId)),
      db.select().from(portfoliosTable).where(eq(portfoliosTable.userId, userId)),
      db.select({ date: snapshotsTable.date, value: snapshotsTable.value }).from(snapshotsTable).where(eq(snapshotsTable.userId, userId)),
      db.select({ holdingId: holdingSnapshots.holdingId, date: holdingSnapshots.date, value: holdingSnapshots.value }).from(holdingSnapshots).where(eq(holdingSnapshots.userId, userId)),
      db.select().from(userSettings).where(eq(userSettings.userId, userId)),
      db
        .select()
        .from(retirementPlanProfiles)
        .where(eq(retirementPlanProfiles.userId, userId))
        .orderBy(asc(retirementPlanProfiles.sortOrder), asc(retirementPlanProfiles.createdAt)),
      ownedHoldingsQuery(db, userId),
      db.select({ id: goalsTable.id, name: goalsTable.name, targetValue: goalsTable.targetValue, targetDate: goalsTable.targetDate }).from(goalsTable).where(eq(goalsTable.userId, userId)),
    ]),
    getLatestFxRates().catch(() => ({ date: null, rates: {} })),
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
  ];
  const accountRows = typed[0];
  const providerRows = typed[1];
  const portfolioRows = typed[2];
  let totalSnapshots = typed[3];
  let perHoldingSnapshots = typed[4];
  const settingsRows = typed[5];
  const retirementRows = typed[6];
  // Already restricted to `shares > 0` by the query, so no second filter pass.
  const holdingRows = typed[7];
  let resolvedHoldingRows = holdingRows;
  let liveHoldings = holdingRows as unknown as Holding[];

  // A demo tenant minted by an older build may be missing its per-holding
  // series (only the latest day or two) or hold a synthetic series the daily
  // price refresh has overtaken (see rebaseDemoHistory). Repair it here as
  // well as in `/api/demo`, because a visitor can open /dashboard directly
  // with a cookie from a previous session and never hit the seeding endpoint.
  //
  // A missing history is completed before this response is returned: clients
  // fetch `/api/snapshots` immediately after paint, and if the repair ran in
  // `after()` that request could read the legacy one-day series and leave the
  // portfolio/holding charts stuck on it. A complete tenant takes the cheap
  // local check and pays no extra round trip. The rebase (which needs the
  // stored benchmark path) still runs after the response.
  if (isDemoUserId(userId)) {
    const demoRates = withDefaultFxRates(fx.rates);
    let priceHistoryReplaced = false;
    // Older demo tenants carry hardcoded seed prices (e.g. NVDA at $485).
    // Replace them with live quotes before the response so a direct visit to
    // /dashboard cannot paint or cache the stale placeholder.
    if (hasDemoSeedPlaceholders(holdingRows)) {
      const priceRepair = await refreshDemoSeedPrices(userId, holdingRows, demoRates).catch(() => null);
      if (priceRepair && priceRepair.patches.size > 0) {
        resolvedHoldingRows = holdingRows.map((holding) => {
          const patch = priceRepair.patches.get(holding.id);
          return patch ? { ...holding, ...patch } : holding;
        });
        liveHoldings = resolvedHoldingRows as unknown as Holding[];
        priceHistoryReplaced = priceRepair.historyReplaced;
        const [nextTotal, nextHolding] = await db.batch([
          db.select({ date: snapshotsTable.date, value: snapshotsTable.value }).from(snapshotsTable).where(eq(snapshotsTable.userId, userId)),
          db.select({ holdingId: holdingSnapshots.holdingId, date: holdingSnapshots.date, value: holdingSnapshots.value }).from(holdingSnapshots).where(eq(holdingSnapshots.userId, userId)),
        ]);
        totalSnapshots = nextTotal;
        perHoldingSnapshots = nextHolding;
      }
    }
    const demoHoldings = liveHoldings.map((h) => ({
      id: h.id,
      symbol: h.symbol,
      shares: h.shares,
      currentPrice: h.currentPrice,
      portfolioId: h.portfolioId ?? null,
      currency: h.currency,
    }));
    const pointsByHolding = countPointsByHolding(perHoldingSnapshots);
    let repaired = false;
    if (!priceHistoryReplaced) {
      repaired = await topUpDemoHistory(userId, demoHoldings, pointsByHolding, demoRates).catch(() => false);
      if (repaired) {
        // Re-read only in the repair case so the first paint, moverChanges and
        // the subsequent snapshot endpoints all agree on the completed series.
        const [nextTotal, nextHolding] = await db.batch([
          db.select({ date: snapshotsTable.date, value: snapshotsTable.value }).from(snapshotsTable).where(eq(snapshotsTable.userId, userId)),
          db.select({ holdingId: holdingSnapshots.holdingId, date: holdingSnapshots.date, value: holdingSnapshots.value }).from(holdingSnapshots).where(eq(holdingSnapshots.userId, userId)),
        ]);
        totalSnapshots = nextTotal;
        perHoldingSnapshots = nextHolding;
      }
    }
    const repairDemoHistory = async () => {
      const rebased = await rebaseDemoHistory(userId, demoHoldings, totalSnapshots, demoRates).catch(() => false);
      // After a rebase the series is complete and current, so the top-up below
      // would be a no-op anyway; skip it to avoid a second write wave.
      if (!rebased && !repaired) {
        await topUpDemoHistory(userId, demoHoldings, pointsByHolding, demoRates).catch(() => false);
      }
    };
    if (!priceHistoryReplaced) {
      try {
        after(() => repairDemoHistory());
      } catch {
        // Outside a request (no `after` context): still repair, just unawaited.
        void repairDemoHistory();
      }
    }
  }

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
  const holdingById = new Map(resolvedHoldingRows.map((h) => [h.id, h]));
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

  const total: Snapshot[] = windowSeries(
    totalSnapshots.map((row) => ({ date: row.date, value: row.value })),
  );

  const today = todayISODate();
  const snapshotsFresh = totalSnapshots.some((row) => row.date === today);

  const goalRows = typed[8];

  return {
    goals: goalRows.map((row) => ({ id: row.id, name: row.name, targetValue: Number(row.targetValue), targetDate: row.targetDate })),
    accounts: accountRows as unknown as Account[],
    providers: providerRows as unknown as Provider[],
    portfolios: portfolioRows.map((p) => ({
      ...p,
      holdings: holdingsByPortfolio.get(p.id) ?? [],
    })) as unknown as Portfolio[],
    holdings: liveHoldings,
    snapshots: { total, byPortfolio: {}, moverChanges },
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
    settings: (settingsRows[0] ?? {}),
    fx: { date: fx.date, rates: fx.rates },
    snapshotsFresh,
    snapshotsDeferred: true,
  };
}
