"use client";

import { RetirementPanel } from "@/components/dashboard/lazy";
import { useWorkspaceShell } from "@/components/dashboard/workspace-context";
import { WorkspaceSectionFrame } from "@/components/dashboard/WorkspaceSectionFrame";
import { PageHeader } from "@/components/shared/PageHeader";

export function RetirementSection() {
  const { totalValue, retirementPlan } = useWorkspaceShell();
  return (
    <WorkspaceSectionFrame>
      <section className="space-y-5">
        <PageHeader
          title="Retirement"
          titleAdornment={
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] font-normal text-zinc-400">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"
                aria-hidden="true"
              />
              {retirementPlan.name}
            </span>
          }
        />
        <RetirementPanel currentValue={totalValue} plan={retirementPlan} />
      </section>
    </WorkspaceSectionFrame>
  );
}
