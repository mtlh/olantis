import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { getDb } from "@/lib/db";
import {
  accounts,
  providers,
  portfolios,
  holdings,
  snapshots,
  portfolioSnapshots,
  holdingSnapshots,
  userSettings,
  goals,
  retirementPlanProfiles,
  watchlistItems,
  dashboards,
} from "@/lib/db/schema";
import { CURRENT_RULESET_VERSION } from "@/lib/retirement-rules";
import { count, eq, sql } from "drizzle-orm";
import { DEMO_COOKIE, demoUserId } from "@/lib/auth";
import { newDemoSessionId, signDemoSessionToken, verifyDemoSessionToken } from "@/lib/demo-session";
import { clearDemo } from "@/lib/demo-cleanup";
import { createDashboardWidget } from "@/lib/dashboards";
import {
  buildDemoHistory,
  buildDemoHistoryFromSeries,
  dailyDates,
  demoHistoryNeedsDailyRebuild,
  DEMO_HISTORY_YEARS,
  type DemoHistoryHolding,
} from "@/lib/demo-history";
import {
  ensureDemoMarketHistory,
  loadDemoMarketPath,
  loadDemoMarketSeries,
} from "@/lib/demo-history-store";
import { applyDemoSeedQuotes, DEMO_SEED_HOLDINGS, demoSeedQuoteRequests } from "@/lib/demo-seed";
import { fetchDemoQuotes, hasDemoSeedPlaceholders, refreshDemoSeedPrices } from "@/lib/demo-prices";
import { getLatestFxRates } from "@/lib/fx";
import { withDefaultFxRates } from "@/lib/format";
import { sectorForSymbol } from "@/lib/sectors";
import { rateLimited } from "@/lib/rate-limit";
import { withTelemetryFlush } from "@/lib/telemetry-route";

/**
 * Demo mode — deliberately UNAUTHENTICATED.
 *
 * There is no sign-in, no WorkOS challenge and no shared secret protecting this
 * endpoint, and that is intentional: the demo must be reachable in one click.
 * Security comes from isolation rather than from an auth boundary:
 *
 *   - each visitor gets their own tenant `demo:<sessionId>` (see lib/auth.ts)
 *   - the dataset is PREDEFINED — the same accounts, portfolios, holdings
 *     and real market closes for everyone, with live quotes and per-symbol
 *     history overlaid best-effort on the seed path (a failed or slow lookup
 *     keeps the predefined fallback rather than blocking)
 *   - because tenants are per-session, one visitor can never read, overwrite
 *     or delete another visitor's rows
 *
 * `?clear=1` only ever deletes the current session's own rows.
 */

// ---------------------------------------------------------------------------
// Deterministic predefined dataset
// ---------------------------------------------------------------------------

/**
 * Older demo tenants were seeded before holdings carried a sector. Fill those
 * in from the deterministic map so a returning visitor's Sectors tab is as
 * complete as a fresh tenant's.
 */
async function backfillDemoSectors(
  rows: ReadonlyArray<{ id: string; symbol: string; sector?: string | null }>,
) {
  const updates = rows
    .filter((row) => !row.sector)
    .map((row) => ({ id: row.id, sector: sectorForSymbol(row.symbol) }))
    .filter((row): row is { id: string; sector: string } => Boolean(row.sector));
  if (!updates.length) return;
  const db = getDb();
  await db.execute(
    sql`UPDATE holdings SET sector = v.sector FROM (VALUES ${sql.join(
      updates.map((row) => sql`(${row.id}, ${row.sector})`),
      sql`, `,
    )}) AS v(id, sector) WHERE holdings.id = v.id`,
  );
}

/**
 * Two starting layouts, so the demo shows both what a dashboard can contain and
 * that they are a per-user view rather than another data source.
 */
