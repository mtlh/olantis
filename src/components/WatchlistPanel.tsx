"use client";

import { useEffect, useMemo, useState } from "react";
import { Maximize2, RefreshCw } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { evenAxisTicks, fmtPct, percentAxisTick } from "@/lib/format";
import { usePalette } from "@/lib/palette";
import { cn } from "@/lib/utils";
import { useChartAnimation } from "@/lib/use-chart-animation";
import { ChartRangeSelector } from "@/components/dashboard/shared/ChartRangeSelector";
import { EmptyState } from "@/components/shared/EmptyState";
import { signedTone } from "@/components/shared/SignedValue";
import { WatchlistBodySkeleton } from "@/components/dashboard/OverviewSkeleton";
import {
  loadWatchlist,
  loadWatchlistCharts,
  loadWatchlistQuotes,
  setWatchlistRange,
  useWatchlistState,
  type WatchPricePoint,
} from "@/lib/watchlist-store";
import { buildWatchlistChartModel, type WatchlistChartRow } from "@/lib/watchlist-chart";
import {
  EMPTY_WATCH_ITEMS,
  WATCHLIST_LOAD_ERROR_FALLBACK,
  rankWatchlistRows,
  watchlistColor,
  watchlistItemsKey,
} from "@/lib/watchlist-ui";

type WatchSeries = { id: string; symbol: string; name: string; color: string };

const EMPTY_CHARTS: Partial<Record<string, WatchPricePoint[]>> = {};

type WatchlistChartProps = {
  data: WatchlistChartRow[];
  series: WatchSeries[];
  loading: boolean;
  emptyMessage: string;
  heightClassName: string;
};

