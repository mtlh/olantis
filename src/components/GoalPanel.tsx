"use client";

import { useEffect, useMemo, useState } from "react";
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
import { Maximize2, TrendingUp } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  evenAxisTicks,
  fmtGBP,
  fmtSignedGBP,
  filterByRange,
  gbpAxisFormatter,
  todayISODate,
  chartDateLabel,
  pctOf,
} from "@/lib/format";
import { signedTone } from "@/components/shared/SignedValue";
import { usePalette } from "@/lib/palette";
import { useWorkspaceBootstrap, type Goal, type Snapshot } from "@/lib/store";
import { setStoredGoals, useStoredGoals } from "@/lib/goals-store";
import { useGoalFocus } from "@/lib/goal-focus";
import {
  ChartRangeSelector,
  type ChartRange,
} from "@/components/dashboard/shared/ChartRangeSelector";
import { Metric, MetricStrip } from "@/components/shared/MetricStrip";
import { ProgressBar } from "@/components/shared/ProgressBar";

const EMPTY_GOALS: Goal[] = [];
const FALLBACK_COLOR = "#34d399";

type GoalChartRow = { date: string; value: number; [key: string]: number | string };
type GoalStats = {
  progress: number;
  remaining: number;
  daysLeft: number;
  monthlyPace: number;
  reached: boolean;
};

function sortGoals(goals: Goal[]): Goal[] {
  return [...goals].sort(
    (a, b) => a.targetDate.localeCompare(b.targetDate) || a.name.localeCompare(b.name),
  );
}

