"use client";

import { Activity, Coins, Layers, PanelLeftOpen, Plus, Search, Wallet } from "lucide-react";
import { fmtGBP, holdingValueGBP } from "@/lib/format";
import type { Holding, SavedDashboard } from "@/lib/store";
import { sortedByOrder } from "@/lib/utils";
import { BrandIcon, ProviderIcon } from "@/components/BrandIcon";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { RailButton, RailTip } from "@/components/sidebar/Rail";
import { SidebarRailDashboards } from "@/components/sidebar/SidebarDashboards";
import type { SidebarDialogActions } from "@/components/sidebar/use-sidebar-dialogs";
import type { SidebarTreeInteraction } from "@/components/sidebar/use-sidebar-tree-interaction";
import type { SidebarTreeModel } from "@/components/sidebar/use-sidebar-tree";

function RailTree({
  tree,
  interaction,
  query,
  onQueryChange,
  loading,
  onSelect,
  onSelectAccount,
  onSelectHolding,
  onOpenWizard,
  onCloseMobile,
  dialogActions,
}: {
  tree: SidebarTreeModel;
  interaction: SidebarTreeInteraction;
  query: string;
  onQueryChange: (value: string) => void;
  loading: boolean;
  onSelect: (id: string | null) => void;
  onSelectAccount: (id: string) => void;
  onSelectHolding?: (holding: Holding) => void;
  onOpenWizard: (accountId: string | null, providerId?: string | null) => void;
  onCloseMobile: () => void;
  dialogActions: SidebarDialogActions;
}) {
  if (loading) {
    return (
      <div className="space-y-1 pt-1">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="mx-auto h-9 w-9 rounded-lg bg-white/5" />
        ))}
      </div>
    );
  }

  const railPortfolios = sortedByOrder(tree.filteredPortfolios(tree.portfolios));
  const railDirectHoldings = tree.directHoldings.filter(
    (holding) => !holding.portfolioId && (!tree.searchTerm || tree.matchesHolding(holding)),
  );
  if (railPortfolios.length === 0 && railDirectHoldings.length === 0) {
    if (tree.searchTerm) {
      return (
        <div className="px-2 pt-2 text-center">
          <p className="text-[10px] text-zinc-400">No matches for “{query.trim()}”.</p>
          <Button
            variant="ghost"
            size="xs"
            className="mt-1 h-auto p-0 text-[10px] text-zinc-400 hover:text-white"
            onClick={() => onQueryChange("")}
          >
            Clear search
          </Button>
        </div>
      );
    }
    const hasAccounts = tree.accounts.length > 0;
    return (
      <div className="pt-1">
        <RailButton
          icon={<Plus className="h-4 w-4" />}
          label={hasAccounts ? "New portfolio" : "New account"}
          subtitle={hasAccounts ? "No portfolios yet" : "No accounts yet"}
          rows={[{ label: "Next", value: "Create one", icon: <Plus className="h-3 w-3" /> }]}
          onClick={() =>
            hasAccounts
              ? onOpenWizard(tree.accounts[0]?.id ?? null)
              : dialogActions.openNewAccount()
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-1 pt-1">
      {railPortfolios.map((portfolio) => {
        const valuation = tree.valuationFor(portfolio);
        const provider = portfolio.providerId
          ? tree.providerById.get(portfolio.providerId)
          : undefined;
        const accountId = tree.accountIdForPortfolio(portfolio);
        const account = accountId ? tree.accountById.get(accountId) : undefined;
        return (
          <RailButton
            key={portfolio.id}
            icon={
              provider ? (
                <ProviderIcon provider={provider} size={22} />
              ) : (
                <Layers className="h-[17px] w-[17px]" />
              )
            }
            label={portfolio.name}
            subtitle={tree.portfolioContext(portfolio)}
            rows={[
              {
                label: "Value",
                value: fmtGBP(valuation.total),
                icon: <Wallet className="h-3 w-3" />,
              },
              {
                label: "Holdings",
                value: String(valuation.holdings.length),
                icon: <Layers className="h-3 w-3" />,
              },
              { label: "Type", value: portfolio.type, icon: <Activity className="h-3 w-3" /> },
            ]}
            holdings={valuation.holdings.map((holding) => ({
              id: holding.id,
              label: holding.symbol,
              value: fmtGBP(valuation.values.get(holding.id) ?? 0),
              meta: holding.name,
              icon: (
                <BrandIcon
                  symbol={holding.symbol}
                  name={holding.name}
                  exchange={holding.exchange}
                  currency={holding.currency}
                  size={18}
                />
              ),
              onSelect: () => interaction.selectHolding(holding),
            }))}
            account={
              account
                ? {
                    name: account.name,
                    color: tree.accountColor(account),
                    icon: account.icon,
                    onSelect: () => onSelectAccount(account.id),
                  }
                : undefined
            }
            active={tree.selectedPath.portfolioId === portfolio.id}
            color={tree.portfolioColor(portfolio)}
            onClick={() => {
              onSelect(portfolio.id);
              onCloseMobile();
            }}
          />
        );
      })}
      {railDirectHoldings.map((holding) => {
        const accountId = tree.accountIdForHolding(holding);
        const account = accountId ? tree.accountById.get(accountId) : undefined;
        return (
          <RailButton
            key={holding.id}
            icon={
              <BrandIcon
                symbol={holding.symbol}
                name={holding.name}
                exchange={holding.exchange}
                currency={holding.currency}
                size={22}
              />
            }
            label={holding.name}
            subtitle={holding.symbol}
            rows={[
              {
                label: "Shares",
                value: holding.shares.toLocaleString("en-GB", { maximumFractionDigits: 4 }),
                icon: <Coins className="h-3 w-3" />,
              },
              {
                label: "Value",
                value: fmtGBP(holdingValueGBP(holding, tree.fxRates)),
                icon: <Wallet className="h-3 w-3" />,
              },
            ]}
            account={
              account
                ? {
                    name: account.name,
                    color: tree.accountColor(account),
                    icon: account.icon,
                    onSelect: () => onSelectAccount(account.id),
                  }
                : undefined
            }
            active={tree.activeHoldingId === holding.id}
            onClick={() => {
              onSelectHolding?.(holding);
              onCloseMobile();
            }}
          />
        );
      })}
    </div>
  );
}

export function RailDashboardNav({
  tree,
  interaction,
  query,
  onQueryChange,
  loading,
  dashboards,
  activeDashboardId,
  showCustomDashboards,
  onExpand,
  onExpandSearch,
  onSelect,
  onSelectAccount,
  onSelectHolding,
  onOpenWizard,
  onCloseMobile,
  onCreateDashboard,
  dialogActions,
}: {
  tree: SidebarTreeModel;
  interaction: SidebarTreeInteraction;
  query: string;
  onQueryChange: (value: string) => void;
  loading: boolean;
  dashboards: SavedDashboard[];
  activeDashboardId: string | null;
  showCustomDashboards: boolean;
  onExpand: () => void;
  onExpandSearch: () => void;
  onSelect: (id: string | null) => void;
  onSelectAccount: (id: string) => void;
  onSelectHolding?: (holding: Holding) => void;
  onOpenWizard: (accountId: string | null, providerId?: string | null) => void;
  onCloseMobile: () => void;
  onCreateDashboard?: () => void;
  dialogActions: SidebarDialogActions;
}) {
  return (
    <>
      <div className="flex flex-col items-center gap-1.5">
        <RailTip title="Search" subtitle="Portfolios & holdings">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onExpandSearch}
            aria-label="Search portfolios and holdings"
            className="text-zinc-400 hover:text-white"
          >
            <Search className="h-4 w-4" />
          </Button>
        </RailTip>
        <RailTip title="Expand sidebar" subtitle="Show account tree">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onExpand}
            aria-label="Expand sidebar"
            aria-expanded={false}
            className="text-zinc-400 hover:text-white"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </Button>
        </RailTip>
      </div>

      <div className="mt-3">
        <RailTree
          tree={tree}
          interaction={interaction}
          query={query}
          onQueryChange={onQueryChange}
          loading={loading}
          onSelect={onSelect}
          onSelectAccount={onSelectAccount}
          onSelectHolding={onSelectHolding}
          onOpenWizard={onOpenWizard}
          onCloseMobile={onCloseMobile}
          dialogActions={dialogActions}
        />
      </div>
      {showCustomDashboards && (
        <SidebarRailDashboards
          dashboards={dashboards}
          activeDashboardId={activeDashboardId}
          onCreateDashboard={onCreateDashboard}
          onCloseMobile={onCloseMobile}
        />
      )}
    </>
  );
}