// One plot for every visible symbol, normalised to percent change so shares
// with different price levels can be compared on the same axis.
function WatchlistChart({
  data,
  series,
  loading,
  emptyMessage,
  heightClassName,
}: WatchlistChartProps) {
  const animateSeries = useChartAnimation(data.length);
  const axisValues = useMemo(() => {
    const values = [0];
    for (const row of data) {
      for (const item of series) {
        const value = row[item.id];
        if (typeof value === "number" && Number.isFinite(value)) values.push(value);
      }
    }
    return values;
  }, [data, series]);
  const axis = useMemo(() => evenAxisTicks(axisValues), [axisValues]);

  const seriesLabel = series.map((item) => item.symbol).join(", ");
  const hasChart = !loading && series.length > 0 && data.length > 0;

  return (
    <div className="w-full">
      <div
        className={cn(heightClassName, "w-full select-none")}
        role="img"
        aria-label={
          seriesLabel
            ? `Watchlist performance chart: ${seriesLabel}`
            : "Watchlist performance chart"
        }
      >
        {loading ? (
          <div className="grid h-full place-items-center text-xs text-zinc-400">
            Loading price history…
          </div>
        ) : !hasChart ? (
          <div className="grid h-full place-items-center px-6 text-center text-xs text-zinc-400">
            {emptyMessage}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} syncWithTicks />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: "#8b8b94" }}
                axisLine={false}
                tickLine={false}
                minTickGap={32}
              />
              <YAxis
                domain={axis?.domain ?? ["auto", "auto"]}
                ticks={axis?.ticks}
                tick={{ fontSize: 11, fill: "#8b8b94" }}
                axisLine={false}
                tickLine={false}
                tickFormatter={percentAxisTick}
                width={58}
              />
              <ReferenceLine y={0} stroke="rgba(255,255,255,0.16)" strokeDasharray="3 3" />
              <Tooltip
                cursor={{ stroke: "rgba(255,255,255,0.14)", strokeWidth: 1 }}
                contentStyle={{
                  background: "#18181b",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: 12,
                  color: "#fff",
                  fontSize: 12,
                }}
                labelStyle={{ color: "#a1a1aa", marginBottom: 4 }}
                formatter={(value) => fmtPct(Number(value))}
              />
              {series.map((item) => (
                <Line
                  key={item.id}
                  type="monotone"
                  dataKey={item.id}
                  name={item.symbol}
                  stroke={item.color}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 0 }}
                  connectNulls
                  isAnimationActive={animateSeries}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

export function WatchlistPanel() {
  const palette = usePalette();
  // One shared store backs the sidebar list (prices, change, add, remove,
  // visibility) and this page (average return, chart and ranked breakdown).
  const {
    items: storedItems,
    hiddenIds,
    loading: storeLoading,
    error: storeError,
    range,
    charts: chartsState,
  } = useWatchlistState();
  const items = storedItems ?? EMPTY_WATCH_ITEMS;
  const loading = storedItems === null && storeLoading;
  const loadFailed = storedItems === null && !storeLoading;
  const [refreshError, setRefreshError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const error = refreshError;

  useEffect(() => {
    void loadWatchlist();
  }, []);

  const itemsKey = watchlistItemsKey(items);

  useEffect(() => {
    if (!items.length) return;
    void loadWatchlistQuotes();
  }, [items]);

  // Fetch every watched symbol's history for the shared range; toggling
  // visibility refilters the finished series (and recomputes the shared MAX
  // window) without refetching.
  useEffect(() => {
    if (!items.length) return;
    void loadWatchlistCharts();
  }, [items, itemsKey, range]);

  const charts =
    chartsState?.range === range && chartsState.ids === itemsKey ? chartsState.rows : EMPTY_CHARTS;
  const chartsLoading = items.length > 0 && charts === EMPTY_CHARTS;

  const series = useMemo<WatchSeries[]>(
    () =>
      items.map((item, index) => ({
        id: item.id,
        symbol: item.symbol,
        name: item.name || item.symbol,
        color: watchlistColor(palette, index),
      })),
    [items, palette],
  );
  const visibleSeries = useMemo(
    () => series.filter((entry) => !hiddenIds.has(entry.id)),
    [series, hiddenIds],
  );
  const visibleCount = visibleSeries.length;

  const chartModel = useMemo(
    () => buildWatchlistChartModel(items, hiddenIds, charts, range),
    [charts, hiddenIds, items, range],
  );
  const stats = chartModel.stats;

  const rankedRows = useMemo(
    () =>
      rankWatchlistRows(
        visibleSeries.map((entry) => ({
          ...entry,
          change: stats[entry.id]?.change ?? null,
        })),
      ),
    [stats, visibleSeries],
  );
  const visibleChanges = rankedRows.flatMap((row) => (row.change == null ? [] : [row.change]));
  const averageChange =
    visibleChanges.length > 0
      ? visibleChanges.reduce((sum, value) => sum + value, 0) / visibleChanges.length
      : null;

  const handleRefresh = async () => {
    setRefreshing(true);
    setRefreshError("");
    try {
      await loadWatchlist(true);
      await loadWatchlistQuotes({ throwOnError: true });
    } catch (cause) {
      setRefreshError(cause instanceof Error ? cause.message : "Could not refresh watchlist");
    } finally {
      setRefreshing(false);
    }
  };

  const chartEmptyMessage =
    visibleCount === 0
      ? "No symbols shown. Toggle a symbol in the Watchlist panel to add it to the chart."
      : `No price history is available for the selected period.`;
  const chartSubParts = [`${range} · Average return`];
  if (visibleCount === 0) {
    chartSubParts.push("No symbols shown");
  } else if (!chartsLoading && averageChange == null) {
    chartSubParts.push("No price history");
  }
  if (visibleCount > 0 && visibleCount < items.length) {
    chartSubParts.push(`${visibleCount} of ${items.length} shown`);
  }
  const chartSub = chartSubParts.join(" · ");

  return (
    <div className="space-y-6">
      {error && (
        <p
          role="alert"
          className="border-l-2 border-amber-500/50 py-0.5 pl-3 text-xs text-amber-300"
        >
          {error}
        </p>
      )}

      {loading ? (
        <WatchlistBodySkeleton />
      ) : loadFailed ? (
        <EmptyState
          bordered="top"
          title="Watchlist unavailable"
          description={storeError || WATCHLIST_LOAD_ERROR_FALLBACK}
          action={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                void loadWatchlist(true);
              }}
            >
              Try again
            </Button>
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          bordered="top"
          title="Nothing on your watchlist yet"
          description="Add a symbol from the Watchlist panel to start tracking it."
        />
      ) : (
        <section aria-label="Watchlist chart">
          <Card className="panel [--card-spacing:--spacing(5)]">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <CardTitle className="text-[15px] font-medium text-white">Performance</CardTitle>
                  <span
                    className={cn(
                      "text-[15px] font-medium leading-snug tracking-tight tabular-nums",
                      signedTone(averageChange),
                    )}
                  >
                    {averageChange == null ? "—" : fmtPct(averageChange)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-zinc-500">{chartSub}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ChartRangeSelector range={range} onRangeChange={setWatchlistRange} segmented />
                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  disabled={refreshing}
                  className="flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/[0.06] px-3 text-[11px] text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-white disabled:opacity-50"
                >
                  <RefreshCw className={cn("size-3", refreshing && "animate-spin")} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded(true)}
                  aria-label="Expand chart"
                  className="rounded-full p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </CardHeader>
            <CardContent>
              <WatchlistChart
                data={chartModel.rows}
                series={visibleSeries}
                loading={chartsLoading && visibleCount > 0}
                emptyMessage={chartEmptyMessage}
                heightClassName="h-[360px] sm:h-[440px] xl:h-[480px]"
              />
              {rankedRows.length > 0 && (
                <div className="mt-3 border-t border-white/[0.06] pt-2.5">
                  <div
                    aria-hidden="true"
                    className="grid grid-cols-[16px_6px_minmax(0,1fr)_54px] items-center gap-x-2.5 text-[11px] leading-none text-zinc-500 sm:grid-cols-[16px_6px_190px_minmax(80px,1fr)_58px]"
                  >
                    <span className="col-span-3 col-start-1">By symbol</span>
                    <span className="col-start-4 text-right sm:col-start-5">{range} return</span>
                  </div>
                  <ol
                    className="mt-1 flex flex-col"
                    aria-label={`Symbols ranked by ${range} return`}
                  >
                    {rankedRows.map((row, index) => (
                      <li
                        key={row.id}
                        className="grid min-h-7 grid-cols-[16px_6px_minmax(0,1fr)_54px] grid-rows-[auto_auto] items-center gap-x-2.5 gap-y-1 py-1 sm:h-[27px] sm:grid-cols-[16px_6px_190px_minmax(80px,1fr)_58px] sm:grid-rows-1 sm:gap-y-0 sm:py-0"
                      >
                        <span className="col-start-1 row-start-1 text-right text-[11px] leading-none tabular-nums text-zinc-600">
                          {index + 1}
                        </span>
                        <span
                          aria-hidden="true"
                          className="col-start-2 row-start-1 h-[5px] w-[5px] rounded-full"
                          style={{ background: row.color }}
                        />
                        <span className="col-start-3 row-start-1 flex min-w-0 items-baseline gap-2">
                          <span className="shrink-0 text-[11px] font-medium leading-none tracking-[0.005em] text-zinc-200">
                            {row.symbol}
                          </span>
                          <span
                            className="truncate text-[11px] leading-none text-zinc-500"
                            title={row.name}
                          >
                            {row.name}
                          </span>
                        </span>
                        <span
                          aria-hidden="true"
                          className="relative col-span-2 col-start-3 row-start-2 h-1 rounded-full bg-white/[0.045] sm:col-span-1 sm:col-start-4 sm:row-start-1"
                        >
                          <span className="absolute inset-y-[-2px] left-1/2 w-px bg-white/[0.12]" />
                          {row.change != null && row.barWidth > 0 && (
                            <span
                              className={cn(
                                "absolute inset-y-0 rounded-full opacity-80",
                                row.change >= 0 ? "left-1/2" : "right-1/2",
                              )}
                              style={{ width: `${row.barWidth}%`, background: row.color }}
                            />
                          )}
                        </span>
                        <span
                          className={cn(
                            "col-start-4 row-start-1 text-right text-[11px] font-medium leading-none tabular-nums sm:col-start-5",
                            row.change == null ? "text-zinc-500" : signedTone(row.change),
                          )}
                        >
                          {row.change == null ? "—" : fmtPct(row.change)}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </CardContent>
          </Card>
        </section>
      )}

      {!loading && items.length > 0 && (
        <Dialog open={expanded} onOpenChange={setExpanded}>
          <DialogContent className="max-w-[95vw] sm:max-w-[95vw]">
            <DialogHeader className="flex-row items-center justify-between gap-3 pr-10">
              <div className="min-w-0">
                <DialogTitle>Watchlist performance</DialogTitle>
                <p className="mt-1 truncate text-[11px] text-zinc-400">
                  {range} · Percent change · {visibleCount} of {items.length} shown
                </p>
              </div>
              <ChartRangeSelector range={range} onRangeChange={setWatchlistRange} segmented />
            </DialogHeader>
            <WatchlistChart
              data={chartModel.rows}
              series={visibleSeries}
              loading={chartsLoading && visibleCount > 0}
              emptyMessage={chartEmptyMessage}
              heightClassName="h-[64vh]"
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
