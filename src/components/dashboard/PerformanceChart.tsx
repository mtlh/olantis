"use client";

import { memo, useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useChartZoom, ZoomResetButton, ZoomSelectionArea } from "@/components/ChartZoom";
import { useChartAnimation } from "@/lib/use-chart-animation";
import {
  chartDateLabel,
  carryForward,
  evenAxisTicks,
  rangeCutoff,
  paddedDomain,
  fmtPct,
  percentAxisTick,
  seriesCursor,
  type SeriesCursor,
} from "@/lib/format";
import {
  BENCHMARK_COLOR,
  NO_BENCHMARK,
  benchmarkLabel,
  type PerformanceSeries,
} from "@/lib/performance";
import type { ReturnPoint, ReturnSeriesMap } from "@/lib/returns";
import { PerformanceInsights } from "@/components/dashboard/PerformanceInsights";
import {
  ChartRangeSelector,
  type ChartRange,
} from "@/components/dashboard/shared/ChartRangeSelector";
import { Metric, MetricStrip } from "@/components/shared/MetricStrip";
import { PageHeader } from "@/components/shared/PageHeader";
import { signedTone } from "@/components/shared/SignedValue";
import type { Snapshot } from "@/lib/store";
import { apiJson } from "@/lib/api-client";

export type PerformanceChartRow = {
  date: string;
  dateISO: string;
  [key: string]: string | number | null;
};

// Module-level cache of benchmark series, keyed by symbol, so remounts/route
// changes do not refetch the benchmark MAX chart.
const benchmarkCache = new Map<string, Array<{ date: string; price: number }>>();

function drawdownLabel(value: number | null | undefined) {
  if (value == null) return "—";
  return `${value.toFixed(2)}%`;
}

