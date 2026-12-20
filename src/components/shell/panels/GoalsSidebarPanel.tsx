"use client";

import { useMemo, useState, type FormEvent } from "react";
import { Pencil, Plus, Target, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fmtGBP, pctOf, plural, todayISODate } from "@/lib/format";
import { setStoredGoals, useStoredGoals } from "@/lib/goals-store";
import { useGoalFocus } from "@/lib/goal-focus";
import { usePalette } from "@/lib/palette";
import type { Goal } from "@/lib/store";
import { cn } from "@/lib/utils";
import {
  PanelEmpty,
  PanelNote,
  PanelRailButton,
  PanelRowButton,
  PanelSection,
  PanelSkeleton,
  PanelTop,
} from "@/components/shell/panel-ui";

const EMPTY_GOALS: Goal[] = [];
const FALLBACK_COLOR = "#34d399";

function sortGoals(goals: Goal[]) {
  return [...goals].sort(
    (a, b) => a.targetDate.localeCompare(b.targetDate) || a.name.localeCompare(b.name),
  );
}

function defaultTargetDate() {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() + 1);
  return date.toISOString().slice(0, 10);
}

function shortDate(iso: string, dateFormat: string) {
  const date = new Date(`${iso}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString(dateFormat, { day: "numeric", month: "short", year: "numeric" });
}

function GoalRing({ progress, color }: { progress: number; color: string }) {
  const radius = 14;
  const circumference = 2 * Math.PI * radius;
  const fraction = Math.min(Math.max(progress, 0), 100) / 100;
  return (
    <svg className="h-6 w-6 shrink-0" viewBox="0 0 36 36" aria-hidden="true">
      <circle
        cx="18"
        cy="18"
        r={radius}
        fill="none"
        stroke="rgba(255,255,255,0.09)"
        strokeWidth="4"
      />
      <circle
        cx="18"
        cy="18"
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={`${circumference} ${circumference}`}
        strokeDashoffset={circumference * (1 - fraction)}
        transform="rotate(-90 18 18)"
      />
    </svg>
  );
}

export function GoalsSidebarPanel({
  initialGoals,
  currentValue,
  dateFormat,
  onNavigate,
  query,
  onClearQuery,
  rail = false,
}: {
  initialGoals?: Goal[];
  currentValue: number;
  dateFormat: string;
  onNavigate?: () => void;
  /** Search text from the shared sidebar search slot. */
  query: string;
  onClearQuery: () => void;
  rail?: boolean;
}) {
  const storedGoals = useStoredGoals();
  const goals = storedGoals ?? initialGoals ?? null;
  const goalList = goals ?? EMPTY_GOALS;
  const { goalId: focusedId, focusGoal } = useGoalFocus();
  const palette = usePalette();
  const sorted = useMemo(() => sortGoals(goalList), [goalList]);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [targetDate, setTargetDate] = useState(defaultTargetDate);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [formError, setFormError] = useState("");

  const colorFor = (goal: Goal) => {
    const index = sorted.findIndex((entry) => entry.id === goal.id);
    if (palette.length === 0) return FALLBACK_COLOR;
    return palette[index % palette.length]?.value ?? FALLBACK_COLOR;
  };

  const needle = query.trim().toLowerCase();
  const filteredGoals =
    needle === ""
      ? sorted
      : sorted.filter(
          (goal) => goal.name.toLowerCase().includes(needle) || goal.targetDate.includes(needle),
        );
  const activeGoals = filteredGoals.filter((goal) => currentValue < goal.targetValue);
  const achievedGoals = filteredGoals.filter((goal) => currentValue >= goal.targetValue);

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setFormError("");
  };

  const openNew = () => {
    setFormOpen(true);
    setEditingId(null);
    setFormError("");
    setName("");
    setTarget("");
    setTargetDate(defaultTargetDate());
  };

  const openEdit = (goal: Goal) => {
    setFormOpen(true);
    setEditingId(goal.id);
    setFormError("");
    setName(goal.name);
    setTarget(String(goal.targetValue));
    setTargetDate(goal.targetDate);
  };

  const toggleForm = () => {
    if (formOpen) closeForm();
    else openNew();
  };

  const selectGoal = (goal: Goal) => {
    const next = focusedId === goal.id ? null : goal.id;
    focusGoal(next);
    if (next !== null) onNavigate?.();
  };

  const saveGoal = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    const numericTarget = Number(target);
    if (trimmed.length < 2) {
      setFormError("Give the goal a name (2+ characters).");
      return;
    }
    if (!Number.isFinite(numericTarget) || numericTarget <= 0) {
      setFormError("Enter a positive target amount.");
      return;
    }
    if (!targetDate || targetDate <= todayISODate()) {
      setFormError("Choose a future target date.");
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      const response = await fetch("/api/goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingId ?? undefined,
          name: trimmed,
          targetValue: numericTarget,
          targetDate,
        }),
      });
      const data: unknown = await response.json();
      const id =
        data && typeof data === "object" && "id" in data && typeof data.id === "string"
          ? data.id
          : null;
      const message =
        data && typeof data === "object" && "error" in data && typeof data.error === "string"
          ? data.error
          : null;
      if (!response.ok || !id) throw new Error(message ?? "Could not save goal");
      const saved: Goal = { id, name: trimmed, targetValue: numericTarget, targetDate };
      setStoredGoals(
        editingId
          ? goalList.map((goal) => (goal.id === saved.id ? saved : goal))
          : [...goalList, saved],
      );
      closeForm();
      onClearQuery();
      focusGoal(saved.id);
      onNavigate?.();
    } catch (cause: unknown) {
      setFormError(cause instanceof Error ? cause.message : "Could not save goal");
    } finally {
      setSaving(false);
    }
  };

  const removeGoal = async (goal: Goal) => {
    setDeletingId(goal.id);
    setFormError("");
    try {
      const response = await fetch(`/api/goals?id=${encodeURIComponent(goal.id)}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error("Could not delete goal");
      setStoredGoals(goalList.filter((item) => item.id !== goal.id));
      if (focusedId === goal.id) focusGoal(null);
      if (editingId === goal.id) closeForm();
    } catch (cause: unknown) {
      setFormError(cause instanceof Error ? cause.message : "Could not delete goal");
    } finally {
      setDeletingId(null);
    }
  };

  const renderGoalRow = (goal: Goal) => {
    const progress = pctOf(currentValue, goal.targetValue);
    const color = colorFor(goal);
    const selected = focusedId === goal.id;
    return (
      <div key={goal.id} className="group/row flex items-center gap-0.5">
        <PanelRowButton
          selected={selected}
          aria-pressed={selected}
          onClick={() => selectGoal(goal)}
          className="min-w-0 flex-1 py-2"
        >
          <GoalRing progress={progress} color={color} />
          <span className="min-w-0 flex-1">
            <span
              className={cn(
                "block truncate text-xs font-medium",
                selected ? "text-white" : "text-zinc-200",
              )}
            >
              {goal.name}
            </span>
            <span className="mt-0.5 block truncate text-[10px] tabular-nums text-zinc-500">
              {Math.min(progress, 999).toFixed(1)}% · {fmtGBP(currentValue)} of{" "}
              {fmtGBP(goal.targetValue)}
            </span>
          </span>
          <span className="shrink-0 text-right text-[10px] tabular-nums leading-tight text-zinc-500">
            {shortDate(goal.targetDate, dateFormat)}
          </span>
        </PanelRowButton>
        <div className="flex shrink-0 items-center">
          <button
            type="button"
            onClick={() => openEdit(goal)}
            aria-label={`Edit ${goal.name}`}
            title="Edit goal"
            className="grid h-7 w-6 place-items-center rounded-md text-zinc-600 transition-colors hover:bg-white/[0.06] hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              void removeGoal(goal);
            }}
            disabled={deletingId === goal.id}
            aria-label={`Remove ${goal.name}`}
            title="Remove goal"
            className="grid h-7 w-6 place-items-center rounded-md text-zinc-600 transition-colors hover:bg-white/[0.06] hover:text-red-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  };

  if (rail) {
    return (
      <div className="mt-3 flex flex-col items-center gap-1.5">
        {sorted.map((goal) => {
          const color = colorFor(goal);
          const progress = pctOf(currentValue, goal.targetValue);
          return (
            <PanelRailButton
              key={goal.id}
              title={`${goal.name} — ${Math.min(progress, 999).toFixed(0)}%`}
              active={focusedId === goal.id}
              onClick={() => {
                focusGoal(focusedId === goal.id ? null : goal.id);
              }}
            >
              <Target className="h-4 w-4" style={{ color }} />
            </PanelRailButton>
          );
        })}
      </div>
    );
  }

  return (
    <div>
      <PanelTop
        title="Goals"
        meta={goals !== null && goals.length > 0 ? plural(goals.length, "goal") : undefined}
        actions={
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggleForm}
            aria-label={formOpen ? "Close goal form" : "New goal"}
            aria-expanded={formOpen}
            title={formOpen ? "Close" : "New goal"}
            className={
              formOpen
                ? "bg-white/10 text-white hover:bg-white/15"
                : "text-zinc-400 hover:text-white"
            }
          >
            {formOpen ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          </Button>
        }
      />

      {formOpen && (
        <form
          onSubmit={(event) => {
            void saveGoal(event);
          }}
          className="mb-3 space-y-2.5 rounded-xl border border-white/[0.08] bg-white/[0.025] p-2.5"
        >
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
            {editingId !== null ? "Edit goal" : "New goal"}
          </p>
          <div className="space-y-1">
            <Label htmlFor="sidebar-goal-name" className="text-[11px]">
              Goal name
            </Label>
            <Input
              id="sidebar-goal-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. House deposit"
              maxLength={64}
              autoFocus
              className="h-8 border-white/10 bg-white/[0.04] text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor="sidebar-goal-value" className="text-[11px]">
                Target (£)
              </Label>
              <Input
                id="sidebar-goal-value"
                type="number"
                min="1"
                step="any"
                value={target}
                onChange={(event) => setTarget(event.target.value)}
                placeholder="50,000"
                className="h-8 border-white/10 bg-white/[0.04] text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="sidebar-goal-date" className="text-[11px]">
                Target date
              </Label>
              <Input
                id="sidebar-goal-date"
                type="date"
                min={todayISODate()}
                value={targetDate}
                onChange={(event) => setTargetDate(event.target.value)}
                className="h-8 border-white/10 bg-white/[0.04] text-xs"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-1.5">
            <Button variant="ghost" size="sm" type="button" onClick={closeForm}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? "Saving…" : editingId !== null ? "Save goal" : "Add goal"}
            </Button>
          </div>
        </form>
      )}

      {formError && (
        <p role="alert" className="mb-2 px-1 text-[10px] leading-snug text-amber-300">
          {formError}
        </p>
      )}

      {goals === null ? (
        <PanelSection first label="Goals">
          <PanelSkeleton rows={2} variant="goal" />
        </PanelSection>
      ) : sorted.length === 0 ? (
        <PanelSection first label="Goals">
          <PanelEmpty
            title="No goals yet"
            description="Set a target and track progress toward it against your total portfolio."
            action={
              <Button variant="ghost" size="sm" onClick={openNew}>
                <Plus className="h-3.5 w-3.5" />
                Add a goal
              </Button>
            }
          />
        </PanelSection>
      ) : filteredGoals.length === 0 ? (
        <PanelSection first label="Goals">
          <PanelEmpty
            title={`No goals match “${query.trim()}”`}
            description="Try another goal name or target year."
            action={
              <Button variant="ghost" size="sm" onClick={onClearQuery}>
                Clear search
              </Button>
            }
          />
        </PanelSection>
      ) : (
        <>
          {activeGoals.length > 0 && (
            <PanelSection first label="Active" meta={String(activeGoals.length)}>
              {activeGoals.map(renderGoalRow)}
            </PanelSection>
          )}
          {achievedGoals.length > 0 && (
            <PanelSection
              first={activeGoals.length === 0}
              label="Achieved"
              meta={String(achievedGoals.length)}
            >
              {achievedGoals.map(renderGoalRow)}
            </PanelSection>
          )}
        </>
      )}

      <PanelNote>
        Select a goal to focus the chart and summary. Use the row actions or + to edit, remove or
        add goals.
      </PanelNote>
    </div>
  );
}
