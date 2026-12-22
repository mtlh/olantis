"use client";
import {
  usePortfolios,
  useSnapshots,
  useAccounts,
  useTransactions,
  useProviders,
  useHoldings,
  useSettings,
  useDashboards,
  useWorkspaceBootstrap,
  type Account,
  type Holding,
  type Portfolio,
  type Provider,
  type SavedDashboard,
  type Snapshot,
} from "@/lib/store";
import { workspaceDataNeeds } from "@/lib/workspace-data";
import { apiFetch, apiJson } from "@/lib/api-client";
import { useMemo, useState, useCallback, useDeferredValue } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { useAccountProviderDashboardData } from "@/components/dashboard/useAccountProviderDashboardData";
import { useBrandIconWarmup } from "@/components/useBrandIconWarmup";
import { usePortfolioOverviewInsights } from "@/components/dashboard/usePortfolioOverviewInsights";
import { useStaleHoldings } from "@/components/dashboard/useStaleHoldings";
import { useDashboardChartData } from "@/components/dashboard/useDashboardChartData";
import { useAfterFirstPaint } from "@/components/dashboard/useAfterFirstPaint";
import { useIdleReady } from "@/components/useIdleReady";
import {
  usePortfolioAllocation,
  type AllocationMode,
} from "@/components/dashboard/usePortfolioAllocation";
import { useHoldingViewData } from "@/components/dashboard/useHoldingViewData";
import {
  EMPTY_SELECTION,
  useDashboardSelection,
} from "@/components/dashboard/useDashboardSelection";
import { useWorkspaceRoute } from "@/components/dashboard/useWorkspaceRoute";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { resolvePortfolioColor } from "@/lib/colors";
import {
  filterByRange,
  fmtPrice,
  holdingValueGBP,
  holdingCostGBP,
  holdingsCostGBP,
  holdingsValueGBP,
  lookupQuote,
  pctChange,
  todayISODate,
  valueChangeOverRange,
} from "@/lib/format";
import { useRetirementPlan } from "@/lib/use-retirement-plan";
import { returnChangeOverRange, type ReturnPoint } from "@/lib/returns";
import {
  parseSymbolSearchResults,
  resolveNewHoldingSymbol,
  type ResolvedNewHolding,
} from "@/lib/holding-symbol";
import type { ChartRange } from "@/components/dashboard/shared/ChartRangeSelector";
import type { DashboardDraft } from "@/components/dashboard/DashboardCreatorDialog";
import type { HoldingFormData } from "@/components/dashboard/HoldingDialog";
import { buildBreakdownSkeletonRows } from "@/components/dashboard/fallbacks";
import { usePalette } from "@/lib/palette";

type PortfolioUpdateBody = {
  id: string;
  name?: string;
  type?: string;
  accountId?: string | null;
  providerId?: string | null;
};
type DeleteRequest =
  | { kind: "account"; item: Account }
  | { kind: "provider"; item: Provider }
  | { kind: "portfolio"; item: Portfolio }
  | { kind: "holding"; item: Pick<Holding, "id" | "symbol"> };

// Persist the chart range across Dashboard ↔ Performance navigation so the
// same window stays selected when switching tabs (module-level: no effect and
// SSR always starts from the user's default range).
let stickyRange: ChartRange | null = null;