export const PerformanceChart = memo(function PerformanceChart({
  snapshots,
  byPortfolio,
  returns,
  series,
  range,
  onRangeChange,
  benchmark,
  hiddenSeries,
}: {
  snapshots: Snapshot[];
  byPortfolio: Record<string, { name: string; data: Snapshot[] }>;
  /** Flow-adjusted growth-index series (time-weighted returns). */
  returns?: ReturnSeriesMap;
  series: PerformanceSeries[];
  range: ChartRange;
  onRangeChange: (range: ChartRange) => void;
  benchmark: string;
  /** Scope chosen in the Performance sidebar panel; shared so the two never disagree. */
  hiddenSeries: ReadonlySet<string>;
}) {
  const [benchmarkPrices, setBenchmarkPrices] = useState<{
    key: string;
    rows: Array<{ date: string; price: number }>;
  } | null>(null);

  // The benchmark is anchored to the first day any series has data, so the
  // comparison starts from the same point as the portfolio.
  const dataStart = useMemo(() => {
    let earliest: string | null = null;
    for (const snapshot of snapshots)
      if (!earliest || snapshot.date < earliest) earliest = snapshot.date;
    for (const info of Object.values(byPortfolio)) {
      for (const snapshot of info.data)
        if (!earliest || snapshot.date < earliest) earliest = snapshot.date;
    }
    return earliest;
  }, [snapshots, byPortfolio]);

  useEffect(() => {
    if (benchmark === "__none__" || !dataStart) return;
    const cacheKey = `${benchmark}:${dataStart}`;
    const cachedRows = benchmarkCache.get(cacheKey);
    if (cachedRows) {
      const rows = cachedRows;
      setTimeout(() => setBenchmarkPrices({ key: cacheKey, rows }), 0);
      return;
    }
    let cancelled = false;
    void apiJson<{ prices?: Array<{ date: string; price: number }> }>(
      `/api/benchmark?symbol=${encodeURIComponent(benchmark)}&from=${encodeURIComponent(dataStart)}`,
    )
      .then((body) => (Array.isArray(body.prices) ? body.prices : []))
      .then((rows) => {
        if (rows.length) benchmarkCache.set(cacheKey, rows);
        if (!cancelled) setBenchmarkPrices({ key: cacheKey, rows });
      })
      .catch(() => {
        if (!cancelled) setBenchmarkPrices({ key: cacheKey, rows: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [benchmark, dataStart]);

  const benchmarkPoints = useMemo<ReturnPoint[]>(() => {
    if (benchmark === NO_BENCHMARK || benchmarkPrices?.key !== `${benchmark}:${dataStart}`)
      return [];
    return [...benchmarkPrices.rows]
      .filter((point) => Number.isFinite(point.price) && point.price > 0)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((point) => ({ date: point.date, value: point.price }));
  }, [benchmark, benchmarkPrices, dataStart]);

  const data = useMemo<PerformanceChartRow[]>(() => {
    const totalHistory = (
      returns?.total.length
        ? returns.total
        : [...snapshots].sort((a, b) => a.date.localeCompare(b.date))
    ).map((point) => ({ date: point.date, value: point.value }));
    const portfolioHistories = Object.entries(byPortfolio).map(([id, info]) => ({
      id,
      history: [...(returns ? (returns.byPortfolio[id] ?? []) : info.data)].sort((a, b) =>
        a.date.localeCompare(b.date),
      ),
    }));
    const dates = new Set<string>(totalHistory.map((snapshot) => snapshot.date));
    for (const { history } of portfolioHistories)
      for (const snapshot of history) dates.add(snapshot.date);
    const cutoff = rangeCutoff(range);
    const orderedDates = [...dates]
      .filter((date) => cutoff == null || date >= cutoff)
      .sort((a, b) => a.localeCompare(b));
    if (!orderedDates.length) return [];

    // One forward cursor per series: each history is walked once across the
    // merged date axis instead of rescanned for every date. Every series is
    // indexed to its own first observation *inside the selected range*, so each
    // line starts at 0% for the same window the metrics above describe —
    // otherwise the chart sat at 1M/3M/1Y with the benchmark still near its
    // three-year level and read as if the benchmark were wrong.
    type PercentCurve = { cursor: SeriesCursor; base: number | null };
    const curveFor = (history: Snapshot[]): PercentCurve => ({
      cursor: seriesCursor(history),
      base: null,
    });
    const percentAt = (curve: PercentCurve, date: string): number | null => {
      const value = carryForward(curve.cursor, date);
      if (value == null || !(value > 0)) return null;
      curve.base ??= value;
      return (value / curve.base - 1) * 100;
    };

    const totalCurve = curveFor(totalHistory);
    const portfolioCurves = portfolioHistories.map(({ id, history }) => ({
      id,
      curve: curveFor(history),
    }));
    const benchmarkHistory = benchmarkPoints;
    const benchmarkCurve = curveFor(benchmarkHistory);

    return orderedDates.map((date) => {
      const row: PerformanceChartRow = { date: chartDateLabel(date), dateISO: date };
      const totalPct = percentAt(totalCurve, date);
      if (totalPct != null) row.total = totalPct;
      for (const { id, curve } of portfolioCurves) {
        const value = percentAt(curve, date);
        if (value != null) row[id] = value;
      }
      const benchmarkPct = percentAt(benchmarkCurve, date);
      if (benchmarkPct != null) row.benchmark = benchmarkPct;
      return row;
    });
  }, [snapshots, byPortfolio, benchmarkPoints, range, returns]);
  const hasHistory =
    snapshots.length > 0 || Object.values(byPortfolio).some((info) => info.data.length > 0);
  const chartZoom = useChartZoom(data);
  const animateSeries = useChartAnimation(chartZoom.visible.length);
  const benchmarkName = benchmark === NO_BENCHMARK ? null : benchmarkLabel(benchmark);
  const benchmarkVisible = benchmarkName != null && !hiddenSeries.has("benchmark");
  const visibleKeys = useMemo(() => {
    const keys = new Set<string>();
    if (!hiddenSeries.has("total")) keys.add("total");
    for (const item of series) if (!hiddenSeries.has(item.key)) keys.add(item.key);
    if (benchmarkVisible) keys.add("benchmark");
    return keys;
  }, [series, hiddenSeries, benchmarkVisible]);
  const periodSummary = useMemo(() => {
    const candidates = [
      { key: "total", name: "Total portfolio" },
      ...series.map(({ key, name }) => ({ key, name })),
      ...(benchmarkName ? [{ key: "benchmark", name: benchmarkName }] : []),
    ];
    return candidates.map(({ key, name }) => {
      const points = data.flatMap((row) =>
        typeof row[key] === "number" && Number.isFinite(row[key]) ? [{ value: row[key] }] : [],
      );
      if (points.length < 2)
        return {
          key,
          name,
          periodChange: null as number | null,
          maxDrawdown: null as number | null,
        };
      const baseline = 100 + points[0].value;
      const periodChange =
        baseline > 0 ? ((100 + points[points.length - 1].value) / baseline - 1) * 100 : null;
      let peak = baseline;
      let maxDrawdown = 0;
      for (const point of points) {
        const indexedValue = 100 + point.value;
        peak = Math.max(peak, indexedValue);
        if (peak > 0) maxDrawdown = Math.min(maxDrawdown, (indexedValue / peak - 1) * 100);
      }
      return { key, name, periodChange, maxDrawdown };
    });
  }, [benchmarkName, data, series]);
  const totalSummary = periodSummary.find((item) => item.key === "total");
  const benchmarkSummary = periodSummary.find((item) => item.key === "benchmark");
  const excessVsBenchmark =
    totalSummary?.periodChange != null && benchmarkSummary?.periodChange != null
      ? totalSummary.periodChange - benchmarkSummary.periodChange
      : null;
  const leadingPortfolio = useMemo(() => {
    const rows = periodSummary.filter(
      (item) => item.key !== "total" && item.key !== "benchmark" && item.periodChange != null,
    );
    return rows.reduce<(typeof rows)[number] | null>(
      (best, item) =>
        best == null || (item.periodChange as number) > (best.periodChange as number) ? item : best,
      null,
    );
  }, [periodSummary]);
  const axisValues = useMemo(() => {
    const values: number[] = [0];
    for (const row of chartZoom.visible) {
      for (const key of visibleKeys) {
        const value = row[key];
        if (typeof value === "number" && Number.isFinite(value)) values.push(value);
      }
    }
    return values;
  }, [chartZoom.visible, visibleKeys]);
  // Evenly spaced ticks with round labels, with the top of the scale hugging
  // the highest visible series (rounded out to the next nice step) instead of
  // leaving a whole empty grid band above it.
  const axis = useMemo(() => evenAxisTicks(axisValues), [axisValues]);
  const yDomain = axis?.domain ?? paddedDomain(axisValues);
  const hasData = data.length > 0;

  return (
    <section
      aria-label="Portfolio performance"
      className="flex min-h-[calc(100vh-6.5rem)] flex-col gap-5"
    >
      <PageHeader
        title="Performance"
        description="Time-weighted returns — excludes contributions, withdrawals and trading."
      />

      {hasData && (
        <MetricStrip variant="performance">
          <Metric
            wide
            size="hero"
            position="first"
            className="sm:col-span-3"
            label={`Total portfolio · ${range}`}
            value={totalSummary?.periodChange == null ? "—" : fmtPct(totalSummary.periodChange)}
            sub={
              <>
                Since {chartDateLabel(data[0].dateISO)}
                {excessVsBenchmark != null && benchmarkName ? (
                  <>
                    {" "}
                    · {excessVsBenchmark >= 0 ? "+" : "−"}
                    {Math.abs(excessVsBenchmark).toFixed(1)} pts vs {benchmarkName}
                  </>
                ) : null}
              </>
            }
          />

          <Metric
            position="middle"
            label="Largest pullback"
            tone={
              totalSummary?.maxDrawdown != null && totalSummary.maxDrawdown < 0
                ? "text-red-400"
                : "text-zinc-300"
            }
            value={drawdownLabel(totalSummary?.maxDrawdown)}
            sub="Peak to trough"
          />

          <Metric
            position="middle"
            label="Leading portfolio"
            tone={signedTone(leadingPortfolio?.periodChange)}
            value={
              leadingPortfolio?.periodChange == null ? "—" : fmtPct(leadingPortfolio.periodChange)
            }
            sub={leadingPortfolio?.name ?? "No portfolio history"}
            subClassName="truncate"
            title={leadingPortfolio?.name}
          />

          <Metric
            position="last"
            className="col-span-2 sm:col-span-1"
            label={benchmarkName ?? "Benchmark"}
            tone={signedTone(benchmarkSummary?.periodChange)}
            value={
              benchmarkSummary?.periodChange == null ? "—" : fmtPct(benchmarkSummary.periodChange)
            }
            sub={benchmarkName ? "Price only, no dividends" : "Not selected"}
          />
        </MetricStrip>
      )}

      <Card className="panel flex flex-1 flex-col overflow-hidden [--card-spacing:--spacing(5)]">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-[15px] font-medium text-white">Change over time</CardTitle>
          <div className="flex flex-wrap items-center gap-1">
            <ChartRangeSelector range={range} onRangeChange={onRangeChange} segmented />
            {chartZoom.zoomed && <ZoomResetButton onReset={chartZoom.reset} />}
          </div>
        </CardHeader>
        <CardContent className="flex flex-1 flex-col">
          {!hasData ? (
            <div className="grid flex-1 place-items-center py-16 text-center">
              <div>
                <p className="text-sm text-zinc-400">
                  {hasHistory
                    ? `No snapshots in the last ${range === "MAX" ? "period" : range}`
                    : "No snapshots yet"}
                </p>
                <p className="mt-1 text-xs text-zinc-400">
                  {hasHistory
                    ? "Choose a wider range to see earlier performance."
                    : "Performance will appear here after your first portfolio snapshot."}
                </p>
              </div>
            </div>
          ) : (
            <div className="h-[340px] w-full shrink-0 select-none sm:h-[420px] lg:h-[480px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={chartZoom.visible}
                  style={{ cursor: chartZoom.selectionLabels ? "col-resize" : "crosshair" }}
                  {...chartZoom.chartProps}
                >
                  <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.05)" syncWithTicks />
                  <ZoomSelectionArea labels={chartZoom.selectionLabels} />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: "#8b8b94" }}
                    axisLine={false}
                    tickLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    domain={yDomain ?? ["auto", "auto"]}
                    ticks={axis?.ticks}
                    tickFormatter={percentAxisTick}
                    tick={{ fontSize: 11, fill: "#8b8b94" }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "#18181b",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: 12,
                      color: "#fff",
                    }}
                    formatter={(value) => fmtPct(Number(value))}
                    labelStyle={{ color: "#a1a1aa" }}
                  />
                  <ReferenceLine y={0} stroke="rgba(255,255,255,0.24)" strokeDasharray="4 4" />
                  {!hiddenSeries.has("total") && (
                    <Area
                      type="monotone"
                      dataKey="total"
                      name="Total"
                      stroke="#ffffff"
                      fill="#ffffff"
                      fillOpacity={0.08}
                      strokeWidth={2.5}
                      dot={false}
                      connectNulls
                      isAnimationActive={animateSeries}
                    />
                  )}
                  {benchmarkVisible && (
                    <Area
                      type="monotone"
                      dataKey="benchmark"
                      name={benchmarkName}
                      stroke={BENCHMARK_COLOR}
                      fill="transparent"
                      strokeWidth={2}
                      dot={false}
                      strokeDasharray="5 4"
                      connectNulls
                      isAnimationActive={animateSeries}
                    />
                  )}
                  {series
                    .filter((item) => !hiddenSeries.has(item.key))
                    .map((item) => (
                      <Area
                        key={item.key}
                        type="monotone"
                        dataKey={item.key}
                        name={item.name}
                        stroke={item.color}
                        fill="transparent"
                        strokeWidth={2}
                        dot={false}
                        strokeDasharray="4 4"
                        connectNulls
                        isAnimationActive={animateSeries}
                      />
                    ))}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <PerformanceInsights
        series={series}
        hiddenSeries={hiddenSeries}
        returns={returns}
        snapshots={snapshots}
        benchmarkName={benchmarkName}
        benchmarkPoints={benchmarkPoints}
        range={range}
        excessVsBenchmark={excessVsBenchmark}
      />

      <p className="text-xs leading-relaxed text-zinc-400">
        Returns are time-weighted and exclude the effect of contributions, withdrawals and trading.
        “Largest pullback” is measured on the total return series; benchmarks use price data and may
        exclude dividends.
      </p>
    </section>
  );
});
