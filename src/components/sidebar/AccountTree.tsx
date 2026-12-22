"use client";

import { Building2, Layers, Pencil, Plus, TrendingUp } from "lucide-react";
import { fmtRelative } from "@/lib/format";
import type { Account, Holding, Portfolio } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/EmptyState";
import { AccountCard } from "@/components/sidebar/AccountCard";
import { PortfolioItem } from "@/components/sidebar/PortfolioItem";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/sidebar/dynamic-ui";
import type { SidebarDialogActions } from "@/components/sidebar/use-sidebar-dialogs";
import type { SidebarTreeInteraction } from "@/components/sidebar/use-sidebar-tree-interaction";
import type { SidebarTreeModel } from "@/components/sidebar/use-sidebar-tree";

export function AccountTree({
  tree,
  interaction,
  query,
  onQueryChange,
  loading,
  editMode,
  onToggleEditMode,
  lastRefresh,
  dateFormat,
  activeAccountId,
  activeProviderId,
  onSelectAccount,
  onSelectProvider,
  onSelectHolding,
  onOpenWizard,
  onDeleteAccount,
  onDeletePortfolio,
  dialogActions,
}: {
  tree: SidebarTreeModel;
  interaction: SidebarTreeInteraction;
  query: string;
  onQueryChange: (value: string) => void;
  loading: boolean;
  editMode: boolean;
  onToggleEditMode: () => void;
  lastRefresh: number | null;
  dateFormat: string;
  activeAccountId?: string | null;
  activeProviderId?: string | null;
  onSelectAccount: (id: string) => void;
  onSelectProvider: (id: string) => void;
  onSelectHolding?: (holding: Holding) => void;
  onOpenWizard: (accountId: string | null, providerId?: string | null) => void;
  onDeleteAccount?: (account: Account) => void;
  onDeletePortfolio?: (portfolio: Portfolio) => void;
  dialogActions: SidebarDialogActions;
}) {
  const lastRefreshLabel = lastRefresh
    ? `Updated ${fmtRelative(lastRefresh, dateFormat)}`
    : "Not updated yet";

  return (
    <div>
      <div className="flex items-center gap-2 px-1 mb-2">
        <span className="shrink-0 text-[10px] font-semibold tracking-[0.14em] uppercase text-zinc-400">
          Portfolios
        </span>
        {/* The relative label is computed from the server's clock and again from
        the browser's, so a minute boundary between the two renders must not
        abort hydration of this tree (which also mounts the edit controls). */}
        <span
          className="min-w-0 flex-1 truncate text-[10px] tabular-nums text-zinc-500"
          title={
            lastRefresh
              ? `Tickers updated ${fmtRelative(lastRefresh, dateFormat)}`
              : "Tickers not updated yet"
          }
          suppressHydrationWarning
        >
          {lastRefreshLabel}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onToggleEditMode}
            aria-pressed={editMode}
            aria-label="Toggle edit mode"
            title={editMode ? "Hide edit controls" : "Show edit controls"}
            className={
              editMode
                ? "bg-white/10 text-white hover:bg-white/15"
                : "text-zinc-400 hover:text-zinc-200"
            }
          >
            <Pencil className="w-3.5 h-3.5" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Create new"
                  title="Create new"
                  className="text-zinc-400 hover:text-zinc-200"
                >
                  <Plus className="w-4 h-4" />
                </Button>
              }
            />
            <DropdownMenuContent
              align="end"
              className="min-w-56 bg-zinc-900 border-white/10 text-white"
            >
              <DropdownMenuItem onClick={dialogActions.openNewAccount}>
                <Building2 className="w-3.5 h-3.5" /> Account
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => onOpenWizard(activeAccountId ?? null, activeProviderId ?? null)}
              >
                <Layers className="w-3.5 h-3.5" /> Portfolio
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  dialogActions.openAddDirectHolding({
                    accountId: activeAccountId ?? null,
                    providerId: activeProviderId ?? null,
                  });
                }}
              >
                <TrendingUp className="w-3.5 h-3.5" /> Stock
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[92px] rounded-2xl bg-white/5" />
          ))}
        </div>
      ) : tree.accounts.length === 0 && tree.unassigned.length === 0 ? (
        <Card className="p-6 text-center border-dashed bg-white/[0.02]">
          <p className="text-sm text-zinc-400">No portfolios yet</p>
          <p className="text-xs text-zinc-400 mt-1">
            Create an account to start tracking portfolios
          </p>
          <Button size="sm" className="mt-3" onClick={dialogActions.openNewAccount}>
            <Plus className="w-3.5 h-3.5" />
            New account
          </Button>
        </Card>
      ) : tree.noSearchMatches ? (
        <EmptyState
          size="sm"
          className="rounded-xl border border-dashed border-white/10 bg-white/[0.02]"
          title={`No matches for “${query.trim()}”`}
          description="Search accounts, providers, portfolios, symbols or names."
          action={
            <Button
              variant="ghost"
              size="sm"
              className="text-zinc-400 hover:text-white"
              onClick={() => onQueryChange("")}
            >
              Clear search
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          {tree.filteredAccounts.map((account, accountRowIndex) => (
            <AccountCard
              key={account.id}
              account={account}
              index={accountRowIndex}
              tree={tree}
              interaction={interaction}
              editMode={editMode}
              onSelectAccount={onSelectAccount}
              onSelectProvider={onSelectProvider}
              onSelectHolding={onSelectHolding}
              onOpenWizard={onOpenWizard}
              onDeleteAccount={onDeleteAccount}
              onDeletePortfolio={onDeletePortfolio}
              dialogActions={dialogActions}
            />
          ))}

          {tree.visibleUnassigned.length > 0 && (
            <div>
              <div className="px-1.5 py-1.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-widest uppercase text-zinc-500">
                  Unassigned
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => onOpenWizard(null)}
                  aria-label="New portfolio"
                >
                  <Plus className="w-3.5 h-3.5" />
                </Button>
              </div>
              <div className="px-1 pb-1.5 space-y-1">
                {tree.visibleUnassigned.map((portfolio, portfolioIndex, portfolioList) => (
                  <PortfolioItem
                    key={portfolio.id}
                    portfolio={portfolio}
                    tree={tree}
                    interaction={interaction}
                    editMode={editMode}
                    drag={{
                      group: "portfolios:unassigned",
                      list: portfolioList,
                      index: portfolioIndex,
                    }}
                    onSelectProvider={onSelectProvider}
                    onDeletePortfolio={onDeletePortfolio}
                    dialogActions={dialogActions}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
