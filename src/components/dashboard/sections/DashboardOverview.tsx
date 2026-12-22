"use client";

import Link from "next/link";
import { useWorkspaceShell } from "@/components/dashboard/workspace-context";
import {
  AccountBreakdownCard,
  AllocationCard,
  PortfolioInsightsSection,
  ValueTimeChart,
} from "@/components/dashboard/lazy";
import {
  AllocationFallback,
  BelowFoldAccountsFallback,
  BelowFoldInsightsFallback,
  ChartFallback,
} from "@/components/dashboard/fallbacks";
import { DashboardGoalCard } from "@/components/dashboard/DashboardGoalCard";
import { MainDashboard } from "@/components/dashboard/MainDashboard";
import { PriceFreshnessCard } from "@/components/dashboard/PriceFreshnessCard";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { TradeRow } from "@/components/shared/TradeRow";
import { plural } from "@/lib/format";

export function DashboardOverview() {
  const {
    accounts,
    providers,
    portfolios,
    snapshots,
    holdingCount,
    totalValue,
    totalCost,
    totalGain,
    totalGainPct,
    overviewPeriodChange,
    range,
    pickRange,
    isLoading,
    openWizard,
    idleReady,
    historyLoading,
    chartData,
    returnData,
    chartDots,
    overviewSeries,
    chartLoading,
    allocation,
    allocMode,
    setAllocMode,
    emptyAllocationContent,
    showBelowFold,
    overviewBreakdown,
    selectAccount,
    selectProvider,
    selectPortfolio,
    breakdownSkeletonRows,
    staleHoldings,
    selectHolding,
    accountInsights,
    periodMovers,
    overviewTransactions,
    goToGoals,
    settings,
  } = useWorkspaceShell();

  return (
    <MainDashboard
      accountsCount={accounts.length}
      providersCount={providers.length}
      portfoliosCount={portfolios.length}
      latestSnapshot={snapshots.at(-1)?.date ?? "—"}
      holdingCount={holdingCount}
      totalValue={totalValue}
      totalCost={totalCost}
      totalGain={totalGain}
      totalGainPct={totalGainPct}
      periodChange={overviewPeriodChange}
      range={range}
      isLoading={isLoading}
      onNewPortfolio={() => openWizard(null)}
      onCreateFirstPortfolio={() => openWizard(null)}
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {idleReady ? (
          !historyLoading ? (
            <>
              <ValueTimeChart
                data={chartData}
                returnData={returnData}
                defaultMode="percent"
                headerAction={
                  <Link
                    href="/performance"
                    prefetch={false}
                    className="rounded-md px-2 py-1 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
                  >
                    Analyze performance →
                  </Link>
                }
                title="Value over time"
                range={range}
                onRangeChange={pickRange}
                series={overviewSeries}
                dots={chartDots}
                showTradeMarkers={settings.showTradeMarkers}
                showSeriesToggle
                surface="panel"
                className="lg:col-span-2"
                loading={chartLoading}
              />
              <AllocationCard
                allocation={allocation}
                mode={allocMode}
                onModeChange={setAllocMode}
                surface="panel"
                emptyContent={emptyAllocationContent}
              />
            </>
          ) : (
            <>
              <ChartFallback />
              <AllocationFallback rows={allocation.length} />
            </>
          )
        ) : (
          <>
            <ChartFallback />
            <AllocationFallback rows={allocation.length} />
          </>
        )}
      </div>

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-3 xl:gap-0">
        {showBelowFold ? (
          <AccountBreakdownCard
            accounts={overviewBreakdown}
            totalValue={totalValue}
            onOpenAccount={selectAccount}
            onOpenProvider={selectProvider}
            onOpenPortfolio={selectPortfolio}
          />
        ) : (
          <BelowFoldAccountsFallback rows={breakdownSkeletonRows} />
        )}

        <div className="flex flex-col divide-y divide-white/[0.06] xl:col-span-1 xl:border-l xl:border-white/[0.06] xl:pl-8">
          <DashboardGoalCard currentValue={totalValue} onViewGoals={goToGoals} />
          <PriceFreshnessCard
            staleHoldings={staleHoldings}
            dateFormat={settings.dateFormat}
            onSelectHolding={selectHolding}
          />
        </div>
      </div>

      {showBelowFold ? (
        <PortfolioInsightsSection
          insights={accountInsights}
          periodMovers={periodMovers}
          totalValue={totalValue}
          range={range}
        />
      ) : (
        <BelowFoldInsightsFallback />
      )}

      {overviewTransactions.length > 0 && (
        <section>
          <SectionHeading
            title="Recent trades"
            meta={plural(overviewTransactions.length, "trade")}
            divider
            spacing="tight"
          />
          <div className="max-h-[240px] divide-y divide-white/[0.05] overflow-auto">
            {overviewTransactions.slice(0, 20).map((t) => (
              <TradeRow
                key={t.id}
                symbol={t.symbol}
                type={t.type}
                shares={t.shares}
                price={Number(t.price)}
                date={t.date}
                dateFormat={settings.dateFormat}
                showTotal={false}
              />
            ))}
          </div>
        </section>
      )}
    </MainDashboard>
  );
}
