"use client";

import { useCallback, useState, type DragEvent as ReactDragEvent } from "react";
import { apiJson } from "@/lib/api-client";
import { useWorkspaceStoreActions, type Holding } from "@/lib/store";
import { useToast } from "@/components/ui/toast";

export type SidebarTreeInteraction = ReturnType<typeof useSidebarTreeInteraction>;

export function useSidebarTreeInteraction({
  activeId,
  searchTerm,
  onSelect,
  onSelectHolding,
  onCloseMobile,
}: {
  activeId: string | null;
  searchTerm: string;
  onSelect: (id: string | null) => void;
  onSelectHolding?: (holding: Holding) => void;
  onCloseMobile: () => void;
}) {
  const { applyOrder } = useWorkspaceStoreActions();
  const { toast } = useToast();
  const [expandedPortfolio, setExpandedPortfolio] = useState<Partial<Record<string, boolean>>>({});
  const [draggingRow, setDraggingRow] = useState<{ group: string; index: number } | null>(null);
  const [dropRow, setDropRow] = useState<{ group: string; index: number } | null>(null);

  const togglePortfolio = useCallback((id: string) => {
    setExpandedPortfolio((expanded) => ({ ...expanded, [id]: !expanded[id] }));
  }, []);

  // A portfolio only looks expanded by default while it is the active one, so
  // switching selection would silently collapse it. Pin the open state before
  // the selection moves on, so expanding several portfolios at once sticks.
  const pinPortfolioOpen = useCallback((id: string | null) => {
    if (!id) return;
    setExpandedPortfolio((expanded) =>
      expanded[id] !== undefined ? expanded : { ...expanded, [id]: true },
    );
  }, []);

  const selectPortfolio = useCallback(
    (id: string) => {
      if (activeId && activeId !== id) pinPortfolioOpen(activeId);
      onSelect(id);
      onCloseMobile();
    },
    [activeId, onCloseMobile, onSelect, pinPortfolioOpen],
  );

  const selectHolding = useCallback(
    (holding: Holding) => {
      if (activeId && activeId !== holding.portfolioId) pinPortfolioOpen(activeId);
      // Pin the portfolio the holding lives in too, so opening its holdings from a
      // different group does not collapse the list the moment the next row is
      // clicked.
      if (holding.portfolioId) pinPortfolioOpen(holding.portfolioId);
      onSelectHolding?.(holding);
      onCloseMobile();
    },
    [activeId, onCloseMobile, onSelectHolding, pinPortfolioOpen],
  );

  // The tree itself is the ordering surface: dragging a row writes the same
  // order the settings screen used to. A row only accepts drops from its own
  // group, so an account drag never mixes with the portfolios inside its card.
  const reorderRows = async (
    table: "accounts" | "portfolios",
    ids: string[],
    previousIds: string[],
  ) => {
    // Paint the accepted order in the shared workspace store, then persist it
    // in the background. A failed save puts the previous order back so every
    // view never disagrees with the server.
    applyOrder(table, ids);
    try {
      await apiJson("/api/reorder", {
        method: "POST",
        body: JSON.stringify({ table, ids }),
      });
    } catch (e: unknown) {
      applyOrder(table, previousIds);
      toast({
        title: "Reorder failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
    }
  };

  const moveRow = (
    table: "accounts" | "portfolios",
    list: Array<{ id: string }>,
    from: number,
    to: number,
  ) => {
    if (from === to || to < 0 || to >= list.length) return;
    const previousIds = list.map((row) => row.id);
    const ids = [...previousIds];
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    void reorderRows(table, ids, previousIds);
  };

  // Search narrows the visible rows without changing their stored order, so
  // reordering is paused while a filter is active.
  const rowDragProps = (
    table: "accounts" | "portfolios",
    group: string,
    list: Array<{ id: string }>,
    index: number,
  ) => ({
    draggable: !searchTerm,
    onDragStart: (event: ReactDragEvent<HTMLDivElement>) => {
      if (searchTerm) return;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", list[index]?.id ?? "");
      setDraggingRow({ group, index });
      setDropRow(null);
    },
    onDragOver: (event: ReactDragEvent<HTMLDivElement>) => {
      if (draggingRow?.group !== group) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      if (dropRow?.group !== group || dropRow.index !== index) setDropRow({ group, index });
    },
    onDrop: (event: ReactDragEvent<HTMLDivElement>) => {
      if (draggingRow?.group !== group) return;
      event.preventDefault();
      moveRow(table, list, draggingRow.index, index);
      setDraggingRow(null);
      setDropRow(null);
    },
    onDragEnd: () => {
      setDraggingRow(null);
      setDropRow(null);
    },
  });

  return {
    expandedPortfolio,
    draggingRow,
    dropRow,
    togglePortfolio,
    pinPortfolioOpen,
    selectPortfolio,
    selectHolding,
    rowDragProps,
  };
}
