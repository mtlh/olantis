"use client";

import { useEffect, useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Maximize2, Pencil, Plus, Trash2, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fmtGBP, fmtSignedGBP, filterByRange, todayISODate, chartDateLabel, pctOf, plural } from "@/lib/format";
import { signedTone } from "@/components/shared/SignedValue";
import { usePalette } from "@/lib/palette";
import { useWorkspaceBootstrap, type Goal, type Snapshot } from "@/lib/store";
import { setStoredGoals, useStoredGoals } from "@/lib/goals-store";
import { useGoalFocus } from "@/lib/goal-focus";
import { ChartRangeSelector, type ChartRange } from "@/components/dashboard/shared/ChartRangeSelector";
import { Metric, MetricStrip, METRIC_LABEL } from "@/components/shared/MetricStrip";
import { ProgressBar } from "@/components/shared/ProgressBar";
import { SectionHeading } from "@/components/shared/SectionHeading";

const EMPTY_GOALS: Goal[] = [];
const FALLBACK_COLOR = "#34d399";

type GoalDraft = { id: string | null; name: string; targetValue: string; targetDate: string };
type GoalChartRow = { date: string; value: number; [key: string]: number | string };
type GoalStats = { progress: number; remaining: number; daysLeft: number; monthlyPace: number; reached: boolean };

function sortGoals(goals: Goal[]): Goal[] {
  return [...goals].sort((a, b) => a.targetDate.localeCompare(b.targetDate) || a.name.localeCompare(b.name));
}

function defaultTargetDate(): string {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() + 1);
  return date.toISOString().slice(0, 10);
}

