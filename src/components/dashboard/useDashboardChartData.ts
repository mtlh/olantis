"use client";

import { useDeferredValue, useMemo } from "react";
import { resolvePortfolioColor, type PaletteColor, PALETTE } from "@/lib/colors";
import {
  chartDateLabel,
  filterByRange,
  holdingsValueGBP,
  todayISODate,
  valueByDate,
  type FxRates,
} from "@/lib/format";
import type { Account, Portfolio, Provider, Snapshot, Transaction } from "@/lib/store";
import { buildReturnChartRows, type ReturnPoint, type ReturnSeriesMap } from "@/lib/returns";
import type { PerformanceSeries } from "@/lib/performance";
import type {
  ValueTimeChartDot,
  ValueTimeChartRow,
  ValueTimeChartSeries,
} from "@/components/dashboard/ValueTimeChart";
import type { ChartRange } from "@/components/dashboard/shared/ChartRangeSelector";

type PortfolioHistory = Partial<Record<string, { name: string; data: Snapshot[] }>>;

type UseDashboardChartDataProps = {
  activePortfolio: Portfolio | null;
  activeProvider: Provider | null;
  providerHistory: Snapshot[];
  providerValue: number;
  snapshots: Snapshot[];
  byPortfolio: PortfolioHistory;
  returns?: ReturnSeriesMap;
  transactions: Transaction[];
  portfolios: Portfolio[];
  providers: Provider[];
  accounts: Account[];
  totalValue: number;
  fxRates: FxRates;
  range: ChartRange;
  /** True while the deferred byPortfolio/byHolding history is still loading. */
  historyLoading?: boolean;
  /**
   * True before first paint (see useAfterFirstPaint): the series toggle
   * metadata stays empty until a low-priority render, while the chart itself
   * (chartData/chartDots) still computes immediately.
   */
  deferSeries?: boolean;
  palette?: readonly PaletteColor[];
};

const CHART_FALLBACK_COLOR = "#60a5fa";

