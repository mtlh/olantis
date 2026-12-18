import { and, eq, gte, sql } from "drizzle-orm";
import { after } from "next/server";
import { getDb } from "@/lib/db";
import { benchmarkDaily } from "@/lib/db/schema";
import { fetchHistory } from "@/lib/yahoo";
import { todayISODate } from "@/lib/format";
import { addDays } from "@/lib/backfill-series";

/**
 * The benchmarks offered by the performance chart. Keeping this list server-side
 * means an unauthenticated caller cannot turn /api/benchmark into an arbitrary
 * Yahoo proxy, and gives each symbol a stable display name/currency.
 */
export const BENCHMARKS = {
  "^GSPC": { name: "S&P 500", currency: "USD" },
  "VWRL.L": { name: "FTSE All-World", currency: "GBP" },
  "^FTSE": { name: "FTSE 100 (UK)", currency: "GBP" },
} as const;

export type BenchmarkSymbol = keyof typeof BENCHMARKS;

export function isBenchmarkSymbol(value: string): value is BenchmarkSymbol {
  return Object.prototype.hasOwnProperty.call(BENCHMARKS, value);
}

export type BenchmarkPoint = { date: string; price: number };

/** Re-sync a series at most this often once it is already up to date. */
const SYNC_TTL_MS = 30 * 60_000;

/**
 * Earliest date with any portfolio history across every tenant. This is the
 * backfill floor: a benchmark never needs to start before the oldest snapshot
 * the chart can possibly render.
 *
 * Cached briefly: it is a `MIN()` over every tenant's history and the answer
 * only moves when a new user backfills further back than anyone before, so
 * recomputing it on every `/api/benchmark` request is wasted work.
 */
const EARLIEST_TTL_MS = 10 * 60_000;
let earliestCache: { at: number; value: string } | null = null;
let earliestInflight: Promise<string> | null = null;

export async function earliestPortfolioDate(): Promise<string> {
  if (earliestCache && Date.now() - earliestCache.at < EARLIEST_TTL_MS) return earliestCache.value;
  if (earliestInflight) return earliestInflight;
  const run = (async () => {
    try {
      const db = getDb();
      const rows = (await db.execute(sql`
        SELECT MIN(d) AS date FROM (
          SELECT MIN(date) AS d FROM snapshots
          UNION ALL
          SELECT to_timestamp(MIN(created_at))::date::text AS d FROM portfolios
        ) AS starts
      `)) as unknown as { rows?: Array<{ date: string | null }> };
      const value = rows.rows?.[0]?.date;
      const resolved =
        typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "2020-01-01";
      earliestCache = { at: Date.now(), value: resolved };
      return resolved;
    } catch {
      return "2020-01-01";
    }
  })().finally(() => {
    earliestInflight = null;
  });
  earliestInflight = run;
  return run;
}

/** Read the stored daily closes for one benchmark, oldest first. */
export async function readBenchmarkSeries(
  symbol: string,
  from?: string,
): Promise<BenchmarkPoint[]> {
  const db = getDb();
  const rows = await db
    .select({ date: benchmarkDaily.date, price: benchmarkDaily.price })
    .from(benchmarkDaily)
    .where(
      from
        ? and(eq(benchmarkDaily.symbol, symbol), gte(benchmarkDaily.date, from))
        : eq(benchmarkDaily.symbol, symbol),
    )
    .orderBy(benchmarkDaily.date);
  return rows
    .map((row) => ({ date: row.date, price: Number(row.price) }))
    .filter((row) => Number.isFinite(row.price) && row.price > 0);
}

