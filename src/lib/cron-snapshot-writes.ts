import { sql } from "drizzle-orm";
import type { NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./db/schema.ts";
import { chunkCronSnapshotRows, type CronSnapshotRows } from "./cron-snapshots.ts";

type SnapshotWriteDb = Pick<NeonHttpDatabase<typeof schema>, "insert" | "batch">;

/**
 * Write one day's total, portfolio and holding snapshot rows atomically.
 *
 * Each table's rows travel as bounded `jsonb_to_recordset` upserts, all passed
 * to one `db.batch()` so Neon runs them in a single HTTP transaction. If any
 * chunk fails (including an FK violation from a concurrently deleted holding or
 * portfolio), PostgreSQL rolls the whole batch back instead of committing a
 * partial day; the next refresh can then rebuild that date cleanly. The
 * `ON CONFLICT ... WHERE IS DISTINCT FROM` guard also skips rewriting same-day
 * rows whose value and origin already match.
 */
export async function writeCronSnapshotRows(
  db: SnapshotWriteDb,
  rows: CronSnapshotRows,
): Promise<void> {
  const { snapshotRows, portfolioSnapshotRows, holdingSnapshotRows } = rows;
  const writes = [
    ...chunkCronSnapshotRows(snapshotRows).map((chunk) =>
      db
        .insert(schema.snapshots)
        .select(
          sql`
          SELECT v."userId", v."date", v."value", 'recorded'
          FROM jsonb_to_recordset(${JSON.stringify(chunk)}::jsonb) AS v("userId" text, "date" text, "value" numeric)
        `,
        )
        .onConflictDoUpdate({
          target: [schema.snapshots.userId, schema.snapshots.date],
          set: { value: sql`EXCLUDED.value`, origin: sql`EXCLUDED.origin` },
          setWhere: sql`(${schema.snapshots.value}, ${schema.snapshots.origin}) IS DISTINCT FROM (EXCLUDED.value, EXCLUDED.origin)`,
        }),
    ),
    ...chunkCronSnapshotRows(portfolioSnapshotRows).map((chunk) =>
      db
        .insert(schema.portfolioSnapshots)
        .select(
          sql`
          SELECT v."userId", v."portfolioId", v."date", v."value", 'recorded'
          FROM jsonb_to_recordset(${JSON.stringify(chunk)}::jsonb) AS v("userId" text, "portfolioId" text, "date" text, "value" numeric)
        `,
        )
        .onConflictDoUpdate({
          target: [
            schema.portfolioSnapshots.userId,
            schema.portfolioSnapshots.portfolioId,
            schema.portfolioSnapshots.date,
          ],
          set: { value: sql`EXCLUDED.value`, origin: sql`EXCLUDED.origin` },
          setWhere: sql`(${schema.portfolioSnapshots.value}, ${schema.portfolioSnapshots.origin}) IS DISTINCT FROM (EXCLUDED.value, EXCLUDED.origin)`,
        }),
    ),
    ...chunkCronSnapshotRows(holdingSnapshotRows).map((chunk) =>
      db
        .insert(schema.holdingSnapshots)
        .select(
          sql`
          SELECT v."userId", v."holdingId", v."date", v."value", 'recorded'
          FROM jsonb_to_recordset(${JSON.stringify(chunk)}::jsonb) AS v("userId" text, "holdingId" text, "date" text, "value" numeric)
        `,
        )
        .onConflictDoUpdate({
          target: [
            schema.holdingSnapshots.userId,
            schema.holdingSnapshots.holdingId,
            schema.holdingSnapshots.date,
          ],
          set: { value: sql`EXCLUDED.value`, origin: sql`EXCLUDED.origin` },
          setWhere: sql`(${schema.holdingSnapshots.value}, ${schema.holdingSnapshots.origin}) IS DISTINCT FROM (EXCLUDED.value, EXCLUDED.origin)`,
        }),
    ),
  ];
  if (writes.length === 0) return;
  const [firstWrite, ...remainingWrites] = writes;
  await db.batch([firstWrite, ...remainingWrites]);
}
