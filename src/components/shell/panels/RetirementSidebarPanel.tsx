"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  CalendarRange,
  Check,
  Coins,
  Copy,
  Landmark,
  Pencil,
  Percent,
  PiggyBank,
  Plus,
  Target,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SegmentedControl } from "@/components/shared/SegmentedControl";
import { fmtRoundGBP } from "@/lib/format";
import {
  normalizeRetirementPlanName,
  projectRetirement,
  retirementCurrentPot,
  retirementPlanError,
  type RetirementPlan,
  type RetirementPlanProfile,
} from "@/lib/retirement";
import { statePensionMonthly } from "@/lib/retirement-rules";
import { cn } from "@/lib/utils";
import {
  PanelEmpty,
  PanelNote,
  PanelRailButton,
  PanelRowButton,
  PanelSection,
  PanelTop,
} from "@/components/shell/panel-ui";

// Compact assumption labels trim a trailing ".0" ("5%"), while the projection
// figures keep one decimal.
function percent(value: number) {
  return `${Number((value * 100).toFixed(1))}%`;
}

const FIELD_LABEL_CLASS = "text-[10px] font-normal text-zinc-400";
const FIELD_INPUT_CLASS = "mt-1 h-8 border-white/10 bg-white/[0.04] px-2 text-xs tabular-nums";

/**
 * Percentage input that keeps its raw text while editing. Deriving the value
 * straight from the plan turned every clear into 0, so typing 6.5 afterwards
 * produced "06.5" and briefly autosaved a 0% assumption.
 */
function PercentField({
  id,
  label,
  value,
  min,
  max,
  step,
  title,
  ariaLabel,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  title?: string;
  ariaLabel?: string;
  onChange: (next: number) => void;
}) {
  const formatted = () => String(Number((value * 100).toFixed(1)));
  const [draft, setDraft] = useState(formatted);

  const commit = (text: string) => {
    const numeric = Number(text);
    if (text.trim() !== "" && Number.isFinite(numeric)) onChange(numeric / 100);
  };

  return (
    <div>
      <Label htmlFor={id} className={FIELD_LABEL_CLASS} title={title}>
        {label}
      </Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        aria-label={ariaLabel}
        className={FIELD_INPUT_CLASS}
        value={draft}
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          commit(next);
        }}
        onBlur={() => setDraft(formatted())}
      />
    </div>
  );
}

