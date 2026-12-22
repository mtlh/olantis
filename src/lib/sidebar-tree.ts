// Pure helpers behind the sidebar account tree: grouping, search filtering,
// valuations and selection ancestry. Kept free of React and the `@/` alias so
// the node test runner can load it directly (see sidebar-layout.ts).
import { holdingValueGBP, type FxRates } from "./format.ts";
import { matchesSearch, type SearchQuery } from "./search.ts";
import { sortedByOrder } from "./utils.ts";
import type { Account, Holding, Portfolio, Provider } from "./workspace-store-core.ts";

export type PortfolioValuation = {
  total: number;
  holdings: Holding[];
  values: Map<string, number>;
};

export type SelectedTreePath = {
  accountId: string | null;
  providerId: string | null;
  portfolioId: string | null;
};

/** Portfolios inherit their account from the provider when one is set. */
export function accountIdForPortfolio(
  portfolio: Portfolio,
  providerById: ReadonlyMap<string, Provider>,
): string | null {
  if (portfolio.providerId)
    return providerById.get(portfolio.providerId)?.accountId ?? portfolio.accountId ?? null;
  return portfolio.accountId ?? null;
}

export function accountIdForHolding(
  holding: Holding,
  providerById: ReadonlyMap<string, Provider>,
): string | null {
  if (holding.providerId)
    return providerById.get(holding.providerId)?.accountId ?? holding.accountId ?? null;
  return holding.accountId ?? null;
}

export function portfolioContextLabel(
  portfolio: Portfolio,
  providerById: ReadonlyMap<string, Provider>,
): string {
  const providerName = portfolio.providerId ? providerById.get(portfolio.providerId)?.name : null;
  if (providerName) return providerName;
  return portfolio.accountId ? "Direct portfolio" : "Unassigned";
}

export function matchesHoldingQuery(search: SearchQuery, holding: Holding): boolean {
  return matchesSearch(search, holding.symbol, holding.name);
}

/** A portfolio matches on its own name/provider/account. */
export function matchesPortfolioContextQuery(
  portfolio: Portfolio,
  search: SearchQuery,
  providerById: ReadonlyMap<string, Provider>,
  accountById: ReadonlyMap<string, Account>,
): boolean {
  const providerName = portfolio.providerId ? providerById.get(portfolio.providerId)?.name : null;
  const accountId = accountIdForPortfolio(portfolio, providerById);
  const accountName = accountId ? accountById.get(accountId)?.name : null;
  return matchesSearch(search, portfolio.name, providerName, accountName);
}

/** A portfolio matches on its own context or because one of its holdings does. */
export function matchesPortfolioQuery(
  portfolio: Portfolio,
  search: SearchQuery,
  providerById: ReadonlyMap<string, Provider>,
  accountById: ReadonlyMap<string, Account>,
): boolean {
  return (
    matchesPortfolioContextQuery(portfolio, search, providerById, accountById) ||
    portfolio.holdings.some((holding) => matchesHoldingQuery(search, holding))
  );
}

export function filterTreeAccounts({
  accounts,
  portfolios,
  directHoldings,
  search,
  providerById,
  accountById,
}: {
  accounts: readonly Account[];
  portfolios: readonly Portfolio[];
  directHoldings: readonly Holding[];
  search: SearchQuery;
  providerById: ReadonlyMap<string, Provider>;
  accountById: ReadonlyMap<string, Account>;
}): Account[] {
  return sortedByOrder(
    accounts.filter((account) => {
      if (matchesSearch(search, account.name)) return true;
      return (
        portfolios.some(
          (portfolio) =>
            accountIdForPortfolio(portfolio, providerById) === account.id &&
            matchesPortfolioQuery(portfolio, search, providerById, accountById),
        ) ||
        directHoldings.some(
          (holding) =>
            accountIdForHolding(holding, providerById) === account.id &&
            matchesHoldingQuery(search, holding),
        )
      );
    }),
  );
}

export function filterTreePortfolios(
  list: readonly Portfolio[],
  {
    search,
    providerById,
    accountById,
    showAll = false,
  }: {
    search: SearchQuery;
    providerById: ReadonlyMap<string, Provider>;
    accountById: ReadonlyMap<string, Account>;
    showAll?: boolean;
  },
): Portfolio[] {
  return sortedByOrder(
    list.filter(
      (portfolio) =>
        search.tokens.length === 0 ||
        showAll ||
        matchesPortfolioQuery(portfolio, search, providerById, accountById),
    ),
  );
}