export function GoalPanel({ currentValue, history, dateFormat }: { currentValue: number; history: Snapshot[]; dateFormat: string }) {
  // Goals ship with the workspace bootstrap when available, so the first paint
  // already has their real shape. Multiple goals are supported: every goal is a
  // portfolio-value milestone, tracked against the same total.
  const boot = useWorkspaceBootstrap();
  const serverGoals = boot?.goals;
  const palette = usePalette();
  const storedGoals = useStoredGoals();
  const { goalId: pinnedGoalId, focusGoal: setPinnedGoal } = useGoalFocus();
  // One list shared with the Goals sidebar panel: bootstrap seeds the page,
  // and every load/save below publishes the next list to the store so both
  // views stay in step without a syncing effect.
  const goals = storedGoals ?? serverGoals ?? EMPTY_GOALS;
  const sortedGoals = useMemo(() => sortGoals(goals), [goals]);
  const [draft, setDraft] = useState<GoalDraft | null>(null);
  const [range, setRange] = useState<ChartRange>("MAX");
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    // Bootstrap already carried the goals (or proved there aren't any).
    if (serverGoals !== undefined) {
      setStoredGoals(serverGoals);
      return;
    }
    let cancelled = false;
    void fetch("/api/goals").then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to load goals");
      return (Array.isArray(data) ? data : []) as Goal[];
    }).then((list) => {
      if (!cancelled) setStoredGoals(list);
    }).catch((e: unknown) => {
      if (!cancelled) setError(e instanceof Error ? e.message : "Unable to load goals");
    });
    return () => { cancelled = true; };
  }, [serverGoals]);

  const goalColor = (index: number) => palette[index % palette.length]?.value ?? FALLBACK_COLOR;

  const goalStats = (goal: Goal): GoalStats => {
    const progress = pctOf(currentValue, goal.targetValue);
    const remaining = Math.max(0, goal.targetValue - currentValue);
    const daysLeft = Math.max(0, Math.ceil((new Date(`${goal.targetDate}T00:00:00`).getTime() - new Date(`${todayISODate()}T00:00:00`).getTime()) / 86400000));
    const monthsLeft = Math.max(daysLeft / 30.4375, 1 / 30.4375);
    return { progress, remaining, daysLeft, monthlyPace: remaining / monthsLeft, reached: remaining === 0 };
  };

  // A goal pinned from the sidebar panel focuses the hero and chart. Without a
  // pin the metric band follows the most urgent goal that is still open, so
  // adding a long-range goal never hides the next milestone.
  const pinnedGoal = pinnedGoalId ? sortedGoals.find((goal) => goal.id === pinnedGoalId) ?? null : null;
  const focusGoal = pinnedGoal ?? sortedGoals.find((goal) => currentValue < goal.targetValue) ?? sortedGoals.at(-1) ?? null;
  const chartGoals = useMemo(() => pinnedGoal ? [pinnedGoal] : sortedGoals, [pinnedGoal, sortedGoals]);
  const focusStats = focusGoal ? goalStats(focusGoal) : null;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: draft.id ?? undefined,
          name: draft.name.trim(),
          targetValue: Number(draft.targetValue),
          targetDate: draft.targetDate,
        }),
      });
      const data = await response.json() as { id?: string; error?: string };
      if (!response.ok || !data.id) throw new Error(data.error ?? "Could not save goal");
      const saved: Goal = { id: data.id, name: draft.name.trim(), targetValue: Number(draft.targetValue), targetDate: draft.targetDate };
      setStoredGoals(draft.id ? goals.map((goal) => goal.id === saved.id ? saved : goal) : [...goals, saved]);
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (goal: Goal) => {
    setDeletingId(goal.id);
    setError("");
    try {
      const response = await fetch(`/api/goals?id=${encodeURIComponent(goal.id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Could not delete goal");
      setStoredGoals(goals.filter((item) => item.id !== goal.id));
      if (pinnedGoalId === goal.id) setPinnedGoal(null);
      if (draft?.id === goal.id) setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDeletingId(null);
    }
  };

  const startAdd = () => {
    setDraft({ id: null, name: "", targetValue: "", targetDate: defaultTargetDate() });
    setError("");
  };

  const startEdit = (goal: Goal) => {
    setDraft({ id: goal.id, name: goal.name, targetValue: String(goal.targetValue), targetDate: goal.targetDate });
    setError("");
  };

  const allHistory = useMemo(() => {
    const byDate = new Map(history.map((row) => [row.date, row.value]));
    if (currentValue > 0) byDate.set(todayISODate(), currentValue);
    return Array.from(byDate, ([date, value]) => ({ date, value })).sort((a, b) => a.date.localeCompare(b.date));
  }, [history, currentValue]);
  const chartRows = useMemo(() => filterByRange(allHistory, range).map((row) => {
    const entry: GoalChartRow = { date: row.date, value: row.value };
    for (const goal of sortedGoals) entry[goal.id] = pctOf(row.value, goal.targetValue);
    return entry;
  }), [allHistory, range, sortedGoals]);
  const chartMax = useMemo(() => {
    if (!chartGoals.length) return 100;
    let max = 100;
    for (const row of chartRows) {
      for (const goal of chartGoals) max = Math.max(max, Number(row[goal.id] ?? 0));
    }
    return Math.ceil(max / 10) * 10;
  }, [chartGoals, chartRows]);

  const firstChartGoal = chartGoals.at(0);
  const primaryChartColor = firstChartGoal ? goalColor(sortedGoals.findIndex((goal) => goal.id === firstChartGoal.id)) : FALLBACK_COLOR;
  const startRow = chartRows.at(0);
  const endRow = chartRows.at(-1);
  const periodChange = startRow && endRow && chartRows.length > 1 ? endRow.value - startRow.value : null;
  const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(dateFormat, { day: "numeric", month: "short", year: "numeric" });
  const rangeLabel = range === "MAX" ? "All" : range;
  const changeLabel = periodChange === null ? "—" : fmtSignedGBP(periodChange);
  const changeTone = signedTone(periodChange, "positive");
  const editingNew = draft?.id === null;
  const chartTitle = focusGoal ? "Progress over time" : "Value over time";

  // Shared by the inline card and the expanded dialog so both plots stay
  // identical; only the height and the gradient id differ per surface.
  const renderChart = (heightClass: string, fillId: string) => (
    <>
      {sortedGoals.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-2">
          {sortedGoals.map((goal) => {
            const color = goalColor(sortedGoals.findIndex((entry) => entry.id === goal.id));
            const progress = pctOf(currentValue, goal.targetValue);
            const pinned = pinnedGoal?.id === goal.id;
            return (
              <button
                key={goal.id}
                type="button"
                onClick={() => setPinnedGoal(pinned ? null : goal.id)}
                aria-pressed={pinned}
                title={pinned ? "Show all goals" : `Focus ${goal.name}`}
                className={`inline-flex min-w-0 items-center gap-1.5 rounded-full px-1.5 py-0.5 transition-colors hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 ${pinnedGoal && !pinned ? "opacity-40 hover:opacity-80" : ""}`}
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                <span className="max-w-[220px] truncate text-[11px] text-zinc-400" title={goal.name}>{goal.name}</span>
                <span className="text-[11px] tabular-nums text-zinc-400">{progress.toFixed(1)}%</span>
              </button>
            );
          })}
        </div>
      )}
      {chartRows.length > 0 ? (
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
                <XAxis dataKey="date" tickFormatter={chartDateLabel} minTickGap={28} tick={{ fontSize: 11, fill: "#8b8b94" }} axisLine={false} tickLine={false} />
                <YAxis
                  domain={chartGoals.length ? [0, chartMax] : ["auto", "auto"]}
                  tickFormatter={(value: number) => chartGoals.length ? `${value}%` : fmtGBP(value)}
                  tick={{ fontSize: 11, fill: "#8b8b94" }}
                  axisLine={false}
                  tickLine={false}
                  width={chartGoals.length ? 48 : 64}
                />
                <Tooltip
                  labelFormatter={(label) => shortDate(label as string)}
                  formatter={(value, name) => chartGoals.length
                    ? [`${Number(value).toFixed(1)}%`, String(name)]
                    : [fmtGBP(Number(value)), "Portfolio value"]}
                  contentStyle={{ background: "#18181b", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, color: "#fff" }}
                />
                {chartGoals.length > 0 && <ReferenceLine y={100} stroke="rgba(161,161,170,0.5)" strokeDasharray="5 5" label={{ value: "Target", fill: "#8b8b94", fontSize: 11, position: "insideTopRight" }} />}
                {chartGoals.length > 0 ? chartGoals.map((goal) => {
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
                }) : (
                  <Area type="monotone" dataKey="value" name="Portfolio value" stroke={FALLBACK_COLOR} fill={`url(#${fillId})`} strokeWidth={2} dot={chartRows.length === 1 ? { r: 4, fill: FALLBACK_COLOR } : false} activeDot={{ r: 5, fill: FALLBACK_COLOR, stroke: "#09090b", strokeWidth: 2 }} />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
          {chartRows.length === 1 && (
            <p className="mt-3 text-[11px] text-zinc-400">First snapshot saved. Progress will build from here.</p>
          )}
        </>
      ) : (
        <div className={`${heightClass} flex flex-col items-center justify-center gap-2 text-center`}>
          <TrendingUp className="h-5 w-5 text-zinc-400" />
          <p className="text-sm text-zinc-400">History builds as your portfolio updates.</p>
        </div>
      )}
    </>
  );

  return (
    <div className="space-y-8">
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
                {focusGoal && focusStats ? `${Math.min(focusStats.progress, 999).toFixed(1)}%` : fmtGBP(currentValue)}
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
            focusGoal
              ? <>{fmtGBP(currentValue)} of {fmtGBP(focusGoal.targetValue)}{goals.length > 1 ? ` · ${goals.length} goals` : ""}</>
              : "As of today"
          }
        />

        {focusGoal && focusStats ? (
          <>
            <Metric
              position="middle"
              label="Portfolio value"
              value={fmtGBP(currentValue)}
              sub={periodChange === null ? "No period change yet" : `${changeLabel} over ${rangeLabel}`}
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
              value={focusStats.reached || focusStats.daysLeft === 0 ? "—" : fmtGBP(focusStats.monthlyPace)}
              tone={focusStats.reached || focusStats.daysLeft === 0 ? "text-zinc-400" : "text-white"}
              sub={focusStats.reached
                ? "Complete"
                : focusStats.daysLeft === 0
                  ? focusGoal.targetDate < todayISODate() ? "Target date passed" : "Due today"
                  : `${focusStats.daysLeft} days left`}
            />
          </>
        ) : (
          <>
            <Metric
              position="middle"
              label={`Change · ${rangeLabel}`}
              value={changeLabel}
              tone={changeTone}
              sub={periodChange === null || !startRow ? "More history needed" : `Since ${shortDate(startRow.date)}`}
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
          <CardTitle className="min-w-0 truncate text-[15px] font-medium text-white">{chartTitle}</CardTitle>
          <div className="flex items-center gap-2">
            <ChartRangeSelector range={range} onRangeChange={setRange} maxLabel="All" segmented />
            <button type="button" onClick={() => setExpanded(true)} aria-label="Expand chart" className="rounded-full p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white">
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </CardHeader>
        <CardContent>
          {renderChart("h-[320px] sm:h-[400px]", "goalProgressFill0")}
        </CardContent>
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

      <section aria-labelledby="goals-heading" className="space-y-4">
        <SectionHeading
          id="goals-heading"
          title="Goal targets"
          meta={sortedGoals.length ? plural(sortedGoals.length, "goal") : "None set"}
          divider
          spacing="tight"
          action={!draft && sortedGoals.length > 0 && (
            <Button variant="ghost" size="sm" className="rounded-full px-3 text-zinc-400 hover:bg-white/[0.05] hover:text-white" onClick={startAdd}>
              <Plus className="h-3.5 w-3.5" /> Add goal
            </Button>
          )}
        />

        {editingNew && (
          <GoalEditor draft={draft} saving={saving} onChange={setDraft} onSubmit={(event) => void save(event)} onCancel={() => { setDraft(null); setError(""); }} />
        )}

        {sortedGoals.length === 0 && !editingNew ? (
          <div className="flex flex-col items-start gap-3 border-b border-white/[0.06] py-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm text-zinc-400">No goals yet.</p>
              <p className="mt-1 text-xs text-zinc-400">Set one or more targets and track progress toward each.</p>
            </div>
            <Button size="sm" className="rounded-full bg-white px-3.5 text-black hover:bg-zinc-200" onClick={startAdd}>
              <Plus className="h-3.5 w-3.5" /> Add a goal
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.05]">
            {sortedGoals.map((goal, index) => {
              if (draft?.id === goal.id) {
                return (
                  <li key={goal.id}>
                    <GoalEditor draft={draft} saving={saving} onChange={setDraft} onSubmit={(event) => void save(event)} onCancel={() => { setDraft(null); setError(""); }} />
                  </li>
                );
              }
              const color = goalColor(index);
              const stats = goalStats(goal);
              return (
                <li key={goal.id} className="grid gap-x-6 gap-y-3 py-4 lg:grid-cols-[minmax(0,1fr)_120px_140px_110px_auto] lg:items-center">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                      <p className="truncate text-sm text-white" title={goal.name}>{goal.name}</p>
                      <span className={`ml-auto shrink-0 text-xs tabular-nums ${stats.reached ? "text-emerald-400" : "text-zinc-400"}`}>{Math.min(stats.progress, 999).toFixed(1)}%</span>
                    </div>
                    <ProgressBar value={stats.progress} label={`${goal.name} progress`} color={color} className="mt-2" />
                    <p className="mt-2 text-[11px] tabular-nums text-zinc-400">
                      {fmtGBP(currentValue)} of {fmtGBP(goal.targetValue)}
                      {stats.reached ? " · Reached" : stats.daysLeft === 0 ? " · Target date passed" : ` · ${stats.daysLeft} days left`}
                    </p>
                  </div>
                  <div className="hidden lg:block">
                    <p className={METRIC_LABEL}>Target</p>
                    <p className="mt-1 text-sm tabular-nums text-zinc-300">{fmtGBP(goal.targetValue)}</p>
                  </div>
                  <div>
                    <p className={METRIC_LABEL}>By</p>
                    <p className="mt-1 text-sm text-zinc-300">{shortDate(goal.targetDate)}</p>
                  </div>
                  <div className="hidden lg:block">
                    <p className={METRIC_LABEL}>Pace</p>
                    <p className={`mt-1 text-sm tabular-nums ${stats.reached ? "text-emerald-400" : "text-zinc-300"}`}>{stats.reached ? "Reached" : stats.daysLeft === 0 ? "—" : `${fmtGBP(stats.monthlyPace)}/mo`}</p>
                  </div>
                  <div className="flex items-center gap-1 lg:justify-end">
                    <Button variant="ghost" size="icon-sm" aria-label={`Edit ${goal.name}`} title="Edit goal" className="text-zinc-400 hover:bg-white/[0.05] hover:text-white" onClick={() => startEdit(goal)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={`Remove ${goal.name}`} title="Remove goal" className="text-zinc-400 hover:bg-white/[0.05] hover:text-red-300" onClick={() => void remove(goal)} disabled={deletingId === goal.id}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <p className="text-[11px] leading-relaxed text-zinc-400">Progress is measured against your total portfolio value. Monthly pace is a straight-line estimate and excludes investment returns.</p>
        {error && <p role="alert" className="text-xs text-amber-300">{error}</p>}
      </section>
    </div>
  );
}

function GoalEditor({ draft, saving, onChange, onSubmit, onCancel }: {
  draft: GoalDraft;
  saving: boolean;
  onChange: (draft: GoalDraft) => void;
  onSubmit: (event: React.FormEvent) => void;
  onCancel: () => void;
}) {
  const fieldId = draft.id ?? "new";
  return (
    <form onSubmit={onSubmit} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 sm:p-5">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_auto] xl:items-end">
        <div className="space-y-1.5">
          <Label htmlFor={`goal-name-${fieldId}`}>Goal name</Label>
          <Input id={`goal-name-${fieldId}`} value={draft.name} maxLength={64} onChange={(event) => onChange({ ...draft, name: event.target.value })} placeholder="e.g. House deposit" required minLength={2} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`goal-value-${fieldId}`}>Target amount (£)</Label>
          <Input id={`goal-value-${fieldId}`} type="number" min="1" step="any" value={draft.targetValue} onChange={(event) => onChange({ ...draft, targetValue: event.target.value })} placeholder="50,000" required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`goal-date-${fieldId}`}>Target date</Label>
          <Input id={`goal-date-${fieldId}`} type="date" min={todayISODate()} value={draft.targetDate} onChange={(event) => onChange({ ...draft, targetDate: event.target.value })} required />
        </div>
        <div className="flex gap-2 md:col-span-2 xl:col-span-1">
          <Button className="flex-1 xl:flex-none" type="submit" disabled={saving}>{saving ? "Saving…" : draft.id ? "Save changes" : "Add goal"}</Button>
          <Button variant="ghost" type="button" onClick={onCancel}>Cancel</Button>
        </div>
      </div>
    </form>
  );
}