function demoDashboardRows(userId: string, now: number): Array<typeof dashboards.$inferInsert> {
  return [
    {
      id: crypto.randomUUID(),
      userId,
      name: "Snapshot",
      color: "#60a5fa",
      sortOrder: 1,
      createdAt: now,
      widgets: [
        createDashboardWidget("overview", "full"),
        createDashboardWidget("chart", "full"),
        createDashboardWidget("allocation", "half"),
        createDashboardWidget("holdings", "half"),
      ],
    },
    {
      id: crypto.randomUUID(),
      userId,
      name: "Retirement",
      color: "#a78bfa",
      sortOrder: 2,
      createdAt: now + 1,
      widgets: [
        createDashboardWidget("overview", "full"),
        createDashboardWidget("goal", "half"),
        createDashboardWidget("retirement", "half"),
        createDashboardWidget("freshness", "half"),
        createDashboardWidget("accounts", "full"),
        createDashboardWidget("trades", "full"),
      ],
    },
  ];
}

/**
 * Demo projection inputs: the pot itself comes from the seeded holdings. Three
 * profiles show the plan switcher with contrasting what-ifs out of the box.
 */
function demoRetirementPlans(
  userId: string,
  now: number,
): Array<typeof retirementPlanProfiles.$inferInsert> {
  const base = {
    userId,
    currentAge: 35,
    retireAge: 67,
    planToAge: 90,
    monthlyContribution: 600,
    growthRate: 0.05,
    inflationRate: 0.025,
    withdrawalRate: 0.04,
    targetIncomeMonthly: 2500,
    includeStatePension: 1,
    statePensionMonthly: null,
    rulesetVersion: CURRENT_RULESET_VERSION,
  };
  return [
    {
      id: crypto.randomUUID(),
      ...base,
      name: "Base plan",
      isActive: 1,
      sortOrder: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: crypto.randomUUID(),
      ...base,
      name: "Retire at 64",
      retireAge: 64,
      isActive: 0,
      sortOrder: 2,
      createdAt: now + 1,
      updatedAt: now,
    },
    {
      id: crypto.randomUUID(),
      ...base,
      name: "Save £200 more",
      monthlyContribution: 800,
      isActive: 0,
      sortOrder: 3,
      createdAt: now + 2,
      updatedAt: now,
    },
  ];
}

type ExistingHolding = DemoHistoryHolding & {
  name?: string;
  avgPrice?: number;
  purchaseDate?: string | null;
  sector?: string | null;
  exchange?: string | null;
  lastRefreshedAt?: number | null;
  historyBackfilledAt?: number | null;
};

