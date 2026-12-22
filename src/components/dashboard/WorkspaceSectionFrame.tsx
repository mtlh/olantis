"use client";

import type { ReactNode } from "react";
import { useWorkspaceShell } from "@/components/dashboard/workspace-context";

/**
 * Section content frame. The key swaps with the active main-content view so
 * the entrance animation replays on tab, dashboard and drill-down changes,
 * while the shell itself (and its state) stays mounted.
 */
export function WorkspaceSectionFrame({ children }: { children: ReactNode }) {
  const { activeViewKey, viewHasSwapped } = useWorkspaceShell();
  return (
    <div key={activeViewKey} className={viewHasSwapped ? "content-panel-enter" : undefined}>
      {children}
    </div>
  );
}
