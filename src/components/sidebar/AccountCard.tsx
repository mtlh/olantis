"use client";

import { FolderOpen, Layers, MoreVertical, Pencil, Trash2, TrendingUp } from "lucide-react";
import { matchesSearch } from "@/lib/search";
import { fmtGBP } from "@/lib/format";
import type { Account, Holding, Portfolio } from "@/lib/store";
import { EntityIcon } from "@/components/EntityIcon";
import { Button } from "@/components/ui/button";
import { DirectHoldingRow } from "@/components/sidebar/DirectHoldingRow";
import { PortfolioItem } from "@/components/sidebar/PortfolioItem";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/sidebar/dynamic-ui";
import type { SidebarDialogActions } from "@/components/sidebar/use-sidebar-dialogs";
import type { SidebarTreeInteraction } from "@/components/sidebar/use-sidebar-tree-interaction";
import type { SidebarTreeModel } from "@/components/sidebar/use-sidebar-tree";

export function AccountCard({
  account,
  index,
  tree,
  interaction,
  editMode,
  onSelectAccount,
  onSelectProvider,
  onSelectHolding,
  onOpenWizard,
  onDeleteAccount,
  onDeletePortfolio,
  dialogActions,
}: {
  account: Account;
  index: number;
  tree: SidebarTreeModel;
  interaction: SidebarTreeInteraction;
  editMode: boolean;
  onSelectAccount: (id: string) => void;
  onSelectProvider: (id: string) => void;
  onSelectHolding?: (holding: Holding) => void;
  onOpenWizard: (accountId: string | null, providerId?: string | null) => void;
  onDeleteAccount?: (account: Account) => void;
  onDeletePortfolio?: (portfolio: Portfolio) => void;
  dialogActions: SidebarDialogActions;
}) {
  const accountNameMatches = matchesSearch(tree.search, account.name);
  const total = tree.accountTotalsById.get(account.id) ?? 0;
  const accountActive = tree.selectedPath.accountId === account.id;
  const accColor = tree.accountColor(account);
  const draggingRow = interaction.draggingRow;
  const dropRow = interaction.dropRow;
  const accountDragging = draggingRow?.group === "accounts" && draggingRow.index === index;
  const accountDropTarget =
    draggingRow?.group === "accounts" &&
    dropRow?.group === "accounts" &&
    dropRow.index === index &&
    dropRow.index !== draggingRow.index;
  const accountPortfolios = tree.filteredPortfolios(
    tree.portfolios.filter((portfolio) => tree.accountIdForPortfolio(portfolio) === account.id),
    accountNameMatches,
  );
  const accountDirectHoldings = tree.directHoldings.filter(
    (holding) =>
      !holding.portfolioId &&
      tree.accountIdForHolding(holding) === account.id &&
      (accountNameMatches || tree.matchesHolding(holding)),
  );
  return (
    <div
      className={`group rounded-l-lg border-l-2 py-1 pl-2 pr-2 transition-colors ${accountDragging ? "opacity-40" : ""} ${accountDropTarget ? "ring-1 ring-white/30" : ""}`}
      style={{
        borderLeftColor: `color-mix(in srgb, ${accColor} ${accountActive ? 45 : 14}%, transparent)`,
      }}
    >
      <div
        className="flex items-center gap-2 px-1.5 py-1.5"
        {...interaction.rowDragProps("accounts", "accounts", tree.filteredAccounts, index)}
      >
        <button
          type="button"
          aria-pressed={accountActive}
          onClick={() => onSelectAccount(account.id)}
          className="flex min-w-0 flex-1 items-center gap-2 rounded text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
        >
          {account.icon ? (
            <EntityIcon
              icon={account.icon}
              size={16}
              color={`color-mix(in srgb, ${accColor} ${accountActive ? 60 : 45}%, #d4d4d8)`}
              className="shrink-0"
            />
          ) : (
            <FolderOpen
              className="h-4 w-4 shrink-0"
              style={{
                color: `color-mix(in srgb, ${accColor} ${accountActive ? 60 : 45}%, #d4d4d8)`,
              }}
            />
          )}
          <span
            className={`truncate text-sm font-semibold ${accountActive ? "text-white" : "text-zinc-200"}`}
          >
            {account.name}
          </span>{" "}
        </button>
        <span
          className={`shrink-0 text-[13px] tabular-nums ${accountActive ? "text-zinc-200" : "text-zinc-400"}`}
        >
          {fmtGBP(total)}
        </span>
        {editMode && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Account actions"
                  className="text-zinc-400 hover:text-white"
                >
                  <MoreVertical className="w-3.5 h-3.5" />
                </Button>
              }
            />
            <DropdownMenuContent className="bg-zinc-900 border-white/10 text-white min-w-40">
              <DropdownMenuItem
                onClick={() => {
                  dialogActions.openRenameAccount(account);
                }}
              >
                <Pencil className="w-3.5 h-3.5" />
                Rename account
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  dialogActions.openAddDirectHolding({ accountId: account.id });
                }}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                Add stock directly
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onOpenWizard(account.id, null)}>
                <Layers className="w-3.5 h-3.5" />
                New portfolio
              </DropdownMenuItem>
              <DropdownMenuSeparator className="bg-white/10" />
              <DropdownMenuItem variant="destructive" onClick={() => onDeleteAccount?.(account)}>
                <Trash2 className="w-3.5 h-3.5" />
                Delete account
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {accountPortfolios.length === 0 && accountDirectHoldings.length === 0 ? (
        <div className="flex items-center justify-between px-1.5 pb-1.5">
          <span className="text-[11px] text-zinc-500">No portfolios</span>
          <Button
            variant="link"
            size="xs"
            className="h-auto p-0 text-[11px] text-zinc-400 hover:text-white"
            onClick={() => onOpenWizard(account.id, null)}
          >
            Add
          </Button>
        </div>
      ) : (
        <div className="ml-1 space-y-0.5 pb-1.5">
          {accountPortfolios.map((portfolio, portfolioIndex) => (
            <PortfolioItem
              key={portfolio.id}
              portfolio={portfolio}
              tree={tree}
              interaction={interaction}
              editMode={editMode}
              drag={{
                group: `portfolios:${account.id}`,
                list: accountPortfolios,
                index: portfolioIndex,
              }}
              onSelectProvider={onSelectProvider}
              onDeletePortfolio={onDeletePortfolio}
              dialogActions={dialogActions}
            />
          ))}

          {accountDirectHoldings.length > 0 && (
            <div className="mt-2 pt-1">
              <div className="px-1.5 pb-0.5 text-[9px] uppercase tracking-[0.12em] text-zinc-400">
                Direct
              </div>
              {accountDirectHoldings.map((holding) => (
                <DirectHoldingRow
                  key={holding.id}
                  holding={holding}
                  tree={tree}
                  editMode={editMode}
                  accountColor={accColor}
                  onSelectHolding={onSelectHolding}
                  dialogActions={dialogActions}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
