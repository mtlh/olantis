import { eq } from "drizzle-orm";
import { after } from "next/server";
import { getDb } from "@/lib/db";
import { ownedHoldingsQuery } from "@/lib/ownership";
import {
  accounts,
  type holdings as holdingsTable,
  portfolios as portfoliosTable,
  providers as providersTable,
  snapshots as snapshotsTable,
  holdingSnapshots,
  retirementPlans,
  userSettings,
} from "@/lib/db/schema";
import type { RetirementPlan } from "@/lib/retirement";
import { getLatestFxRates } from "@/lib/fx";
import { windowSeries } from "@/lib/snapshot-window";
import { isDemoUserId } from "@/lib/auth";
import { pointsByHolding as countPointsByHolding, rebaseDemoHistory, topUpDemoHistory } from "@/lib/demo-history-store";
import { DEFAULT_FX_RATES, holdingValueGBP, valueChangeOverRange, todayISODate, type FxRates } from "@/lib/format";
import type {
  Account,
  Goal,
  Holding,
  Portfolio,
  Provider,
  SnapResponse,
  Snapshot,
  Transaction,
} from "@/lib/store";

/**
 * First-paint workspace data, resolved on the server inside a Suspense
 * boundary (see AuthenticatedDashboardLayout) so the shell streams instantly.
 * The payload is trimmed for FCP: accounts/providers/portfolios/holdings,
 * settings, fx, the windowed total series and precomputed moverChanges travel
 * in the first HTML. Full per-portfolio / per-holding history, transactions
 * and goals are fetched client-side after paint via the existing /api routes.
 */
