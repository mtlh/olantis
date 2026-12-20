"use client";

import { memo, useMemo, useState, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useChartZoom, ZoomResetButton, ZoomSelectionArea } from "@/components/ChartZoom";
import { SegmentedControl } from "@/components/shared/SegmentedControl";
import {
  ChartRangeSelector,
  type ChartRange,
} from "@/components/dashboard/shared/ChartRangeSelector";
import { useChartAnimation } from "@/lib/use-chart-animation";
import {
  evenAxisTicks,
  fmtGBP,
  fmtPct,
  fmtPrice,
  gbpAxisFormatter,
  numericValues,
  paddedDomain,
  percentAxisTick,
  priceAxisFormatter,
} from "@/lib/format";
import { Maximize2 } from "lucide-react";

export type ValueTimeChartRow = {
  date: string;
  dateISO: string;
  total: number;
  [key: string]: string | number | null;
};

export type ValueTimeChartSeries = {
  key: string;
  dataKey: string;
  name: string;
  color: string;
};

export type ValueTimeChartDot = {
  x: string;
  y: number;
  type: "buy" | "sell";
  symbol: string;
  date: string;
};

type ValueTimeChartProps = {
  data: ValueTimeChartRow[];
  /**
   * Parallel growth-index rows for the return view. When supplied, percent mode
   * shows time-weighted returns (contributions/trades excluded) instead of
   * indexing the value series.
   */
  returnData?: ValueTimeChartRow[];
  /** Initial scale; dashboard home defaults to return, drill-downs pass value explicitly. */
  defaultMode?: "value" | "percent";
  /** Small action rendered beside the chart controls (e.g. a link to Performance). */
  headerAction?: ReactNode;
  title: string;
  range: ChartRange;
  onRangeChange: (range: ChartRange) => void;
  color?: string;
  totalName?: string;
  series?: ValueTimeChartSeries[];
  dots?: ValueTimeChartDot[];
  showTradeMarkers?: boolean;
  showSeriesToggle?: boolean;
  /** Optional one-line note under the title. Omit it when the chart speaks for itself. */
  description?: string;
  /** Format as a per-share price in this currency instead of a GBP value. */
  currency?: string | null;
  /** `panel` uses the quieter overview surface; `glass` keeps the classic card. */
  surface?: "glass" | "panel";
  /** Chart plot height utility. Defaults to `h-[320px]`. */
  heightClassName?: string;
  className?: string;
  /** Show a loading frame while the series is still being fetched. */
  loading?: boolean;
};

const TOOLTIP_STYLE = {
  background: "#18181b",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 12,
  color: "#fff",
};

// Module-level defaults keep the props referentially stable so `memo` can skip
// re-rendering the chart when unrelated dashboard state changes.
const NO_SERIES: ValueTimeChartSeries[] = [];
const NO_DOTS: ValueTimeChartDot[] = [];

