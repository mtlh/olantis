import { and, asc, eq, gte, or, sql } from "drizzle-orm";
import type { getDb } from "@/lib/db";
import { holdingSnapshots, snapshots as snapshotsTable } from "@/lib/db/schema";
import { snapshotWindowCutoff } from "@/lib/snapshot-window";

type WorkspaceDb = ReturnType<typeof getDb>;

export type TotalSnapshotRow = { date: string; value: number };
export type HoldingSnapshotRow = { holdingId: string; date: string; value: number };

/**
 * Windowed total-snapshot query for the workspace bootstrap.
 *
 * The windowing policy lives in lib/snapshot-window.ts: keep every point from
 * the last `DAILY_HISTORY_DAYS`, then one point per ISO week before that. Doing
 * the lower-bound + older weekly selection in SQL keeps the HTTP response (and
 * Neon row transfer) proportional to the chart payload instead of the user's
 * entire backfilled history. The remaining `windowSeries` pass stays in place
 * as a cheap, idempotent guard matching the client and API routes.
 */
export function windowedTotalSnapshotsQuery(
  db: WorkspaceDb,
  userId: string,
  cutoff: string = snapshotWindowCutoff(),
) {
  return db
    .select({ date: snapshotsTable.date, value: snapshotsTable.value })
    .from(snapshotsTable)
    .where(
      and(
        eq(snapshotsTable.userId, userId),
        or(
          gte(snapshotsTable.date, cutoff),
          sql`${snapshotsTable.date} in (
            select max(s2.date)
            from snapshots s2
            where s2.user_id = ${userId}
              and s2.date < ${cutoff}
            group by date_trunc('week', s2.date::date)
          )`,
        ),
      ),
    )
    .orderBy(asc(snapshotsTable.date));
}

/** Per-holding companion of {@link windowedTotalSnapshotsQuery}. */
export function windowedHoldingSnapshotsQuery(
  db: WorkspaceDb,
  userId: string,
  cutoff: string = snapshotWindowCutoff(),
) {
  return db
    .select({
      holdingId: holdingSnapshots.holdingId,
      date: holdingSnapshots.date,
      value: holdingSnapshots.value,
    })
    .from(holdingSnapshots)
    .where(
      and(
        eq(holdingSnapshots.userId, userId),
        or(
          gte(holdingSnapshots.date, cutoff),
          sql`(${holdingSnapshots.holdingId}, ${holdingSnapshots.date}) in (
            select hs2.holding_id, max(hs2.date)
            from holding_snapshots hs2
            where hs2.user_id = ${userId}
              and hs2.date < ${cutoff}
            group by hs2.holding_id, date_trunc('week', hs2.date::date)
          )`,
        ),
      ),
    )
    .orderBy(asc(holdingSnapshots.holdingId), asc(holdingSnapshots.date));
}
