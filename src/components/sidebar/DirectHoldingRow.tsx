"use client";

import { Pencil, Trash2 } from "lucide-react";
import { fmtGBP, holdingValueGBP } from "@/lib/format";
import type { Holding } from "@/lib/store";
import { BrandIcon } from "@/components/BrandIcon";
import { Button } from "@/components/ui/button";
import { RowAccent, providerLabelClass } from "@/components/sidebar/tree-primitives";
import { ROW_HOVER_CLASS, SELECTED_ROW_CLASS } from "@/components/sidebar/sidebar-styles";
import type { SidebarDialogActions } from "@/components/sidebar/use-sidebar-dialogs";
import type { SidebarTreeModel } from "@/components/sidebar/use-sidebar-tree";

export function DirectHoldingRow({
  holding,
  tree,
  editMode,
  accountColor,
  onSelectHolding,
  dialogActions,
}: {
  holding: Holding;
  tree: SidebarTreeModel;
  editMode: boolean;
  accountColor: string;
  onSelectHolding?: (holding: Holding) => void;
  dialogActions: SidebarDialogActions;
}) {
  const directValue = holdingValueGBP(holding, tree.fxRates);
  const directActive = holding.id === tree.activeHoldingId;
  const directProviderName = holding.providerId
    ? (tree.providerById.get(holding.providerId)?.name ?? null)
    : null;
  const directProviderSelected =
    tree.activeProviderId != null && holding.providerId === tree.activeProviderId;
  const directExcluded = tree.activeProviderId != null && !directProviderSelected;
  return (
    <div
      className={`relative flex items-center gap-2 rounded-md py-1.5 pl-2.5 pr-1.5 text-xs transition-colors ${directActive ? SELECTED_ROW_CLASS : ROW_HOVER_CLASS} ${directExcluded ? "opacity-45 hover:opacity-100" : ""}`}
    >
      {directActive && <RowAccent color={accountColor} state="selected" />}
      <button
        type="button"
        onClick={() => onSelectHolding?.(holding)}
        aria-current={directActive ? "page" : undefined}
        className="flex min-w-0 flex-1 items-center gap-2 rounded text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
      >
        <BrandIcon
          symbol={holding.symbol}
          name={holding.name}
          exchange={holding.exchange}
          currency={holding.currency}
          size={22}
        />
        <span className="min-w-0 flex-1">
          <span
            className={`block truncate text-[11px] font-medium ${directActive ? "text-white" : "text-zinc-200"}`}
          >
            {holding.symbol}
          </span>
          {directProviderName ? (
            <span
              className={`mt-0.5 ${providerLabelClass(directProviderSelected ? "selected" : undefined, true)}`}
              title={
                directProviderSelected
                  ? `${directProviderName} is showing — this holding is included in its total`
                  : undefined
              }
            >
              <span className="truncate">{directProviderName}</span>
            </span>
          ) : (
            <span className="mt-0.5 block truncate text-[9px] text-zinc-400">Direct holding</span>
          )}
        </span>
        <span className="shrink-0 text-[10px] tabular-nums text-zinc-400">
          {fmtGBP(directValue)}
        </span>
      </button>
      {editMode && (
        <>
          <Button
            variant="ghost"
            size="icon-xs"
            className="relative z-10 h-6 w-6 text-zinc-400 hover:text-white"
            aria-label={`Edit ${holding.symbol}`}
            onClick={(e) => {
              e.stopPropagation();
              dialogActions.openEditDirectHolding(holding);
            }}
          >
            <Pencil className="h-3 w-3" />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            className="relative z-10 h-6 w-6 text-zinc-400 hover:text-red-400"
            aria-label={`Remove ${holding.symbol}`}
            onClick={(e) => {
              e.stopPropagation();
              dialogActions.removeDirectHolding(holding);
            }}
          >
            <Trash2 className="h-3 w-3" />
          </Button>
        </>
      )}
    </div>
  );
}
