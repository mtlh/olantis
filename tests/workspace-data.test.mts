import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  FULL_WORKSPACE_BOOTSTRAP_NEEDS,
  WORKSPACE_PATHNAME_HEADER,
  bootstrapNeedsForSection,
  workspaceDataNeeds,
  workspaceRouteForPathname,
  type WorkspaceSection,
} from "../src/lib/workspace-data.ts";

const read = (relative: string) => readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");

test("bootstrap needs matrix scopes snapshot work per section", () => {
  const full: WorkspaceSection[] = ["dashboard", "performance", "dashboards"];
  for (const section of full) {
    assert.deepEqual(
      bootstrapNeedsForSection(section),
      { snapshots: true, snapshotDetails: true },
      `${section} renders totals, movers and returns`,
    );
  }
  assert.deepEqual(bootstrapNeedsForSection("goals"), {
    snapshots: true,
    snapshotDetails: false,
  });
  for (const section of ["settings", "watchlist", "retirement"] as const) {
    assert.deepEqual(
      bootstrapNeedsForSection(section),
      { snapshots: false, snapshotDetails: false },
      `${section} does not render snapshot history`,
    );
  }
  assert.deepEqual(FULL_WORKSPACE_BOOTSTRAP_NEEDS, {
    snapshots: true,
    snapshotDetails: true,
  });
});

test("workspaceRouteForPathname resolves known sections and saves dashboard ids", () => {
  assert.deepEqual(workspaceRouteForPathname("/dashboard"), {
    section: "dashboard",
    activeDashboardId: null,
  });
  assert.deepEqual(workspaceRouteForPathname("/performance/?range=1Y"), {
    section: "performance",
    activeDashboardId: null,
  });
  assert.deepEqual(workspaceRouteForPathname("/dashboards"), {
    section: "dashboards",
    activeDashboardId: null,
  });
  assert.deepEqual(workspaceRouteForPathname("/dashboards/dash-123"), {
    section: "dashboards",
    activeDashboardId: "dash-123",
  });
  assert.deepEqual(workspaceRouteForPathname("/settings/"), {
    section: "settings",
    activeDashboardId: null,
  });
  for (const bad of [null, undefined, "", "/", "dashboard", "/unknown", "/settings/extra"]) {
    assert.equal(workspaceRouteForPathname(bad), null, `unexpected route for ${String(bad)}`);
  }
});

test("client data needs refetch history after an omitted bootstrap soft-navigates", () => {
  assert.deepEqual(workspaceDataNeeds("goals", { hasBootstrap: true }), {
    snapshots: false,
    transactions: false,
    dashboards: false,
  });
  assert.deepEqual(workspaceDataNeeds("goals", { hasBootstrap: true, snapshotsOmitted: true }), {
    snapshots: true,
    transactions: false,
    dashboards: false,
  });
  assert.deepEqual(workspaceDataNeeds("settings", { hasBootstrap: true, snapshotsOmitted: true }), {
    snapshots: false,
    transactions: false,
    dashboards: false,
  });
  assert.deepEqual(
    workspaceDataNeeds("dashboard", { hasBootstrap: true, snapshotsOmitted: true }),
    { snapshots: true, transactions: true, dashboards: false },
  );
});

test("proxy forwards the overwritten pathname header and keeps AuthKit in front", () => {
  const proxy = read("src/proxy.ts");
  assert.match(
    proxy,
    /requestHeaders\.set\(WORKSPACE_PATHNAME_HEADER, request\.nextUrl\.pathname\)/,
  );
  assert.match(proxy, /new NextRequest\(request, \{ headers: requestHeaders \}\)/);
  assert.match(proxy, /return authkit\(withPathname, event\)/);
  assert.match(proxy, /authkitProxy\(\)/);
});

test("auth layout and landing no longer special-case the dev proxy error card", () => {
  const layout = read("src/components/AuthenticatedDashboardLayout.tsx");
  const landing = read("src/app/page.tsx");
  for (const [name, source] of [
    ["layout", layout],
    ["landing", landing],
  ] as const) {
    assert.doesNotMatch(source, /isn't covered by the AuthKit/, `${name} drops string matching`);
    assert.doesNotMatch(source, /Restart dev server/, `${name} drops the dev card`);
    assert.match(source, /logServerError\(/, `${name} logs a bounded auth warning`);
    assert.match(source, /jar\.get\("wos-session"\)/, `${name} keeps the no-cookie fast path`);
  }
  assert.doesNotMatch(layout, /from "@\/components\/ui\/card"/);
  assert.doesNotMatch(landing, /from "@\/components\/ui\/card"/);
  assert.match(
    layout,
    /workspaceRouteForPathname\(requestHeaders\.get\(WORKSPACE_PATHNAME_HEADER\)\)/,
  );
  assert.match(layout, /bootstrapNeedsForSection\(route\.section\)/);
  assert.match(layout, /FULL_WORKSPACE_BOOTSTRAP_NEEDS/);
  assert.equal(WORKSPACE_PATHNAME_HEADER, "x-olantis-pathname");
});

test("bootstrap SQL window uses the lower-bound cutoff and skips omitted routes", () => {
  const queries = read("src/lib/snapshot-queries.ts");
  assert.match(queries, /snapshotWindowCutoff\(\)/);
  assert.match(queries, /gte\(snapshotsTable\.date, cutoff\)/);
  assert.match(queries, /gte\(holdingSnapshots\.date, cutoff\)/);
  const bootstrap = read("src/lib/bootstrap.ts");
  assert.match(bootstrap, /applyDemoBootstrapRepair\(/);
  assert.match(bootstrap, /snapshotsOmitted: true/);
  assert.match(bootstrap, /snapshotsOmitted,/);
  assert.doesNotMatch(bootstrap, /as unknown as/);
});
