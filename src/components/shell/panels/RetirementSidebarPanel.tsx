"use client";

import { useMemo } from "react";
import { CalendarRange, ChevronRight, Coins, Landmark, Percent, PiggyBank, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fmtGBP } from "@/lib/format";
import { projectRetirement, retirementPlanError, type RetirementPlan } from "@/lib/retirement";
import { cn } from "@/lib/utils";
import {
  PANEL_SELECTED_ROW_CLASS,
  PanelEmpty,
  PanelNote,
  PanelRailButton,
  PanelRowButton,
  PanelSection,
  PanelTop,
} from "@/components/shell/panel-ui";

type JumpRow = {
  targetId: string;
  label: string;
  value: string;
  icon: typeof CalendarRange;
};

function percent(value: number) {
  return `${Number((value * 100).toFixed(1))}%`;
}

export function RetirementSidebarPanel({
  plan,
  currentValue,
  onJump,
  query,
  onClearQuery,
  rail = false,
}: {
  plan: RetirementPlan;
  currentValue: number;
  onJump: (targetId: string) => void;
  /** Search text from the shared sidebar search slot. */
  query: string;
  onClearQuery: () => void;
  rail?: boolean;
}) {
  const planError = retirementPlanError(plan);
  const projection = useMemo(
    () => projectRetirement({ ...plan, currentPot: Math.max(0, currentValue) }),
    [plan, currentValue],
  );
  const incomeLabel = planError ?? `Retire at ${plan.retireAge} · ${fmtGBP(Math.round(projection.withdrawalMonthlyToday))}/mo`;

  const rows: JumpRow[] = [
    {
      targetId: "retirement-timeline",
      label: "Timeline",
      value: `${plan.currentAge} → ${plan.retireAge} → ${plan.planToAge}`,
      icon: CalendarRange,
    },
    {
      targetId: "retirement-contributions",
      label: "Contributions",
      value: `${fmtGBP(Math.round(plan.monthlyContribution))}/mo`,
      icon: Coins,
    },
    {
      targetId: "retirement-assumptions",
      label: "Assumptions",
      value: `${percent(plan.growthRate)} · ${percent(plan.inflationRate)} · ${percent(plan.withdrawalRate)}`,
      icon: Percent,
    },
    {
      targetId: "retirement-state-pension-group",
      label: "State Pension",
      value: plan.includeStatePension ? "On" : "Off",
      icon: Landmark,
    },
    {
      targetId: "retirement-target",
      label: "Target income",
      value: plan.targetIncomeMonthly != null ? `${fmtGBP(Math.round(plan.targetIncomeMonthly))}/mo` : "Not set",
      icon: Target,
    },
  ];

  const needle = query.trim().toLowerCase();
  const visibleRows = needle === ""
    ? rows
    : rows.filter((row) =>
      row.label.toLowerCase().includes(needle)
      || row.value.toLowerCase().includes(needle)
      || row.targetId.toLowerCase().includes(needle));

  if (rail) {
    return (
      <div className="mt-3 flex flex-col items-center gap-1.5">
        {rows.map((row) => {
          const Icon = row.icon;
          return (
            <PanelRailButton key={row.targetId} title={`${row.label} — ${row.value}`} onClick={() => onJump(row.targetId)}>
              <Icon className="h-4 w-4" />
            </PanelRailButton>
          );
        })}
      </div>
    );
  }

  return (
    <div>
      <PanelTop title="Retirement" meta="Plan & assumptions" />

      <PanelSection first label="Plan" meta="Base">
        <div className={cn("flex items-center gap-2 rounded-lg px-2 py-2", PANEL_SELECTED_ROW_CLASS)}>
          <PiggyBank className="h-4 w-4 shrink-0 text-zinc-300" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-medium text-white">Base plan</span>
            <span className={cn("mt-0.5 block truncate text-[10px]", planError ? "text-amber-300" : "text-zinc-400")}>
              {incomeLabel}
            </span>
          </span>
        </div>
      </PanelSection>

      <PanelSection label="Plan inputs" meta={needle === "" ? "Jump to" : `${visibleRows.length} of ${rows.length}`}>
        {visibleRows.length === 0 ? (
          <PanelEmpty
            title={`No plan inputs match “${query.trim()}”`}
            description="Try timeline, contributions, growth or pension."
            action={<Button variant="ghost" size="sm" onClick={onClearQuery}>Clear search</Button>}
          />
        ) : visibleRows.map((row) => {
          const Icon = row.icon;
          return (
            <PanelRowButton
              key={row.targetId}
              onClick={() => onJump(row.targetId)}
              aria-label={`Jump to ${row.label}`}
              className="py-1.5"
            >
              <Icon className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-200">{row.label}</span>
              <span className="shrink-0 text-[11px] tabular-nums text-zinc-400">{row.value}</span>
              <ChevronRight className="h-3 w-3 shrink-0 text-zinc-600" aria-hidden="true" />
            </PanelRowButton>
          );
        })}
      </PanelSection>

      <PanelNote>
        Values update as you change the plan. Pick a row to jump straight to that input; changes save automatically.
      </PanelNote>
    </div>
  );
}
