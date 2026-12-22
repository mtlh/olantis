import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { workspaceDataNeeds } from "../src/lib/workspace-data.ts";

// Source-level guards for the Pulse performance work. These components render
// through Next's server/client split, so there is no DOM harness in this
// suite; the electron tests use the same read-and-assert style. The guards
// pin the *mechanism* (deferred chunk, gated chart, heading level) rather
// than any byte count — budgets in .pulse.json pin the numbers.

const read = (relative: string) => readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");

test("landing principle titles are h2, keeping heading order sequential", () => {
  const page = read("src/app/page.tsx");
  assert.match(page, /<h2 className="text-lg font-medium/);
  assert.doesNotMatch(page, /<h3 className="text-lg font-medium/);
});

test("the deployment banner chunk stays out of the critical bundle", () => {
  const layout = read("src/app/layout.tsx");
  assert.match(layout, /DeferredDeploymentBanner/);
  assert.doesNotMatch(layout, /from "@\/components\/DeploymentUpdateBanner"/);

  const deferred = read("src/components/DeferredDeploymentBanner.tsx");
  assert.match(deferred, /useIdleReady\(\)/, "mount waits for an idle period");
  assert.match(deferred, /ssr: false/, "the banner is a split chunk, not SSR'd");
  assert.match(deferred, /import\("@\/components\/DeploymentUpdateBanner"\)/);
});

test("the overview chart waits for idle instead of loading Recharts eagerly", () => {
  const dashboard = read("src/components/dashboard/sections/DashboardOverview.tsx");
  // Several sections render a ValueTimeChart; the overview one is the render
  // that follows an idleReady gate (the sidebar has an earlier gate of its
  // own, so anchor on the gate whose slice contains the chart).
  const gates = [...dashboard.matchAll(/idleReady \? \(/g)].map((match) => match.index);
  const gated = gates
    .map((gate) => dashboard.slice(gate, gate + 2_000))
    .find((slice) => slice.includes("<ValueTimeChart"));
  assert.ok(gated, "the overview chart is gated on the idle flag");
  assert.match(gated, /<ChartFallback \/>/, "its frame shows while the chunk is deferred");
});

test("the sidebar mounts at idle behind a same-width placeholder", () => {
  const shell = read("src/components/dashboard/WorkspaceShell.tsx");
  const lazy = read("src/components/dashboard/lazy.tsx");
  const fallbacks = read("src/components/dashboard/fallbacks.tsx");
  assert.doesNotMatch(shell, /from "@\/components\/Sidebar"/, "the sidebar is not a static import");
  assert.match(lazy, /const Sidebar = dynamic\(/, "the sidebar is a split chunk");
  assert.match(lazy, /ssr: false/, "the sidebar chunk stays out of the SSR stream");
  const sidebar = shell.search(/<Sidebar\s/);
  assert.ok(sidebar > 0, "the sidebar renders from the WorkspaceShell");
  assert.match(
    shell.slice(sidebar - 300, sidebar),
    /idleReady \? \(/,
    "the sidebar waits for idle",
  );
  assert.match(shell, /<SidebarPlaceholder \/>/, "a placeholder holds its frame meanwhile");
  assert.match(fallbacks, /useSidebarWidth\(\)/, "the placeholder reads the stored width");
});

test("sidebar links do not prefetch every workspace route", () => {
  const sidebarDir = new URL("../src/components/sidebar/", import.meta.url);
  const sidebar = [
    read("src/components/Sidebar.tsx"),
    ...readdirSync(sidebarDir).map((name) => readFileSync(new URL(name, sidebarDir), "utf8")),
  ].join("\n");
  const links = [...sidebar.matchAll(/<Link\b[\s\S]*?>/g)].map((match) => match[0]);
  assert.ok(links.length >= 4, "expected the tool-row and custom-dashboard links");
  for (const link of links) {
    assert.match(
      link,
      /prefetch=\{false\}/,
      "workspace routes fetch on click instead of prefetching in the sidebar",
    );
  }
});

test("deferred chunks keep their placeholder frame while they load", () => {
  const lazy = read("src/components/dashboard/lazy.tsx");
  assert.match(
    lazy,
    /const Sidebar = dynamic\([\s\S]*?loading: \(\) => <SidebarPlaceholder \/>/,
    "the sidebar chunk swaps in without dropping its column",
  );
  assert.match(
    lazy,
    /const ValueTimeChart = dynamic\([\s\S]*?loading: \(\) => <ChartFallback \/>/,
    "the overview chart chunk keeps its grid slot",
  );
  const loading = read("src/app/(workspace)/loading.tsx");
  assert.match(loading, /className="space-y-6"/, "the route fallback uses DashboardLevel spacing");
  assert.match(
    loading,
    /<ChartCardSkeleton className="lg:col-span-2" \/>/,
    "the route fallback shares the chart frame",
  );
  assert.doesNotMatch(
    loading,
    /h-\[440px\]/,
    "no ad-hoc chart heights that drift from the real cards",
  );
});

test("workspace routes only fetch the deferred payloads they render", () => {
  assert.deepEqual(workspaceDataNeeds("settings", { hasBootstrap: true }), {
    snapshots: false,
    transactions: false,
    dashboards: false,
  });
  assert.deepEqual(workspaceDataNeeds("watchlist", { hasBootstrap: true }), {
    snapshots: false,
    transactions: false,
    dashboards: false,
  });
  assert.deepEqual(workspaceDataNeeds("retirement", { hasBootstrap: true }), {
    snapshots: false,
    transactions: false,
    dashboards: false,
  });
  // Goals plot the bootstrapped total; without a bootstrap they fall back to the route.
  assert.deepEqual(workspaceDataNeeds("goals", { hasBootstrap: true }), {
    snapshots: false,
    transactions: false,
    dashboards: false,
  });
  assert.deepEqual(workspaceDataNeeds("goals", { hasBootstrap: false }), {
    snapshots: true,
    transactions: false,
    dashboards: false,
  });
  assert.deepEqual(workspaceDataNeeds("performance", { hasBootstrap: true }), {
    snapshots: true,
    transactions: false,
    dashboards: false,
  });
  assert.deepEqual(workspaceDataNeeds("dashboard", { hasBootstrap: true }), {
    snapshots: true,
    transactions: true,
    dashboards: false,
  });
  // Enabling custom dashboards only asks for the sidebar layouts.
  assert.deepEqual(
    workspaceDataNeeds("dashboard", { hasBootstrap: true, showCustomDashboards: true }),
    { snapshots: true, transactions: true, dashboards: true },
  );
  assert.deepEqual(
    workspaceDataNeeds("settings", { hasBootstrap: true, showCustomDashboards: true }),
    { snapshots: false, transactions: false, dashboards: true },
  );
  // Gallery needs layouts only; one saved layout also needs history and trades.
  assert.deepEqual(workspaceDataNeeds("dashboards", { hasBootstrap: true }), {
    snapshots: false,
    transactions: false,
    dashboards: true,
  });
  assert.deepEqual(
    workspaceDataNeeds("dashboards", { hasBootstrap: true, activeDashboardId: "d1" }),
    { snapshots: true, transactions: true, dashboards: true },
  );
});

test("new demo sessions skip the existence query and overlap quotes with history", () => {
  const route = read("src/app/api/demo/route.ts");
  assert.match(route, /const isNewTenant = existing === null;/);
  assert.match(route, /await seedDemo\(userId, \{ deferRepairs: !warm, isNewTenant \}\);/);
  assert.match(route, /if \(!isNewTenant\) \{/);
  assert.match(route, /const quotesPromise = fetchDemoQuotes\(demoSeedQuoteRequests\(\)\);/);
  assert.match(
    route,
    /loadDemoMarketSeries\(\s*marketRows,\s*demoRates,\s*nowDate,\s*quoteOverridesPromise,?\s*\)/,
  );
});

test("workspace hooks are wired to the route-aware payload flags", () => {
  const dashboard = read("src/components/dashboard/useWorkspaceState.tsx");
  assert.match(dashboard, /useWorkspaceData\(\)/);
  const workspaceData = read("src/components/dashboard/workspace/useWorkspaceData.ts");
  assert.match(workspaceData, /workspaceDataNeeds\(section,/);
  assert.match(workspaceData, /useDashboards\(\{ enabled: dataNeeds\.dashboards \}\)/);
  assert.match(
    workspaceData,
    /useSnapshots\(\s*portfolios,\s*directHoldings,\s*settings\.fxRates,\s*\{\s*enabled: dataNeeds\.snapshots,?\s*\},?\s*\)/,
  );
  assert.match(
    workspaceData,
    /useTransactions\(null, null, null, \{ enabled: dataNeeds\.transactions \}\)/,
  );
  const store = read("src/lib/store.ts");
  assert.match(store, /useSnapshots\([^)]*options\?: \{ enabled\?: boolean \},?\s*\)/);
  assert.match(store, /useTransactions\([^)]*options\?: \{ enabled\?: boolean \},?\s*\)/);
  assert.match(store, /useDashboards\(options\?: \{ enabled\?: boolean \}\)/);
});
