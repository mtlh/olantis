import { holdingValueGBP, type FxRates } from "./format.ts";

export type CronSnapshotHolding = {
  id: string;
  userId?: string | null;
  portfolioId?: string | null;
  shares: number;
  currentPrice: number;
  currency?: string | null;
};

export type CronSnapshotPortfolio = {
  id: string;
  userId: string;
};

export type CronSnapshotRows = {
  snapshotRows: Array<{ userId: string; date: string; value: number }>;
  portfolioSnapshotRows: Array<{
    userId: string;
    portfolioId: string;
    date: string;
    value: number;
  }>;
  holdingSnapshotRows: Array<{ userId: string; holdingId: string; date: string; value: number }>;
};

/** Rows per jsonb upsert request; keeps each Neon HTTP statement bounded. */
export const CRON_SNAPSHOT_CHUNK_SIZE = 500;

/**
 * Split snapshot rows into ordered, bounded chunks without cloning the row
 * objects. The chunks can be written in parallel as independent upserts.
 */
export function chunkCronSnapshotRows<T>(
  rows: readonly T[],
  chunkSize: number = CRON_SNAPSHOT_CHUNK_SIZE,
): T[][] {
  if (!Number.isInteger(chunkSize) || chunkSize <= 0) {
    throw new RangeError("chunkSize must be a positive integer");
  }
  const chunks: T[][] = [];
  for (let start = 0; start < rows.length; start += chunkSize) {
    chunks.push(rows.slice(start, start + chunkSize));
  }
  return chunks;
}

/**
 * Build one day's total, portfolio and holding snapshot rows for every user.
 *
 * Pure so the cron write path can chunk and send the three tables as bulk
 * jsonb upserts (and so its totals can be tested without a database). Each
 * holding's GBP value is computed once and accumulated in the same order as
 * `holdingsValueGBP`, keeping totals bit-for-bit identical.
 */
export function buildCronSnapshotRows(
  allHoldings: readonly CronSnapshotHolding[],
  allPortfolios: readonly CronSnapshotPortfolio[],
  fxRates: FxRates,
  today: string,
): CronSnapshotRows {
  const holdingsByUser = new Map<string, CronSnapshotHolding[]>();
  for (const holding of allHoldings) {
    if (!holding.userId) continue;
    const list = holdingsByUser.get(holding.userId) ?? [];
    list.push(holding);
    holdingsByUser.set(holding.userId, list);
  }

  const portfoliosByUser = new Map<string, CronSnapshotPortfolio[]>();
  for (const portfolio of allPortfolios) {
    const list = portfoliosByUser.get(portfolio.userId) ?? [];
    list.push(portfolio);
    portfoliosByUser.set(portfolio.userId, list);
  }

  const snapshotRows: CronSnapshotRows["snapshotRows"] = [];
  const portfolioSnapshotRows: CronSnapshotRows["portfolioSnapshotRows"] = [];
  const holdingSnapshotRows: CronSnapshotRows["holdingSnapshotRows"] = [];

  for (const [userId, holdings] of holdingsByUser) {
    let total = 0;
    const portfolioTotals = new Map<string, number>();
    for (const holding of holdings) {
      const value = holdingValueGBP(holding, fxRates);
      total += value;
      if (holding.portfolioId) {
        portfolioTotals.set(
          holding.portfolioId,
          (portfolioTotals.get(holding.portfolioId) ?? 0) + value,
        );
      }
      holdingSnapshotRows.push({
        userId,
        holdingId: holding.id,
        date: today,
        value,
      });
    }
    snapshotRows.push({ userId, date: today, value: total });

    const portfolios = portfoliosByUser.get(userId) ?? [];
    for (const portfolio of portfolios) {
      portfolioSnapshotRows.push({
        userId,
        portfolioId: portfolio.id,
        date: today,
        value: portfolioTotals.get(portfolio.id) ?? 0,
      });
    }
  }

  return { snapshotRows, portfolioSnapshotRows, holdingSnapshotRows };
}