export function useDashboardChartData({
  activePortfolio,
  activeProvider,
  providerHistory,
  providerValue,
  snapshots,
  byPortfolio,
  returns,
  transactions,
  portfolios,
  providers,
  accounts,
  totalValue,
  fxRates,
  range,
  historyLoading = false,
  deferSeries = false,
  palette = PALETTE,
}: UseDashboardChartDataProps) {
  const filteredSnapshots = useMemo(() => filterByRange(snapshots, range), [snapshots, range]);

  const chartData = useMemo<ValueTimeChartRow[]>(() => {
    if (activeProvider) {
      const history = filterByRange(providerHistory, range);
      if (!history.length) {
        // The deferred series is still in flight: return no rows so the chart
        // shows a loading frame instead of pretending today is the only point.
        if (historyLoading) return [];
        const dateISO = todayISODate();
        return [{ date: chartDateLabel(dateISO), dateISO, total: providerValue }];
      }
      return history.map((snapshot) => ({
        date: chartDateLabel(snapshot.date),
        dateISO: snapshot.date,
        total: snapshot.value,
      }));
    }

    if (activePortfolio) {
      const history = filterByRange(byPortfolio[activePortfolio.id]?.data ?? [], range);
      if (!history.length) {
        if (historyLoading) return [];
        const dateISO = todayISODate();
        const value = holdingsValueGBP(activePortfolio.holdings, fxRates);
        return [{ date: chartDateLabel(dateISO), dateISO, total: value }];
      }
      return history.map((snapshot) => ({
        date: chartDateLabel(snapshot.date),
        dateISO: snapshot.date,
        total: snapshot.value,
      }));
    }

    if (!filteredSnapshots.length) {
      if (historyLoading) return [];
      const dateISO = todayISODate();
      return [{ date: chartDateLabel(dateISO), dateISO, total: totalValue }];
    }

    const seriesMaps = Object.values(byPortfolio).flatMap((info) =>
      info ? [{ name: info.name, values: valueByDate(info.data) }] : [],
    );

    return filteredSnapshots.map((snapshot) => {
      const row: ValueTimeChartRow = {
        date: chartDateLabel(snapshot.date),
        dateISO: snapshot.date,
        total: snapshot.value,
      };
      for (const series of seriesMaps) {
        const portfolioValue = series.values.get(snapshot.date);
        if (portfolioValue != null) row[series.name] = portfolioValue;
      }
      return row;
    });
  }, [
    activePortfolio,
    activeProvider,
    byPortfolio,
    filteredSnapshots,
    fxRates,
    historyLoading,
    providerHistory,
    providerValue,
    range,
    totalValue,
  ]);

  const returnData = useMemo<ValueTimeChartRow[]>(() => {
    if (!returns) return [];
    let entries: Array<{ key: string; data: readonly ReturnPoint[] }> = [];
    if (activeProvider) {
      const series = returns.byProvider[activeProvider.id];
      if (series?.length) entries = [{ key: "total", data: series }];
    } else if (activePortfolio) {
      const series = returns.byPortfolio[activePortfolio.id];
      if (series?.length) entries = [{ key: "total", data: series }];
    } else {
      entries = [{ key: "total", data: returns.total }];
      for (const [id, info] of Object.entries(byPortfolio)) {
        const series = returns.byPortfolio[id];
        if (info && series?.length) entries.push({ key: info.name, data: series });
      }
    }
    if (!entries.length) return [];
    return buildReturnChartRows(entries, range).flatMap((row) => {
      const total = row.total;
      if (typeof total !== "number") return [];
      const next: ValueTimeChartRow = { ...row, total };
      return [next];
    });
  }, [activePortfolio, activeProvider, byPortfolio, range, returns]);

  const chartDots = useMemo<ValueTimeChartDot[]>(() => {
    if (!chartData.length) return [];
    const valueByDate = new Map(chartData.map((point) => [point.date, point.total]));
    return transactions.flatMap((transaction) => {
      const date = chartDateLabel(transaction.date);
      const value = valueByDate.get(date);
      return value == null
        ? []
        : [
            {
              x: date,
              y: value,
              type: transaction.type,
              symbol: transaction.symbol,
              date: transaction.date,
            },
          ];
    });
  }, [chartData, transactions]);

  // Toggle metadata lags the chart in a low-priority render so range switches
  // never block the visible series.
  const deferredByPortfolio = useDeferredValue(byPortfolio);
  const deferredPortfolios = useDeferredValue(portfolios);
  const deferredProviders = useDeferredValue(providers);
  const deferredAccounts = useDeferredValue(accounts);

  const overviewSeries = useMemo<ValueTimeChartSeries[]>(() => {
    if (deferSeries) return [];
    return Object.entries(deferredByPortfolio).flatMap(([portfolioId, info], index) => {
      const portfolio = deferredPortfolios.find((item) => item.id === portfolioId);
      if (!info) return [];
      return [
        {
          key: portfolioId,
          dataKey: info.name,
          name: info.name,
          color: portfolio
            ? resolvePortfolioColor(
                portfolio,
                deferredPortfolios,
                deferredProviders,
                deferredAccounts,
                palette,
              )
            : (palette.at(index % palette.length)?.value ?? CHART_FALLBACK_COLOR),
        },
      ];
    });
  }, [
    deferSeries,
    deferredAccounts,
    deferredByPortfolio,
    deferredPortfolios,
    deferredProviders,
    palette,
  ]);

  const performanceSeries = useMemo<PerformanceSeries[]>(
    () =>
      overviewSeries.map(({ key, name, color }) => {
        const portfolio = deferredPortfolios.find((item) => item.id === key);
        const provider = portfolio?.providerId
          ? deferredProviders.find((item) => item.id === portfolio.providerId)
          : undefined;
        return {
          key,
          name,
          color,
          provider: provider ? { name: provider.name, icon: provider.icon } : null,
        };
      }),
    [deferredPortfolios, deferredProviders, overviewSeries],
  );

  return { chartData, returnData, chartDots, overviewSeries, performanceSeries };
}
