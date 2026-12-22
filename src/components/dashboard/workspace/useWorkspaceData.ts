"use client";

import { useMemo } from "react";
import {
  usePortfolios,
  useSnapshots,
  useAccounts,
  useTransactions,
  useProviders,
  useHoldings,
  useSettings,
  useDashboards,
  useWorkspaceBootstrap,
  type Holding,
} from "@/lib/store";
import { workspaceDataNeeds } from "@/lib/workspace-data";
import { useBrandIconWarmup } from "@/components/useBrandIconWarmup";
import { useAccountProviderDashboardData } from "@/components/dashboard/useAccountProviderDashboardData";
import { useHoldingViewData } from "@/components/dashboard/useHoldingViewData";
import { useDashboardSelection } from "@/components/dashboard/useDashboardSelection";
import { useWorkspaceRoute } from "@/components/dashboard/useWorkspaceRoute";
import { resolvePortfolioColor } from "@/lib/colors";
import { useRetirementPlan } from "@/lib/use-retirement-plan";
import { usePalette } from "@/lib/palette";

/**
 * Workspace collections, route selection, deferred section payloads and the
 * derived records for the active drill-down. Shared by the dialog/action and
 * data-view hooks that together make up the workspace shell state.
 */
export function useWorkspaceData() {
  const { section, activeDashboardId } = useWorkspaceRoute();
  const boot = useWorkspaceBootstrap();
  // Seeded once from the URL so deep links open the right view, then owned by
  // React state: selecting mirrors the URL with a history entry instead of
  // waiting on an RSC round trip.
  const { selection, select, reset: resetSelection } = useDashboardSelection();
  const {
    portfolioId: activeId,
    providerId: providerFromUrl,
    accountId: accountFromUrl,
    holdingId: holdingFromUrl,
  } = selection;
  const {
    accounts,
    create: createAccount,
    remove: removeAccount,
    rename: renameAccount,
    ready: accountsReady,
    error: accountsError,
    refresh: refreshAccounts,
  } = useAccounts();

  const {
    providers,
    remove: removeProvider,
    rename: renameProvider,
    refresh: refreshProviders,
  } = useProviders();
  const {
    portfolios,
    create: createPortfolio,
    remove: removePortfolio,
    upsertHolding,
    deleteHolding,
    moveHolding,
    refresh: refreshPortfolios,
    setPortfolios,
    ready: portfoliosReady,
    error: portfoliosError,
  } = usePortfolios();
  const {
    holdings: allHoldingsList,
    refresh: refreshAllHoldings,
    setHoldings: setAllHoldings,
    error: holdingsError,
  } = useHoldings();
  const directHoldings = useMemo(
    () => allHoldingsList.filter((h: Holding) => !h.portfolioId),
    [allHoldingsList],
  );
  // Marks for collapsed sidebar portfolios and views the user has not opened
  // yet are fetched in the background, so expanding a portfolio does not kick
  // off a cold remote lookup at that moment.
  useBrandIconWarmup({ providers, portfolios, holdings: allHoldingsList });
  const { settings } = useSettings();
  const dataNeeds = workspaceDataNeeds(section, {
    activeDashboardId,
    showCustomDashboards: settings.showCustomDashboards,
    hasBootstrap: boot !== null,
    snapshotsOmitted: boot?.snapshotsOmitted === true,
  });
  const palette = usePalette();
  // The sidebar panel and the Retirement page share one controlled plan, with
  // autosave handled here so edits work from either surface.
  const {
    plans: retirementPlans,
    activePlan: retirementPlan,
    updatePlan: changeRetirementPlan,
    selectPlan: selectRetirementPlan,
    createPlan: createRetirementPlan,
    duplicatePlan: duplicateRetirementPlan,
    renamePlan: renameRetirementPlan,
    deletePlan: deleteRetirementPlan,
    saveHint: retirementSaveHint,
    saveError: retirementSaveError,
  } = useRetirementPlan();
  const {
    dashboards,
    ready: dashboardsReady,
    error: dashboardsError,
    create: createDashboard,
    update: updateDashboard,
    remove: removeDashboard,
  } = useDashboards({ enabled: dataNeeds.dashboards });
  const { snapshots, byPortfolio, byHolding, moverChanges, returns, historyLoading } = useSnapshots(
    portfolios,
    directHoldings,
    settings.fxRates,
    {
      enabled: dataNeeds.snapshots,
    },
  );
  const active = useMemo(
    () => portfolios.find((p) => p.id === activeId) ?? null,
    [portfolios, activeId],
  );
  const activeProvider = useMemo(
    () => providers.find((provider) => provider.id === providerFromUrl) ?? null,
    [providers, providerFromUrl],
  );
  const activeAccount = useMemo(
    () => accounts.find((account) => account.id === accountFromUrl) ?? null,
    [accounts, accountFromUrl],
  );
  const { account: accountData, provider: providerData } = useAccountProviderDashboardData({
    activeAccount,
    activeProvider,
    accounts,
    providers,
    portfolios,
    directHoldings,
    byPortfolio,
    byHolding,
    returns,
    fxRates: settings.fxRates,
    palette,
  });
  const holdingViewId = holdingFromUrl;
  const {
    holding: viewHolding,
    portfolio: viewPortfolio,
    color: viewColor,
    scopeValue: holdingScopeValue,
  } = useHoldingViewData({
    holdingId: holdingViewId,
    activePortfolioId: activeId,
    holdings: allHoldingsList,
    portfolios,
    providers,
    accounts,
    fxRates: settings.fxRates,
    palette,
  });
  const activeBaseColor = useMemo(() => {
    if (!active) return null;
    return resolvePortfolioColor(active, portfolios, providers, accounts, palette);
  }, [active, accounts, palette, portfolios, providers]);
  const overviewTx = useTransactions(null, null, null, { enabled: dataNeeds.transactions });
  const { create: createTx, refresh: refreshTx, remove: removeTx } = overviewTx;
  const displayTx = useMemo(() => {
    if (activeId)
      return overviewTx.transactions.filter((transaction) => transaction.portfolioId === activeId);
    if (activeProvider) {
      const portfolioIds = new Set(providerData.portfolios.map((portfolio) => portfolio.id));
      const holdingIds = new Set(providerData.holdings.map((holding) => holding.id));
      return overviewTx.transactions.filter((transaction) =>
        transaction.portfolioId
          ? portfolioIds.has(transaction.portfolioId)
          : transaction.holdingId
            ? holdingIds.has(transaction.holdingId)
            : false,
      );
    }
    return overviewTx.transactions;
  }, [
    activeId,
    activeProvider,
    overviewTx.transactions,
    providerData.holdings,
    providerData.portfolios,
  ]);

  return {
    section,
    activeDashboardId,
    boot,
    selection,
    select,
    resetSelection,
    activeId,
    providerFromUrl,
    accountFromUrl,
    holdingFromUrl,
    accounts,
    createAccount,
    removeAccount,
    renameAccount,
    accountsReady,
    accountsError,
    refreshAccounts,
    providers,
    removeProvider,
    renameProvider,
    refreshProviders,
    portfolios,
    createPortfolio,
    removePortfolio,
    upsertHolding,
    deleteHolding,
    moveHolding,
    refreshPortfolios,
    setPortfolios,
    portfoliosReady,
    portfoliosError,
    allHoldingsList,
    refreshAllHoldings,
    setAllHoldings,
    holdingsError,
    directHoldings,
    settings,
    dataNeeds,
    palette,
    retirementPlans,
    retirementPlan,
    changeRetirementPlan,
    selectRetirementPlan,
    createRetirementPlan,
    duplicateRetirementPlan,
    renameRetirementPlan,
    deleteRetirementPlan,
    retirementSaveHint,
    retirementSaveError,
    dashboards,
    dashboardsReady,
    dashboardsError,
    createDashboard,
    updateDashboard,
    removeDashboard,
    snapshots,
    byPortfolio,
    byHolding,
    moverChanges,
    returns,
    historyLoading,
    active,
    activeProvider,
    activeAccount,
    accountData,
    providerData,
    viewHolding,
    viewPortfolio,
    viewColor,
    holdingScopeValue,
    activeBaseColor,
    overviewTransactions: overviewTx.transactions,
    createTx,
    refreshTx,
    removeTx,
    transactions: displayTx,
  };
}

export type WorkspaceData = ReturnType<typeof useWorkspaceData>;
