"use client";

import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { useWorkspaceState } from "@/components/dashboard/useWorkspaceState";
import {
  WorkspaceShellProvider,
  useWorkspaceShell,
} from "@/components/dashboard/workspace-context";
import { WorkspaceDialogs } from "@/components/dashboard/WorkspaceDialogs";
import { Sidebar } from "@/components/dashboard/lazy";
import { SidebarPlaceholder } from "@/components/dashboard/fallbacks";
import { Button } from "@/components/ui/button";

/**
 * Persistent workspace shell. The (workspace) layout mounts it once around
 * `children`, so shared state (selection, ranges, dialogs, data hooks and the
 * sidebar) survives section navigation while each page renders its own view.
 */
export function WorkspaceShell({ isDemo, children }: { isDemo: boolean; children: ReactNode }) {
  const state = useWorkspaceState(isDemo);
  return (
    <WorkspaceShellProvider value={state}>
      <WorkspaceLayout>{children}</WorkspaceLayout>
    </WorkspaceShellProvider>
  );
}

function WorkspaceLayout({ children }: { children: ReactNode }) {
  const {
    idleReady,
    accounts,
    providers,
    portfolios,
    directHoldings,
    activeId,
    viewHolding,
    activeProvider,
    activeAccount,
    selectPortfolio,
    selectProvider,
    selectAccount,
    selectHolding,
    handleCreateAccount,
    openWizard,
    refreshAllHoldings,
    isDemo,
    accountsReady,
    portfoliosReady,
    handleRenameAccount,
    handleRenameProvider,
    handleRenamePortfolio,
    dashboards,
    dashboardsReady,
    openCreateDashboard,
    openEditDashboard,
    requestDeleteDashboard,
    requestDeleteAccount,
    requestDeletePortfolio,
    performanceSeries,
    hiddenPerformanceSeries,
    togglePerformanceSeries,
    resetPerformanceSeries,
    benchmark,
    setBenchmark,
    performanceChanges,
    retirementPlans,
    changeRetirementPlan,
    selectRetirementPlan,
    createRetirementPlan,
    duplicateRetirementPlan,
    renameRetirementPlan,
    deleteRetirementPlan,
    retirementSaveHint,
    retirementSaveError,
    portfoliosError,
    holdingsError,
    accountsError,
    refreshPortfolios,
    refreshAccounts,
    refreshProviders,
  } = useWorkspaceShell();

  return (
    <div className="flex min-h-screen">
      {idleReady ? (
        <Sidebar
          accounts={accounts}
          providers={providers}
          portfolios={portfolios}
          holdings={directHoldings}
          activeId={activeId}
          activeHoldingId={viewHolding?.id ?? null}
          activeProviderId={activeProvider?.id ?? null}
          activeAccountId={activeAccount?.id ?? null}
          onSelect={selectPortfolio}
          onSelectProvider={selectProvider}
          onSelectAccount={selectAccount}
          onSelectHolding={selectHolding}
          onCreateAccount={handleCreateAccount}
          onOpenWizard={openWizard}
          onRefresh={refreshAllHoldings}
          isDemo={isDemo}
          accountsReady={accountsReady}
          portfoliosReady={portfoliosReady}
          onRenameAccount={handleRenameAccount}
          onRenameProvider={handleRenameProvider}
          onRenamePortfolio={handleRenamePortfolio}
          dashboards={dashboards}
          dashboardsReady={dashboardsReady}
          onCreateDashboard={openCreateDashboard}
          onEditDashboard={openEditDashboard}
          onDeleteDashboard={requestDeleteDashboard}
          onDeleteAccount={requestDeleteAccount}
          onDeletePortfolio={requestDeletePortfolio}
          performanceSeries={performanceSeries}
          hiddenSeries={hiddenPerformanceSeries}
          onTogglePerformanceSeries={togglePerformanceSeries}
          onResetPerformanceSeries={resetPerformanceSeries}
          benchmark={benchmark}
          onBenchmarkChange={setBenchmark}
          performanceChanges={performanceChanges}
          retirementPlans={retirementPlans}
          onRetirementPlanChange={changeRetirementPlan}
          onSelectRetirementPlan={selectRetirementPlan}
          onCreateRetirementPlan={createRetirementPlan}
          onDuplicateRetirementPlan={duplicateRetirementPlan}
          onRenameRetirementPlan={renameRetirementPlan}
          onDeleteRetirementPlan={deleteRetirementPlan}
          retirementSaveHint={retirementSaveHint}
          retirementSaveError={retirementSaveError}
        />
      ) : (
        <SidebarPlaceholder />
      )}
      <main id="main-content" className="flex-1 min-w-0 pt-12 xl:pt-0">
        <div className="w-full max-w-[1600px] mx-auto px-4 md:px-8 lg:px-10 py-4 md:py-5 space-y-5">
          {(portfoliosError ?? holdingsError ?? accountsError) && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
            >
              <span>
                <AlertTriangle className="inline w-4 h-4 mr-2" />
                Some portfolio data could not be loaded. Your saved data has not been deleted.{" "}
                {portfoliosError ?? holdingsError ?? accountsError}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="border-amber-500/30 bg-black/20"
                onClick={() =>
                  void Promise.all([
                    refreshPortfolios(),
                    refreshAllHoldings(),
                    refreshAccounts(),
                    refreshProviders(),
                  ])
                }
              >
                Retry
              </Button>
            </div>
          )}
          {children}
          <WorkspaceDialogs />
        </div>
      </main>
    </div>
  );
}
