"use client";

import { SettingsView } from "@/components/dashboard/lazy";
import { useWorkspaceShell } from "@/components/dashboard/workspace-context";
import { WorkspaceSectionFrame } from "@/components/dashboard/WorkspaceSectionFrame";

export function SettingsSection() {
  const { isDemo } = useWorkspaceShell();
  return (
    <WorkspaceSectionFrame>
      <SettingsView isDemo={isDemo} />
    </WorkspaceSectionFrame>
  );
}
