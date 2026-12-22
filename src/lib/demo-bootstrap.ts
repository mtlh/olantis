import { count, eq } from "drizzle-orm";
import { after } from "next/server";
import { getDb } from "@/lib/db";
import {
  type holdings as holdingsTable,
  holdingSnapshots,
  snapshots as snapshotsTable,
} from "@/lib/db/schema";
import { isDemoUserId } from "@/lib/auth";
import { hasDemoSeedPlaceholders, refreshDemoSeedPrices } from "@/lib/demo-prices";
import { ensureDemoMarketHistory } from "@/lib/demo-history-store";
import { demoBootstrapRepairMode, demoHistoryNeedsDailyRebuild } from "@/lib/demo-history";
import type { FxRates } from "@/lib/format";
import {
  windowedHoldingSnapshotsQuery,
  windowedTotalSnapshotsQuery,
  type HoldingSnapshotRow,
  type TotalSnapshotRow,
} from "@/lib/snapshot-queries";

type HoldingRow = typeof holdingsTable.$inferSelect;

export type DemoBootstrapHistory = {
  totalSnapshots: TotalSnapshotRow[];
  perHoldingSnapshots: HoldingSnapshotRow[];
};

export type DemoBootstrapInput = {
  userId: string;
  fxRates: FxRates;
  holdings: HoldingRow[];
  /** Loaded windowed history, or null on routes whose bootstrap omitted it. */
  history: DemoBootstrapHistory | null;
};

export type DemoBootstrapResult = {
  holdings: HoldingRow[];
  history: DemoBootstrapHistory | null;
  /** True when blocking repair refreshed holdings/history during this call. */
  refreshed: boolean;
};

function pointsByHolding(rows: readonly HoldingSnapshotRow[]): Map<string, number> {
  const points = new Map<string, number>();
  for (const row of rows) points.set(row.holdingId, (points.get(row.holdingId) ?? 0) + 1);
  return points;
}

function existingSeriesByHolding(
  rows: readonly HoldingSnapshotRow[],
): Map<string, Array<{ date: string; value: number }>> {
  const series = new Map<string, Array<{ date: string; value: number }>>();
  for (const row of rows) {
    const list = series.get(row.holdingId) ?? [];
    list.push({ date: row.date, value: row.value });
    series.set(row.holdingId, list);
  }
  for (const list of series.values()) list.sort((a, b) => a.date.localeCompare(b.date));
  return series;
}

async function loadHistoryCounts(userId: string): Promise<{
  totalPoints: number;
  holdingPoints: Map<string, number>;
}> {
  const db = getDb();
  const [totalRows, holdingRows] = await db.batch([
    db.select({ value: count() }).from(snapshotsTable).where(eq(snapshotsTable.userId, userId)),
    db
      .select({ holdingId: holdingSnapshots.holdingId, value: count() })
      .from(holdingSnapshots)
      .where(eq(holdingSnapshots.userId, userId))
      .groupBy(holdingSnapshots.holdingId),
  ]);
  const holdingPoints = new Map<string, number>();
  for (const row of holdingRows) holdingPoints.set(row.holdingId, Number(row.value));
  return {
    totalPoints: Number(totalRows.at(0)?.value ?? 0),
    holdingPoints,
  };
}

/**
 * Repair legacy demo tenants before the workspace renders. Older seeds may
 * carry hardcoded placeholder prices, synthetic curves unrelated to their
 * symbols, or a weekly-thinned history. Repairs that change the chart's shape
 * (sparse totals or missing per-holding rows) are awaited so a direct
 * /dashboard visit paints dense daily points on the first load; a tenant whose
 * stored series is already complete only needs prices/completion markers
 * refreshed, which stays off the render path in `after()` so Yahoo work cannot
 * delay first paint.
 *
 * Non-demo users return immediately without touching the database. When the
 * route's bootstrap omitted snapshot history (`history: null`), the repair
 * still runs from cheap row counts so a legacy tenant is repaired before a
 * later soft navigation to /dashboard, but no snapshot rows are returned.
 */
export async function applyDemoBootstrapRepair(
  input: DemoBootstrapInput,
): Promise<DemoBootstrapResult> {
  const { userId, fxRates, holdings: initialHoldings, history } = input;
  if (!isDemoUserId(userId)) {
    return { holdings: initialHoldings, history, refreshed: false };
  }

  const counts = history
    ? {
        totalPoints: history.totalSnapshots.length,
        holdingPoints: pointsByHolding(history.perHoldingSnapshots),
      }
    : await loadHistoryCounts(userId);
  const sparseDemoHistory = demoHistoryNeedsDailyRebuild(counts.totalPoints);
  const repairMode = demoBootstrapRepairMode({
    totalPoints: counts.totalPoints,
    holdings: initialHoldings,
    holdingPoints: counts.holdingPoints,
    hasPlaceholders: hasDemoSeedPlaceholders(initialHoldings),
  });
  if (repairMode === "none") {
    return { holdings: initialHoldings, history, refreshed: false };
  }

  const db = getDb();
  const repair = async (): Promise<{ changed: boolean; rows: HoldingRow[] }> => {
    let repairedRows = initialHoldings;
    if (hasDemoSeedPlaceholders(repairedRows)) {
      const priceRepair = await refreshDemoSeedPrices(repairedRows).catch(() => null);
      if (priceRepair?.patches.size) {
        repairedRows = repairedRows.map((holding) => {
          const patch = priceRepair.patches.get(holding.id);
          return patch ? { ...holding, ...patch } : holding;
        });
      }
    }
    const previousRows = history
      ? history.perHoldingSnapshots
      : await windowedHoldingSnapshotsQuery(db, userId).catch(() => []);
    const repaired = await ensureDemoMarketHistory(userId, repairedRows, {
      rates: fxRates,
      force: sparseDemoHistory,
      previousSeries: existingSeriesByHolding(previousRows),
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
    const refreshed = result.changed || result.rows !== initialHoldings;
    if (!history || !result.changed) {
      return { holdings: result.rows, history, refreshed };
    }
    const [freshTotal, freshHoldingRows] = await db.batch([
      windowedTotalSnapshotsQuery(db, userId),
      windowedHoldingSnapshotsQuery(db, userId),
    ]);
    return {
      holdings: result.rows,
      history: { totalSnapshots: freshTotal, perHoldingSnapshots: freshHoldingRows },
      refreshed,
    };
  }

  const run = () => {
    void repair();
  };
  try {
    after(run);
  } catch {
    // Outside a request (no `after`): run unawaited.
    run();
  }
  return { holdings: initialHoldings, history, refreshed: false };
}