export function RetirementSidebarPanel({
  plans,
  currentValue,
  onPlanChange,
  onSelectPlan,
  onCreatePlan,
  onDuplicatePlan,
  onRenamePlan,
  onDeletePlan,
  saveHint,
  saveError,
  query,
  onClearQuery,
  onExpand,
  rail = false,
}: {
  plans: RetirementPlanProfile[];
  currentValue: number;
  onPlanChange: (patch: Partial<RetirementPlan>) => void;
  onSelectPlan: (id: string) => Promise<void>;
  onCreatePlan: (name: string) => Promise<unknown>;
  onDuplicatePlan: (id: string) => Promise<unknown>;
  onRenamePlan: (id: string, name: string) => Promise<unknown>;
  onDeletePlan: (id: string) => Promise<unknown>;
  saveHint: string;
  saveError: string;
  /** Search text from the shared sidebar search slot. */
  query: string;
  onClearQuery: () => void;
  /** Expand the collapsed rail so the inline inputs are reachable. */
  onExpand: () => void;
  rail?: boolean;
}) {
  const plan = plans.find((entry) => entry.isActive) ?? plans[0];
  const planError = retirementPlanError(plan);
  const projection = useMemo(
    () => projectRetirement({ ...plan, currentPot: retirementCurrentPot(currentValue) }),
    [plan, currentValue],
  );
  const incomeSummary = (age: number, withdrawalMonthly: number) =>
    `Retire at ${age} · ${fmtRoundGBP(withdrawalMonthly)}/mo`;
  const incomeLabel = planError ?? incomeSummary(plan.retireAge, projection.withdrawalMonthlyToday);
  const fullPension = statePensionMonthly(projection.ruleset);

  const [planFormOpen, setPlanFormOpen] = useState(false);
  const [planEditingId, setPlanEditingId] = useState<string | null>(null);
  const [planName, setPlanName] = useState("");
  const [planSaving, setPlanSaving] = useState(false);
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);
  const [planFormError, setPlanFormError] = useState("");

  const outcomeFor = (profile: RetirementPlanProfile) => {
    const error = retirementPlanError(profile);
    if (error) return { label: error, error: true };
    const result = projectRetirement({
      ...profile,
      currentPot: retirementCurrentPot(currentValue),
    });
    return {
      label: incomeSummary(profile.retireAge, result.withdrawalMonthlyToday),
      error: false,
    };
  };

  const resetPlanForm = () => {
    setPlanFormOpen(false);
    setPlanEditingId(null);
    setPlanName("");
    setPlanFormError("");
  };

  const togglePlanForm = () => {
    if (planFormOpen) resetPlanForm();
    else {
      setPlanFormOpen(true);
      setPlanEditingId(null);
      setPlanName("");
      setPlanFormError("");
    }
  };

  const openRename = (profile: RetirementPlanProfile) => {
    setPlanFormOpen(true);
    setPlanEditingId(profile.id);
    setPlanName(profile.name);
    setPlanFormError("");
  };

  const submitPlanForm = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = normalizeRetirementPlanName(planName);
    if (!trimmed) {
      setPlanFormError("Give the plan a name (2–40 characters).");
      return;
    }
    setPlanSaving(true);
    setPlanFormError("");
    try {
      if (planEditingId !== null) {
        await onRenamePlan(planEditingId, trimmed);
      } else {
        await onCreatePlan(trimmed);
        onClearQuery();
      }
      resetPlanForm();
    } catch (cause: unknown) {
      setPlanFormError(cause instanceof Error ? cause.message : "Could not save plan");
    } finally {
      setPlanSaving(false);
    }
  };

  const duplicatePlan = async (profile: RetirementPlanProfile) => {
    setBusyPlanId(profile.id);
    setPlanFormError("");
    try {
      await onDuplicatePlan(profile.id);
      if (planFormOpen) resetPlanForm();
    } catch (cause: unknown) {
      setPlanFormError(cause instanceof Error ? cause.message : "Could not duplicate plan");
    } finally {
      setBusyPlanId(null);
    }
  };

  const removePlan = async (profile: RetirementPlanProfile) => {
    setBusyPlanId(profile.id);
    setPlanFormError("");
    try {
      await onDeletePlan(profile.id);
      if (planEditingId === profile.id) resetPlanForm();
    } catch (cause: unknown) {
      setPlanFormError(cause instanceof Error ? cause.message : "Could not delete plan");
    } finally {
      setBusyPlanId(null);
    }
  };

  const needle = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(needle);
  const visiblePlans =
    needle === ""
      ? plans
      : plans.filter((profile) =>
          matches(
            `plan profile ${profile.name} retire retirement age ${profile.currentAge} ${profile.retireAge} ${profile.planToAge}`,
          ),
        );
  const showPlans = needle === "" || visiblePlans.length > 0;

  const timelineVisible =
    needle === "" ||
    matches(
      `timeline current age retire retirement plan to age ${plan.currentAge} ${plan.retireAge} ${plan.planToAge}`,
    );
  const contributionsVisible =
    needle === "" ||
    matches(
      `contributions monthly contribution savings deposit ${Math.round(plan.monthlyContribution)}`,
    );
  const assumptionsVisible =
    needle === "" ||
    matches(
      `assumptions growth return inflation withdrawal rate ${percent(plan.growthRate)} ${percent(plan.inflationRate)} ${percent(plan.withdrawalRate)}`,
    );
  const statePensionVisible =
    needle === "" ||
    matches(
      `state pension ${plan.includeStatePension ? "on" : "off"} ${fmtRoundGBP(plan.statePensionMonthly ?? fullPension)}`,
    );
  const targetVisible =
    needle === "" ||
    matches(
      `target income ${plan.targetIncomeMonthly != null ? `${Math.round(plan.targetIncomeMonthly)}` : "not set optional"}`,
    );
  const visibleGroups = [
    timelineVisible,
    contributionsVisible,
    assumptionsVisible,
    statePensionVisible,
    targetVisible,
  ].filter(Boolean).length;
  const showPlanInputs = needle === "" || visibleGroups > 0 || visiblePlans.length === 0;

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
        <Label htmlFor={id} className={FIELD_LABEL_CLASS}>
          {label}
        </Label>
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
      title: `Contributions — ${fmtRoundGBP(plan.monthlyContribution)}/mo`,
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
      title: `Target income — ${plan.targetIncomeMonthly != null ? `${fmtRoundGBP(plan.targetIncomeMonthly)}/mo` : "Not set"}`,
    },
  ];

  if (rail) {
    return (
      <div className="mt-3 flex flex-col items-center gap-1.5">
        {railGroups.map((group) => {
          const Icon = group.icon;
          return (
            <PanelRailButton
              key={group.key}
              title={`${group.title}. Expand sidebar to edit.`}
              onClick={onExpand}
            >
              <Icon className="h-4 w-4" />
            </PanelRailButton>
          );
        })}
      </div>
    );
  }

  const renderPlanRow = (profile: RetirementPlanProfile) => {
    const selected = profile.id === plan.id;
    const outcome = outcomeFor(profile);
    const busy = busyPlanId === profile.id;
    const onlyPlan = plans.length <= 1;
    return (
      <div key={profile.id} className="group/row flex items-center gap-0.5">
        <PanelRowButton
          selected={selected}
          aria-pressed={selected}
          aria-label={`Use ${profile.name}`}
          onClick={() => {
            if (selected) return;
            setPlanFormError("");
            void onSelectPlan(profile.id);
          }}
          className="min-w-0 flex-1 py-2"
        >
          <PiggyBank
            className={cn("h-4 w-4 shrink-0", selected ? "text-zinc-200" : "text-zinc-500")}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1">
            <span
              className={cn(
                "block truncate text-xs font-medium",
                selected ? "text-white" : "text-zinc-200",
              )}
            >
              {profile.name}
            </span>
            <span
              className={cn(
                "mt-0.5 block truncate text-[10px]",
                outcome.error ? "text-amber-300" : "text-zinc-400",
              )}
            >
              {outcome.label}
            </span>
          </span>
          {selected && (
            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          )}
        </PanelRowButton>
        <div className="flex shrink-0 items-center">
          <button
            type="button"
            onClick={() => {
              void duplicatePlan(profile);
            }}
            disabled={busy}
            aria-label={`Duplicate ${profile.name}`}
            title="Duplicate plan"
            className="grid h-7 w-6 place-items-center rounded-md text-zinc-600 transition-colors hover:bg-white/[0.06] hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 disabled:opacity-40"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => openRename(profile)}
            disabled={busy}
            aria-label={`Rename ${profile.name}`}
            title="Rename plan"
            className="grid h-7 w-6 place-items-center rounded-md text-zinc-600 transition-colors hover:bg-white/[0.06] hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 disabled:opacity-40"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              void removePlan(profile);
            }}
            disabled={busy || onlyPlan}
            aria-label={`Delete ${profile.name}`}
            title={onlyPlan ? "Keep at least one plan" : "Delete plan"}
            className="grid h-7 w-6 place-items-center rounded-md text-zinc-600 transition-colors hover:bg-white/[0.06] hover:text-red-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div>
      <PanelTop
        title="Retirement"
        meta="Plan & assumptions"
        actions={
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={togglePlanForm}
            aria-label={planFormOpen ? "Close plan form" : "New plan"}
            aria-expanded={planFormOpen}
            title={planFormOpen ? "Close" : "New plan"}
            className={
              planFormOpen
                ? "bg-white/10 text-white hover:bg-white/15"
                : "text-zinc-400 hover:text-white"
            }
          >
            {planFormOpen ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          </Button>
        }
      />

      {planFormOpen && (
        <form
          onSubmit={(event) => {
            void submitPlanForm(event);
          }}
          className="mb-3 space-y-2.5 rounded-xl border border-white/[0.08] bg-white/[0.025] p-2.5"
        >
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
            {planEditingId !== null ? "Rename plan" : "New plan"}
          </p>
          <div className="space-y-1">
            <Label htmlFor="sidebar-plan-name" className="text-[11px]">
              Plan name
            </Label>
            <Input
              id="sidebar-plan-name"
              value={planName}
              onChange={(event) => setPlanName(event.target.value)}
              placeholder="e.g. Retire at 64"
              maxLength={40}
              autoFocus
              className="h-8 border-white/10 bg-white/[0.04] text-xs"
            />
            {planEditingId === null && (
              <p className="text-[10px] leading-snug text-zinc-500">
                Starts from {plan.name}&rsquo;s inputs.
              </p>
            )}
          </div>
          <div className="flex items-center justify-end gap-1.5">
            <Button variant="ghost" size="sm" type="button" onClick={resetPlanForm}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={planSaving}>
              {planSaving ? "Saving…" : planEditingId !== null ? "Save name" : "Add plan"}
            </Button>
          </div>
        </form>
      )}

      {planFormError && (
        <p role="alert" className="mb-2 px-1 text-[10px] leading-snug text-amber-300">
          {planFormError}
        </p>
      )}

      {showPlans && (
        <PanelSection
          first
          label="Plans"
          meta={
            needle === ""
              ? `${plans.length} ${plans.length === 1 ? "plan" : "plans"}`
              : `${visiblePlans.length} of ${plans.length}`
          }
        >
          {visiblePlans.length === 0 ? (
            <PanelEmpty
              title={`No plans match “${query.trim()}”`}
              description="Try a plan name or retirement age."
              action={
                <Button variant="ghost" size="sm" onClick={onClearQuery}>
                  Clear search
                </Button>
              }
            />
          ) : (
            visiblePlans.map(renderPlanRow)
          )}
        </PanelSection>
      )}

      {showPlanInputs && (
        <PanelSection
          first={!showPlans}
          label="Plan inputs"
          meta={
            needle === ""
              ? saveError
                ? "Not saved"
                : saveHint || "Autosaves"
              : `${visibleGroups} of 5`
          }
        >
          {visibleGroups === 0 ? (
            <PanelEmpty
              title={`No plans or inputs match “${query.trim()}”`}
              description="Try a plan name, timeline, contributions, growth or pension."
              action={
                <Button variant="ghost" size="sm" onClick={onClearQuery}>
                  Clear search
                </Button>
              }
            />
          ) : (
            <div className="space-y-4 px-1 pt-1">
              {timelineVisible && (
                <div className="space-y-2.5">
                  {groupHeading("Timeline", CalendarRange)}
                  {rangeField(
                    "sidebar-retirement-current-age",
                    "Current age",
                    plan.currentAge,
                    18,
                    90,
                    1,
                    (value) => onPlanChange({ currentAge: Math.round(value) }),
                  )}
                  {rangeField(
                    "sidebar-retirement-retire-age",
                    "Retire at",
                    plan.retireAge,
                    30,
                    90,
                    1,
                    (value) => onPlanChange({ retireAge: Math.round(value) }),
                  )}
                  {rangeField(
                    "sidebar-retirement-plan-to",
                    "Plan to age",
                    plan.planToAge,
                    50,
                    100,
                    1,
                    (value) => onPlanChange({ planToAge: Math.round(value) }),
                  )}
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
                      onChange={(event) =>
                        onPlanChange({
                          monthlyContribution:
                            event.target.value === "" ? 0 : Number(event.target.value),
                        })
                      }
                    />
                    <input
                      type="range"
                      aria-label="Monthly contribution slider"
                      className="min-w-0 flex-1 accent-emerald-400"
                      min={0}
                      max={3000}
                      step={50}
                      value={Math.min(plan.monthlyContribution, 3000)}
                      onChange={(event) =>
                        onPlanChange({ monthlyContribution: Number(event.target.value) })
                      }
                    />
                  </div>
                </div>
              )}

              {assumptionsVisible && (
                <div className="space-y-1.5 border-t border-white/[0.06] pt-3 first:border-t-0 first:pt-0">
                  {groupHeading("Assumptions", Percent)}
                  <div className="grid grid-cols-3 gap-2">
                    <PercentField
                      key={`${plan.id}:growth`}
                      id="sidebar-retirement-growth"
                      label="Growth %"
                      value={plan.growthRate}
                      min={-5}
                      max={15}
                      step={0.5}
                      onChange={(growthRate) => onPlanChange({ growthRate })}
                    />
                    <PercentField
                      key={`${plan.id}:inflation`}
                      id="sidebar-retirement-inflation"
                      label="Inflation %"
                      value={plan.inflationRate}
                      min={0}
                      max={10}
                      step={0.5}
                      onChange={(inflationRate) => onPlanChange({ inflationRate })}
                    />
                    <PercentField
                      key={`${plan.id}:withdrawal`}
                      id="sidebar-retirement-withdrawal"
                      label="Withdrawal %"
                      value={plan.withdrawalRate}
                      min={0}
                      max={20}
                      step={0.1}
                      title="Withdrawal rate (%/yr)"
                      ariaLabel="Withdrawal rate (% per year)"
                      onChange={(withdrawalRate) => onPlanChange({ withdrawalRate })}
                    />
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
                        <Label
                          htmlFor="sidebar-retirement-state-pension"
                          className={FIELD_LABEL_CLASS}
                        >
                          State Pension (£/mo)
                        </Label>
                        <Input
                          id="sidebar-retirement-state-pension"
                          type="number"
                          min="0"
                          step="10"
                          className={FIELD_INPUT_CLASS}
                          value={plan.statePensionMonthly ?? ""}
                          placeholder={fmtRoundGBP(fullPension)}
                          onChange={(event) =>
                            onPlanChange({
                              statePensionMonthly:
                                event.target.value === "" ? null : Number(event.target.value),
                            })
                          }
                        />
                      </div>
                      <p className="text-[10px] leading-snug text-zinc-500">
                        {projection.ruleset.label} full rate from age{" "}
                        {projection.ruleset.statePensionAge}. Leave blank for the full rate.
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
                      onChange={(event) =>
                        onPlanChange({
                          targetIncomeMonthly:
                            event.target.value === "" ? null : Number(event.target.value),
                        })
                      }
                    />
                  </div>
                </div>
              )}

              {planError && (
                <p role="alert" className="text-[10px] leading-snug text-amber-300">
                  {planError}
                </p>
              )}
              {saveError && (
                <p role="alert" className="text-[10px] leading-snug text-amber-300">
                  {saveError}
                </p>
              )}
            </div>
          )}
        </PanelSection>
      )}

      <PanelNote>
        Choose a plan to swap the projection, inputs and page. Edits save automatically to the
        selected plan ({incomeLabel}). Your current pot is read live from your workspace.
      </PanelNote>
    </div>
  );
}
