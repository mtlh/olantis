"use client";

import { useCallback, useState } from "react";
import { useWorkspaceData } from "@/components/dashboard/workspace/useWorkspaceData";
import { useWorkspaceUiState } from "@/components/dashboard/workspace/useWorkspaceUiState";
import { useWorkspaceActions } from "@/components/dashboard/workspace/useWorkspaceActions";
import { useWorkspaceDerived } from "@/components/dashboard/workspace/useWorkspaceDerived";
import { EMPTY_SELECTION } from "@/components/dashboard/useDashboardSelection";
import type { Holding } from "@/lib/store";

/**
 * Shared state for the persistent workspace shell. Composes the collection
 * data hook, interaction state, mutation actions and derived chart/allocation
 * values; the exported shape stays stable for WorkspaceShell, sections and
 * WorkspaceDialogs.
 */
export function useWorkspaceState(isDemo: boolean) {
  const workspaceData = useWorkspaceData();
  const ui = useWorkspaceUiState(isDemo, workspaceData.settings.defaultRange);
  const actions = useWorkspaceActions(workspaceData, ui);
  const derived = useWorkspaceDerived(workspaceData, ui);
  const {
    section,
    activeDashboardId,
    select,
    resetSelection,
    accountsReady,
    portfoliosReady,
    accountsError,
    portfoliosError,
    holdingsError,
    palette,
    settings,
    accounts,
    providers,
    portfolios,
    directHoldings,
    allHoldingsList,
    dashboards,
    dashboardsReady,
    dashboardsError,
    activeId,
    active,
    activeProvider,
    activeAccount,
    viewHolding,
    viewPortfolio,
    viewColor,
    holdingScopeValue,
    providerFromUrl,
    accountFromUrl,
    holdingFromUrl,
    snapshots,
    byPortfolio,
    returns,
    historyLoading,
    retirementPlan,
    retirementPlans,
    changeRetirementPlan,
    selectRetirementPlan,
    createRetirementPlan,
    duplicateRetirementPlan,
    renameRetirementPlan,
    deleteRetirementPlan,
    retirementSaveHint,
    retirementSaveError,
    accountData,
    providerData,
    createPortfolio,
    removePortfolio,
    deleteHolding,
    moveHolding,
    refreshPortfolios,
    refreshAllHoldings,
    removeAccount,
    refreshProviders,
    removeProvider,
    refreshAccounts,
  } = workspaceData;
  const {
    range,
    pickRange,
    benchmark,
    setBenchmark,
    allocMode,
    setAllocMode,
    emptyAllocationContent,
    hiddenPerformanceSeries,
    togglePerformanceSeries,
    resetPerformanceSeries,
    holdingDialog,
    openAdd,
    openEdit,
    closeHoldingDialog,
    editPortfolio,
    openEditPortfolio,
    closeEditPortfolio,
    deleteRequest,
    requestDeleteAccount,
    requestDeleteProvider,
    requestDeletePortfolio,
    requestDeleteHolding,
    closeDeleteRequest,
    dashboardEditor,
    openCreateDashboard,
    openEditDashboard,
    closeDashboardEditor,
    dashboardToDelete,
    requestDeleteDashboard,
    closeDashboardToDelete,
    tradeRequest,
    openTrade,
    closeTradeRequest,
    assignHolding,
    openAssign,
    closeAssign,
    wizardContext,
    openWizard,
    closeWizard,
  } = ui;

  const isLoading = !portfoliosReady;
  // Identity of the active main-content view. Changing tabs, custom dashboards
  // or drill-down selections swaps this key so the new view replays its own
  // calmer entrance (a sibling of the contextual sidebar swap).
  const activeViewKey =
    section !== "dashboard"
      ? section === "dashboards"
        ? `dashboards:${activeDashboardId ?? "home"}`
        : section
      : wizardContext
        ? `wizard:${wizardContext.accountId ?? "none"}:${wizardContext.providerId ?? "none"}`
        : viewHolding
          ? `holding:${viewHolding.id}`
          : activeAccount
            ? `account:${activeAccount.id}`
            : activeProvider
              ? `provider:${activeProvider.id}`
              : active
                ? `portfolio:${active.id}`
                : "overview";
  // Only play the entrance after a real view swap: animating opacity from 0
  // on first load keeps the main content out of LCP until the fade finishes.
  // Render-time state adjustment (same pattern as StockDetail) flips this on
  // the first key change without an effect.
  const [previousViewKey, setPreviousViewKey] = useState(activeViewKey);
  const [viewHasSwapped, setViewHasSwapped] = useState(false);
  if (activeViewKey !== previousViewKey) {
    setPreviousViewKey(activeViewKey);
    setViewHasSwapped(true);
  }

  const selectPortfolio = useCallback(
    (id: string | null) => {
      select(id ? { ...EMPTY_SELECTION, portfolioId: id } : EMPTY_SELECTION);
    },
    [select],
  );
  const selectProvider = useCallback(
    (id: string) => {
      select({ ...EMPTY_SELECTION, providerId: id });
    },
    [select],
  );
  const selectAccount = useCallback(
    (id: string) => {
      select({ ...EMPTY_SELECTION, accountId: id });
    },
    [select],
  );
  const selectHolding = useCallback(
    (h: Holding) => {
      select({ ...EMPTY_SELECTION, holdingId: h.id });
    },
    [select],
  );

  return {
    isDemo,
    accountsReady,
    portfoliosReady,
    accountsError,
    portfoliosError,
    holdingsError,
    palette,
    settings,
    accounts,
    providers,
    portfolios,
    directHoldings,
    allHoldingsList,
    dashboards,
    dashboardsReady,
    dashboardsError,
    activeId,
    active,
    activeProvider,
    activeAccount,
    viewHolding,
    viewPortfolio,
    viewColor,
    holdingScopeValue,
    providerFromUrl,
    accountFromUrl,
    holdingFromUrl,
    snapshots,
    byPortfolio,
    returns,
    historyLoading,
    chartData: derived.chartData,
    returnData: derived.returnData,
    chartDots: derived.chartDots,
    overviewSeries: derived.overviewSeries,
    performanceSeries: derived.performanceSeries,
    chartLoading: derived.chartLoading,
    allocation: derived.allocation,
    allocMode,
    setAllocMode,
    emptyAllocationContent,
    overviewBreakdown: derived.overviewBreakdown,
    accountInsights: derived.accountInsights,
    periodMovers: derived.periodMovers,
    overviewTransactions: workspaceData.overviewTransactions,
    transactions: workspaceData.transactions,
    overviewPeriodChange: derived.overviewPeriodChange,
    totalValue: derived.totalValue,
    totalCost: derived.totalCost,
    totalGain: derived.totalGain,
    totalGainPct: derived.totalGainPct,
    holdingCount: derived.holdingCount,
    isLoading,
    staleHoldings: derived.staleHoldings,
    staleCounts: derived.staleCounts,
    breakdownSkeletonRows: derived.breakdownSkeletonRows,
    showBelowFold: derived.showBelowFold,
    idleReady: derived.idleReady,
    activeValue: derived.activeValue,
    activeCost: derived.activeCost,
    activeGain: derived.activeGain,
    activeGainPct: derived.activeGainPct,
    portfolioChartColor: derived.portfolioChartColor,
    accountData,
    providerData,
    range,
    pickRange,
    benchmark,
    setBenchmark,
    hiddenPerformanceSeries,
    togglePerformanceSeries,
    resetPerformanceSeries,
    performanceChanges: derived.performanceChanges,
    retirementPlan,
    retirementPlans,
    changeRetirementPlan,
    selectRetirementPlan,
    createRetirementPlan,
    duplicateRetirementPlan,
    renameRetirementPlan,
    deleteRetirementPlan,
    retirementSaveHint,
    retirementSaveError,
    activeViewKey,
    viewHasSwapped,
    selectPortfolio,
    selectProvider,
    selectAccount,
    selectHolding,
    resetSelection,
    openAdd,
    openEdit,
    saveHolding: actions.saveHolding,
    holdingDialog,
    closeHoldingDialog,
    editPortfolio,
    openEditPortfolio,
    closeEditPortfolio,
    deleteRequest,
    requestDeleteAccount,
    requestDeleteProvider,
    requestDeletePortfolio,
    requestDeleteHolding,
    closeDeleteRequest,
    dashboardEditor,
    openCreateDashboard,
    openEditDashboard,
    closeDashboardEditor,
    handleSaveDashboard: actions.handleSaveDashboard,
    dashboardToDelete,
    requestDeleteDashboard,
    closeDashboardToDelete,
    confirmDeleteDashboard: actions.confirmDeleteDashboard,
    tradeRequest,
    openTrade,
    closeTradeRequest,
    handleTrade: actions.handleTrade,
    assignHolding,
    openAssign,
    closeAssign,
    wizardContext,
    openWizard,
    closeWizard,
    handleWizardCreate: actions.handleWizardCreate,
    handleCreateAccount: actions.handleCreateAccount,
    handleRenameAccount: actions.handleRenameAccount,
    handleRenameProvider: actions.handleRenameProvider,
    handleRenamePortfolio: actions.handleRenamePortfolio,
    createPortfolio,
    removePortfolio,
    deleteHolding,
    moveHolding,
    refreshPortfolios,
    refreshAllHoldings,
    removeAccount,
    refreshProviders,
    removeProvider,
    refreshAccounts,
    goToGoals: actions.goToGoals,
    goToRetirement: actions.goToRetirement,
    handleDeleteTransaction: actions.handleDeleteTransaction,
  };
}

export type WorkspaceShellValue = ReturnType<typeof useWorkspaceState>;
