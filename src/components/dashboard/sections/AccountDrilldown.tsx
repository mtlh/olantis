"use client";

import { AccountDashboard } from "@/components/dashboard/lazy";
import { useWorkspaceShell } from "@/components/dashboard/workspace-context";

export function AccountDrilldown() {
  const {
    activeAccount,
    accountData,
    palette,
    settings,
    staleCounts,
    historyLoading,
    handleRenameAccount,
    openWizard,
    requestDeleteAccount,
    selectProvider,
    selectPortfolio,
    allHoldingsList,
    selectHolding,
  } = useWorkspaceShell();

  if (!activeAccount) return null;

  return (
    <AccountDashboard
      name={activeAccount.name}
      color={accountData.color ?? palette.at(0)?.value ?? "#60a5fa"}
      dateFormat={settings.dateFormat}
      providers={accountData.providers}
      portfolios={accountData.portfolios}
      directHoldings={accountData.directHoldings}
      history={accountData.history}
      returnHistory={accountData.returnHistory}
      allocation={accountData.allocation}
      portfolioCount={accountData.allPortfolios.length}
      holdingCount={accountData.holdings.length}
      latestRefresh={accountData.latestRefresh}
      staleCount={staleCounts.account}
      historyLoading={historyLoading}
      value={accountData.value}
      cost={accountData.cost}
      gain={accountData.gain}
      gainPct={accountData.gainPct}
      onRename={(name) => handleRenameAccount(activeAccount.id, name)}
      onNewPortfolio={() => openWizard(activeAccount.id, null)}
      onDelete={() => requestDeleteAccount(activeAccount)}
      onOpenProvider={selectProvider}
      onOpenPortfolio={selectPortfolio}
      onOpenHolding={(id) => {
        const holding = allHoldingsList.find((item) => item.id === id);
        if (holding) selectHolding(holding);
      }}
    />
  );
}
