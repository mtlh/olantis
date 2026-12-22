"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import type { AllocationMode } from "@/components/dashboard/usePortfolioAllocation";
import type { ChartRange } from "@/components/dashboard/shared/ChartRangeSelector";
import { Button } from "@/components/ui/button";
import type { Account, Holding, Portfolio, Provider, SavedDashboard } from "@/lib/store";

type DeleteRequest =
  | { kind: "account"; item: Account }
  | { kind: "provider"; item: Provider }
  | { kind: "portfolio"; item: Portfolio }
  | { kind: "holding"; item: Pick<Holding, "id" | "symbol"> };

// Persist the chart range across Dashboard ↔ Performance navigation so the
// same window stays selected when switching tabs (module-level: no effect and
// SSR always starts from the user's default range).
let stickyRange: ChartRange | null = null;

/**
 * Imperative workspace UI state: dialog targets, delete requests, chart
 * range/benchmark/allocation toggles and the hidden performance series set.
 * Nothing here depends on server collections, so the actions and derived-data
 * hooks can share it without owning the transitions.
 */
export function useWorkspaceUiState(isDemo: boolean, defaultRange: ChartRange) {
  const [tradeRequest, setTradeRequest] = useState<{
    holding: Holding;
    type: "buy" | "sell";
  } | null>(null);
  const [wizardContext, setWizardContext] = useState<{
    accountId: string | null;
    providerId: string | null;
  } | null>(null);
  const [dashboardEditor, setDashboardEditor] = useState<{
    dashboard: SavedDashboard | null;
  } | null>(null);
  const [dashboardToDelete, setDashboardToDelete] = useState<SavedDashboard | null>(null);
  const [holdingDialog, setHoldingDialog] = useState<Holding | "new" | null>(null);
  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest | null>(null);
  const [editPortfolio, setEditPortfolio] = useState<Portfolio | null>(null);
  const [assignHolding, setAssignHolding] = useState<Holding | null>(null);
  const [hiddenPerformanceSeries, setHiddenPerformanceSeries] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // Derived rather than synced: the preference is the fallback and a manual
  // pick is an override tagged with the section it was made in. No effect writes
  // state on a settings change, so there is nothing to loop or race.
  const [rangeOverride, setRangeOverride] = useState<ChartRange | null>(() => stickyRange);
  const range: ChartRange = rangeOverride ?? defaultRange;
  // Held here rather than in PerformanceChart so the pick survives navigating
  // between sections, which unmounts the chart.
  const [benchmark, setBenchmark] = useState(isDemo ? "VWRL.L" : "__none__");
  const [allocMode, setAllocMode] = useState<AllocationMode>("holding");

  const togglePerformanceSeries = useCallback((key: string) => {
    setHiddenPerformanceSeries((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const resetPerformanceSeries = useCallback(() => setHiddenPerformanceSeries(new Set()), []);
  const pickRange = useCallback((value: ChartRange) => {
    stickyRange = value;
    setRangeOverride(value);
  }, []);

  const openTrade = (holding: Holding, type: "buy" | "sell") => setTradeRequest({ holding, type });
  const openAdd = () => {
    setHoldingDialog("new");
  };
  const openEdit = (holding: Holding) => {
    setHoldingDialog(holding);
  };
  const openEditPortfolio = (portfolio: Portfolio) => setEditPortfolio(portfolio);
  const openAssign = (holding: Holding) => setAssignHolding(holding);

  const openCreateDashboard = useCallback(() => setDashboardEditor({ dashboard: null }), []);
  const openEditDashboard = useCallback(
    (dashboard: SavedDashboard) => setDashboardEditor({ dashboard }),
    [],
  );
  const openWizard = useCallback(
    (accountId: string | null = null, providerId: string | null = null) => {
      setWizardContext({ accountId, providerId });
    },
    [],
  );
  // Stable element so the memoised allocation chart does not re-render just
  // because the dashboard re-rendered.
  const emptyAllocationContent = useMemo(
    () => (
      <div>
        <p className="text-sm text-zinc-400">No holdings</p>
        <p className="mt-1 text-xs text-zinc-400">Create a portfolio and add holdings</p>
        <Button size="sm" className="mt-3" onClick={() => openWizard(null)}>
          <Plus className="h-3.5 w-3.5" />
          New portfolio
        </Button>
      </div>
    ),
    [openWizard],
  );

  const requestDeleteAccount = useCallback(
    (account: Account) => setDeleteRequest({ kind: "account", item: account }),
    [],
  );
  const requestDeleteProvider = useCallback(
    (provider: Provider) => setDeleteRequest({ kind: "provider", item: provider }),
    [],
  );
  const requestDeletePortfolio = useCallback(
    (portfolio: Portfolio) => setDeleteRequest({ kind: "portfolio", item: portfolio }),
    [],
  );
  const requestDeleteHolding = useCallback(
    (holding: Holding) =>
      setDeleteRequest({ kind: "holding", item: { id: holding.id, symbol: holding.symbol } }),
    [],
  );

  const closeTradeRequest = useCallback(() => setTradeRequest(null), []);
  const closeHoldingDialog = useCallback(() => setHoldingDialog(null), []);
  const closeEditPortfolio = useCallback(() => setEditPortfolio(null), []);
  const closeDeleteRequest = useCallback(() => setDeleteRequest(null), []);
  const closeDashboardEditor = useCallback(() => setDashboardEditor(null), []);
  const closeDashboardToDelete = useCallback(() => setDashboardToDelete(null), []);
  const closeWizard = useCallback(() => setWizardContext(null), []);
  const closeAssign = useCallback(() => setAssignHolding(null), []);

  return {
    tradeRequest,
    openTrade,
    closeTradeRequest,
    wizardContext,
    openWizard,
    closeWizard,
    dashboardEditor,
    openCreateDashboard,
    openEditDashboard,
    closeDashboardEditor,
    dashboardToDelete,
    requestDeleteDashboard: setDashboardToDelete,
    closeDashboardToDelete,
    holdingDialog,
    openAdd,
    openEdit,
    closeHoldingDialog,
    deleteRequest,
    requestDeleteAccount,
    requestDeleteProvider,
    requestDeletePortfolio,
    requestDeleteHolding,
    closeDeleteRequest,
    editPortfolio,
    openEditPortfolio,
    closeEditPortfolio,
    assignHolding,
    openAssign,
    closeAssign,
    range,
    pickRange,
    benchmark,
    setBenchmark,
    allocMode,
    setAllocMode,
    emptyAllocationContent,
    hiddenPerformanceSeries,
    togglePerformanceSeries,
    resetPerformanceSeries,
  };
}

export type WorkspaceUiState = ReturnType<typeof useWorkspaceUiState>;
