"use client";

import { CustomDashboardHome, CustomDashboardView } from "@/components/dashboard/lazy";
import { useWorkspaceShell } from "@/components/dashboard/workspace-context";
import { WorkspaceSectionFrame } from "@/components/dashboard/WorkspaceSectionFrame";

export function DashboardsSection({ dashboardId }: { dashboardId: string | null }) {
  const {
    dashboards,
    dashboardsReady,
    dashboardsError,
    totalValue,
    totalCost,
    totalGain,
    totalGainPct,
    overviewPeriodChange,
    range,
    pickRange,
    chartData,
    returnData,
    chartDots,
    overviewSeries,
    allocation,
    allocMode,
    setAllocMode,
    emptyAllocationContent,
    overviewBreakdown,
    accountInsights,
    periodMovers,
    portfolios,
    directHoldings,
    transactions,
    staleHoldings,
    settings,
    selectAccount,
    selectProvider,
    selectPortfolio,
    selectHolding,
    retirementPlan,
    goToGoals,
    goToRetirement,
    openCreateDashboard,
    openEditDashboard,
    requestDeleteDashboard,
  } = useWorkspaceShell();

  const activeDashboard = dashboardId
    ? (dashboards.find((dashboard) => dashboard.id === dashboardId) ?? null)
    : null;

  return (
    <WorkspaceSectionFrame>
      {activeDashboard ? (
        <CustomDashboardView
          dashboard={activeDashboard}
          totalValue={totalValue}
          totalCost={totalCost}
          totalGain={totalGain}
          totalGainPct={totalGainPct}
          periodChange={overviewPeriodChange}
          range={range}
          onRangeChange={pickRange}
          chartData={chartData}
          returnData={returnData}
          chartDots={chartDots}
          overviewSeries={overviewSeries}
          allocation={allocation}
          allocMode={allocMode}
          onAllocModeChange={setAllocMode}
          emptyAllocationContent={emptyAllocationContent}
          breakdown={overviewBreakdown}
          insights={accountInsights}
          periodMovers={periodMovers}
          portfolios={portfolios}
          directHoldings={directHoldings}
          transactions={transactions}
          staleHoldings={staleHoldings}
          fxRates={settings.fxRates}
          dateFormat={settings.dateFormat}
          showTradeMarkers={settings.showTradeMarkers}
          onOpenAccount={selectAccount}
          onOpenProvider={selectProvider}
          onOpenPortfolio={selectPortfolio}
          onSelectHolding={selectHolding}
          retirementPlan={retirementPlan}
          onViewGoals={goToGoals}
          onViewRetirement={goToRetirement}
          onEdit={() => openEditDashboard(activeDashboard)}
          onDelete={() => requestDeleteDashboard(activeDashboard)}
        />
      ) : (
        <CustomDashboardHome
          dashboards={dashboards}
          ready={dashboardsReady}
          error={
            dashboardId && dashboardsReady ? "That dashboard could not be found." : dashboardsError
          }
          onCreate={openCreateDashboard}
          onEdit={openEditDashboard}
          onDelete={requestDeleteDashboard}
        />
      )}
    </WorkspaceSectionFrame>
  );
}
