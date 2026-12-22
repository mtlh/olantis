"use client";

import { useRef, useState, type ReactNode } from "react";
import { apiJson } from "@/lib/api-client";
import { holdingCurrency } from "@/lib/format";
import type { Account, Holding, Portfolio, Provider } from "@/lib/store";
import { useToast } from "@/components/ui/toast";
import { EditPortfolioDialog } from "@/components/sidebar/dynamic-ui";
import {
  DirectHoldingDialog,
  NewAccountDialog,
  RenameAccountDialog,
  RenameProviderDialog,
  blankDirectForm,
  type DirectFormState,
  type DirectTarget,
} from "@/components/sidebar/SidebarDialogForms";

type DirectRequest = {
  key: number;
  target: DirectTarget;
  editingId: string | null;
  initialForm: DirectFormState;
};

export type SidebarDialogActions = {
  openNewAccount: () => void;
  openRenameAccount: (account: Account) => void;
  openRenameProvider: (provider: Provider) => void;
  openEditPortfolio: (portfolio: Portfolio) => void;
  openAddDirectHolding: (target: DirectTarget) => void;
  openEditDirectHolding: (holding: Holding) => void;
  removeDirectHolding: (holding: Holding) => void;
};

export function useSidebarDialogs({
  accounts,
  providers,
  currency,
  onCreateAccount,
  onRenameAccount,
  onRenameProvider,
  onRenamePortfolio,
  onRefresh,
}: {
  accounts: Account[];
  providers: Provider[];
  currency: string;
  onCreateAccount: (name: string) => Promise<unknown>;
  onRenameAccount?: (id: string, name: string) => Promise<void>;
  onRenameProvider?: (id: string, name: string) => Promise<void>;
  onRenamePortfolio?: (
    id: string,
    patch: { name?: string; type?: string; accountId?: string | null; providerId?: string | null },
  ) => Promise<void>;
  onRefresh?: () => Promise<void>;
}): { dialogs: ReactNode } & SidebarDialogActions {
  const { toast } = useToast();
  const [showAccountDialog, setShowAccountDialog] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [editingProvider, setEditingProvider] = useState<Provider | null>(null);
  const [editingPortfolio, setEditingPortfolio] = useState<Portfolio | null>(null);
  const [directRequest, setDirectRequest] = useState<DirectRequest | null>(null);
  const directKeyRef = useRef(0);

  const openNewAccount = () => setShowAccountDialog(true);
  const openRenameAccount = (account: Account) => setEditingAccount(account);
  const openRenameProvider = (provider: Provider) => setEditingProvider(provider);
  const openEditPortfolio = (portfolio: Portfolio) => setEditingPortfolio(portfolio);

  const openAddDirectHolding = (target: DirectTarget) => {
    directKeyRef.current += 1;
    setDirectRequest({
      key: directKeyRef.current,
      target,
      editingId: null,
      initialForm: blankDirectForm(currency),
    });
  };

  const openEditDirectHolding = (holding: Holding) => {
    directKeyRef.current += 1;
    setDirectRequest({
      key: directKeyRef.current,
      target: { accountId: holding.accountId ?? null, providerId: holding.providerId ?? null },
      editingId: holding.id,
      initialForm: {
        symbol: holding.symbol,
        name: holding.name,
        shares: String(holding.shares),
        avgPrice: String(holding.avgPrice),
        exchange: holding.exchange ?? "",
        currentPrice: String(holding.currentPrice),
        currency: holdingCurrency(holding),
      },
    });
  };

  const removeDirectHolding = (holding: Holding) => {
    void apiJson(`/api/holdings?id=${encodeURIComponent(holding.id)}`, { method: "DELETE" })
      .then(async () => {
        await onRefresh?.();
        toast({ title: "Stock removed", variant: "success" });
      })
      .catch((err: unknown) => {
        toast({
          title: "Remove failed",
          description: err instanceof Error ? err.message : String(err),
          variant: "error",
        });
      });
  };

  const dialogs = (
    <>
      <NewAccountDialog
        open={showAccountDialog}
        onOpenChange={setShowAccountDialog}
        onCreateAccount={onCreateAccount}
      />
      {editingAccount && (
        <RenameAccountDialog
          key={editingAccount.id}
          account={editingAccount}
          onOpenChange={(open) => {
            if (!open) setEditingAccount(null);
          }}
          onRenameAccount={onRenameAccount}
        />
      )}
      {editingProvider && (
        <RenameProviderDialog
          key={editingProvider.id}
          provider={editingProvider}
          onOpenChange={(open) => {
            if (!open) setEditingProvider(null);
          }}
          onRenameProvider={onRenameProvider}
        />
      )}
      {directRequest && (
        <DirectHoldingDialog
          key={directRequest.key}
          open
          onOpenChange={(open) => {
            if (!open) setDirectRequest(null);
          }}
          target={directRequest.target}
          editingId={directRequest.editingId}
          initialForm={directRequest.initialForm}
          accounts={accounts}
          providers={providers}
          onRefresh={onRefresh}
        />
      )}
      {editingPortfolio && (
        <EditPortfolioDialog
          key={editingPortfolio.id}
          portfolio={editingPortfolio}
          accounts={accounts}
          providers={providers}
          onOpenChange={(open) => {
            if (!open) setEditingPortfolio(null);
          }}
          onSave={async (id, update) => {
            if (!onRenamePortfolio) throw new Error("Portfolio updates are unavailable");
            await onRenamePortfolio(id, update);
          }}
        />
      )}
    </>
  );

  return {
    dialogs,
    openNewAccount,
    openRenameAccount,
    openRenameProvider,
    openEditPortfolio,
    openAddDirectHolding,
    openEditDirectHolding,
    removeDirectHolding,
  };
}