export const ValueTimeChart = memo(function ValueTimeChart({
  data,
  returnData,
  defaultMode = "percent",
  headerAction,
  title,
  range,
  onRangeChange,
  color = "#ffffff",
  totalName = "Total",
  series = NO_SERIES,
  dots = NO_DOTS,
  showTradeMarkers = false,
  showSeriesToggle = false,
  description,
  currency,
  surface = "glass",
  heightClassName = "h-[320px]",
  className = "",
  loading = false,
}: ValueTimeChartProps) {
  const [visibleKeys, setVisibleKeys] = useState<Set<string>>(() => new Set(["total"]));
  const [mode, setMode] = useState<"value" | "percent">(defaultMode);
  const [expanded, setExpanded] = useState(false);

  const hasReturnData = returnData != null && returnData.length > 0;
  const percentSource = hasReturnData ? returnData : data;
  const baselineMap = useMemo(() => {
    const map: Record<string, number> = {};
    const keys = ["total", ...series.map((item) => item.dataKey)];
    for (const key of keys) {
      for (const row of percentSource) {
        const v = row[key];
        if (typeof v === "number" && Number.isFinite(v) && v !== 0) {
          map[key] = v;
          break;
        }
      }
    }
    return map;
  }, [percentSource, series]);

  const displayData = useMemo(() => {
    if (mode === "value") return data;
    return percentSource.map((row) => {
      const next: ValueTimeChartRow = { ...row };
      for (const key of ["total", ...series.map((item) => item.dataKey)]) {
        const v = row[key];
        const base = baselineMap[key];
        if (typeof v === "number" && Number.isFinite(v) && base) {
          next[key] = (v / base - 1) * 100;
        } else {
          next[key] = null;
        }
      }
      return next;
    });
  }, [data, mode, percentSource, series, baselineMap]);

  const displayDots = useMemo(() => {
    if (mode === "value") return dots;
    const base = baselineMap.total;
    if (!base) return [];
    if (hasReturnData) {
      const returnByLabel = new Map<string, number>();
      for (const row of percentSource) {
        const value = row.total;
        if (typeof value === "number" && Number.isFinite(value)) returnByLabel.set(row.date, value);
      }
      return dots.flatMap((dot) => {
        const index = returnByLabel.get(dot.x);
        return typeof index === "number" ? [{ ...dot, y: (index / base - 1) * 100 }] : [];
      });
    }
    return dots.map((dot) => ({ ...dot, y: (dot.y / base - 1) * 100 }));
  }, [dots, mode, baselineMap, hasReturnData, percentSource]);

  const chartZoom = useChartZoom(displayData);
  const animateSeries = useChartAnimation(chartZoom.visible.length);
  const totalVisible = !showSeriesToggle || visibleKeys.has("total");
  const visibleSeries = useMemo(
    () => (showSeriesToggle ? series.filter((item) => visibleKeys.has(item.key)) : series),
    [series, showSeriesToggle, visibleKeys],
  );

  const axisValues = useMemo(() => {
    if (!showSeriesToggle) return numericValues(chartZoom.visible);

    const values: number[] = [];
    for (const row of chartZoom.visible) {
      if (totalVisible && typeof row.total === "number" && Number.isFinite(row.total))
        values.push(row.total);
      for (const item of visibleSeries) {
        const value = row[item.dataKey];
        if (typeof value === "number" && Number.isFinite(value)) values.push(value);
      }
    }
    return values;
  }, [chartZoom.visible, showSeriesToggle, totalVisible, visibleSeries]);
  const axis = useMemo(() => evenAxisTicks(axisValues), [axisValues]);
  const axisFormatter = useMemo(() => {
    if (mode === "percent") return percentAxisTick;
    return currency
      ? priceAxisFormatter(axisValues, currency)
      : gbpAxisFormatter(axisValues, axis?.ticks);
  }, [mode, currency, axis, axisValues]);
  const yDomain = axis?.domain ?? paddedDomain(axisValues);
  const canShowDots = showTradeMarkers && (!showSeriesToggle || totalVisible);
  const visibleDates = useMemo(
    () => new Set(chartZoom.visible.map((row) => row.date)),
    [chartZoom.visible],
  );
  const visibleDots = useMemo(
    () => (canShowDots ? displayDots.filter((dot) => visibleDates.has(dot.x)) : []),
    [canShowDots, displayDots, visibleDates],
  );

  const totalStroke = showSeriesToggle ? "#ffffff" : color;
  const totalFillOpacity = showSeriesToggle ? 0.06 : 0.1;

  const toggleSeries = (key: string) => {
    setVisibleKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const showAllSeries = () => setVisibleKeys(new Set(["total", ...series.map((item) => item.key)]));

  const tooltipFormatter = (value: unknown) => {
    const n = Number(value);
    if (mode === "percent") return fmtPct(n);
    return currency ? fmtPrice(n, currency) : fmtGBP(n);
  };

  const renderChart = (heightClass: string) => {
    if (loading) {
      return (
        <div
          className={`${heightClass} select-none`}
          role="status"
          aria-busy="true"
          aria-label={`Loading ${title}`}
        >
          <Skeleton className="h-full w-full rounded-lg bg-white/[0.04]" />
        </div>
      );
    }
    return (
      <>
        <div className={`${heightClass} select-none`} role="img" aria-label={`${title} chart`}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={chartZoom.visible}
              style={{ cursor: chartZoom.selectionLabels ? "col-resize" : "crosshair" }}
              {...chartZoom.chartProps}
            >
              {/* Horizontal lines only, following the Y ticks (which
                `evenAxisTicks` keeps on equal steps): verticals turn a chart
                into graph paper and compete with the line itself. */}
              <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.05)" syncWithTicks />
              <ZoomSelectionArea labels={chartZoom.selectionLabels} />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 11, fill: "#8b8b94" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                domain={yDomain ?? ["auto", "auto"]}
                ticks={axis?.ticks}
                tickFormatter={axisFormatter}
                tick={{ fontSize: 11, fill: "#8b8b94" }}
                axisLine={false}
                tickLine={false}
                width={56}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                formatter={(value) => tooltipFormatter(value)}
              />
              {totalVisible && (
                <Area
                  type="monotone"
                  dataKey="total"
                  name={showSeriesToggle ? "Total" : totalName}
                  stroke={totalStroke}
                  fill={totalStroke}
                  fillOpacity={totalFillOpacity}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={animateSeries}
                />
              )}
              {visibleSeries.map((item) => (
                <Area
                  key={item.key}
                  type="monotone"
                  dataKey={item.dataKey}
                  name={item.name}
                  stroke={item.color}
                  fill="transparent"
                  strokeWidth={1.5}
                  dot={false}
                  strokeDasharray="4 4"
                  isAnimationActive={animateSeries}
                />
              ))}
              {visibleDots.map((dot) => (
                <ReferenceDot
                  key={`${dot.date}-${dot.symbol}-${dot.x}`}
                  x={dot.x}
                  y={dot.y}
                  r={showSeriesToggle ? 4 : 5}
                  fill={dot.type === "buy" ? "#10b981" : "#ef4444"}
                  stroke="#fff"
                  strokeWidth={showSeriesToggle ? 1 : 1.5}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        </div>
        {canShowDots && dots.length > 0 && (
          <div className="mt-2 flex gap-4 text-[11px]">
            <span className="flex items-center gap-1.5 text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Buy
            </span>
            <span className="flex items-center gap-1.5 text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-red-500" /> Sell
            </span>
          </div>
        )}
        {showSeriesToggle && (
          <div className="mt-3 flex flex-wrap items-center gap-x-1 gap-y-1.5 text-[11px]">
            {[{ key: "total", name: "Total", color: "#ffffff" }, ...series].map((item) => {
              const visible = visibleKeys.has(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => toggleSeries(item.key)}
                  title={`${visible ? "Hide" : "Show"} ${item.name}`}
                  className={`flex items-center gap-1.5 rounded-full px-2 py-1 transition-colors ${visible ? "text-zinc-400 hover:text-white" : "text-zinc-600 hover:text-zinc-400"}`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ background: item.color, opacity: visible ? 1 : 0.3 }}
                  />{" "}
                  {item.name}
                </button>
              );
            })}
            {visibleSeries.length < series.length && (
              <button
                type="button"
                onClick={showAllSeries}
                className="px-2 py-1 text-zinc-400 transition-colors hover:text-white"
              >
                Show all
              </button>
            )}
          </div>
        )}
      </>
    );
  };

  return (
    <>
      <Card
        className={`${className} [--card-spacing:--spacing(5)] ${surface === "panel" ? "panel" : "glass-card"}`}
      >
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="min-w-0">
            <CardTitle className="text-[15px] font-medium text-white">{title}</CardTitle>
            {description && (
              <CardDescription className="mt-1 text-xs text-zinc-500">
                {description}
              </CardDescription>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
            {headerAction}
            <SegmentedControl
              value={mode}
              ariaLabel="Chart scale"
              onChange={setMode}
              options={[
                { value: "value", label: "Value" },
                { value: "percent", label: "Return" },
              ]}
            />
            <ChartRangeSelector range={range} onRangeChange={onRangeChange} segmented />
            {chartZoom.zoomed && <ZoomResetButton onReset={chartZoom.reset} />}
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
        <CardContent>{renderChart(heightClassName)}</CardContent>
      </Card>

      <Dialog open={expanded} onOpenChange={setExpanded}>
        {/* Keep the default initial focus: the dialog is opened from an
            external button, so Base UI cannot infer an interaction type and
            openType is never "keyboard" here. Moving focus inside the dialog
            on every open is what activates its focus trap. The chart accepts
            :focus-visible only, so a pointer-opened dialog stays ring-free. */}
        <DialogContent className="max-w-[95vw] sm:max-w-[95vw]">
          <DialogHeader className="flex-row items-center justify-between gap-3 pr-10">
            <DialogTitle>{title}</DialogTitle>
            {chartZoom.zoomed && <ZoomResetButton onReset={chartZoom.reset} label="Reset" />}
          </DialogHeader>
          {renderChart("h-[70vh]")}
        </DialogContent>
      </Dialog>
    </>
  );
});