/** Upsert daily closes, leaving older rows in place. */
async function writeBenchmarkSeries(symbol: string, points: BenchmarkPoint[]): Promise<void> {
  if (!points.length) return;
  const db = getDb();
  const currency = isBenchmarkSymbol(symbol) ? BENCHMARKS[symbol].currency : null;
  const updatedAt = Math.floor(Date.now() / 1000);
  const rows = points
    .filter(
      (point) =>
        /^\d{4}-\d{2}-\d{2}$/.test(point.date) && Number.isFinite(point.price) && point.price > 0,
    )
    .map((point) => ({ symbol, date: point.date, price: point.price, currency, updatedAt }));
  if (!rows.length) return;
  // Keep each statement well below Neon's parameter limit on long histories.
  const CHUNK = 500;
  for (let offset = 0; offset < rows.length; offset += CHUNK) {
    const chunk = rows.slice(offset, offset + CHUNK);
    await db
      .insert(benchmarkDaily)
      .values(chunk)
      .onConflictDoUpdate({
        target: [benchmarkDaily.symbol, benchmarkDaily.date],
        set: {
          price: sql`excluded.price`,
          currency: sql`excluded.currency`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }
}

/**
 * Daily closes from the DB, fetching and persisting anything missing. The
 * returned series includes the last close at or before `from` so the chart can
 * anchor the benchmark to the exact first snapshot, even when that snapshot
 * falls on a weekend or holiday.
 */
type StoredBenchmarkRow = { date: string; price: number; updatedAt: number };

/** The full stored series is read on every chart request but changes at most
 *  every SYNC_TTL_MS (and only through this module), so share a short-lived
 *  per-instance copy and de-duplicate cold reads. */
const STORED_TTL_MS = 60_000;
const storedCache = new Map<string, { at: number; rows: StoredBenchmarkRow[] | null }>();
const storedInflight = new Map<string, Promise<StoredBenchmarkRow[] | null>>();

async function readStoredRows(symbol: string): Promise<StoredBenchmarkRow[] | null> {
  const hit = storedCache.get(symbol);
  if (hit && Date.now() - hit.at < STORED_TTL_MS) return hit.rows;
  const running = storedInflight.get(symbol);
  if (running) return running;
  const run = (async (): Promise<StoredBenchmarkRow[] | null> => {
    try {
      const db = getDb();
      const rows = await db
        .select({
          date: benchmarkDaily.date,
          price: benchmarkDaily.price,
          updatedAt: benchmarkDaily.updatedAt,
        })
        .from(benchmarkDaily)
        .where(eq(benchmarkDaily.symbol, symbol))
        .orderBy(benchmarkDaily.date);
      const stored = rows.map((row) => ({
        date: row.date,
        price: Number(row.price),
        updatedAt: row.updatedAt,
      }));
      storedCache.set(symbol, { at: Date.now(), rows: stored });
      return stored;
    } catch {
      // Table missing (fresh database / migration not applied yet): don't cache
      // the failure so the caller can fall back to a direct fetch each time.
      return null;
    } finally {
      storedInflight.delete(symbol);
    }
  })();
  storedInflight.set(symbol, run);
  return run;
}

function sortStoredRows(rows: StoredBenchmarkRow[]): StoredBenchmarkRow[] {
  const deduped = new Map<string, StoredBenchmarkRow>();
  for (const row of rows) {
    if (Number.isFinite(row.price) && row.price > 0) deduped.set(row.date, row);
  }
  return [...deduped.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function scheduleBenchmarkWrite(symbol: string, points: BenchmarkPoint[]) {
  if (!points.length) return;
  const write = () => writeBenchmarkSeries(symbol, points).catch(() => {});
  try {
    after(write);
  } catch {
    // Outside a request context (scripts/tests): still persist, just unawaited.
    void write();
  }
}

export async function ensureBenchmarkSeries(
  symbol: string,
  from: string,
): Promise<BenchmarkPoint[]> {
  const today = todayISODate();
  // Yahoo's daily window can start on a non-trading day; widen it so the close
  // immediately before the first snapshot is always available as the baseline.
  const windowStart = addDays(from, -7);

  const storedRows = await readStoredRows(symbol);
  if (storedRows === null) {
    // Table missing (fresh database / migration not applied yet): fall back to
    // a direct fetch so the chart still renders accurately.
    const fetched = await fetchHistory(symbol, windowStart, today, "1d");
    return fetched.map((point) => ({ date: point.date, price: point.close }));
  }
  let stored = storedRows;

  const latest = stored.at(-1);
  const lastSync = stored.reduce((max, row) => Math.max(max, row.updatedAt), 0) * 1000;
  // Re-sync on a timer even when today's row already exists: during the session
  // it keeps the latest price current, and after the close it replaces the
  // provisional intraday value with the final close.
  const needsSync = !stored.length || !latest || Date.now() - lastSync > SYNC_TTL_MS;

  if (needsSync) {
    // Fill a missing prefix in one pass, otherwise only refresh the recent tail.
    const fetchFrom =
      !latest || stored[0].date > windowStart ? windowStart : addDays(latest.date, -7);
    try {
      const fetched = await fetchHistory(symbol, fetchFrom, today, "1d");
      if (fetched.length) {
        const points = fetched.map((point) => ({ date: point.date, price: point.close }));
        const updatedAt = Math.floor(Date.now() / 1000);
        const merged = sortStoredRows([
          ...stored,
          ...fetched
            .filter((point) => point.close > 0 && Number.isFinite(point.close))
            .map((point) => ({ date: point.date, price: point.close, updatedAt })),
        ]);
        stored = merged;
        // Update the shared copy first so the response and the next reader see
        // the fresh close immediately; the DB upsert rides out with the request
        // instead of holding the chart response open for another round trip.
        storedCache.set(symbol, { at: Date.now(), rows: merged });
        scheduleBenchmarkWrite(symbol, points);
      }
    } catch {
      // Keep whatever is already stored rather than failing the chart.
    }
  }

  // Include the last close on/before the requested start, then everything after.
  let first = stored.findIndex((row) => row.date >= from);
  if (first < 0) first = stored.length;
  if (first > 0) first -= 1;
  return stored.slice(first).map((row) => ({ date: row.date, price: row.price }));
}
