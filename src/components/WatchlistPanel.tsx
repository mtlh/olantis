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
import {
  chartDateLabel,
  evenAxisTicks,
  fmtPct,
  lookupQuote,
  percentAxisTick,
  pluralWord,
} from "@/lib/format";
import { usePalette } from "@/lib/palette";
import { cn } from "@/lib/utils";
import { useChartAnimation } from "@/lib/use-chart-animation";
import { ChartRangeSelector } from "@/components/dashboard/shared/ChartRangeSelector";
import { EmptyState } from "@/components/shared/EmptyState";
import { Metric, MetricStrip } from "@/components/shared/MetricStrip";
import { WatchlistBodySkeleton } from "@/components/dashboard/OverviewSkeleton";
import {
  loadWatchlist,
  loadWatchlistCharts,
  loadWatchlistQuotes,
  setWatchlistRange,
  useWatchlistState,
  type WatchItem,
  type WatchPricePoint,
  type WatchStat,
} from "@/lib/watchlist-store";

type WatchSeries = { id: string; symbol: string; name: string; color: string };
type WatchChartRow = {
  date: string;
  label: string;
  [key: string]: string | number | null;
};

const FALLBACK_COLOR = "#60a5fa";
const EMPTY_CHARTS: Partial<Record<string, WatchPricePoint[]>> = {};
const EMPTY_STATS: Partial<Record<string, WatchStat>> = {};
const EMPTY_ITEMS: WatchItem[] = [];

type WatchlistChartProps = {
  data: WatchChartRow[];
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
      {hasChart && (
        <ul
          aria-label="Chart legend"
          className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]"
        >
          {series.map((item) => (
            <li key={item.id} className="flex min-w-0 items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: item.color }}
              />
              <span className="font-medium text-zinc-300">{item.symbol}</span>
              <span className="truncate text-zinc-500" title={item.name}>
                {item.name}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function WatchlistPanel() {
  const palette = usePalette();
  // One shared store backs the sidebar list (prices, change, add, remove,
  // visibility) and this page (metric band and chart).
  const {
    items: storedItems,
    hiddenIds,
    loading: storeLoading,
    error: storeError,
    quotes,
    range,
    charts: chartsState,
    stats: statsState,
  } = useWatchlistState();
  const items = storedItems ?? EMPTY_ITEMS;
  const loading = storedItems === null && storeLoading;
  const loadFailed = storedItems === null && !storeLoading;
  const [refreshError, setRefreshError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const error = refreshError;

  useEffect(() => {
    void loadWatchlist();
  }, []);

  const itemsKey = items.map((item) => item.id).join("|");

  useEffect(() => {
    if (!items.length) return;
    void loadWatchlistQuotes();
  }, [items]);

  // Fetch every watched symbol's history for the shared range; toggling
  // visibility only filters the finished series, it never refetches.
  useEffect(() => {
    if (!items.length) return;
    void loadWatchlistCharts();
  }, [items, itemsKey, range]);

  const charts =
    chartsState?.range === range && chartsState.ids === itemsKey ? chartsState.rows : EMPTY_CHARTS;
  const stats = charts === EMPTY_CHARTS ? EMPTY_STATS : statsState;
  const chartsLoading = items.length > 0 && charts === EMPTY_CHARTS;

  const series = useMemo<WatchSeries[]>(
    () =>
      items.map((item, index) => ({
        id: item.id,
        symbol: item.symbol,
        name: item.name || item.symbol,
        color: palette[index % Math.max(1, palette.length)]?.value ?? FALLBACK_COLOR,
      })),
    [items, palette],
  );
  const visibleSeries = useMemo(
    () => series.filter((entry) => !hiddenIds.has(entry.id)),
    [series, hiddenIds],
  );
  const visibleCount = visibleSeries.length;

  const chartModel = useMemo(() => {
    type PreparedSeries = { points: Map<string, number>; base: number };
    const dates = new Set<string>();
    const prepared = new Map<string, PreparedSeries>();
    for (const item of items) {
      const raw: WatchPricePoint[] | undefined = charts[item.id];
      if (!raw || raw.length === 0) continue;
      const points = new Map<string, number>();
      let first: WatchPricePoint | null = null;
      for (const point of raw) {
        if (!Number.isFinite(point.price) || point.price <= 0) continue;
        points.set(point.date, point.price);
        dates.add(point.date);
        first ??= point;
      }
      if (!first) continue;
      prepared.set(item.id, { points, base: first.price });
    }

    const rows: WatchChartRow[] = [...dates]
      .sort((a, b) => a.localeCompare(b))
      .map((date) => {
        const row: WatchChartRow = { date, label: chartDateLabel(date) };
        for (const item of items) {
          const entry = prepared.get(item.id);
          if (!entry) {
            row[item.id] = null;
            continue;
          }
          const price = entry.points.get(date);
          row[item.id] = price == null ? null : (price / entry.base - 1) * 100;
        }
        return row;
      });

    return { rows };
  }, [charts, items]);

  const visibleChanges = visibleSeries.flatMap((entry) => {
    const change = stats[entry.id]?.change;
    return change == null ? [] : [change];
  });
  const averageChange =
    visibleChanges.length > 0
      ? visibleChanges.reduce((sum, value) => sum + value, 0) / visibleChanges.length
      : null;
  const pricedCount = items.filter(
    (item) => lookupQuote(quotes, item.symbol, item.exchange)?.price != null,
  ).length;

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
  const heroSub =
    loading || chartsLoading
      ? "Loading price history…"
      : averageChange == null
        ? visibleCount === 0
          ? "No symbols shown"
          : "No price history for shown symbols"
        : `Equal-weight · ${visibleChanges.length} of ${items.length} shown`;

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
      ) : items.length > 0 ? (
        <MetricStrip variant="watchlist">
          <Metric
            wide
            size="hero"
            position="first"
            label={`Watchlist · ${range}`}
            value={averageChange == null ? "—" : fmtPct(averageChange)}
            sub={heroSub}
          />

          <Metric
            position="middle"
            label="Tracking"
            value={items.length}
            sub={`${pluralWord(items.length, "Symbol")} watched`}
          />

          <Metric
            position="last"
            label="Live prices"
            value={
              <>
                {pricedCount}{" "}
                <span className="text-sm font-normal text-zinc-400">of {items.length}</span>
              </>
            }
            sub={pricedCount === items.length ? "All up to date" : "Awaiting quotes"}
          />
        </MetricStrip>
      ) : null}

      {loading ? null : loadFailed ? (
        <EmptyState
          bordered="top"
          title="Watchlist unavailable"
          description={storeError || "Could not load your watchlist."}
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
                <CardTitle className="text-[15px] font-medium text-white">Performance</CardTitle>
                <p className="mt-1 text-[11px] text-zinc-500">
                  {chartsLoading
                    ? "Loading price history…"
                    : `${range} · Percent change from period start · ${visibleCount} of ${items.length} shown`}
                </p>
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
