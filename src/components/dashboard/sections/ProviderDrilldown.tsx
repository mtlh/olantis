"use client";

import { ProviderDashboard } from "@/components/dashboard/lazy";
import { useWorkspaceShell } from "@/components/dashboard/workspace-context";

export function ProviderDrilldown() {
  const {
    activeProvider,
    accounts,
    providerData,
    palette,
    settings,
    staleCounts,
    historyLoading,
    handleRenameProvider,
    openWizard,
    requestDeleteProvider,
    selectPortfolio,
    allHoldingsList,
    selectHolding,
  } = useWorkspaceShell();

  if (!activeProvider) return null;

  return (
    <ProviderDashboard
      name={activeProvider.name}
      accountName={
        activeProvider.accountId
          ? (accounts.find((account) => account.id === activeProvider.accountId)?.name ?? null)
          : null
      }
      icon={activeProvider.icon}
      color={providerData.color ?? palette.at(0)?.value ?? "#60a5fa"}
      dateFormat={settings.dateFormat}
      portfolios={providerData.portfolioSummaries}
      directHoldings={providerData.directHoldingSummaries}
      history={providerData.history}
      returnHistory={providerData.returnHistory}
      allocation={providerData.allocation}
      holdingCount={providerData.holdings.length}
      latestRefresh={providerData.latestRefresh}
      staleCount={staleCounts.provider}
      historyLoading={historyLoading}
      value={providerData.value}
      cost={providerData.cost}
      gain={providerData.gain}
      gainPct={providerData.gainPct}
      onRename={(name) => handleRenameProvider(activeProvider.id, name)}
      onNewPortfolio={() => openWizard(activeProvider.accountId, activeProvider.id)}
      onDelete={() => requestDeleteProvider(activeProvider)}
      onOpenPortfolio={selectPortfolio}
      onOpenHolding={(id) => {
        const holding = allHoldingsList.find((item) => item.id === id);
        if (holding) selectHolding(holding);
      }}
    />
  );
}
