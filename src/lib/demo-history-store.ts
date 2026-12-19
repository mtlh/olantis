import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { holdings, holdingSnapshots, portfolioSnapshots, snapshots } from "@/lib/db/schema";
import { readBenchmarkSeries } from "@/lib/benchmark";
import {
  buildDemoHistory,
  buildDemoHistoryFromSeries,
  dailyDates,
  demoEntryPrice,
  demoHistoryIncomplete,
  demoHistoryNeedsRebuild,
  partitionDemoHistorySeries,
  DEMO_HISTORY_YEARS,
  type DemoHistoryHolding,
  type DemoHistoryRows,
  type DemoMarketPoint,
  type DemoPricePoint,
} from "@/lib/demo-history";
import { demoSeedLegacyCostFor } from "@/lib/demo-seed";
import { fetchDailyHistory } from "@/lib/yahoo";
import {
  buildConstantValueSeries,
  buildMarketValueSeries,
  isoDay,
  type DatedValue,
} from "@/lib/backfill-series";
import { getLatestFxRates } from "@/lib/fx";
import { holdingCurrency, holdingValueGBP, isListedSymbol, withDefaultFxRates } from "@/lib/format";

/**
 * Market closes that shape the demo portfolio's history.
 *
 * The demo used to invent its own trend, which left the performance chart
 * contradicting the benchmark it plots next to. Reading the stored benchmark
 * series keeps the demo network-free and deterministic while making the two
 * agree. Cached briefly: the closes only move once a trading day.
 */
const MARKET_PATH_TTL_MS = 10 * 60_000;
let marketPathCache: { at: number; points: DemoMarketPoint[] } | null = null;
let marketPathInFlight: Promise<DemoMarketPoint[]> | null = null;

/**
 * First date the demo history can ask for (the oldest point, minus a buffer so
 * the resampler always has a close at or before it). The benchmark table holds
 * daily closes back to 2020; reading all of them on every cold seed was most of
 * the demo's setup time for points the chart never draws.
 */
function marketPathFrom(): string {
  const from = new Date();
  from.setFullYear(from.getFullYear() - DEMO_HISTORY_YEARS);
  from.setDate(from.getDate() - 30);
  return from.toISOString().slice(0, 10);
}

export function loadDemoMarketPath(): Promise<DemoMarketPoint[]> {
  if (marketPathCache && Date.now() - marketPathCache.at < MARKET_PATH_TTL_MS)
    return Promise.resolve(marketPathCache.points);
  // Concurrent cold seeds share one read instead of stampeding the table.
  marketPathInFlight ??= (async () => {
    try {
      // The demo's holdings are global trackers and US names, so an All-World
      // tracker in GBP (the demo's default benchmark) is the right shape; a US
      // index is the fallback when the table has not been backfilled yet.
      const from = marketPathFrom();
      const primary = await readBenchmarkSeries("VWRL.L", from);
      const points = primary.length ? primary : await readBenchmarkSeries("^GSPC", from);
      const resolved = points.map((point) => ({ date: point.date, value: point.price }));
      marketPathCache = { at: Date.now(), points: resolved };
      return resolved;
    } catch {
      // Table missing or database unavailable: the synthetic drawdowns still work.
      return [];
    } finally {
      marketPathInFlight = null;
    }
  })();
  return marketPathInFlight;
}

export type DemoMarketHolding = DemoHistoryHolding & {
  purchaseDate?: string | null;
  exchange?: string | null;
  avgPrice?: number;
  historyBackfilledAt?: number | null;
};

export type DemoMarketHistoryPatch = {
  avgPrice?: number;
  historyBackfilledAt: number;
};

/** Bound the wait for per-symbol daily history before falling back to seed data. */
const MARKET_HISTORY_TIMEOUT_MS = 5_000;

/**
 * Fetch real daily closes for every holding from its purchase date to today,
 * ending at the current price so the chart's last point equals the headline
 * value. Returns null when any listed history is unavailable so migration can
 * retry on the next visit instead of permanently writing a fallback.
 */