async function seedDemo(
  userId: string,
  { deferRepairs, isNewTenant }: { deferRepairs: boolean; isNewTenant: boolean },
) {
  const db = getDb();
  const now = Math.floor(Date.now() / 1000);

  // Fast path for returning demo visitors: one round trip decides whether the
  // tenant already exists, which sectors/prices/history are stale and whether
  // goals/watchlist exist - instead of re-checking each table in its own wave
  // on every click of "Try the demo". A freshly minted session id cannot have
  // a tenant yet, so the first-time path skips this round trip entirely.
  let existing: Array<{ id: string }> = [];
  let existingHoldings: ExistingHolding[] = [];
  let existingDashboards: Array<{ id: string }> = [];
  let existingGoals: Array<{ id: string }> = [];
  let existingWatchlist: Array<{ symbol: string }> = [];
  let existingRetirement: Array<{ id: string }> = [];
  let demoSnapshotCount = 0;
  if (!isNewTenant) {
    const batch = await db.batch([
      db.select({ id: portfolios.id }).from(portfolios).where(eq(portfolios.userId, userId)),
      db
        .select({
          id: holdings.id,
          symbol: holdings.symbol,
          name: holdings.name,
          shares: holdings.shares,
          avgPrice: holdings.avgPrice,
          currentPrice: holdings.currentPrice,
          portfolioId: holdings.portfolioId,
          currency: holdings.currency,
          sector: holdings.sector,
          purchaseDate: holdings.purchaseDate,
          exchange: holdings.exchange,
          lastRefreshedAt: holdings.lastRefreshedAt,
          historyBackfilledAt: holdings.historyBackfilledAt,
        })
        .from(holdings)
        .where(eq(holdings.userId, userId)),
      db.select({ id: dashboards.id }).from(dashboards).where(eq(dashboards.userId, userId)),
      db.select({ id: goals.id }).from(goals).where(eq(goals.userId, userId)),
      db
        .select({ symbol: watchlistItems.symbol })
        .from(watchlistItems)
        .where(eq(watchlistItems.userId, userId)),
      db
        .select({ id: retirementPlanProfiles.id })
        .from(retirementPlanProfiles)
        .where(eq(retirementPlanProfiles.userId, userId)),
      db.select({ value: count() }).from(snapshots).where(eq(snapshots.userId, userId)),
    ]);
    const [
      existingRows,
      existingHoldingRows,
      existingDashboardRows,
      existingGoalRows,
      existingWatchlistRows,
      existingRetirementRows,
      snapshotCountRows,
    ] = batch as unknown as [
      Array<{ id: string }>,
      ExistingHolding[],
      Array<{ id: string }>,
      Array<{ id: string }>,
      Array<{ symbol: string }>,
      Array<{ id: string }>,
      Array<{ value: number }>,
    ];
    existing = existingRows;
    existingHoldings = existingHoldingRows;
    existingDashboards = existingDashboardRows;
    existingGoals = existingGoalRows;
    existingWatchlist = existingWatchlistRows;
    existingRetirement = existingRetirementRows;
    demoSnapshotCount = Number(snapshotCountRows[0]?.value ?? 0);
  }
  if (existing.length > 0) {
    // Repair anything a tenant seeded by an older build is missing: per-holding
    // history (#67), the sector used by the Sectors tab (#68), and daily chart
    // granularity (a tenant seeded while charts stored weekly/thinned points
    // has only a couple of hundred total rows instead of ~780). Every repair is decided from the batch
    // above, so a complete tenant costs nothing beyond that one round trip. On
    // the plain navigation path the repairs run after the redirect response
    // (`after`) — the workspace bootstrap repeats the same idempotent checks in
    // the background — so a legacy tenant never waits on them to open. The
    // warm-up path awaits them, because its whole point is to finish seeding
    // before the click.
    // Tenants seeded before live quotes carry hardcoded placeholder prices
    // (e.g. NVDA at $485), and older histories were synthetic curves unrelated
    // to each symbol. Repair both before the redirect so the dashboard's first
    // snapshot fetch sees accurate prices and real per-holding history.
    let holdingsForRepair = existingHoldings;
    if (hasDemoSeedPlaceholders(existingHoldings)) {
      const result = await refreshDemoSeedPrices(existingHoldings).catch(() => null);
      if (result?.patches.size) {
        holdingsForRepair = existingHoldings.map((holding) => {
          const patch = result.patches.get(holding.id);
          return patch ? { ...holding, ...patch } : holding;
        });
      }
    }
    const sparseHistory = demoHistoryNeedsDailyRebuild(demoSnapshotCount);
    if (sparseHistory || holdingsForRepair.some((holding) => holding.historyBackfilledAt == null)) {
      const result = await ensureDemoMarketHistory(userId, holdingsForRepair, {
        force: sparseHistory,
      }).catch(() => null);
      if (result?.changed) {
        holdingsForRepair = holdingsForRepair.map((holding) => {
          const patch = result.patches.get(holding.id);
          return patch ? { ...holding, ...patch } : holding;
        });
      }
    }
    const repairs: Array<() => Promise<unknown>> = [];
    if (holdingsForRepair.some((h) => !h.sector)) {
      repairs.push(() => backfillDemoSectors(holdingsForRepair).catch(() => {}));
    }
    // A tenant seeded before custom dashboards existed still gets the two
    // starting layouts, so the sidebar section is populated on return visits.
    if (existingDashboards.length === 0) {
      repairs.push(() =>
        db
          .insert(dashboards)
          .values(demoDashboardRows(userId, now))
          .catch(() => {}),
      );
    }
    if (existingRetirement.length === 0) {
      repairs.push(() =>
        db
          .insert(retirementPlanProfiles)
          .values(demoRetirementPlans(userId, now))
          .catch(() => {}),
      );
    }
    if (repairs.length) {
      if (deferRepairs) {
        after(() => Promise.all(repairs.map((run) => run())));
      } else {
        await Promise.all(repairs.map((run) => run()));
      }
    }
    return;
  }

  // Start the live quote request immediately: it can overlap the market
  // history fetch below while the cached FX/market-path reads resolve.
  const quotesPromise = fetchDemoQuotes(demoSeedQuoteRequests());
  const [fx, marketPath] = await Promise.all([
    getLatestFxRates().catch(() => ({ date: null, rates: {} })),
    // Shapes the history like the market the chart benchmarks against, so the
    // demo cannot claim +14% over three years while its benchmark gains 50%.
    loadDemoMarketPath(),
  ]);
  const demoRates = withDefaultFxRates(fx.rates);

  const existingSymbols = new Set(existingWatchlist.map((item) => item.symbol));
  const demoWatchlist = [
    { symbol: "MSFT", name: "Microsoft Corporation", exchange: "NASDAQ", currency: "USD" },
    { symbol: "AMZN", name: "Amazon.com, Inc.", exchange: "NASDAQ", currency: "USD" },
    { symbol: "GOOGL", name: "Alphabet Inc.", exchange: "NASDAQ", currency: "USD" },
    { symbol: "TSLA", name: "Tesla, Inc.", exchange: "NASDAQ", currency: "USD" },
  ].filter((item) => !existingSymbols.has(item.symbol));

  const accHousehold: typeof accounts.$inferInsert = {
    id: crypto.randomUUID(),
    userId,
    name: "Household",
    icon: "users",
    createdAt: now,
  };
  const accPersonal: typeof accounts.$inferInsert = {
    id: crypto.randomUUID(),
    userId,
    name: "Personal",
    icon: "user",
    createdAt: now,
  };

  const provVanguard: typeof providers.$inferInsert = {
    id: crypto.randomUUID(),
    userId,
    accountId: accHousehold.id,
    name: "Vanguard",
    createdAt: now,
  };
  const provT212: typeof providers.$inferInsert = {
    id: crypto.randomUUID(),
    userId,
    accountId: accHousehold.id,
    name: "Trading 212",
    createdAt: now,
  };
  const provHL: typeof providers.$inferInsert = {
    id: crypto.randomUUID(),
    userId,
    accountId: accPersonal.id,
    name: "Hargreaves Lansdown",
    createdAt: now,
  };

  const p1: typeof portfolios.$inferInsert = {
    id: crypto.randomUUID(),
    userId,
    accountId: accHousehold.id,
    providerId: provVanguard.id,
    name: "ISA — Global Tracker",
    type: "live",
    createdAt: now,
  };
  const p2: typeof portfolios.$inferInsert = {
    id: crypto.randomUUID(),
    userId,
    accountId: accHousehold.id,
    providerId: provT212.id,
    name: "Trading 212 — Growth",
    type: "live",
    createdAt: now,
  };
  const p3: typeof portfolios.$inferInsert = {
    id: crypto.randomUUID(),
    userId,
    accountId: accPersonal.id,
    providerId: provHL.id,
    name: "SIPP — Retirement",
    type: "live",
    createdAt: now,
  };

  const slotEntries = Object.entries({
    [p1.id]: "p1",
    [p2.id]: "p2",
    [p3.id]: "p3",
  });
  const hs: Array<typeof holdings.$inferInsert> = [];
  const liveQuoteById = new Map<string, boolean>();
  for (const [pid, slot] of slotEntries) {
    for (const holding of DEMO_SEED_HOLDINGS[slot]) {
      // A fallback row has not actually been refreshed; leave its timestamp
      // null until quotes resolve, so the UI marks it stale and the next cron
      // run replaces it.
      hs.push({
        id: crypto.randomUUID(),
        userId,
        portfolioId: pid,
        lastRefreshedAt: null,
        historyBackfilledAt: null,
        ...holding,
      });
    }
  }

  // Map the overlapping quote request onto the provisional holding ids so the
  // market-history fetch can run in parallel while still ending at live prices
  // and currencies when the quote promise settles first.
  const quoteStatePromise = quotesPromise.then((quotes) => {
    const seededHoldings = applyDemoSeedQuotes(quotes);
    const state = new Map<string, { currentPrice: number; currency: string; liveQuote: boolean }>();
    let index = 0;
    for (const [, slot] of slotEntries) {
      for (const seeded of seededHoldings[slot]) {
        const id = hs[index].id;
        index += 1;
        state.set(id, {
          currentPrice: seeded.currentPrice,
          currency: seeded.currency,
          liveQuote: seeded.liveQuote,
        });
      }
    }
    return state;
  });
  const quoteOverridesPromise = quoteStatePromise.then(
    (state) =>
      new Map(
        [...state.entries()].map(([id, value]) => [
          id,
          { price: value.currentPrice, currency: value.currency },
        ]),
      ),
  );

  // Real daily closes per symbol, ending at today's current price. The cost
  // basis is the first close on/after the purchase date so the chart starts
  // at the same value the Unrealized gain panel compares against.
  const nowDate = new Date(now * 1000);
  const marketRows = hs.map((holding) => ({
    id: holding.id,
    symbol: holding.symbol,
    shares: holding.shares,
    currentPrice: holding.currentPrice,
    portfolioId: holding.portfolioId ?? null,
    currency: holding.currency,
    purchaseDate: holding.purchaseDate ?? null,
    exchange: holding.exchange ?? null,
    avgPrice: holding.avgPrice,
  }));
  const market = await loadDemoMarketSeries(
    marketRows,
    demoRates,
    nowDate,
    quoteOverridesPromise,
  ).catch(() => null);
  const quoteState = await quoteStatePromise;
  for (const holding of hs) {
    const state = quoteState.get(holding.id);
    if (!state) continue;
    holding.currentPrice = state.currentPrice;
    holding.currency = state.currency;
    holding.lastRefreshedAt = state.liveQuote ? now : null;
    liveQuoteById.set(holding.id, state.liveQuote);
  }
  if (market) {
    for (const holding of hs) {
      const entry = market.entryPrices.get(holding.id);
      if (entry != null) holding.avgPrice = entry;
      // A placeholder-priced fallback row must be repaired again on the next
      // visit (which rebuilds this history with the live quote), so only mark
      // rows that carry a real quote as complete.
      holding.historyBackfilledAt = liveQuoteById.get(holding.id) ? now : null;
    }
  }
  const history = market
    ? buildDemoHistoryFromSeries(
        userId,
        hs.map((h) => ({ id: h.id, portfolioId: h.portfolioId ?? null })),
        market.seriesByHolding,
        nowDate,
      )
    : buildDemoHistory(
        userId,
        hs.map((h) => ({
          id: h.id,
          symbol: h.symbol,
          shares: h.shares,
          currentPrice: h.currentPrice,
          portfolioId: h.portfolioId ?? null,
          currency: h.currency,
        })),
        dailyDates(DEMO_HISTORY_YEARS),
        demoRates,
        marketPath,
      );

  // Two milestones so the demo shows how several goals share one portfolio.
  const nearDate = new Date();
  nearDate.setUTCFullYear(nearDate.getUTCFullYear() + 2);
  const longDate = new Date();
  longDate.setUTCFullYear(longDate.getUTCFullYear() + 5);
  const demoGoals: Array<typeof goals.$inferInsert> = existingGoals.length
    ? []
    : [
        {
          id: crypto.randomUUID(),
          userId,
          name: "Build a £50,000 portfolio",
          targetValue: 50000,
          targetDate: nearDate.toISOString().slice(0, 10),
          createdAt: now,
        },
        {
          id: crypto.randomUUID(),
          userId,
          name: "Reach £100,000",
          targetValue: 100000,
          targetDate: longDate.toISOString().slice(0, 10),
          createdAt: now + 1,
        },
      ];

  // Every insert in ONE Neon batch, in foreign-key order. The statements run
  // sequentially on the server, so the client pays a single round trip instead
  // of the ~7 sequential waves the account tree used to force — on Neon's HTTP
  // driver each wave was a full network round trip before the redirect fired.
  await db.batch([
    db.insert(accounts).values([accHousehold, accPersonal]),
    db.insert(providers).values([provVanguard, provT212, provHL]),
    db.insert(portfolios).values([p1, p2, p3]),
    db.insert(holdings).values(hs),
    ...(history.holdingRows.length
      ? [
          db
            .insert(holdingSnapshots)
            .values(history.holdingRows)
            .onConflictDoUpdate({
              target: [holdingSnapshots.userId, holdingSnapshots.holdingId, holdingSnapshots.date],
              set: { value: holdingSnapshots.value },
            }),
        ]
      : []),
    ...(history.snapshotRows.length
      ? [
          db
            .insert(snapshots)
            .values(history.snapshotRows)
            .onConflictDoUpdate({
              target: [snapshots.userId, snapshots.date],
              set: { value: snapshots.value },
            }),
        ]
      : []),
    ...(history.portfolioRows.length
      ? [
          db
            .insert(portfolioSnapshots)
            .values(history.portfolioRows)
            .onConflictDoUpdate({
              target: [
                portfolioSnapshots.userId,
                portfolioSnapshots.portfolioId,
                portfolioSnapshots.date,
              ],
              set: { value: portfolioSnapshots.value },
            }),
        ]
      : []),
    db.insert(dashboards).values(demoDashboardRows(userId, now)),
    ...(demoGoals.length ? [db.insert(goals).values(demoGoals)] : []),
    db
      .insert(retirementPlanProfiles)
      .values(demoRetirementPlans(userId, now))
      .onConflictDoNothing(),
    ...(demoWatchlist.length
      ? [
          db
            .insert(watchlistItems)
            .values(
              demoWatchlist.map((item) => ({
                id: crypto.randomUUID(),
                userId,
                ...item,
                createdAt: now,
              })),
            )
            .onConflictDoNothing(),
        ]
      : []),
    db
      .insert(userSettings)
      .values({
        userId,
        currency: "GBP",
        dateFormat: "en-GB",
        defaultRange: "1Y",
        showTradeMarkers: 1,
        showCustomDashboards: 0,
        updatedAt: now,
      })
      .onConflictDoNothing(),
  ]);
}