export type WorkspaceBootstrap = {
  accounts: Account[];
  providers: Provider[];
  portfolios: Portfolio[];
  holdings: Holding[];
  snapshots: SnapResponse;
  /**
   * Deferred to a client fetch after paint (see /api/transactions). Absent from
   * the first payload so FCP does not wait on the ledger scan; useTransactions
   * fetches it when undefined.
   */
  transactions?: Transaction[];
  /**
   * Deferred to a client fetch after paint (see /api/goals). GoalPanel and
   * DashboardGoalCard fetch when undefined, so the first paint skips this read.
   */
  goals?: Goal[];
  /** The user's retirement plan (single row), null when none saved yet. */
  retirementPlan: RetirementPlan | null;
  /** Raw user_settings row; normalised client-side by normalizeSettings(). */
  settings: Record<string, unknown>;
  fx: { date: string | null; rates: FxRates };
  /** True when `snapshots` already holds today's row (see store's type). */
  snapshotsFresh: boolean;
  /**
   * True when `snapshots.byPortfolio` / `byHolding` were omitted from the first
   * payload. useSnapshots fetches the full series via /api/snapshots after
   * paint, so charts and account/provider history fill in without blocking FCP.
   */
  snapshotsDeferred?: boolean;
};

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
  type RetirementPlanRow = typeof retirementPlans.$inferSelect;
  type HoldingRow = typeof holdingsTable.$inferSelect;

  // First-paint payload only: accounts/providers/portfolios/holdings/settings
  // + windowed total series + moverChanges. Deferred to client fetch after
  // paint (smaller first HTML, fewer Neon round trips before streaming):
  // - byPortfolio full series -> /api/snapshots (useSnapshots refresh)
  // - byHolding full series -> /api/snapshots or ?holdingId= (on demand)
  // - transactions -> /api/transactions (useTransactions refresh)
  // - goals -> /api/goals (GoalPanel / DashboardGoalCard fetch)
  const [batchRes, fx] = await Promise.all([
    db.batch([
      db.select().from(accounts).where(eq(accounts.userId, userId)),
      db.select().from(providersTable).where(eq(providersTable.userId, userId)),
      db.select().from(portfoliosTable).where(eq(portfoliosTable.userId, userId)),
      db.select({ date: snapshotsTable.date, value: snapshotsTable.value }).from(snapshotsTable).where(eq(snapshotsTable.userId, userId)),
      db.select({ holdingId: holdingSnapshots.holdingId, date: holdingSnapshots.date, value: holdingSnapshots.value }).from(holdingSnapshots).where(eq(holdingSnapshots.userId, userId)),
      db.select().from(userSettings).where(eq(userSettings.userId, userId)),
      db.select().from(retirementPlans).where(eq(retirementPlans.userId, userId)),
      ownedHoldingsQuery(db, userId),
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
  ];
  const accountRows = typed[0];
  const providerRows = typed[1];
  const portfolioRows = typed[2];
  const totalSnapshots = typed[3];
  const perHoldingSnapshots = typed[4];
  const settingsRows = typed[5];
  const retirementRow = typed[6].at(0) ?? null;
  // Already restricted to `shares > 0` by the query, so no second filter pass.
  const holdingRows = typed[7];

  const liveHoldings = holdingRows as unknown as Holding[];

  // A demo tenant minted by an older build may be missing its per-holding
  // series (only the latest day or two) or hold a synthetic series the daily
  // price refresh has overtaken (see rebaseDemoHistory). Repair it here as
  // well as in `/api/demo`, because a visitor can open /dashboard directly
  // with a cookie from a previous session and never hit the seeding endpoint.
  //
  // The repair runs in `after()` — after this response has streamed — instead
  // of blocking the first paint on a benchmark read, history writes and a
  // re-read of both series. The paint renders from the rows already loaded;
  // a repaired series arrives with the next snapshots refresh/navigation.
  // Demo-only and idempotent: a complete tenant costs one pass over rows we
  // have already loaded to schedule (the writes themselves no-op).
  if (isDemoUserId(userId)) {
    const demoRates = { ...DEFAULT_FX_RATES, ...fx.rates };
    const demoHoldings = liveHoldings.map((h) => ({
      id: h.id,
      symbol: h.symbol,
      shares: h.shares,
      currentPrice: h.currentPrice,
      portfolioId: h.portfolioId ?? null,
      currency: h.currency,
    }));
    const pointsByHolding = countPointsByHolding(perHoldingSnapshots);
    const repairDemoHistory = async () => {
      const rebased = await rebaseDemoHistory(userId, demoHoldings, totalSnapshots, demoRates).catch(() => false);
      // After a rebase the series is complete and current, so the top-up below
      // would be a no-op anyway; skip it to avoid a second write wave.
      if (!rebased) {
        await topUpDemoHistory(userId, demoHoldings, pointsByHolding, demoRates).catch(() => false);
      }
    };
    try {
      after(() => repairDemoHistory());
    } catch {
      // Outside a request (no `after` context): still repair, just unawaited.
      void repairDemoHistory();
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
  const holdingById = new Map(holdingRows.map((h) => [h.id, h]));
  const fxRates = { ...DEFAULT_FX_RATES, ...fx.rates };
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

  return {
    accounts: accountRows as unknown as Account[],
    providers: providerRows as unknown as Provider[],
    portfolios: portfolioRows.map((p) => ({
      ...p,
      holdings: holdingsByPortfolio.get(p.id) ?? [],
    })) as unknown as Portfolio[],
    holdings: liveHoldings,
    snapshots: { total, byPortfolio: {}, moverChanges },
    retirementPlan: retirementRow == null ? null : {
      currentAge: retirementRow.currentAge,
      retireAge: retirementRow.retireAge,
      planToAge: retirementRow.planToAge,
      monthlyContribution: retirementRow.monthlyContribution,
      growthRate: retirementRow.growthRate,
      inflationRate: retirementRow.inflationRate,
      withdrawalRate: retirementRow.withdrawalRate,
      targetIncomeMonthly: retirementRow.targetIncomeMonthly,
      includeStatePension: retirementRow.includeStatePension === 1,
      statePensionMonthly: retirementRow.statePensionMonthly,
      rulesetVersion: retirementRow.rulesetVersion,
    },
    settings: (settingsRows[0] ?? {}),
    fx: { date: fx.date, rates: fx.rates },
    snapshotsFresh,
    snapshotsDeferred: true,
  };
}
