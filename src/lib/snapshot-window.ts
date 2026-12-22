/**
 * Window a time series so long histories stay cheap to ship.
 *
 * Policy:
 *  - Keep every point from the last `DAILY_HISTORY_DAYS` (about three years),
 *    so the 1M/3M/1Y ranges and the demo's full history plot daily closes.
 *  - Older points are downsampled to one per ISO week (Monday-based), keeping
 *    the last point in that week.
 *  - Ascending date order is preserved.
 *  - The latest point is always retained.
 *
 * The input is never mutated; a fresh array is returned.
 */
import { DAILY_HISTORY_DAYS, isoWeekKey } from "./backfill-series.ts";
import { isoDateOf } from "./format.ts";

/**
 * First date kept at daily granularity; rows on or after this date are always
 * kept, while older rows are downsampled to one per ISO week. Expressed as an
 * ISO day so the same boundary can be passed straight to a Postgres `date`
 * lower-bound predicate.
 */
export function snapshotWindowCutoff(now: number = Date.now()): string {
  return isoDateOf(new Date(now - DAILY_HISTORY_DAYS * 86400000));
}

export function windowSeries<T extends { date: string; value: number }>(rows: readonly T[]): T[] {
  if (rows.length === 0) return [];

  // Queries already return ascending series; skip the copy+sort in that common
  // case (checking order is a single linear scan, cheaper than sorting).
  let ascending = true;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i - 1].date > rows[i].date) {
      ascending = false;
      break;
    }
  }
  const sorted = ascending ? rows : [...rows].sort((a, b) => a.date.localeCompare(b.date));

  const cutoff = snapshotWindowCutoff();

  // Older points grouped by ISO week; keep the last (latest) point per week.
  const olderByWeek = new Map<string, T>();
  const recent: T[] = [];

  for (const row of sorted) {
    if (row.date >= cutoff) {
      recent.push(row);
    } else {
      olderByWeek.set(isoWeekKey(row.date), row);
    }
  }

  // Re-assemble in ascending order: weekly older then recent. For ascending
  // input the Map keys were inserted in ascending week order already; only an
  // unordered input needs the week-key sort.
  const olderWeekly = ascending
    ? [...olderByWeek.values()]
    : [...olderByWeek.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, row]) => row);

  const result: T[] = [...olderWeekly, ...recent];

  // Guarantee the latest point is present.
  const latest = sorted[sorted.length - 1];
  if (!result.includes(latest)) {
    result.push(latest);
    result.sort((a, b) => a.date.localeCompare(b.date));
  }

  // De-duplicate by date (keep first occurrence).
  const seen = new Set<string>();
  const deduped: T[] = [];
  for (const row of result) {
    if (seen.has(row.date)) continue;
    seen.add(row.date);
    deduped.push(row);
  }
  return deduped;
}