async function GET_unwrapped(req: Request) {
  const url = new URL(req.url);
  const clear = url.searchParams.get("clear");
  // Hover/focus warm-up from DemoButton: seed (and set the session cookie) so
  // the click itself is just a navigation. Repairs are awaited here — finishing
  // the seed before the click is the entire point — but no redirect is issued.
  const warm = url.searchParams.get("warm") !== null;
  const jar = await cookies();
  // Only a server-signed cookie identifies a tenant. A legacy/forged value is
  // treated as no session at all, so it can neither be cleared nor reused.
  const existing = verifyDemoSessionToken(jar.get(DEMO_COOKIE)?.value);

  // Leaving the demo is cheap and must not be blocked because the visitor
  // burned the seeding budget; only the seed below is rate-limited.
  if (clear) {
    if (existing) await clearDemo(demoUserId(existing));
    jar.delete(DEMO_COOKIE);
    redirect("/");
  }

  const limited = rateLimited(req, { scope: "demo", limit: 10, windowMs: 10 * 60_000 });
  if (limited) return limited;

  const isNewTenant = existing === null;
  const sessionId = existing ?? newDemoSessionId();
  const userId = demoUserId(sessionId);
  const token = signDemoSessionToken(sessionId);
  if (!token) {
    return Response.json(
      {
        error: "Demo is unavailable",
        message: "Demo sessions cannot be signed on this deployment.",
      },
      { status: 503 },
    );
  }

  jar.set(DEMO_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
    secure: process.env.NODE_ENV === "production",
  });

  await seedDemo(userId, { deferRepairs: !warm, isNewTenant });

  if (warm) {
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  }

  redirect("/dashboard");
}

export const GET = withTelemetryFlush(GET_unwrapped);