export function GoalPanel({
  currentValue,
  history,
  dateFormat,
}: {
  currentValue: number;
  history: Snapshot[];
  dateFormat: string;
}) {
  // Goals ship with the workspace bootstrap when available, so the first paint
  // already has their real shape. Multiple goals are supported: every goal is a
  // portfolio-value milestone, tracked against the same total.
  const boot = useWorkspaceBootstrap();
  const serverGoals = boot?.goals;
  const palette = usePalette();
  const storedGoals = useStoredGoals();
  const { goalId: pinnedGoalId } = useGoalFocus();
  // One list shared with the Goals sidebar panel (list, editor, delete). The
  // page only analyses the pinned/focused goal and history.
  const goals = storedGoals ?? serverGoals ?? EMPTY_GOALS;
  const sortedGoals = useMemo(() => sortGoals(goals), [goals]);
  const [range, setRange] = useState<ChartRange>("MAX");
  const [expanded, setExpanded] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    // Bootstrap already carried the goals (or proved there aren't any).
    if (serverGoals !== undefined) {
      setStoredGoals(serverGoals);
      return;
    }
    let cancelled = false;
    void fetch("/api/goals")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Unable to load goals");
        return (Array.isArray(data) ? data : []) as Goal[];
      })
      .then((list) => {
        if (!cancelled) {
          setStoredGoals(list);
          setLoadError("");
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : "Unable to load goals");
      });
    return () => {
      cancelled = true;
    };
  }, [serverGoals]);

  const goalColor = (index: number) => palette[index % palette.length]?.value ?? FALLBACK_COLOR;

  const goalStats = (goal: Goal): GoalStats => {
    const progress = pctOf(currentValue, goal.targetValue);
    const remaining = Math.max(0, goal.targetValue - currentValue);
    const daysLeft = Math.max(
      0,
      Math.ceil(
        (new Date(`${goal.targetDate}T00:00:00`).getTime() -
          new Date(`${todayISODate()}T00:00:00`).getTime()) /
          86400000,
      ),
    );
    const monthsLeft = Math.max(daysLeft / 30.4375, 1 / 30.4375);
    return {
      progress,
      remaining,
      daysLeft,
      monthlyPace: remaining / monthsLeft,
      reached: remaining === 0,
    };
  };

  // A goal pinned from the sidebar panel focuses the hero and chart. Without a
  // pin the metric band follows the most urgent goal that is still open, so
  // adding a long-range goal never hides the next milestone.
  const pinnedGoal = pinnedGoalId
    ? (sortedGoals.find((goal) => goal.id === pinnedGoalId) ?? null)
    : null;
  const focusGoal =
    pinnedGoal ??
    sortedGoals.find((goal) => currentValue < goal.targetValue) ??
    sortedGoals.at(-1) ??
    null;
  const chartGoals = useMemo(
    () => (pinnedGoal ? [pinnedGoal] : sortedGoals),
    [pinnedGoal, sortedGoals],
  );
  const focusStats = focusGoal ? goalStats(focusGoal) : null;

  const allHistory = useMemo(() => {
    const byDate = new Map(history.map((row) => [row.date, row.value]));
    if (currentValue > 0) byDate.set(todayISODate(), currentValue);
    return Array.from(byDate, ([date, value]) => ({ date, value })).sort((a, b) =>
      a.date.localeCompare(b.date),
    );
  }, [history, currentValue]);
  const chartRows = useMemo(
    () =>
      filterByRange(allHistory, range).map((row) => {
        const entry: GoalChartRow = { date: row.date, value: row.value };
        for (const goal of sortedGoals) entry[goal.id] = pctOf(row.value, goal.targetValue);
        return entry;
      }),
    [allHistory, range, sortedGoals],
  );
  const axisValues = useMemo(() => {
    if (chartGoals.length) {
      // Keep the 0% baseline and 100% target in view, and let the top scale hug
      // the furthest progress value instead of rounding up to a coarse band.
      const values = [0, 100];
      for (const row of chartRows) {
        for (const goal of chartGoals) {
          const value = row[goal.id];
          if (typeof value === "number" && Number.isFinite(value)) values.push(value);
        }
      }
      return values;
    }
    return chartRows.map((row) => row.value).filter((value) => Number.isFinite(value));
  }, [chartGoals, chartRows]);
  const axis = useMemo(() => evenAxisTicks(axisValues), [axisValues]);
  const axisFormatter = useMemo(
    () =>
      chartGoals.length
        ? (value: number) => `${Number(value.toFixed(2))}%`
        : gbpAxisFormatter(axisValues, axis?.ticks),
    [axis, chartGoals.length, axisValues],
  );

  const firstChartGoal = chartGoals.at(0);
  const primaryChartColor = firstChartGoal
    ? goalColor(sortedGoals.findIndex((goal) => goal.id === firstChartGoal.id))
    : FALLBACK_COLOR;
  const startRow = chartRows.at(0);
  const endRow = chartRows.at(-1);
  const periodChange =
    startRow && endRow && chartRows.length > 1 ? endRow.value - startRow.value : null;
  const shortDate = (iso: string) =>
    new Date(`${iso}T00:00:00`).toLocaleDateString(dateFormat, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  const rangeLabel = range === "MAX" ? "All" : range;
  const changeLabel = periodChange === null ? "—" : fmtSignedGBP(periodChange);
  const changeTone = signedTone(periodChange, "positive");
  const chartTitle = focusGoal ? "Progress over time" : "Value over time";

  // Shared by the inline card and the expanded dialog so both plots stay
  // identical; only the height and the gradient id differ per surface.
  const renderChart = (heightClass: string, fillId: string) =>
    chartRows.length > 0 ? (
      <>
        <div className={`${heightClass} w-full`}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartRows} margin={{ top: 12, right: 18, left: 4, bottom: 0 }}>
              <defs>
                <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={primaryChartColor} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={primaryChartColor} stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="rgba(255,255,255,0.05)" />
              <XAxis
                dataKey="date"
                tickFormatter={chartDateLabel}
                minTickGap={28}
                tick={{ fontSize: 11, fill: "#8b8b94" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                domain={axis?.domain ?? ["auto", "auto"]}
                ticks={axis?.ticks}
                tickFormatter={axisFormatter}
                tick={{ fontSize: 11, fill: "#8b8b94" }}
                axisLine={false}
                tickLine={false}
                width={chartGoals.length ? 48 : 64}
              />
              <Tooltip
                labelFormatter={(label) => shortDate(label as string)}
                formatter={(value, name) =>
                  chartGoals.length
                    ? [`${Number(value).toFixed(1)}%`, String(name)]
                    : [fmtGBP(Number(value)), "Portfolio value"]
                }
                contentStyle={{
                  background: "#18181b",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: 12,
                  color: "#fff",
                }}
              />
              {chartGoals.length > 0 && (
                <ReferenceLine
                  y={100}
                  stroke="rgba(161,161,170,0.5)"
                  strokeDasharray="5 5"
                  label={{
                    value: "Target",
                    fill: "#8b8b94",
                    fontSize: 11,
                    position: "insideTopRight",
                  }}
                />
              )}
              {chartGoals.length > 0 ? (
                chartGoals.map((goal) => {
                  const color = goalColor(sortedGoals.findIndex((entry) => entry.id === goal.id));
                  return (
                    <Area
                      key={goal.id}
                      type="monotone"
                      dataKey={goal.id}
                      name={goal.name}
                      stroke={color}
                      fill={chartGoals.length === 1 ? `url(#${fillId})` : color}
                      fillOpacity={chartGoals.length === 1 ? 1 : 0.06}
                      strokeWidth={2}
                      dot={chartRows.length === 1 ? { r: 4, fill: color } : false}
                      activeDot={{ r: 5, fill: color, stroke: "#09090b", strokeWidth: 2 }}
                    />
                  );
                })
              ) : (
                <Area
                  type="monotone"
                  dataKey="value"
                  name="Portfolio value"
                  stroke={FALLBACK_COLOR}
                  fill={`url(#${fillId})`}
                  strokeWidth={2}
                  dot={chartRows.length === 1 ? { r: 4, fill: FALLBACK_COLOR } : false}
                  activeDot={{ r: 5, fill: FALLBACK_COLOR, stroke: "#09090b", strokeWidth: 2 }}
                />
              )}
            </AreaChart>
          </ResponsiveContainer>
        </div>
        {chartRows.length === 1 && (
          <p className="mt-3 text-[11px] text-zinc-400">
            First snapshot saved. Progress will build from here.
          </p>
        )}
      </>
    ) : (
      <div className={`${heightClass} flex flex-col items-center justify-center gap-2 text-center`}>
        <TrendingUp className="h-5 w-5 text-zinc-400" />
        <p className="text-sm text-zinc-400">History builds as your portfolio updates.</p>
      </div>
    );

  return (
    <div className="space-y-8">
      {loadError && (
        <p role="alert" className="text-xs text-amber-300">
          {loadError}
        </p>
      )}
      <MetricStrip variant={focusGoal ? "goals" : "goals-empty"}>
        <Metric
          wide
          size="hero"
          position="first"
          className={focusGoal ? "sm:col-span-3" : "sm:col-span-2"}
          labelClassName="truncate"
          valueClassName="truncate"
          label={focusGoal ? focusGoal.name : "Portfolio value"}
          title={focusGoal ? focusGoal.name : undefined}
          value={
            <>
              <span className="block truncate">
                {focusGoal && focusStats
                  ? `${Math.min(focusStats.progress, 999).toFixed(1)}%`
                  : fmtGBP(currentValue)}
              </span>
              {focusGoal && focusStats && (
                <ProgressBar
                  value={focusStats.progress}
                  label={`${focusGoal.name} progress`}
                  className="mt-3 max-w-[220px]"
                />
              )}
            </>
          }
          sub={
            focusGoal ? (
              <>
                {fmtGBP(currentValue)} of {fmtGBP(focusGoal.targetValue)}
                {goals.length > 1 ? ` · ${goals.length} goals` : ""}
              </>
            ) : (
              "As of today"
            )
          }
        />

        {focusGoal && focusStats ? (
          <>
            <Metric
              position="middle"
              label="Portfolio value"
              value={fmtGBP(currentValue)}
              sub={
                periodChange === null ? "No period change yet" : `${changeLabel} over ${rangeLabel}`
              }
            />
            <Metric
              position="middle"
              label="Still to go"
              value={focusStats.reached ? "Reached" : fmtGBP(focusStats.remaining)}
              tone={focusStats.reached ? "text-emerald-400" : "text-white"}
              sub={focusStats.reached ? "Target met" : `By ${shortDate(focusGoal.targetDate)}`}
            />
            <Metric
              position="last"
              className="col-span-2 sm:col-span-1"
              label="Monthly pace"
              value={
                focusStats.reached || focusStats.daysLeft === 0
                  ? "—"
                  : fmtGBP(focusStats.monthlyPace)
              }
              tone={
                focusStats.reached || focusStats.daysLeft === 0 ? "text-zinc-400" : "text-white"
              }
              sub={
                focusStats.reached
                  ? "Complete"
                  : focusStats.daysLeft === 0
                    ? focusGoal.targetDate < todayISODate()
                      ? "Target date passed"
                      : "Due today"
                    : `${focusStats.daysLeft.toLocaleString("en-GB")} ${focusStats.daysLeft === 1 ? "day" : "days"} left`
              }
            />
          </>
        ) : (
          <>
            <Metric
              position="middle"
              label={`Change · ${rangeLabel}`}
              value={changeLabel}
              tone={changeTone}
              sub={
                periodChange === null || !startRow
                  ? "More history needed"
                  : `Since ${shortDate(startRow.date)}`
              }
            />
            <Metric
              position="last"
              label="Snapshots"
              value={String(history.length)}
              sub={history[0] ? `Since ${shortDate(history[0].date)}` : "No history yet"}
            />
          </>
        )}
      </MetricStrip>

      <Card className="panel [--card-spacing:--spacing(5)]">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="min-w-0 truncate text-[15px] font-medium text-white">
            {chartTitle}
          </CardTitle>
          <div className="flex items-center gap-2">
            <ChartRangeSelector range={range} onRangeChange={setRange} maxLabel="All" segmented />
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
        <CardContent>{renderChart("h-[320px] sm:h-[400px]", "goalProgressFill0")}</CardContent>
      </Card>

      <Dialog open={expanded} onOpenChange={setExpanded}>
        {/* The dialog reuses the card's plot so the expanded view always
            matches the inline one, just with more room to read the curve. */}
        <DialogContent className="max-w-[95vw] sm:max-w-[95vw]">
          <DialogHeader className="flex-row flex-wrap items-center justify-between gap-3 pr-10">
            <DialogTitle>{chartTitle}</DialogTitle>
            <ChartRangeSelector range={range} onRangeChange={setRange} maxLabel="All" segmented />
          </DialogHeader>
          {renderChart("h-[70vh]", "goalProgressFillExpanded")}
        </DialogContent>
      </Dialog>
    </div>
  );
}