export function buildPortfolioValuations(
  portfolios: readonly Portfolio[],
  fxRates: FxRates,
): Map<string, PortfolioValuation> {
  const valuations = new Map<string, PortfolioValuation>();
  for (const portfolio of portfolios) {
    const values = new Map<string, number>();
    const ordered: Array<{ holding: Holding; value: number }> = [];
    let total = 0;
    for (const holding of portfolio.holdings) {
      const value = holdingValueGBP(holding, fxRates);
      values.set(holding.id, value);
      total += value;
      ordered.push({ holding, value });
    }
    ordered.sort((a, b) => b.value - a.value);
    valuations.set(portfolio.id, {
      total,
      holdings: ordered.map((entry) => entry.holding),
      values,
    });
  }
  return valuations;
}

export function buildAccountTotals({
  accounts,
  portfolios,
  directHoldings,
  portfolioValuations,
  providerById,
  fxRates,
}: {
  accounts: readonly Account[];
  portfolios: readonly Portfolio[];
  directHoldings: readonly Holding[];
  portfolioValuations: ReadonlyMap<string, PortfolioValuation>;
  providerById: ReadonlyMap<string, Provider>;
  fxRates: FxRates;
}): Map<string, number> {
  const totals = new Map<string, number>(accounts.map((account) => [account.id, 0]));
  for (const portfolio of portfolios) {
    const accountId = accountIdForPortfolio(portfolio, providerById);
    if (!accountId || !totals.has(accountId)) continue;
    totals.set(
      accountId,
      (totals.get(accountId) ?? 0) + (portfolioValuations.get(portfolio.id)?.total ?? 0),
    );
  }
  for (const holding of directHoldings) {
    if (holding.portfolioId) continue;
    const accountId = accountIdForHolding(holding, providerById);
    if (!accountId || !totals.has(accountId)) continue;
    totals.set(accountId, (totals.get(accountId) ?? 0) + holdingValueGBP(holding, fxRates));
  }
  return totals;
}

/**
 * Only one row is selected at a time, but a drill-down still belongs to its
 * parents. Resolving the selected row's ancestors keeps the account and
 * portfolio highlighted while a child view is open.
 */
export function resolveSelectedTreePath({
  portfolios,
  directHoldings,
  activeId,
  activeHoldingId,
  activeProviderId,
  activeAccountId,
  providerById,
}: {
  portfolios: readonly Portfolio[];
  directHoldings: readonly Holding[];
  activeId: string | null;
  activeHoldingId?: string | null;
  activeProviderId?: string | null;
  activeAccountId?: string | null;
  providerById: ReadonlyMap<string, Provider>;
}): SelectedTreePath {
  if (activeHoldingId) {
    for (const portfolio of portfolios) {
      if (!portfolio.holdings.some((holding) => holding.id === activeHoldingId)) continue;
      return {
        accountId: accountIdForPortfolio(portfolio, providerById),
        providerId: portfolio.providerId ?? null,
        portfolioId: portfolio.id,
      };
    }
    const holding = directHoldings.find((entry) => entry.id === activeHoldingId);
    if (holding) {
      return {
        accountId: accountIdForHolding(holding, providerById),
        providerId: holding.providerId ?? null,
        portfolioId: null,
      };
    }
  }
  if (activeId) {
    const portfolio = portfolios.find((entry) => entry.id === activeId);
    if (portfolio) {
      return {
        accountId: accountIdForPortfolio(portfolio, providerById),
        providerId: portfolio.providerId ?? activeProviderId ?? null,
        portfolioId: portfolio.id,
      };
    }
  }
  const provider = activeProviderId ? providerById.get(activeProviderId) : undefined;
  return {
    accountId: provider?.accountId ?? activeAccountId ?? null,
    providerId: activeProviderId ?? null,
    portfolioId: null,
  };
}

/** Timestamp of the most recent ticker refresh across portfolio holdings. */
export function latestPortfolioRefreshTimestamp(portfolios: readonly Portfolio[]): number | null {
  let latest: number | null = null;
  for (const portfolio of portfolios) {
    for (const holding of portfolio.holdings) {
      const timestamp = holding.lastRefreshedAt ?? 0;
      if (timestamp > 0 && (latest === null || timestamp > latest)) latest = timestamp;
    }
  }
  return latest;
}

export function validateEntityName(name: string): string {
  return name.trim().length >= 2 ? "" : "Min 2 characters";
}
