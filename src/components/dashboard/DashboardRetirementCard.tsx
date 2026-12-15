"use client";

import { fmtGBP } from "@/lib/format";
import { projectRetirement } from "@/lib/retirement";
import { useWorkspaceBootstrap } from "@/lib/store";
import { ProgressBar } from "@/components/shared/ProgressBar";
import { SectionHeading } from "@/components/shared/SectionHeading";

type DashboardRetirementCardProps = {
  currentValue: number;
  onViewRetirement: () => void;
};

export function DashboardRetirementCard({ currentValue, onViewRetirement }: DashboardRetirementCardProps) {
  const boot = useWorkspaceBootstrap();
  const plan = boot?.retirementPlan ?? null;
  const projection = plan ? projectRetirement({ ...plan, currentPot: currentValue }) : null;
  const valid = projection?.valid === true ? projection : null;
  const target = plan?.targetIncomeMonthly ?? null;
  const progress = valid && target && target > 0 ? (valid.withdrawalMonthlyToday / target) * 100 : null;

  return (
    <section className="pb-4">
      <SectionHeading
        title="Retirement income"
        spacing="none"
        action={
          <div className="flex items-baseline gap-2">
            {progress != null && <span className="text-xs font-medium tabular-nums text-emerald-300">{Math.round(progress)}% of target</span>}
          </div>
        }
      />

      {plan && valid ? (
        <>
          <p className="mt-3 text-2xl font-semibold tracking-tight tabular-nums text-white">
            {fmtGBP(Math.round(valid.withdrawalMonthlyToday))}
            <span className="ml-1 text-xs font-normal text-zinc-500">/mo · today’s money</span>
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            Projected from age {plan.retireAge} · pot of {fmtGBP(Math.round(valid.potAtRetirement))} at retirement
            {valid.statePensionMonthlyToday > 0 ? ` · +${fmtGBP(Math.round(valid.statePensionMonthlyToday))}/mo State Pension` : ""}
          </p>
          {progress != null && target && (
            <>
              <ProgressBar value={progress} label="Projected retirement income as a share of target" className="mt-3" />
              <div className="mt-2.5 flex items-center justify-between gap-3 text-[11px] text-zinc-400">
                <span className="tabular-nums">of {fmtGBP(target)}/mo target</span>
                <button type="button" onClick={onViewRetirement} className="inline-flex min-h-6 shrink-0 items-center text-zinc-400 transition-colors hover:text-white">Calculator</button>
              </div>
            </>
          )}
          {progress == null && (
            <div className="mt-2.5 flex items-center justify-between gap-3 text-[11px] text-zinc-400">
              <span>{valid.lastsToAge == null ? `Lasts to age ${plan.planToAge}` : `Runs out at age ${valid.lastsToAge}`} at {(plan.withdrawalRate * 100).toFixed(1)}%/yr withdrawal</span>
              <button type="button" onClick={onViewRetirement} className="inline-flex min-h-6 shrink-0 items-center text-zinc-400 transition-colors hover:text-white">Calculator</button>
            </div>
          )}
        </>
      ) : (
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-xs text-zinc-400">{plan ? "Check your ages in the calculator to see a projection." : "No projection set up yet."}</p>
          <button type="button" onClick={onViewRetirement} className="inline-flex min-h-6 items-center text-[11px] text-zinc-400 transition-colors hover:text-white">Set one</button>
        </div>
      )}
    </section>
  );
}
