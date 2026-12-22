"use client";

import { useDeferredValue, useMemo } from "react";
import type { WorkspaceData } from "@/components/dashboard/workspace/useWorkspaceData";
import type { WorkspaceUiState } from "@/components/dashboard/workspace/useWorkspaceUiState";
import { useAfterFirstPaint } from "@/components/dashboard/useAfterFirstPaint";
import { useIdleReady } from "@/components/useIdleReady";
import { useDashboardChartData } from "@/components/dashboard/useDashboardChartData";
import { usePortfolioOverviewInsights } from "@/components/dashboard/usePortfolioOverviewInsights";
import { usePortfolioAllocation } from "@/components/dashboard/usePortfolioAllocation";
import { useStaleHoldings } from "@/components/dashboard/useStaleHoldings";
import { buildBreakdownSkeletonRows } from "@/components/dashboard/fallbacks";
import {
  filterByRange,
  holdingCostGBP,
  holdingValueGBP,
  holdingsCostGBP,
  holdingsValueGBP,
  pctChange,
  valueChangeOverRange,
} from "@/lib/format";
import { returnChangeOverRange, type ReturnPoint } from "@/lib/returns";
import type { Snapshot } from "@/lib/store";

/**
 * Derived workspace figures: totals, period changes, chart series, allocation,
 * overview insights, stale counts and the post-first-paint visibility flags.
 * Every memo keeps the dependency list it had in the shell hook so chart and
 * allocation identities stay stable between unrelated renders.
 */
export function useWorkspaceDerived(workspaceData: WorkspaceData, ui: WorkspaceUiState) {
  const {
    accounts,
    providers,
    portfolios,
    directHoldings,
    allHoldingsList,
    settings,
    snapshots,
    byPortfolio,
    returns,
    moverChanges,
    historyLoading,
    active,
    activeProvider,
    accountData,
    providerData,
    activeBaseColor,
    transactions: displayTx,
    section,
    palette,
  } = workspaceData;
  const { range, allocMode } = ui;
  const fxRates = settings.fxRates;

  const { totalValue, totalCost, totalGain, totalGainPct } = useMemo(() => {
    const vPort = portfolios.reduce((s, p) => s + holdingsValueGBP(p.holdings, fxRates), 0);
    const cPort = portfolios.reduce((s, p) => s + holdingsCostGBP(p.holdings, fxRates), 0);
    const vDirect = holdingsValueGBP(directHoldings, fxRates);
    const cDirect = holdingsCostGBP(directHoldings, fxRates);
    const v = vPort + vDirect;
    const c = cPort + cDirect;
    return { totalValue: v, totalCost: c, totalGain: v - c, totalGainPct: pctChange(v - c, c) };
  }, [portfolios, directHoldings, fxRates]);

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
    fxRates,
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
      fxRates,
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
    fxRates,
    activeBaseColor,
    mode: allocMode,
    palette,
  });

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
      value += holdingValueGBP(holding, fxRates);
      cost += holdingCostGBP(holding, fxRates);
    }
    const gain = value - cost;
    return { value, cost, gain, gainPct: pctChange(gain, cost) };
  }, [active, fxRates, totalCost, totalGain, totalGainPct, totalValue]);
  const portfolioChartColor = activeBaseColor ?? palette.at(0)?.value ?? "#60a5fa";

  const breakdownSkeletonRows = useMemo(
    () => buildBreakdownSkeletonRows(accounts, providers, portfolios, directHoldings),
    [accounts, providers, portfolios, directHoldings],
  );

  return {
    totalValue,
    totalCost,
    totalGain,
    totalGainPct,
    overviewPeriodChange,
    staleHoldings,
    staleCounts,
    holdingCount,
    showBelowFold,
    idleReady,
    overviewBreakdown,
    accountInsights,
    periodMovers,
    chartData,
    returnData,
    chartDots,
    overviewSeries,
    performanceSeries,
    chartLoading,
    performanceChanges,
    allocation,
    activeValue,
    activeCost,
    activeGain,
    activeGainPct,
    portfolioChartColor,
    breakdownSkeletonRows,
  };
}

export type WorkspaceDerived = ReturnType<typeof useWorkspaceDerived>;
