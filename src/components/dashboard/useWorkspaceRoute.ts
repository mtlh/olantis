"use client";

import { useSelectedLayoutSegments } from "next/navigation";
import type { WorkspaceSection } from "@/lib/workspace-data";

const SECTION_BY_SEGMENT: Partial<Record<string, WorkspaceSection>> = {
  dashboard: "dashboard",
  performance: "performance",
  watchlist: "watchlist",
  goals: "goals",
  retirement: "retirement",
  settings: "settings",
  dashboards: "dashboards",
};

/**
 * Active workspace route metadata for the persistent shell. Pages choose their
 * own section view; the shell only needs the route's section to gate the
 * deferred workspace payloads and the saved dashboard id for view animation.
 */
export function useWorkspaceRoute() {
  const segments = useSelectedLayoutSegments();
  const activeSegments = segments.filter((segment) => !segment.startsWith("("));
  const first = activeSegments.at(0);
  const section: WorkspaceSection =
    (first === undefined ? undefined : SECTION_BY_SEGMENT[first]) ?? "dashboard";
  return {
    section,
    activeDashboardId: section === "dashboards" ? (activeSegments.at(1) ?? null) : null,
  };
}