export async function loadDemoMarketSeries(
  rows: readonly DemoMarketHolding[],
  rates: Record<string, number>,
  now: Date = new Date(),
  currentQuotes?: Promise<ReadonlyMap<string, { price: number; currency: string }>>,
): Promise<{
  seriesByHolding: Map<string, DatedValue[]>;
  entryPrices: Map<string, number>;
} | null> {
  if (!rows.length) return { seriesByHolding: new Map(), entryPrices: new Map() };
  const today = now.toISOString().slice(0, 10);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), MARKET_HISTORY_TIMEOUT_MS);
  });
  try {
    const run = (async () => {
      type FetchedHolding = { holding: DemoMarketHolding; byDate: Map<string, number> | null };
      type QuoteOverride = { price: number; currency: string };
      const quotePromise = currentQuotes
        ? currentQuotes.catch(() => null)
        : Promise.resolve<ReadonlyMap<string, QuoteOverride> | null>(null);
      const [quoteOverrides, fetched] = await Promise.all([
        quotePromise,
        Promise.all(
          rows.map(async (holding): Promise<FetchedHolding> => {
            if (!isListedSymbol(holding.symbol)) return { holding, byDate: new Map() };
            const start = isoDay(holding.purchaseDate) ?? today;
            const points = await fetchDailyHistory(
              holding.symbol,
              holding.exchange,
              start,
              today,
            ).catch(() => []);
            if (!points.length && start < today) return { holding, byDate: null };
            const byDate = new Map<string, number>();
            for (const point of points) {
              const date = isoDay(point.date);
              if (date && Number.isFinite(point.price) && point.price > 0)
                byDate.set(date, point.price);
            }
            return { holding, byDate };
          }),
        ),
      ]);
      const seriesByHolding = new Map<string, DatedValue[]>();
      const entryPrices = new Map<string, number>();
      for (const { holding, byDate } of fetched) {
        const start = isoDay(holding.purchaseDate) ?? today;
        const override = quoteOverrides?.get(holding.id);
        const currentPrice = override?.price ?? holding.currentPrice;
        const effectiveHolding = {
          ...holding,
          currentPrice,
          currency: override?.currency ?? holding.currency,
        };
        let series: DatedValue[];
        if (isListedSymbol(holding.symbol)) {
          if (!byDate) return null;
          if (Number.isFinite(currentPrice) && currentPrice > 0) byDate.set(today, currentPrice);
          if (!byDate.size) return null;
          const prices: DemoPricePoint[] = [...byDate.entries()]
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([date, price]) => ({ date, price }));
          const currency = holdingCurrency(effectiveHolding);
          const code = currency.toUpperCase();
          const fallbackRate = code === "GBP" ? 1 : (rates[code] ?? 1);
          series = buildMarketValueSeries({
            sharesTimeline: [{ date: start, shares: holding.shares }],
            prices,
            currency,
            rates: [],
            fallbackRate,
            endDate: today,
          });
          const entry = demoEntryPrice(prices, start);
          if (entry != null) entryPrices.set(holding.id, entry);
        } else {
          const perShare =
            effectiveHolding.shares > 0
              ? holdingValueGBP(effectiveHolding, rates) / effectiveHolding.shares
              : 1;
          series = buildConstantValueSeries({
            sharesTimeline: [{ date: start, shares: holding.shares }],
            gbpPerShare: perShare,
            endDate: today,
          });
        }
        if (!series.length) return null;
        seriesByHolding.set(holding.id, series);
      }
      return { seriesByHolding, entryPrices };
    })();
    return await Promise.race([run, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Migrate demo tenants from synthetic seed curves to real per-symbol history
 * and align their seed cost basis with the first traded close after purchase.
 * Runs once per tenant/added holding; a tenant whose holdings all carry
 * `history_backfilled_at` returns immediately without any network work.
 */
export async function ensureDemoMarketHistory(
  userId: string,
  rows: readonly DemoMarketHolding[],
  opts?: {
    rates?: Record<string, number>;
    now?: Date;
    force?: boolean;
    previousSeries?: ReadonlyMap<string, readonly DatedValue[]>;
  },
): Promise<{ patches: Map<string, DemoMarketHistoryPatch>; changed: boolean }> {
  const needsBackfill = rows.some((row) => row.historyBackfilledAt == null);
  const force = opts?.force === true;
  if (!rows.length || (!force && !needsBackfill)) {
    return { patches: new Map(), changed: false };
  }
  const now = opts?.now ?? new Date();
  const { reusable, toFetch } = partitionDemoHistorySeries(rows, opts?.previousSeries, force);
  let rates = opts?.rates;
  let seriesByHolding = reusable;
  let entryPrices = new Map<string, number>();
  if (toFetch.length) {
    if (!rates) {
      const fx = await getLatestFxRates().catch(() => ({ date: null, rates: {} }));
      rates = withDefaultFxRates(fx.rates);
    }
    const market = await loadDemoMarketSeries(toFetch, rates, now);
    if (!market) return { patches: new Map(), changed: false };
    seriesByHolding = new Map([...reusable, ...market.seriesByHolding]);
    entryPrices = market.entryPrices;
  }

  const history = buildDemoHistoryFromSeries(
    userId,
    rows.map((holding) => ({ id: holding.id, portfolioId: holding.portfolioId ?? null })),
    seriesByHolding,
    now,
  );
  if (!history.snapshotRows.length) return { patches: new Map(), changed: false };
  await writeDemoHistory(userId, history);

  const nowUnix = Math.floor(now.getTime() / 1000);
  const patches = new Map<string, DemoMarketHistoryPatch>();
  const rowsToMark = force ? rows : rows.filter((row) => row.historyBackfilledAt == null);
  const db = getDb();
  await Promise.all(
    rowsToMark.map((row) => {
      const patch: DemoMarketHistoryPatch = { historyBackfilledAt: nowUnix };
      if (
        typeof row.avgPrice === "number" &&
        demoSeedLegacyCostFor({
          symbol: row.symbol,
          avgPrice: row.avgPrice,
          purchaseDate: row.purchaseDate,
        })
      ) {
        const entry = entryPrices.get(row.id);
        if (entry != null) patch.avgPrice = entry;
      }
      patches.set(row.id, patch);
      return db
        .update(holdings)
        .set({
          historyBackfilledAt: nowUnix,
          ...(patch.avgPrice != null ? { avgPrice: patch.avgPrice } : {}),
        })
        .where(eq(holdings.id, row.id));
    }),
  );
  return { patches, changed: true };
}

/**
 * Fill in history a demo tenant is missing.
 *
 * Two entry points use this: `/api/demo` (a visitor who clicks "Try the demo"
 * again) and the workspace bootstrap (a visitor who opens `/dashboard` directly
 * with a demo cookie minted by an older build). Either way the tenant repairs
 * itself before the holding chart asks for its series.
 *
 * Only missing dates are written, so values the visitor's own session recorded
 * (cron, client POST) are never overwritten, and a complete tenant costs
 * nothing beyond the check.
 *
 * Returns true when rows were written.
 */
export async function topUpDemoHistory(
  userId: string,
  holdingRows: readonly DemoHistoryHolding[],
  pointsByHolding: ReadonlyMap<string, number>,
  rates: Record<string, number> = {},
): Promise<boolean> {
  if (!holdingRows.length) return false;
  if (!demoHistoryIncomplete(holdingRows, pointsByHolding)) return false;

  const marketPath = await loadDemoMarketPath();
  const history = buildDemoHistory(
    userId,
    holdingRows,
    dailyDates(DEMO_HISTORY_YEARS),
    rates,
    marketPath,
  );
  const db = getDb();
  await Promise.all([
    db.insert(snapshots).values(history.snapshotRows).onConflictDoNothing(),
    history.portfolioRows.length
      ? db.insert(portfolioSnapshots).values(history.portfolioRows).onConflictDoNothing()
      : Promise.resolve(),
    db.insert(holdingSnapshots).values(history.holdingRows).onConflictDoNothing(),
  ]);
  return true;
}

async function writeDemoHistory(userId: string, history: DemoHistoryRows): Promise<void> {
  const db = getDb();
  // One transaction: a tenant must never be left with its old rows deleted and
  // no replacement series.
  await db.batch([
    db.delete(snapshots).where(eq(snapshots.userId, userId)),
    db.delete(portfolioSnapshots).where(eq(portfolioSnapshots.userId, userId)),
    db.delete(holdingSnapshots).where(eq(holdingSnapshots.userId, userId)),
    db.insert(snapshots).values(history.snapshotRows),
    db.insert(holdingSnapshots).values(history.holdingRows),
    ...(history.portfolioRows.length
      ? [db.insert(portfolioSnapshots).values(history.portfolioRows)]
      : []),
  ]);
}

async function rewriteDemoHistory(
  userId: string,
  holdingRows: readonly DemoHistoryHolding[],
  rates: Record<string, number>,
): Promise<void> {
  const marketPath = await loadDemoMarketPath();
  const history = buildDemoHistory(
    userId,
    holdingRows,
    dailyDates(DEMO_HISTORY_YEARS),
    rates,
    marketPath,
  );
  await writeDemoHistory(userId, history);
}

/**
 * Rebuild a demo tenant's synthetic series from its current holdings (used
 * when placeholder prices are repaired before the rebase threshold would
 * notice a step).
 */
export async function replaceDemoHistory(
  userId: string,
  holdingRows: readonly DemoHistoryHolding[],
  rates: Record<string, number> = {},
): Promise<boolean> {
  if (!holdingRows.length) return false;
  await rewriteDemoHistory(userId, holdingRows, rates);
  return true;
}

/**
 * Rebuild a demo tenant's series when the stored one no longer describes it.
 *
 * Two cases trigger this (see `demoHistoryNeedsRebuild`): the seed day and the
 * first refreshed day form a step (we saw +23% after the 2024 seed prices met
 * live 2026 quotes), or the series was written by a build whose demo history was
 * a fabricated curve instead of following the market. Demo histories are
 * synthetic, so replacing them is lossless. Returns true when rows were
 * rewritten.
 */
export async function rebaseDemoHistory(
  userId: string,
  holdingRows: readonly DemoHistoryHolding[],
  totalSnapshots: ReadonlyArray<{ date: string; value: number }>,
  rates: Record<string, number> = {},
): Promise<boolean> {
  if (!holdingRows.length || totalSnapshots.length < 2) return false;
  const marketPath = await loadDemoMarketPath();
  if (!demoHistoryNeedsRebuild(totalSnapshots, marketPath)) return false;

  await rewriteDemoHistory(userId, holdingRows, rates);
  return true;
}

/** Count existing history rows per holding from an already-loaded series. */
export function pointsByHolding(rows: ReadonlyArray<{ holdingId: string }>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.holdingId, (counts.get(row.holdingId) ?? 0) + 1);
  return counts;
}
