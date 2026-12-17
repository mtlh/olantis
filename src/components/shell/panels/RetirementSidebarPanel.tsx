"use client";

import { useMemo } from "react";
import { CalendarRange, Coins, Landmark, Percent, PiggyBank, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SegmentedControl } from "@/components/shared/SegmentedControl";
import { fmtGBP } from "@/lib/format";
import { projectRetirement, retirementPlanError, type RetirementPlan } from "@/lib/retirement";
import { statePensionMonthly } from "@/lib/retirement-rules";
import { cn } from "@/lib/utils";
import {
  PANEL_SELECTED_ROW_CLASS,
  PanelEmpty,
  PanelNote,
  PanelRailButton,
  PanelSection,
  PanelTop,
} from "@/components/shell/panel-ui";

function percent(value: number) {
  return `${Number((value * 100).toFixed(1))}%`;
}

const FIELD_LABEL_CLASS = "text-[10px] font-normal text-zinc-400";
const FIELD_INPUT_CLASS = "mt-1 h-8 border-white/10 bg-white/[0.04] px-2 text-xs tabular-nums";

export function RetirementSidebarPanel({
  plan,
  currentValue,
  onPlanChange,
  saveHint,
  saveError,
  query,
  onClearQuery,
  onExpand,
  rail = false,
}: {
  plan: RetirementPlan;
  currentValue: number;
  onPlanChange: (patch: Partial<RetirementPlan>) => void;
  saveHint: string;
  saveError: string;
  /** Search text from the shared sidebar search slot. */
  query: string;
  onClearQuery: () => void;
  /** Expand the collapsed rail so the inline inputs are reachable. */
  onExpand: () => void;
  rail?: boolean;
}) {
  const planError = retirementPlanError(plan);
  const projection = useMemo(
    () => projectRetirement({ ...plan, currentPot: Math.max(0, currentValue) }),
    [plan, currentValue],
  );
  const incomeLabel = planError ?? `Retire at ${plan.retireAge} · ${fmtGBP(Math.round(projection.withdrawalMonthlyToday))}/mo`;
  const fullPension = statePensionMonthly(projection.ruleset);

  const needle = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(needle);
  const timelineVisible = needle === "" || matches(
    `timeline current age retire retirement plan to age ${plan.currentAge} ${plan.retireAge} ${plan.planToAge}`,
  );
  const contributionsVisible = needle === "" || matches(
    `contributions monthly contribution savings deposit ${Math.round(plan.monthlyContribution)}`,
  );
  const assumptionsVisible = needle === "" || matches(
    `assumptions growth return inflation withdrawal rate ${percent(plan.growthRate)} ${percent(plan.inflationRate)} ${percent(plan.withdrawalRate)}`,
  );
  const statePensionVisible = needle === "" || matches(
    `state pension ${plan.includeStatePension ? "on" : "off"} ${fmtGBP(Math.round(plan.statePensionMonthly ?? fullPension))}`,
  );
  const targetVisible = needle === "" || matches(
    `target income ${plan.targetIncomeMonthly != null ? `${Math.round(plan.targetIncomeMonthly)}` : "not set optional"}`,
  );
  const visibleGroups = [
    timelineVisible,
    contributionsVisible,
    assumptionsVisible,
    statePensionVisible,
    targetVisible,
  ].filter(Boolean).length;

  const rangeField = (
    id: string,
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    onChange: (next: number) => void,
  ) => (
    <div>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id} className={FIELD_LABEL_CLASS}>{label}</Label>
        <span className="text-[11px] tabular-nums text-zinc-200">{value}</span>
      </div>
      <input
        id={id}
        type="range"
        className="mt-1 w-full accent-emerald-400"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );

  const groupHeading = (label: string, Icon: typeof CalendarRange) => (
    <div className="flex items-center gap-1.5">
      <Icon className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
      <span className="text-[11px] font-medium text-zinc-200">{label}</span>
    </div>
  );

  const railGroups = [
    {
      key: "timeline",
      icon: CalendarRange,
      title: `Timeline — ${plan.currentAge} → ${plan.retireAge} → ${plan.planToAge}`,
    },
    {
      key: "contributions",
      icon: Coins,
      title: `Contributions — ${fmtGBP(Math.round(plan.monthlyContribution))}/mo`,
    },
    {
      key: "assumptions",
      icon: Percent,
      title: `Assumptions — ${percent(plan.growthRate)} · ${percent(plan.inflationRate)} · ${percent(plan.withdrawalRate)}`,
    },
    {
      key: "state-pension",
      icon: Landmark,
      title: `State Pension — ${plan.includeStatePension ? "On" : "Off"}`,
    },
    {
      key: "target",
      icon: Target,
      title: `Target income — ${plan.targetIncomeMonthly != null ? `${fmtGBP(Math.round(plan.targetIncomeMonthly))}/mo` : "Not set"}`,
    },
  ];

  if (rail) {
    return (
      <div className="mt-3 flex flex-col items-center gap-1.5">
        {railGroups.map((group) => {
          const Icon = group.icon;
          return (
            <PanelRailButton key={group.key} title={`${group.title}. Expand sidebar to edit.`} onClick={onExpand}>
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

      <PanelSection
        label="Plan inputs"
        meta={needle === "" ? (saveError ? "Not saved" : saveHint || "Autosaves") : `${visibleGroups} of 5`}
      >
        {visibleGroups === 0 ? (
          <PanelEmpty
            title={`No plan inputs match “${query.trim()}”`}
            description="Try timeline, contributions, growth or pension."
            action={<Button variant="ghost" size="sm" onClick={onClearQuery}>Clear search</Button>}
          />
        ) : (
          <div className="space-y-4 px-1 pt-1">
            {timelineVisible && (
              <div className="space-y-2.5">
                {groupHeading("Timeline", CalendarRange)}
                {rangeField("sidebar-retirement-current-age", "Current age", plan.currentAge, 18, 90, 1, (value) => onPlanChange({ currentAge: Math.round(value) }))}
                {rangeField("sidebar-retirement-retire-age", "Retire at", plan.retireAge, 30, 90, 1, (value) => onPlanChange({ retireAge: Math.round(value) }))}
                {rangeField("sidebar-retirement-plan-to", "Plan to age", plan.planToAge, 50, 100, 1, (value) => onPlanChange({ planToAge: Math.round(value) }))}
              </div>
            )}

            {contributionsVisible && (
              <div className="space-y-1.5 border-t border-white/[0.06] pt-3 first:border-t-0 first:pt-0">
                {groupHeading("Contributions", Coins)}
                <Label htmlFor="sidebar-retirement-contribution" className={FIELD_LABEL_CLASS}>
                  Monthly contribution (£)
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="sidebar-retirement-contribution"
                    type="number"
                    min="0"
                    step="50"
                    className="h-8 w-24 border-white/10 bg-white/[0.04] px-2 text-xs tabular-nums"
                    value={plan.monthlyContribution === 0 ? "" : plan.monthlyContribution}
                    placeholder="0"
                    onChange={(event) => onPlanChange({ monthlyContribution: event.target.value === "" ? 0 : Number(event.target.value) })}
                  />
                  <input
                    type="range"
                    aria-label="Monthly contribution slider"
                    className="min-w-0 flex-1 accent-emerald-400"
                    min={0}
                    max={3000}
                    step={50}
                    value={Math.min(plan.monthlyContribution, 3000)}
                    onChange={(event) => onPlanChange({ monthlyContribution: Number(event.target.value) })}
                  />
                </div>
              </div>
            )}

            {assumptionsVisible && (
              <div className="space-y-1.5 border-t border-white/[0.06] pt-3 first:border-t-0 first:pt-0">
                {groupHeading("Assumptions", Percent)}
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <Label htmlFor="sidebar-retirement-growth" className={FIELD_LABEL_CLASS}>Growth %</Label>
                    <Input
                      id="sidebar-retirement-growth"
                      type="number"
                      min="-5"
                      max="15"
                      step="0.5"
                      className={FIELD_INPUT_CLASS}
                      value={Number((plan.growthRate * 100).toFixed(1))}
                      onChange={(event) => onPlanChange({ growthRate: Number(event.target.value) / 100 })}
                    />
                  </div>
                  <div>
                    <Label htmlFor="sidebar-retirement-inflation" className={FIELD_LABEL_CLASS}>Inflation %</Label>
                    <Input
                      id="sidebar-retirement-inflation"
                      type="number"
                      min="0"
                      max="10"
                      step="0.5"
                      className={FIELD_INPUT_CLASS}
                      value={Number((plan.inflationRate * 100).toFixed(1))}
                      onChange={(event) => onPlanChange({ inflationRate: Number(event.target.value) / 100 })}
                    />
                  </div>
                  <div>
                    <Label htmlFor="sidebar-retirement-withdrawal" className={FIELD_LABEL_CLASS} title="Withdrawal rate (%/yr)">
                      Withdrawal %
                    </Label>
                    <Input
                      id="sidebar-retirement-withdrawal"
                      type="number"
                      min="0"
                      max="20"
                      step="0.1"
                      aria-label="Withdrawal rate (% per year)"
                      className={FIELD_INPUT_CLASS}
                      value={Number((plan.withdrawalRate * 100).toFixed(1))}
                      onChange={(event) => onPlanChange({ withdrawalRate: Number(event.target.value) / 100 })}
                    />
                  </div>
                </div>
              </div>
            )}

            {statePensionVisible && (
              <div className="space-y-2 border-t border-white/[0.06] pt-3 first:border-t-0 first:pt-0">
                <div className="flex items-center justify-between gap-2">
                  {groupHeading("State Pension", Landmark)}
                  <SegmentedControl<"on" | "off">
                    ariaLabel="Include State Pension"
                    value={plan.includeStatePension ? "on" : "off"}
                    onChange={(value) => onPlanChange({ includeStatePension: value === "on" })}
                    options={[
                      { value: "on", label: "On" },
                      { value: "off", label: "Off" },
                    ]}
                  />
                </div>
                {plan.includeStatePension && (
                  <>
                    <div>
                      <Label htmlFor="sidebar-retirement-state-pension" className={FIELD_LABEL_CLASS}>
                        State Pension (£/mo)
                      </Label>
                      <Input
                        id="sidebar-retirement-state-pension"
                        type="number"
                        min="0"
                        step="10"
                        className={FIELD_INPUT_CLASS}
                        value={plan.statePensionMonthly ?? ""}
                        placeholder={fmtGBP(Math.round(fullPension))}
                        onChange={(event) => onPlanChange({ statePensionMonthly: event.target.value === "" ? null : Number(event.target.value) })}
                      />
                    </div>
                    <p className="text-[10px] leading-snug text-zinc-500">
                      {projection.ruleset.label} full rate from age {projection.ruleset.statePensionAge}. Leave blank for the full rate.
                      {plan.statePensionMonthly != null && (
                        <button
                          type="button"
                          className="ml-1 text-zinc-300 underline-offset-2 hover:underline"
                          onClick={() => onPlanChange({ statePensionMonthly: null })}
                        >
                          Use full rate
                        </button>
                      )}
                    </p>
                  </>
                )}
              </div>
            )}

            {targetVisible && (
              <div className="space-y-1.5 border-t border-white/[0.06] pt-3 first:border-t-0 first:pt-0">
                {groupHeading("Target income", Target)}
                <div>
                  <Label htmlFor="sidebar-retirement-target" className={FIELD_LABEL_CLASS}>
                    Target income (£/mo, today’s money)
                  </Label>
                  <Input
                    id="sidebar-retirement-target"
                    type="number"
                    min="0"
                    step="50"
                    className={FIELD_INPUT_CLASS}
                    value={plan.targetIncomeMonthly ?? ""}
                    placeholder="Optional"
                    onChange={(event) => onPlanChange({ targetIncomeMonthly: event.target.value === "" ? null : Number(event.target.value) })}
                  />
                </div>
              </div>
            )}

            {planError && <p role="alert" className="text-[10px] leading-snug text-amber-300">{planError}</p>}
            {saveError && <p role="alert" className="text-[10px] leading-snug text-amber-300">{saveError}</p>}
          </div>
        )}
      </PanelSection>

      <PanelNote>
        Changes update the projection and save automatically. Your current pot is read live from your workspace.
      </PanelNote>
    </div>
  );
}
