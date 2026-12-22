"use client";

import { useWorkspaceShell } from "@/components/dashboard/workspace-context";
import {
  HoldingsTable,
  PortfolioAllocationCard,
  PortfolioDashboard,
  PortfolioTradeHistory,
  PortfolioValueTimeChart,
} from "@/components/dashboard/lazy";

export function PortfolioDrilldown() {
  const {
    active,
    accounts,
    providers,
    settings,
    activeValue,
    activeCost,
    activeGain,
    activeGainPct,
    staleCounts,
    openEditPortfolio,
    openAdd,
    requestDeletePortfolio,
    chartData,
    returnData,
    range,
    pickRange,
    portfolioChartColor,
    chartDots,
    chartLoading,
    allocation,
    allocMode,
    setAllocMode,
    staleHoldings,
    selectHolding,
    openTrade,
    openEdit,
    requestDeleteHolding,
    transactions,
    handleDeleteTransaction,
  } = useWorkspaceShell();

  if (!active) return null;

  return (
    <PortfolioDashboard
      portfolio={active}
      accounts={accounts}
      providers={providers}
      dateFormat={settings.dateFormat}
      value={activeValue}
      cost={activeCost}
      gain={activeGain}
      gainPct={activeGainPct}
      staleCount={staleCounts.portfolio}
      onEdit={() => openEditPortfolio(active)}
      onAddHolding={openAdd}
      onDelete={() => requestDeletePortfolio(active)}
    >
      <>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <PortfolioValueTimeChart
            data={chartData}
            returnData={returnData}
            defaultMode="value"
            title="Value over time"
            range={range}
            onRangeChange={pickRange}
            color={portfolioChartColor}
            totalName={active.name}
            dots={chartDots}
            showTradeMarkers={settings.showTradeMarkers}
            surface="panel"
            className="lg:col-span-3"
            loading={chartLoading}
          />
          <div className="min-w-0 lg:col-span-2">
            <PortfolioAllocationCard
              allocation={allocation}
              mode={allocMode}
              onModeChange={setAllocMode}
              surface="panel"
              className="h-full"
            />
          </div>
        </div>

        <HoldingsTable
          portfolio={active}
          fxRates={settings.fxRates}
          dateFormat={settings.dateFormat}
          totalValue={activeValue}
          staleHoldings={staleHoldings}
          onAdd={openAdd}
          onSelect={selectHolding}
          onTrade={openTrade}
          onEdit={openEdit}
          onDelete={requestDeleteHolding}
        />

        <PortfolioTradeHistory
          holdings={active.holdings}
          transactions={transactions}
          dateFormat={settings.dateFormat}
          onTrade={openTrade}
          onDelete={(transactionId) => {
            void handleDeleteTransaction(transactionId);
          }}
        />
      </>
    </PortfolioDashboard>
  );
}
