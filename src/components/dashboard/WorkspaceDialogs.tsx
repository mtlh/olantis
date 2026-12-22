"use client";

import { useToast } from "@/components/ui/toast";
import { useWorkspaceShell } from "@/components/dashboard/workspace-context";
import {
  DashboardCreatorDialog,
  DeleteConfirmationDialog,
  EditPortfolioDialog,
  HoldingDialog,
  TradeDialog,
} from "@/components/dashboard/lazy";

/**
 * Global workspace dialogs and their delete orchestration. Rendered by the
 * persistent shell after the section content, using the shared state context.
 */
export function WorkspaceDialogs() {
  const {
    holdingDialog,
    closeHoldingDialog,
    portfolios,
    active,
    settings,
    saveHolding,
    editPortfolio,
    closeEditPortfolio,
    accounts,
    providers,
    handleRenamePortfolio,
    deleteRequest,
    closeDeleteRequest,
    removePortfolio,
    refreshAllHoldings,
    activeId,
    resetSelection,
    accountFromUrl,
    providerFromUrl,
    holdingFromUrl,
    removeAccount,
    refreshProviders,
    refreshPortfolios,
    removeProvider,
    deleteHolding,
    dashboardEditor,
    closeDashboardEditor,
    handleSaveDashboard,
    dashboardToDelete,
    closeDashboardToDelete,
    confirmDeleteDashboard,
    tradeRequest,
    closeTradeRequest,
    handleTrade,
  } = useWorkspaceShell();
  const { toast } = useToast();

  const handleRemoveAccount = async (id: string) => {
    try {
      await removeAccount(id);
      await refreshProviders();
      await refreshPortfolios();
      toast({ title: "Account deleted", variant: "success" });
    } catch (e: unknown) {
      toast({
        title: "Delete failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
    }
  };

  const handleRemoveProvider = async (id: string) => {
    try {
      await removeProvider(id);
      await refreshPortfolios();
      toast({ title: "Provider deleted", variant: "success" });
    } catch (e: unknown) {
      toast({
        title: "Delete failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
    }
  };

  const confirmDelete = async () => {
    if (!deleteRequest) return;

    if (deleteRequest.kind === "portfolio") {
      await removePortfolio(deleteRequest.item.id);
      await refreshAllHoldings();
      if (activeId === deleteRequest.item.id) resetSelection();
      toast({ title: "Portfolio deleted", variant: "success" });
    } else if (deleteRequest.kind === "account") {
      await handleRemoveAccount(deleteRequest.item.id);
      if (accountFromUrl === deleteRequest.item.id) resetSelection();
    } else if (deleteRequest.kind === "provider") {
      await handleRemoveProvider(deleteRequest.item.id);
      if (providerFromUrl === deleteRequest.item.id) resetSelection();
    } else {
      const holdingId = deleteRequest.item.id;
      await deleteHolding(holdingId);
      await refreshAllHoldings();
      if (holdingFromUrl === holdingId) resetSelection();
      toast({ title: "Holding deleted", variant: "success" });
    }
  };

  return (
    <>
      {holdingDialog !== null && (
        <HoldingDialog
          open
          onOpenChange={(open) => {
            if (!open) closeHoldingDialog();
          }}
          portfolio={
            holdingDialog === "new"
              ? active
              : (portfolios.find((item) => item.id === holdingDialog.portfolioId) ?? active)
          }
          holding={holdingDialog === "new" ? null : holdingDialog}
          defaultCurrency={settings.currency || "GBP"}
          onSave={saveHolding}
        />
      )}

      {editPortfolio && (
        <EditPortfolioDialog
          key={editPortfolio.id}
          portfolio={editPortfolio}
          accounts={accounts}
          providers={providers}
          onOpenChange={(open) => {
            if (!open) closeEditPortfolio();
          }}
          onSave={handleRenamePortfolio}
        />
      )}

      {deleteRequest && (
        <DeleteConfirmationDialog
          title={
            deleteRequest.kind === "portfolio"
              ? "Delete portfolio"
              : deleteRequest.kind === "account"
                ? "Delete account"
                : deleteRequest.kind === "provider"
                  ? "Delete provider"
                  : "Delete holding"
          }
          description={
            deleteRequest.kind === "portfolio" ? (
              <>
                This will permanently delete{" "}
                <span className="text-white font-medium">{deleteRequest.item.name}</span> and its{" "}
                {deleteRequest.item.holdings.length} holdings. This cannot be undone.
              </>
            ) : deleteRequest.kind === "account" ? (
              <>
                This will permanently delete account{" "}
                <span className="text-white font-medium">{deleteRequest.item.name}</span>, its{" "}
                {
                  providers.filter((provider) => provider.accountId === deleteRequest.item.id)
                    .length
                }{" "}
                providers and{" "}
                {
                  portfolios.filter((portfolio) => portfolio.accountId === deleteRequest.item.id)
                    .length
                }{" "}
                portfolios. This cannot be undone.
              </>
            ) : deleteRequest.kind === "provider" ? (
              <>
                Delete provider{" "}
                <span className="text-white font-medium">{deleteRequest.item.name}</span> and its{" "}
                {
                  portfolios.filter((portfolio) => portfolio.providerId === deleteRequest.item.id)
                    .length
                }{" "}
                portfolios? Portfolios will not be deleted; they will move to &quot;No
                provider&quot;.
              </>
            ) : (
              <>
                Delete <span className="text-white font-medium">{deleteRequest.item.symbol}</span>?
                This cannot be undone.
              </>
            )
          }
          confirmLabel={
            deleteRequest.kind === "account"
              ? "Delete account"
              : deleteRequest.kind === "provider"
                ? "Delete provider"
                : deleteRequest.kind === "portfolio"
                  ? "Delete portfolio"
                  : "Delete"
          }
          confirmationText={deleteRequest.kind === "holding" ? undefined : deleteRequest.item.name}
          onOpenChange={(open) => {
            if (!open) closeDeleteRequest();
          }}
          onConfirm={confirmDelete}
        />
      )}

      {dashboardEditor && (
        <DashboardCreatorDialog
          key={dashboardEditor.dashboard?.id ?? "new-dashboard"}
          dashboard={dashboardEditor.dashboard}
          onOpenChange={(open) => {
            if (!open) closeDashboardEditor();
          }}
          onSubmit={handleSaveDashboard}
        />
      )}

      {dashboardToDelete && (
        <DeleteConfirmationDialog
          title="Delete dashboard"
          description={
            <>
              Delete <span className="text-white font-medium">{dashboardToDelete.name}</span>? Its
              layout is removed. Your accounts, portfolios and holdings are untouched.
            </>
          }
          confirmLabel="Delete dashboard"
          onOpenChange={(open) => {
            if (!open) closeDashboardToDelete();
          }}
          onConfirm={confirmDeleteDashboard}
        />
      )}

      {tradeRequest && (
        <TradeDialog
          key={`trade-${tradeRequest.holding.id}-${tradeRequest.type}`}
          open
          onOpenChange={(open) => {
            if (!open) closeTradeRequest();
          }}
          holding={tradeRequest.holding}
          type={tradeRequest.type}
          onSubmit={handleTrade}
        />
      )}
    </>
  );
}
