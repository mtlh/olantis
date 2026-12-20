import { holdingValueGBP, holdingsValueGBP, type FxRates } from "./format.ts";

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

/**
 * Build one day's total, portfolio and holding snapshot rows for every user.
 *
 * Pure so the cron write path can send the three tables in one jsonb bulk
 * statement (and so its totals can be tested without a database).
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
    snapshotRows.push({ userId, date: today, value: holdingsValueGBP(holdings, fxRates) });

    const portfolios = portfoliosByUser.get(userId) ?? [];
    const holdingsByPortfolio = new Map<string, CronSnapshotHolding[]>();
    for (const holding of holdings) {
      if (!holding.portfolioId) continue;
      const list = holdingsByPortfolio.get(holding.portfolioId) ?? [];
      list.push(holding);
      holdingsByPortfolio.set(holding.portfolioId, list);
    }
    for (const portfolio of portfolios) {
      const members = holdingsByPortfolio.get(portfolio.id) ?? [];
      portfolioSnapshotRows.push({
        userId,
        portfolioId: portfolio.id,
        date: today,
        value: holdingsValueGBP(members, fxRates),
      });
    }

    for (const holding of holdings) {
      holdingSnapshotRows.push({
        userId,
        holdingId: holding.id,
        date: today,
        value: holdingValueGBP(holding, fxRates),
      });
    }
  }

  return { snapshotRows, portfolioSnapshotRows, holdingSnapshotRows };
}
