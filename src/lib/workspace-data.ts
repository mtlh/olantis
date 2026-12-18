/**
 * Which deferred workspace payloads a route actually renders.
 *
 * The workspace bootstrap ships the small first-paint payload (accounts,
 * providers, portfolios, holdings, settings, fx, goals, windowed totals and
 * mover changes). The larger histories, trade ledger and saved dashboards used
 * to be fetched on every workspace route after paint, so /settings or
 * /watchlist paid three extra Neon HTTP round trips for data they never show.
 *
 * Kept pure so the route matrix is unit-testable without a browser harness.
 */
export type WorkspaceSection =
  "dashboard" | "watchlist" | "goals" | "retirement" | "performance" | "settings" | "dashboards";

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
};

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
    // (windowed by the same rule as /api/snapshots); a missing bootstrap still
    // needs the fallback route.
    snapshots:
      section === "dashboard" ||
      section === "performance" ||
      customDashboard ||
      (section === "goals" && context.hasBootstrap !== true),
    // Only the overview, portfolio drill-down and a saved dashboard render
    // trades (and trade markers on their charts).
    transactions: section === "dashboard" || customDashboard,
  };
}
