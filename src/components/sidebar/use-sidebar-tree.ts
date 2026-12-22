"use client";

import { useCallback, useDeferredValue, useMemo } from "react";
import { resolvePortfolioColor, resolveAccountColor } from "@/lib/colors";
import { holdingsValueGBP, type FxRates } from "@/lib/format";
import { usePalette } from "@/lib/palette";
import { createSearchQuery } from "@/lib/search";
import {
  accountIdForHolding,
  accountIdForPortfolio,
  buildAccountTotals,
  buildPortfolioValuations,
  filterTreeAccounts,
  filterTreePortfolios,
  latestPortfolioRefreshTimestamp,
  matchesHoldingQuery,
  matchesPortfolioContextQuery,
  matchesPortfolioQuery,
  portfolioContextLabel,
  resolveSelectedTreePath,
  type PortfolioValuation,
} from "@/lib/sidebar-tree";
import type { Account, Holding, Portfolio, Provider } from "@/lib/store";
import { sortedByOrder } from "@/lib/utils";

const EMPTY_VALUATION: PortfolioValuation = { total: 0, holdings: [], values: new Map() };

export function useSidebarTree({
  accounts,
  providers,
  portfolios,
  holdings,
  activeId,
  activeHoldingId,
  activeProviderId,
  activeAccountId,
  query,
  fxRates,
}: {
  accounts: Account[];
  providers: Provider[];
  portfolios: Portfolio[];
  holdings?: Holding[];
  activeId: string | null;
  activeHoldingId?: string | null;
  activeProviderId?: string | null;
  activeAccountId?: string | null;
  query: string;
  fxRates: FxRates;
}) {
  const palette = usePalette();
  const directHoldings = useMemo(() => holdings ?? [], [holdings]);
  const providerById = useMemo(
    () => new Map(providers.map((provider) => [provider.id, provider])),
    [providers],
  );
  const accountById = useMemo(
    () => new Map(accounts.map((account) => [account.id, account])),
    [accounts],
  );

  // Portfolios and direct stocks inherit their account from their provider when
  // one is set, so the sidebar groups them under the same account card.
  const accountForPortfolio = useCallback(
    (portfolio: Portfolio) => accountIdForPortfolio(portfolio, providerById),
    [providerById],
  );
  const accountForHolding = useCallback(
    (holding: Holding) => accountIdForHolding(holding, providerById),
    [providerById],
  );

  // Only one row is selected at a time, but a drill-down still belongs to its
  // parents. Resolving the selected row's ancestors lets the tree keep the
  // account and portfolio highlighted while a child view is open, so moving
  // between items never loses the group the screen came from.
  const selectedPath = resolveSelectedTreePath({
    portfolios,
    directHoldings,
    activeId,
    activeHoldingId,
    activeProviderId,
    activeAccountId,
    providerById,
  });

  const portfolioValuations = useMemo(
    () => buildPortfolioValuations(portfolios, fxRates),
    [portfolios, fxRates],
  );
  const valuationFor = (portfolio: Portfolio) =>
    portfolioValuations.get(portfolio.id) ?? EMPTY_VALUATION;

  // Typing stays immediate while the (potentially large) account tree filters
  // in a lower-priority render.
  const deferredQuery = useDeferredValue(query);
  const search = useMemo(() => createSearchQuery(deferredQuery), [deferredQuery]);
  const searchTerm = search.tokens.join(" ");
  const matchesHolding = useCallback(
    (holding: Holding) => matchesHoldingQuery(search, holding),
    [search],
  );
  const matchesPortfolioContext = useCallback(
    (portfolio: Portfolio) =>
      matchesPortfolioContextQuery(portfolio, search, providerById, accountById),
    [accountById, providerById, search],
  );
  const matchesPortfolio = useCallback(
    (portfolio: Portfolio) => matchesPortfolioQuery(portfolio, search, providerById, accountById),
    [accountById, providerById, search],
  );
  const filteredAccounts = useMemo(
    () =>
      filterTreeAccounts({
        accounts,
        portfolios,
        directHoldings,
        search,
        providerById,
        accountById,
      }),
    [accountById, accounts, directHoldings, portfolios, providerById, search],
  );
  const filteredPortfolios = (list: Portfolio[], showAll = false) =>
    filterTreePortfolios(list, { search, providerById, accountById, showAll });
  const unassigned = useMemo(
    () =>
      sortedByOrder(
        portfolios.filter((portfolio) => !portfolio.accountId && !portfolio.providerId),
      ),
    [portfolios],
  );
  const visibleUnassigned = filteredPortfolios(unassigned);
  const noSearchMatches =
    Boolean(searchTerm) && filteredAccounts.length === 0 && visibleUnassigned.length === 0;

  const accountTotalsById = useMemo(
    () =>
      buildAccountTotals({
        accounts,
        portfolios,
        directHoldings,
        portfolioValuations,
        providerById,
        fxRates,
      }),
    [accounts, directHoldings, fxRates, portfolioValuations, portfolios, providerById],
  );

  const accountColor = (account: Account) => resolveAccountColor(account, accounts, palette);
  const portfolioColor = (portfolio: Portfolio) =>
    resolvePortfolioColor(portfolio, portfolios, providers, accounts, palette);
  const portfolioContext = (portfolio: Portfolio) => portfolioContextLabel(portfolio, providerById);

  // The specialist panels read the same live total the page uses for goal
  // progress and the retirement pot.
  const workspaceTotal = useMemo(
    () =>
      holdingsValueGBP(
        portfolios.flatMap((portfolio) => portfolio.holdings),
        fxRates,
      ) + holdingsValueGBP(directHoldings, fxRates),
    [portfolios, directHoldings, fxRates],
  );
  const lastRefresh = useMemo(() => latestPortfolioRefreshTimestamp(portfolios), [portfolios]);

  return {
    accounts,
    providers,
    portfolios,
    directHoldings,
    fxRates,
    activeId,
    activeHoldingId,
    activeProviderId,
    activeAccountId,
    providerById,
    accountById,
    accountIdForPortfolio: accountForPortfolio,
    accountIdForHolding: accountForHolding,
    selectedPath,
    portfolioValuations,
    valuationFor,
    search,
    searchTerm,
    matchesHolding,
    matchesPortfolioContext,
    matchesPortfolio,
    filteredAccounts,
    filteredPortfolios,
    unassigned,
    visibleUnassigned,
    noSearchMatches,
    accountTotalsById,
    accountColor,
    portfolioColor,
    portfolioContext,
    workspaceTotal,
    lastRefresh,
  };
}

export type SidebarTreeModel = ReturnType<typeof useSidebarTree>;
