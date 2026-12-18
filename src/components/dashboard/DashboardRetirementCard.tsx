"use client";

import { fmtGBP } from "@/lib/format";
import { projectRetirement, type RetirementPlan } from "@/lib/retirement";
import { ProgressBar } from "@/components/shared/ProgressBar";
import { SectionHeading } from "@/components/shared/SectionHeading";

type DashboardRetirementCardProps = {
  currentValue: number;
  plan: RetirementPlan | null;
  onViewRetirement: () => void;
};

export function DashboardRetirementCard({
  currentValue,
  plan,
  onViewRetirement,
}: DashboardRetirementCardProps) {
  const projection = plan ? projectRetirement({ ...plan, currentPot: currentValue }) : null;
  const valid = projection?.valid === true ? projection : null;
  const target = plan?.targetIncomeMonthly ?? null;
  const progress =
    valid && target && target > 0 ? (valid.withdrawalMonthlyToday / target) * 100 : null;

  return (
    <section className="pb-4">
      <SectionHeading
        title="Retirement income"
        spacing="none"
        action={
          <div className="flex items-baseline gap-2">
            {progress != null && (
              <span className="text-xs font-medium tabular-nums text-emerald-300">
                {Math.round(progress)}% of target
              </span>
            )}
          </div>
        }
      />

      {plan && valid ? (
        <>
          <div
            className="group relative mt-3 w-fit max-w-full cursor-help"
            tabIndex={0}
            role="img"
            aria-label={`Total projected income ${fmtGBP(Math.round(valid.totalMonthlyToday))} per month in today’s money: private pot ${fmtGBP(Math.round(valid.withdrawalMonthlyToday))} per month${valid.statePensionMonthlyToday > 0 ? `, State Pension ${fmtGBP(Math.round(valid.statePensionMonthlyToday))} per month` : ", State Pension off"}`}
          >
            <p className="text-2xl font-semibold tracking-tight tabular-nums text-white">
              {fmtGBP(Math.round(valid.totalMonthlyToday))}
              <span className="ml-1 text-xs font-normal text-zinc-500">/mo · today’s money</span>
            </p>
            <div className="invisible absolute left-0 top-full z-30 mt-2 w-56 rounded-xl border border-white/10 bg-zinc-900 px-3.5 py-3 opacity-0 shadow-xl transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
              <div className="flex items-center justify-between gap-3 text-[11px]">
                <span className="text-zinc-400">Private pot</span>
                <span className="tabular-nums text-zinc-200">
                  {fmtGBP(Math.round(valid.withdrawalMonthlyToday))}/mo
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-3 text-[11px]">
                <span className="text-zinc-400">
                  {valid.statePensionMonthlyToday > 0 ? "State Pension" : "State Pension off"}
                </span>
                {valid.statePensionMonthlyToday > 0 && (
                  <span className="tabular-nums text-zinc-200">
                    {fmtGBP(Math.round(valid.statePensionMonthlyToday))}/mo
                  </span>
                )}
              </div>
              <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-white/[0.07] pt-2.5 text-[11px]">
                <span className="text-zinc-400">Total</span>
                <span className="font-medium tabular-nums text-white">
                  {fmtGBP(Math.round(valid.totalMonthlyToday))}/mo
                </span>
              </div>
            </div>
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Projected from age {plan.retireAge} · pot of {fmtGBP(Math.round(valid.potAtRetirement))}{" "}
            at retirement
          </p>
          {progress != null && target && (
            <>
              <ProgressBar
                value={progress}
                label="Projected retirement income as a share of target"
                className="mt-3"
              />
              <div className="mt-2.5 flex items-center justify-between gap-3 text-[11px] text-zinc-400">
                <span className="tabular-nums">of {fmtGBP(target)}/mo target</span>
                <button
                  type="button"
                  onClick={onViewRetirement}
                  className="inline-flex min-h-6 shrink-0 items-center text-zinc-400 transition-colors hover:text-white"
                >
                  Calculator
                </button>
              </div>
            </>
          )}
          {progress == null && (
            <div className="mt-2.5 flex items-center justify-between gap-3 text-[11px] text-zinc-400">
              <span>
                {valid.lastsToAge == null
                  ? `Lasts to age ${plan.planToAge}`
                  : `Runs out at age ${valid.lastsToAge}`}{" "}
                at {(plan.withdrawalRate * 100).toFixed(1)}%/yr withdrawal
              </span>
              <button
                type="button"
                onClick={onViewRetirement}
                className="inline-flex min-h-6 shrink-0 items-center text-zinc-400 transition-colors hover:text-white"
              >
                Calculator
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-xs text-zinc-400">
            {plan
              ? "Check your ages in the calculator to see a projection."
              : "No projection set up yet."}
          </p>
          <button
            type="button"
            onClick={onViewRetirement}
            className="inline-flex min-h-6 items-center text-[11px] text-zinc-400 transition-colors hover:text-white"
          >
            Set one
          </button>
        </div>
      )}
    </section>
  );
}
