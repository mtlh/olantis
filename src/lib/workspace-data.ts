/**
 * Which workspace payloads a route actually renders, for both the server
 * bootstrap and the deferred client fetches.
 *
 * The workspace bootstrap ships the small first-paint payload (accounts,
 * providers, portfolios, holdings, settings, fx, goals). Snapshot history and
 * the mover/return aggregates derived from winding it are expensive: the
 * snapshot tables grow with every daily close and backfill. The server layout
 * therefore resolves the request's section before loading data and skips that
 * work on routes that never draw a chart. The same matrix gates the larger
 * client-side histories, trade ledger and saved dashboards after paint.
 *
 * Kept pure so the route matrix is unit-testable without a browser harness.
 */
export type WorkspaceSection =
  "dashboard" | "watchlist" | "goals" | "retirement" | "performance" | "settings" | "dashboards";

/** Internal request header set by proxy.ts so the server layout can scope bootstrap work. */
export const WORKSPACE_PATHNAME_HEADER = "x-olantis-pathname";

export type WorkspaceDataNeeds = {
  /** Full total/portfolio/holding snapshot history (/api/snapshots). */
  snapshots: boolean;
  /** Overview trade ledger (/api/transactions). */
  transactions: boolean;
  /** Saved custom dashboard layouts (/api/dashboards). */
  dashboards: boolean;
};

export type WorkspaceDataContext = {
  activeDashboardId?: string | null;
  showCustomDashboards?: boolean;
  /** False when the bootstrap failed and hooks must fall back to /api routes. */
  hasBootstrap?: boolean;
  /** True when the server bootstrap skipped history for a route that did not render it. */
  snapshotsOmitted?: boolean;
};

/**
 * What the server bootstrap must load for a section. Accounts/providers/
 * portfolios/holdings/settings/fx/goals/retirement plans always load; only the
 * snapshot total and its derived mover/return payload are scoped.
 */
export type WorkspaceBootstrapNeeds = {
  /** Windowed total snapshot series (overview/performance/dashboards/goals). */
  snapshots: boolean;
  /** Per-holding history + transactions -> moverChanges and flow-adjusted returns. */
  snapshotDetails: boolean;
};

const NEEDS_BY_SECTION: Record<WorkspaceSection, WorkspaceBootstrapNeeds> = {
  dashboard: { snapshots: true, snapshotDetails: true },
  performance: { snapshots: true, snapshotDetails: true },
  // The gallery and a saved layout share the section: layouts can render the
  // overview chart, movers and trades, so load the full snapshot bundle.
  dashboards: { snapshots: true, snapshotDetails: true },
  // Goals plots the total series only; its chart never reads per-holding
  // history, movers or returns.
  goals: { snapshots: true, snapshotDetails: false },
  settings: { snapshots: false, snapshotDetails: false },
  watchlist: { snapshots: false, snapshotDetails: false },
  retirement: { snapshots: false, snapshotDetails: false },
};

/** Safe fallback for unknown/missing routes: load everything. */
export const FULL_WORKSPACE_BOOTSTRAP_NEEDS: WorkspaceBootstrapNeeds = {
  snapshots: true,
  snapshotDetails: true,
};

export function bootstrapNeedsForSection(section: WorkspaceSection): WorkspaceBootstrapNeeds {
  return { ...NEEDS_BY_SECTION[section] };
}

export type WorkspaceRoute = {
  section: WorkspaceSection;
  activeDashboardId: string | null;
};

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
 * Resolve a workspace request pathname to its section. Returns null for
 * missing or non-workspace paths so the layout can fall back to the full
 * bootstrap instead of trusting a partial route match.
 */
export function workspaceRouteForPathname(
  pathname: string | null | undefined,
): WorkspaceRoute | null {
  if (!pathname?.startsWith("/")) return null;
  const path = pathname.split(/[?#]/).at(0) ?? "";
  const segments = path.split("/").filter(Boolean);
  const first = segments.at(0);
  if (first === undefined) return null;
  const section = SECTION_BY_SEGMENT[first];
  if (!section) return null;
  const activeDashboardId = section === "dashboards" ? (segments.at(1) ?? null) : null;
  const allowedSegments = section === "dashboards" ? 2 : 1;
  if (segments.length > allowedSegments) return null;
  return { section, activeDashboardId };
}

export function workspaceDataNeeds(
  section: WorkspaceSection,
  context: WorkspaceDataContext = {},
): WorkspaceDataNeeds {
  const customDashboard = section === "dashboards" && Boolean(context.activeDashboardId);
  return {
    // The sidebar only lists custom dashboards when the preference is on;
    // the gallery and one saved layout always need the rows.
    dashboards: section === "dashboards" || context.showCustomDashboards === true,
    // Goals only plot the total series, which the bootstrap already carries
    // (windowed by the same rule as /api/snapshots); a missing bootstrap, or
    // a soft navigation from a section whose bootstrap omitted history, still
    // needs the fallback route.
    snapshots:
      section === "dashboard" ||
      section === "performance" ||
      customDashboard ||
      (section === "goals" && (context.hasBootstrap !== true || context.snapshotsOmitted === true)),
    // Only the overview, portfolio drill-down and a saved dashboard render
    // trades (and trade markers on their charts).
    transactions: section === "dashboard" || customDashboard,
  };
}