export function useWorkspaceState(isDemo: boolean) {
  const { section, activeDashboardId } = useWorkspaceRoute();
  const boot = useWorkspaceBootstrap();
  const router = useRouter();
  // Seeded once from the URL so deep links open the right view, then owned by
  // React state: selecting mirrors the URL with a history entry instead of
  // waiting on an RSC round trip.
  const { selection, select, reset: resetSelection } = useDashboardSelection();
  const {
    portfolioId: activeId,
    providerId: providerFromUrl,
    accountId: accountFromUrl,
    holdingId: holdingFromUrl,
  } = selection;
  const {
    accounts,
    create: createAccount,
    remove: removeAccount,
    rename: renameAccount,
    ready: accountsReady,
    error: accountsError,
    refresh: refreshAccounts,
  } = useAccounts();

  const {
    providers,
    remove: removeProvider,
    rename: renameProvider,
    refresh: refreshProviders,
  } = useProviders();
  const {
    portfolios,
    create,
    remove,
    upsertHolding,
    deleteHolding,
    moveHolding,
    refresh: refreshPortfolios,
    setPortfolios,
    ready: portfoliosReady,
    error: portfoliosError,
  } = usePortfolios();
  const {
    holdings: allHoldingsList,
    refresh: refreshAllHoldings,
    setHoldings: setAllHoldings,
    error: holdingsError,
  } = useHoldings();
  const directHoldings = useMemo(
    () => allHoldingsList.filter((h: Holding) => !h.portfolioId),
    [allHoldingsList],
  );
  // Marks for collapsed sidebar portfolios and views the user has not opened
  // yet are fetched in the background, so expanding a portfolio does not kick
  // off a cold remote lookup at that moment.
  useBrandIconWarmup({ providers, portfolios, holdings: allHoldingsList });
  const { settings } = useSettings();
  const dataNeeds = workspaceDataNeeds(section, {
    activeDashboardId,
    showCustomDashboards: settings.showCustomDashboards,
    hasBootstrap: boot !== null,
    snapshotsOmitted: boot?.snapshotsOmitted === true,
  });
  const palette = usePalette();
  const [hiddenPerformanceSeries, setHiddenPerformanceSeries] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const togglePerformanceSeries = useCallback((key: string) => {
    setHiddenPerformanceSeries((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const resetPerformanceSeries = useCallback(() => setHiddenPerformanceSeries(new Set()), []);
  // The sidebar panel and the Retirement page share one controlled plan, with
  // autosave handled here so edits work from either surface.
  const {
    plans: retirementPlans,
    activePlan: retirementPlan,
    updatePlan: changeRetirementPlan,
    selectPlan: selectRetirementPlan,
    createPlan: createRetirementPlan,
    duplicatePlan: duplicateRetirementPlan,
    renamePlan: renameRetirementPlan,
    deletePlan: deleteRetirementPlan,
    saveHint: retirementSaveHint,
    saveError: retirementSaveError,
  } = useRetirementPlan();
  const {
    dashboards,
    ready: dashboardsReady,
    error: dashboardsError,
    create: createDashboard,
    update: updateDashboard,
    remove: removeDashboard,
  } = useDashboards({ enabled: dataNeeds.dashboards });
  const { snapshots, byPortfolio, byHolding, moverChanges, returns, historyLoading } = useSnapshots(
    portfolios,
    directHoldings,
    settings.fxRates,
    {
      enabled: dataNeeds.snapshots,
    },
  );
  const { toast } = useToast();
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
  // Derived rather than synced: the preference is the fallback and a manual
  // pick is an override tagged with the section it was made in. No effect writes
  // state on a settings change, so there is nothing to loop or race.
  const [rangeOverride, setRangeOverride] = useState<ChartRange | null>(() => stickyRange);
  const range: ChartRange = rangeOverride ?? settings.defaultRange;
  const pickRange = useCallback((value: ChartRange) => {
    stickyRange = value;
    setRangeOverride(value);
  }, []);
  // Held here rather than in PerformanceChart so the pick survives navigating
  // between sections, which unmounts the chart.
  const [benchmark, setBenchmark] = useState(isDemo ? "VWRL.L" : "__none__");
  const [allocMode, setAllocMode] = useState<AllocationMode>("holding");
  const active = useMemo(
    () => portfolios.find((p) => p.id === activeId) ?? null,
    [portfolios, activeId],
  );
  const activeProvider = useMemo(
    () => providers.find((provider) => provider.id === providerFromUrl) ?? null,
    [providers, providerFromUrl],
  );
  const activeAccount = useMemo(
    () => accounts.find((account) => account.id === accountFromUrl) ?? null,
    [accounts, accountFromUrl],
  );
  const { account: accountData, provider: providerData } = useAccountProviderDashboardData({
    activeAccount,
    activeProvider,
    accounts,
    providers,
    portfolios,
    directHoldings,
    byPortfolio,
    byHolding,
    returns,
    fxRates: settings.fxRates,
    palette,
  });
  const holdingViewId = holdingFromUrl;
  const {
    holding: viewHolding,
    portfolio: viewPortfolio,
    color: viewColor,
    scopeValue: holdingScopeValue,
  } = useHoldingViewData({
    holdingId: holdingViewId,
    activePortfolioId: activeId,
    holdings: allHoldingsList,
    portfolios,
    providers,
    accounts,
    fxRates: settings.fxRates,
    palette,
  });
  const activeBaseColor = useMemo(() => {
    if (!active) return null;
    return resolvePortfolioColor(active, portfolios, providers, accounts, palette);
  }, [active, accounts, palette, portfolios, providers]);
  const overviewTx = useTransactions(null, null, null, { enabled: dataNeeds.transactions });
  const { create: createTx, refresh: refreshTx, remove: removeTx } = overviewTx;
  const displayTx = useMemo(() => {
    if (activeId)
      return overviewTx.transactions.filter((transaction) => transaction.portfolioId === activeId);
    if (activeProvider) {
      const portfolioIds = new Set(providerData.portfolios.map((portfolio) => portfolio.id));
      const holdingIds = new Set(providerData.holdings.map((holding) => holding.id));
      return overviewTx.transactions.filter((transaction) =>
        transaction.portfolioId
          ? portfolioIds.has(transaction.portfolioId)
          : transaction.holdingId
            ? holdingIds.has(transaction.holdingId)
            : false,
      );
    }
    return overviewTx.transactions;
  }, [
    activeId,
    activeProvider,
    overviewTx.transactions,
    providerData.holdings,
    providerData.portfolios,
  ]);

  const openTrade = (holding: Holding, type: "buy" | "sell") => setTradeRequest({ holding, type });
  // Merge rows returned by a mutation into both holdings views so the table,
  // portfolio totals and trade list update before the reconciliation reads land.
  const applyHoldings = useCallback(
    (rows: Holding[]) => {
      if (!rows.length) return;
      const byId = new Map(rows.map((h) => [h.id, h]));
      const removed = new Set(rows.filter((h) => h.shares <= 0).map((h) => h.id));
      setAllHoldings((prev) => {
        const next = prev.filter((h) => !removed.has(h.id)).map((h) => byId.get(h.id) ?? h);
        for (const h of rows) if (h.shares > 0 && !prev.some((p) => p.id === h.id)) next.push(h);
        return next;
      });
      setPortfolios((prev) =>
        prev.map((p) => {
          const next = p.holdings.filter((h) => !removed.has(h.id)).map((h) => byId.get(h.id) ?? h);
          for (const h of rows)
            if (h.portfolioId === p.id && h.shares > 0 && !p.holdings.some((x) => x.id === h.id))
              next.push(h);
          return next.length === p.holdings.length && next.every((h, i) => h === p.holdings[i])
            ? p
            : { ...p, holdings: next };
        }),
      );
    },
    [setAllHoldings, setPortfolios],
  );
  const handleTrade = async (data: { shares: number; price: number; date: string }) => {
    if (!tradeRequest) {
      toast({ title: "Cannot trade", description: "No holding selected", variant: "error" });
      return;
    }
    try {
      const result = await createTx({
        portfolioId: tradeRequest.holding.portfolioId ?? null,
        holdingId: tradeRequest.holding.id,
        type: tradeRequest.type,
        shares: data.shares,
        price: data.price,
        date: data.date,
      });
      applyHoldings(result.holding ? [result.holding] : []);
      await Promise.all([refreshPortfolios(), refreshTx()]);
      toast({
        title: tradeRequest.type === "buy" ? "Buy recorded" : "Sell recorded",
        description: `${tradeRequest.type === "buy" ? "+" : "-"}${data.shares} ${tradeRequest.holding.symbol} @ ${fmtPrice(data.price, tradeRequest.holding.currency)}`,
        variant: "success",
      });
    } catch (e: unknown) {
      toast({
        title: "Trade failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
      throw e;
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    if (!window.confirm("Delete this trade and recalculate the position?")) return;
    try {
      const result = await removeTx(id);
      applyHoldings(result.holding ? [result.holding] : []);
      await Promise.all([refreshPortfolios(), refreshAllHoldings(), refreshTx()]);
      toast({
        title: "Trade deleted",
        description: "The affected position was recalculated.",
        variant: "success",
      });
    } catch (error) {
      toast({
        title: "Could not delete trade",
        description: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
    }
  };

  const { totalValue, totalCost, totalGain, totalGainPct } = useMemo(() => {
    const vPort = portfolios.reduce(
      (s, p) => s + holdingsValueGBP(p.holdings, settings.fxRates),
      0,
    );
    const cPort = portfolios.reduce((s, p) => s + holdingsCostGBP(p.holdings, settings.fxRates), 0);
    const vDirect = holdingsValueGBP(directHoldings, settings.fxRates);
    const cDirect = holdingsCostGBP(directHoldings, settings.fxRates);
    const v = vPort + vDirect;
    const c = cPort + cDirect;
    return { totalValue: v, totalCost: c, totalGain: v - c, totalGainPct: pctChange(v - c, c) };
  }, [portfolios, directHoldings, settings.fxRates]);

  const overviewPeriodChange = useMemo(() => {
    const base = valueChangeOverRange(snapshots, range, totalValue);
    if (!base) return null;
    const adjusted = returns ? returnChangeOverRange(returns.total, range) : null;
    return adjusted ? { ...base, percent: adjusted.percent } : base;
  }, [snapshots, range, totalValue, returns]);

  const staleHoldings = useStaleHoldings(allHoldingsList, portfolios);

  // Staleness counts are needed by whichever level is open. Derive them once
  // per render instead of filtering the stale list against each level's
  // holdings (three O(stale × holdings) scans in the JSX).
  const staleCounts = useMemo(() => {
    const accountIds = new Set(accountData.holdings.map((holding) => holding.id));
    const providerIds = new Set(providerData.holdings.map((holding) => holding.id));
    let account = 0;
    let provider = 0;
    let portfolio = 0;
    for (const holding of staleHoldings) {
      if (accountIds.has(holding.id)) account += 1;
      if (providerIds.has(holding.id)) provider += 1;
      if (active && holding.portfolioId === active.id) portfolio += 1;
    }
    return { account, provider, portfolio };
  }, [accountData.holdings, active, providerData.holdings, staleHoldings]);

  const holdingCount = useMemo(
    () =>
      portfolios.reduce((sum, portfolio) => sum + portfolio.holdings.length, 0) +
      directHoldings.length,
    [directHoldings.length, portfolios],
  );

  // Below-fold work stays out of the first paint: the mount flag is false
  // during SSR and hydration, then flips, and the deferred value schedules the
  // breakdown/insights/series-toggle tree in a low-priority render. The metric
  // strip, chart and holdings table never wait on it.
  const mounted = useAfterFirstPaint();
  const showBelowFold = useDeferredValue(mounted);
  // The Recharts chunk (~112KB gz) waits for a genuine idle slot rather than
  // just the post-hydration commit, so hero paint + hydration never compete
  // with its download/parse. The skeleton frames hold the layout meanwhile.
  const idleReady = useIdleReady();

  const {
    breakdown: overviewBreakdown,
    insights: accountInsights,
    periodMovers,
  } = usePortfolioOverviewInsights({
    accounts,
    providers,
    portfolios,
    allHoldings: allHoldingsList,
    directHoldings,
    moverChanges,
    fxRates: settings.fxRates,
    range,
    defer: !showBelowFold,
  });

  const { chartData, returnData, chartDots, overviewSeries, performanceSeries } =
    useDashboardChartData({
      activePortfolio: active,
      activeProvider,
      providerHistory: providerData.history,
      providerValue: providerData.value,
      snapshots,
      byPortfolio,
      returns,
      transactions: displayTx,
      portfolios,
      providers,
      accounts,
      totalValue,
      fxRates: settings.fxRates,
      range,
      historyLoading,
      // The performance page leads with its series toggle. The overview defers
      // that metadata until the chart's own idle slot, so the legend arrives in
      // the chart's first paint instead of wrapping onto extra rows a beat later.
      deferSeries: section === "performance" ? false : !idleReady,
      palette,
    });
  const chartLoading = historyLoading && chartData.length === 0;
  // Period change per chart series lives in the Performance sidebar. Returns
  // are time-weighted (flow-adjusted) when available, falling back to value
  // movement only for history that predates per-holding snapshots.
  const performanceChanges = useMemo<Record<string, number | null>>(() => {
    const changeForValues = (rows: Snapshot[]): number | null => {
      const ordered = [...rows].sort((a, b) => a.date.localeCompare(b.date));
      const inRange = filterByRange(ordered, range);
      const first = inRange.at(0)?.value;
      const last = inRange.at(-1)?.value;
      if (inRange.length < 2 || first == null || last == null || !(first > 0)) return null;
      return (last / first - 1) * 100;
    };
    const changeForReturns = (rows?: ReturnPoint[]): number | null => {
      const adjusted = rows?.length ? returnChangeOverRange(rows, range) : null;
      return adjusted?.percent ?? null;
    };
    const changes: Record<string, number | null> = {
      total: changeForReturns(returns?.total) ?? changeForValues(snapshots),
    };
    for (const [id, info] of Object.entries(byPortfolio)) {
      changes[id] = changeForReturns(returns?.byPortfolio[id]) ?? changeForValues(info.data);
    }
    return changes;
  }, [snapshots, byPortfolio, range, returns]);
  const allocation = usePortfolioAllocation({
    activePortfolio: active,
    portfolios,
    directHoldings,
    accounts,
    providers,
    fxRates: settings.fxRates,
    activeBaseColor,
    mode: allocMode,
    palette,
  });

  const handleCreate = async (
    name: string,
    type: "live" | "manual",
    accountId?: string | null,
    providerId?: string | null,
  ) => {
    try {
      const r = await create(name, type, accountId ?? null, providerId ?? null);
      toast({ title: "Portfolio created", description: name, variant: "success" });
      return r;
    } catch (e: unknown) {
      toast({
        title: "Failed to create portfolio",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
      throw e;
    }
  };
  const handleCreateAccount = useCallback(
    async (name: string) => {
      try {
        return await createAccount(name);
      } catch (e: unknown) {
        toast({
          title: "Failed",
          description: e instanceof Error ? e.message : String(e),
          variant: "error",
        });
        throw e;
      }
    },
    [createAccount, toast],
  );
  const handleRenameAccount = useCallback(
    async (id: string, name: string) => {
      await renameAccount(id, name);
    },
    [renameAccount],
  );
  const handleRenameProvider = useCallback(
    async (id: string, name: string) => {
      await renameProvider(id, name);
    },
    [renameProvider],
  );
  const handleRenamePortfolio = useCallback(
    async (
      id: string,
      patch: {
        name?: string;
        type?: string;
        accountId?: string | null;
        providerId?: string | null;
      },
    ) => {
      if (
        patch.accountId !== undefined ||
        patch.providerId !== undefined ||
        patch.name !== undefined ||
        patch.type !== undefined
      ) {
        const body: PortfolioUpdateBody = { id };
        if (patch.name !== undefined) body.name = patch.name;
        if (patch.type !== undefined) body.type = patch.type;
        if (patch.accountId !== undefined) body.accountId = patch.accountId;
        if (patch.providerId !== undefined) body.providerId = patch.providerId;
        await apiJson("/api/portfolios", {
          method: "POST",
          body: JSON.stringify(body),
        });
        const derivedAccountId = patch.providerId
          ? (providers.find((p) => p.id === patch.providerId)?.accountId ?? patch.accountId ?? null)
          : (patch.accountId ?? null);
        setPortfolios((prev) =>
          prev.map((p) => {
            if (p.id !== id) return p;
            const next = { ...p };
            if (patch.name !== undefined) next.name = patch.name;
            if (patch.type !== undefined) next.type = patch.type as "live" | "manual";
            if (patch.providerId !== undefined) {
              next.providerId = patch.providerId;
              next.accountId = derivedAccountId;
            } else if (patch.accountId !== undefined) {
              next.accountId = patch.accountId;
            }
            return next;
          }),
        );
      }
    },
    [setPortfolios, providers],
  );

  const openCreateDashboard = useCallback(() => setDashboardEditor({ dashboard: null }), []);
  const openEditDashboard = useCallback(
    (dashboard: SavedDashboard) => setDashboardEditor({ dashboard }),
    [],
  );
  const handleSaveDashboard = useCallback(
    async (draft: DashboardDraft) => {
      const editing = dashboardEditor?.dashboard ?? null;
      try {
        if (editing) {
          await updateDashboard(editing.id, draft);
          toast({ title: "Dashboard updated", description: draft.name, variant: "success" });
          return;
        }
        const created = await createDashboard(draft.name, draft.widgets, draft.color);
        toast({ title: "Dashboard created", description: draft.name, variant: "success" });
        router.push(`/dashboards/${created.id}`);
      } catch (error: unknown) {
        toast({
          title: "Could not save dashboard",
          description: error instanceof Error ? error.message : String(error),
          variant: "error",
        });
        throw error;
      }
    },
    [createDashboard, dashboardEditor, router, toast, updateDashboard],
  );
  const confirmDeleteDashboard = useCallback(async () => {
    if (!dashboardToDelete) return;
    try {
      await removeDashboard(dashboardToDelete.id);
      if (activeDashboardId === dashboardToDelete.id) router.push("/dashboards");
      toast({
        title: "Dashboard deleted",
        description: dashboardToDelete.name,
        variant: "success",
      });
    } catch (error: unknown) {
      toast({
        title: "Could not delete dashboard",
        description: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
      throw error;
    }
  }, [activeDashboardId, dashboardToDelete, removeDashboard, router, toast]);
  const goToGoals = useCallback(() => router.push("/goals"), [router]);
  const goToRetirement = useCallback(() => router.push("/retirement"), [router]);

  const openAdd = () => {
    setHoldingDialog("new");
  };

  const openEdit = (holding: Holding) => {
    setHoldingDialog(holding);
  };
  const saveHolding = async (holdingId: string | null, data: HoldingFormData) => {
    // Editing from the holding detail header has no portfolio in the URL, so
    // fall back to the holding's own portfolio; direct holdings keep their
    // (null) portfolio/provider/account linkage instead of being moved.
    const existing = holdingId
      ? (allHoldingsList.find((holding) => holding.id === holdingId) ??
        portfolios
          .flatMap((portfolio) => portfolio.holdings)
          .find((holding) => holding.id === holdingId))
      : undefined;
    const targetId = activeId ?? existing?.portfolioId ?? null;
    if (targetId === null && !existing)
      throw new Error("Select a portfolio before saving a holding");
    await upsertHolding(targetId ?? "", {
      ...data,
      id: holdingId ?? undefined,
      ...(existing
        ? {
            portfolioId: existing.portfolioId ?? null,
            providerId: existing.providerId ?? null,
            accountId: existing.accountId ?? null,
          }
        : {}),
    });
  };

  const {
    value: activeValue,
    cost: activeCost,
    gain: activeGain,
    gainPct: activeGainPct,
  } = useMemo(() => {
    if (!active)
      return { value: totalValue, cost: totalCost, gain: totalGain, gainPct: totalGainPct };
    let value = 0;
    let cost = 0;
    for (const holding of active.holdings) {
      value += holdingValueGBP(holding, settings.fxRates);
      cost += holdingCostGBP(holding, settings.fxRates);
    }
    const gain = value - cost;
    return { value, cost, gain, gainPct: pctChange(gain, cost) };
  }, [active, settings.fxRates, totalCost, totalGain, totalGainPct, totalValue]);
  const portfolioChartColor = activeBaseColor ?? palette.at(0)?.value ?? "#60a5fa";

  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest | null>(null);
  const [editPortfolio, setEditPortfolio] = useState<Portfolio | null>(null);
  const openEditPortfolio = (portfolio: Portfolio) => setEditPortfolio(portfolio);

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

  const [assignHolding, setAssignHolding] = useState<Holding | null>(null);
  const openAssign = (holding: Holding) => setAssignHolding(holding);

  const handleWizardCreate = async (
    name: string,
    type: "live" | "manual",
    accountId: string | null,
    providerId: string | null,
    extra?: { symbol?: string; shares?: string },
  ) => {
    const created = await handleCreate(name, type, accountId, providerId);
    if (extra?.symbol && created.id) {
      try {
        const input = extra.symbol.toUpperCase().trim();
        let resolved: ResolvedNewHolding | null = null;
        try {
          const data = await apiJson(`/api/search?q=${encodeURIComponent(input)}`);
          resolved = resolveNewHoldingSymbol(input, parseSymbolSearchResults(data));
        } catch {}
        let price = resolved?.price ?? null;
        if (price == null) {
          try {
            const params = new URLSearchParams({ symbol: resolved?.symbol ?? input });
            if (resolved?.exchange) params.set("exchange", resolved.exchange);
            const data = await apiJson(`/api/quote?${params.toString()}`);
            const quotes =
              data && typeof data === "object" && !Array.isArray(data)
                ? (data as Record<string, { price?: number } | undefined>)
                : {};
            const hit = lookupQuote(quotes, resolved?.symbol ?? input, resolved?.exchange);
            if (typeof hit?.price === "number" && Number.isFinite(hit.price) && hit.price > 0)
              price = hit.price;
          } catch {}
        }
        const finalPrice = price ?? 100;
        await apiFetch("/api/holdings", {
          method: "POST",
          body: JSON.stringify({
            portfolioId: created.id,
            symbol: resolved?.symbol ?? input,
            name: resolved?.name ?? input,
            shares: Number(extra.shares ?? 1),
            avgPrice: finalPrice,
            currentPrice: finalPrice,
            currency: resolved?.currency ?? (settings.currency || "GBP"),
            exchange: resolved?.exchange ?? undefined,
            purchaseDate: todayISODate(),
          }),
        });
        await refreshPortfolios();
      } catch {}
    }
  };

  const isLoading = !portfoliosReady;
  // Identity of the active main-content view. Changing tabs, custom dashboards
  // or drill-down selections swaps this key so the new view replays its own
  // calmer entrance (a sibling of the contextual sidebar swap).
  const activeViewKey =
    section !== "dashboard"
      ? section === "dashboards"
        ? `dashboards:${activeDashboardId ?? "home"}`
        : section
      : wizardContext
        ? `wizard:${wizardContext.accountId ?? "none"}:${wizardContext.providerId ?? "none"}`
        : viewHolding
          ? `holding:${viewHolding.id}`
          : activeAccount
            ? `account:${activeAccount.id}`
            : activeProvider
              ? `provider:${activeProvider.id}`
              : active
                ? `portfolio:${active.id}`
                : "overview";
  // Only play the entrance after a real view swap: animating opacity from 0
  // on first load keeps the main content out of LCP until the fade finishes.
  // Render-time state adjustment (same pattern as StockDetail) flips this on
  // the first key change without an effect.
  const [previousViewKey, setPreviousViewKey] = useState(activeViewKey);
  const [viewHasSwapped, setViewHasSwapped] = useState(false);
  if (activeViewKey !== previousViewKey) {
    setPreviousViewKey(activeViewKey);
    setViewHasSwapped(true);
  }
  const breakdownSkeletonRows = useMemo(
    () => buildBreakdownSkeletonRows(accounts, providers, portfolios, directHoldings),
    [accounts, providers, portfolios, directHoldings],
  );

  const selectPortfolio = useCallback(
    (id: string | null) => {
      select(id ? { ...EMPTY_SELECTION, portfolioId: id } : EMPTY_SELECTION);
    },
    [select],
  );
  const selectProvider = useCallback(
    (id: string) => {
      select({ ...EMPTY_SELECTION, providerId: id });
    },
    [select],
  );
  const selectAccount = useCallback(
    (id: string) => {
      select({ ...EMPTY_SELECTION, accountId: id });
    },
    [select],
  );
  const selectHolding = useCallback(
    (h: Holding) => {
      select({ ...EMPTY_SELECTION, holdingId: h.id });
    },
    [select],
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
    isDemo,
    accountsReady,
    portfoliosReady,
    accountsError,
    portfoliosError,
    holdingsError,
    palette,
    settings,
    accounts,
    providers,
    portfolios,
    directHoldings,
    allHoldingsList,
    dashboards,
    dashboardsReady,
    dashboardsError,
    activeId,
    active,
    activeProvider,
    activeAccount,
    viewHolding,
    viewPortfolio,
    viewColor,
    holdingScopeValue,
    providerFromUrl,
    accountFromUrl,
    holdingFromUrl,
    snapshots,
    byPortfolio,
    returns,
    historyLoading,
    chartData,
    returnData,
    chartDots,
    overviewSeries,
    performanceSeries,
    chartLoading,
    allocation,
    allocMode,
    setAllocMode,
    emptyAllocationContent,
    overviewBreakdown,
    accountInsights,
    periodMovers,
    overviewTransactions: overviewTx.transactions,
    transactions: displayTx,
    overviewPeriodChange,
    totalValue,
    totalCost,
    totalGain,
    totalGainPct,
    holdingCount,
    isLoading,
    staleHoldings,
    staleCounts,
    breakdownSkeletonRows,
    showBelowFold,
    idleReady,
    activeValue,
    activeCost,
    activeGain,
    activeGainPct,
    portfolioChartColor,
    accountData,
    providerData,
    range,
    pickRange,
    benchmark,
    setBenchmark,
    hiddenPerformanceSeries,
    togglePerformanceSeries,
    resetPerformanceSeries,
    performanceChanges,
    retirementPlan,
    retirementPlans,
    changeRetirementPlan,
    selectRetirementPlan,
    createRetirementPlan,
    duplicateRetirementPlan,
    renameRetirementPlan,
    deleteRetirementPlan,
    retirementSaveHint,
    retirementSaveError,
    activeViewKey,
    viewHasSwapped,
    selectPortfolio,
    selectProvider,
    selectAccount,
    selectHolding,
    resetSelection,
    openAdd,
    openEdit,
    saveHolding,
    holdingDialog,
    closeHoldingDialog,
    editPortfolio,
    openEditPortfolio,
    closeEditPortfolio,
    deleteRequest,
    requestDeleteAccount,
    requestDeleteProvider,
    requestDeletePortfolio,
    requestDeleteHolding,
    closeDeleteRequest,
    dashboardEditor,
    openCreateDashboard,
    openEditDashboard,
    closeDashboardEditor,
    handleSaveDashboard,
    dashboardToDelete,
    requestDeleteDashboard: setDashboardToDelete,
    closeDashboardToDelete,
    confirmDeleteDashboard,
    tradeRequest,
    openTrade,
    closeTradeRequest,
    handleTrade,
    assignHolding,
    openAssign,
    closeAssign,
    wizardContext,
    openWizard,
    closeWizard,
    handleWizardCreate,
    handleCreateAccount,
    handleRenameAccount,
    handleRenameProvider,
    handleRenamePortfolio,
    createPortfolio: create,
    removePortfolio: remove,
    deleteHolding,
    moveHolding,
    refreshPortfolios,
    refreshAllHoldings,
    removeAccount,
    refreshProviders,
    removeProvider,
    refreshAccounts,
    goToGoals,
    goToRetirement,
    handleDeleteTransaction,
  };
}

export type WorkspaceShellValue = ReturnType<typeof useWorkspaceState>;
