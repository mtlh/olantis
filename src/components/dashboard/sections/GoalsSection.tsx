"use client";

import { GoalPanel } from "@/components/dashboard/lazy";
import { useWorkspaceShell } from "@/components/dashboard/workspace-context";
import { WorkspaceSectionFrame } from "@/components/dashboard/WorkspaceSectionFrame";
import { PageHeader } from "@/components/shared/PageHeader";

export function GoalsSection() {
  const { totalValue, snapshots, settings } = useWorkspaceShell();
  return (
    <WorkspaceSectionFrame>
      <section className="space-y-5">
        <PageHeader title="Goals" />
        <GoalPanel currentValue={totalValue} history={snapshots} dateFormat={settings.dateFormat} />
      </section>
    </WorkspaceSectionFrame>
  );
}
