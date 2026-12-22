"use client";

import { AssignHoldingDialog, IndividualDashboard } from "@/components/dashboard/lazy";
import { useWorkspaceShell } from "@/components/dashboard/workspace-context";

export function HoldingDrilldown() {
  const {
    viewHolding,
    viewPortfolio,
    holdingScopeValue,
    providers,
    accounts,
    viewColor,
    openTrade,
    openAssign,
    openEdit,
    requestDeleteHolding,
    assignHolding,
    closeAssign,
    portfolios,
    createPortfolio,
    moveHolding,
    refreshPortfolios,
    refreshAllHoldings,
  } = useWorkspaceShell();

  if (!viewHolding) return null;

  return (
    <IndividualDashboard
      holding={viewHolding}
      portfolioId={viewPortfolio?.id ?? null}
      portfolioType={viewPortfolio?.type ?? null}
      portfolioValue={holdingScopeValue}
      portfolioName={
        viewPortfolio?.name ??
        providers.find((provider) => provider.id === viewHolding.providerId)?.name ??
        accounts.find((account) => account.id === viewHolding.accountId)?.name
      }
      color={viewColor}
      onBuy={() => openTrade(viewHolding, "buy")}
      onSell={() => openTrade(viewHolding, "sell")}
      onAddToPortfolio={() => openAssign(viewHolding)}
      onEdit={() => openEdit(viewHolding)}
      onDelete={() => requestDeleteHolding(viewHolding)}
    >
      {assignHolding && (
        <AssignHoldingDialog
          holding={assignHolding}
          portfolios={portfolios}
          accounts={accounts}
          providers={providers}
          onOpenChange={(open) => {
            if (!open) closeAssign();
          }}
          onCreatePortfolio={createPortfolio}
          onMoveHolding={moveHolding}
          onRefreshPortfolios={refreshPortfolios}
          onRefreshHoldings={refreshAllHoldings}
        />
      )}
    </IndividualDashboard>
  );
}
