"use client";

import { Layers, MoreVertical, Pencil, Trash2 } from "lucide-react";
import { fmtGBP, pctOf } from "@/lib/format";
import type { Portfolio } from "@/lib/store";
import { BrandIcon, ProviderIcon } from "@/components/BrandIcon";
import { Button } from "@/components/ui/button";
import { RowAccent, TreeToggle, providerLabelClass } from "@/components/sidebar/tree-primitives";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/sidebar/dynamic-ui";
import { ROW_HOVER_CLASS, SELECTED_ROW_CLASS } from "@/components/sidebar/sidebar-styles";
import type { SidebarDialogActions } from "@/components/sidebar/use-sidebar-dialogs";
import type { SidebarTreeInteraction } from "@/components/sidebar/use-sidebar-tree-interaction";
import type { SidebarTreeModel } from "@/components/sidebar/use-sidebar-tree";

export function PortfolioItem({
  portfolio,
  tree,
  interaction,
  editMode,
  drag,
  onSelectProvider,
  onDeletePortfolio,
  dialogActions,
}: {
  portfolio: Portfolio;
  tree: SidebarTreeModel;
  interaction: SidebarTreeInteraction;
  editMode: boolean;
  drag?: { group: string; list: Portfolio[]; index: number };
  onSelectProvider: (id: string) => void;
  onDeletePortfolio?: (p: Portfolio) => void;
  dialogActions: SidebarDialogActions;
}) {
  const { total, holdings: holdingsInValueOrder, values } = tree.valuationFor(portfolio);
  const portfolioColor = tree.portfolioColor(portfolio);
  const provider = portfolio.providerId ? tree.providerById.get(portfolio.providerId) : undefined;
  const providerName = provider?.name ?? null;
  const isActive = tree.activeId === portfolio.id;
  const selectedHolding = holdingsInValueOrder.some(
    (holding) => holding.id === tree.activeHoldingId,
  );
  // A portfolio that matched by name/provider/account keeps its full list;
  // one that only matched through a holding shows just the matching ones.
  const contextMatch = tree.matchesPortfolioContext(portfolio);
  const visibleHoldings = contextMatch
    ? holdingsInValueOrder
    : holdingsInValueOrder.filter(tree.matchesHolding);
  // The row a child holding was opened from keeps only the accent tick and
  // brighter text, so the sidebar shows the path without competing fills.
  const isAncestorActive = !isActive && tree.selectedPath.portfolioId === portfolio.id;
  // The provider pill fill is reserved for the provider page itself; a
  // portfolio or holding inside that provider does not mark its label.
  const isProviderSelected =
    tree.activeProviderId != null && provider?.id === tree.activeProviderId;
  // While a provider page is showing, rows outside it are not in its total —
  // dimming them keeps the Household total from reading as the scope.
  const excludedFromProviderView = tree.activeProviderId != null && !isProviderSelected;
  const searchMatchesHolding =
    Boolean(tree.searchTerm) && holdingsInValueOrder.some(tree.matchesHolding);
  // A holding match must be visible, even if this portfolio was collapsed
  // before the search started.
  const isOpen =
    searchMatchesHolding ||
    (interaction.expandedPortfolio[portfolio.id] ?? (isActive || selectedHolding));
  const isDragging =
    drag != null &&
    interaction.draggingRow?.group === drag.group &&
    interaction.draggingRow.index === drag.index;
  const isDropTarget =
    drag != null &&
    interaction.draggingRow?.group === drag.group &&
    interaction.dropRow?.group === drag.group &&
    interaction.dropRow.index === drag.index &&
    interaction.dropRow.index !== interaction.draggingRow.index;
  return (
    <div
      className={
        excludedFromProviderView ? "opacity-45 transition-opacity hover:opacity-100" : undefined
      }
    >
      <div
        {...(drag ? interaction.rowDragProps("portfolios", drag.group, drag.list, drag.index) : {})}
        className={`group/portfolio relative flex items-center gap-1.5 rounded-lg py-1.5 pl-1 pr-2 transition-colors ${isActive ? SELECTED_ROW_CLASS : ROW_HOVER_CLASS} ${isDragging ? "opacity-40" : ""} ${isDropTarget ? "ring-1 ring-inset ring-white/25" : ""}`}
      >
        <RowAccent
          color={portfolioColor}
          state={isActive ? "selected" : isAncestorActive ? "ancestor" : undefined}
        />
        {/* The card itself opens the portfolio. The chevron, provider link and
            edit menu are lifted above it so they keep their own actions. */}
        <button
          type="button"
          aria-label={`Open ${portfolio.name}`}
          aria-current={isActive ? "page" : undefined}
          onClick={() => interaction.selectPortfolio(portfolio.id)}
          className="absolute inset-0 rounded-lg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
        />
        <TreeToggle
          open={isOpen}
          onToggle={() => interaction.togglePortfolio(portfolio.id)}
          label={`${isOpen ? "Collapse" : "Expand"} ${portfolio.name}`}
          className="relative z-10"
        />
        {providerName ? (
          <ProviderIcon provider={provider ?? { name: providerName }} size={22} />
        ) : (
          <Layers
            className="h-3.5 w-3.5 shrink-0"
            style={{ color: `color-mix(in srgb, ${portfolioColor} 45%, #a1a1aa)` }}
          />
        )}
        <div className="min-w-0 flex-1">
          <span
            aria-hidden
            className={`block truncate text-xs font-medium ${isActive ? "text-white" : isAncestorActive ? "text-zinc-100" : "text-zinc-200"}`}
          >
            {portfolio.name}
          </span>
          {providerName ? (
            <button
              type="button"
              aria-current={isProviderSelected ? "page" : undefined}
              aria-label={
                isProviderSelected
                  ? `${providerName} provider — currently showing`
                  : `Open ${providerName} provider`
              }
              title={
                isProviderSelected
                  ? `${providerName} is showing — its portfolios and direct holdings are included in the total`
                  : `Open ${providerName} provider`
              }
              onClick={() => {
                if (!provider) return;
                onSelectProvider(provider.id);
              }}
              className={`relative z-10 mt-0.5 ${providerLabelClass(isProviderSelected ? "selected" : undefined)}`}
            >
              <span className="truncate">{providerName}</span>
            </button>
          ) : (
            <span className="mt-0.5 block truncate text-[10px] text-zinc-400">
              {portfolio.accountId ? "Direct portfolio" : "Unassigned"}
            </span>
          )}
        </div>
        <span
          className={`shrink-0 pl-1 text-xs tabular-nums ${isActive ? "text-zinc-100" : isAncestorActive ? "text-zinc-300" : "text-zinc-400"}`}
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
                  aria-label={`${portfolio.name} actions`}
                  className="relative z-10 text-zinc-400 hover:text-white"
                >
                  <MoreVertical className="h-3 w-3" />
                </Button>
              }
            />
            <DropdownMenuContent className="border-white/10 bg-zinc-900 text-white">
              <DropdownMenuItem onClick={() => dialogActions.openEditPortfolio(portfolio)}>
                <Pencil className="h-3 w-3" />
                Edit
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onClick={() => onDeletePortfolio?.(portfolio)}
              >
                <Trash2 className="h-3 w-3" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {isOpen && (
        <div className="ml-[1.375rem] pb-1.5 pl-2 pr-1">
          {visibleHoldings.length ? (
            visibleHoldings.map((holding) => {
              const holdingValue = values.get(holding.id) ?? 0;
              const allocation = pctOf(holdingValue, total);
              const isHoldingActive = holding.id === tree.activeHoldingId;
              return (
                <button
                  key={holding.id}
                  type="button"
                  onClick={() => interaction.selectHolding(holding)}
                  aria-current={isHoldingActive ? "page" : undefined}
                  className={`relative flex w-full min-w-0 items-center gap-2 rounded-md py-1.5 pl-2.5 pr-1.5 text-left transition-colors ${isHoldingActive ? SELECTED_ROW_CLASS : ROW_HOVER_CLASS}`}
                >
                  {isHoldingActive && <RowAccent color={portfolioColor} state="selected" />}
                  <BrandIcon
                    symbol={holding.symbol}
                    name={holding.name}
                    exchange={holding.exchange}
                    currency={holding.currency}
                    size={22}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block truncate text-[11px] font-medium ${isHoldingActive ? "text-white" : "text-zinc-200"}`}
                    >
                      {holding.name}
                    </span>
                    <span className="block truncate text-[9px] text-zinc-400">
                      {holding.symbol}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span
                      className={`block text-[10px] font-medium tabular-nums ${isHoldingActive ? "text-zinc-100" : "text-zinc-300"}`}
                    >
                      {allocation.toFixed(1)}%
                    </span>
                    <span
                      className={`block text-[9px] tabular-nums ${isHoldingActive ? "text-zinc-300" : "text-zinc-400"}`}
                    >
                      {fmtGBP(holdingValue)}
                    </span>
                  </span>
                </button>
              );
            })
          ) : (
            <p className="px-1.5 py-1.5 text-[10px] text-zinc-400">No holdings yet.</p>
          )}
        </div>
      )}
    </div>
  );
}
