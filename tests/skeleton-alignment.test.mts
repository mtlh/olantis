import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

// Source-level guards for the loading skeletons. The workspace renders the
// real components through Next's server/client split, so there is no DOM
// harness in this suite: these tests pin the frame contracts between each
// skeleton and the component it stands in for (shared wrappers, grid classes,
// typography rhythm and responsive chart heights) so a later restyle cannot
// drift one side without the other.

const read = (relative: string) => readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");

function sliceBetween(source: string, startMarker: string, endMarker: string) {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `missing marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing end marker ${endMarker} after ${startMarker}`);
  return source.slice(start, end);
}

function assertShared(
  sourceA: string,
  sourceB: string,
  snippets: readonly string[],
  label: string,
) {
  for (const snippet of snippets) {
    assert.ok(sourceA.includes(snippet), `${label}: first source is missing "${snippet}"`);
    assert.ok(sourceB.includes(snippet), `${label}: second source is missing "${snippet}"`);
  }
}

test("workspace loading mirrors the dashboard shell and overview grids", () => {
  const layout = read("src/components/AuthenticatedDashboardLayout.tsx");
  assert.match(
    layout,
    /const bootstrap = await loadWorkspaceBootstrap\(user\.id, needs\)/,
    "the real workspace HTML ships without a Suspense hidden-template swap",
  );
  assert.doesNotMatch(
    layout,
    /<Suspense\b/,
    "the summary hero must paint before hydration scripts run",
  );

  const dashboard = [
    read("src/components/dashboard/WorkspaceShell.tsx"),
    read("src/components/dashboard/sections/DashboardOverview.tsx"),
    read("src/components/dashboard/fallbacks.tsx"),
  ].join("\n");
  const loading = read("src/app/(workspace)/loading.tsx");
  const level = read("src/components/dashboard/shared/DashboardLevel.tsx");

  assertShared(
    dashboard,
    loading,
    [
      'className="flex min-h-screen"',
      'className="flex-1 min-w-0 pt-12 xl:pt-0"',
      'className="w-full max-w-[1600px] mx-auto px-4 md:px-8 lg:px-10 py-4 md:py-5 space-y-5"',
      'className="grid grid-cols-1 gap-4 lg:grid-cols-3"',
      'className="grid grid-cols-1 gap-8 xl:grid-cols-3 xl:gap-0"',
      'className="flex flex-col divide-y divide-white/[0.06] xl:col-span-1 xl:border-l xl:border-white/[0.06] xl:pl-8"',
    ],
    "workspace frame",
  );

  assert.match(loading, /<div className="space-y-6">/, "loading body uses DashboardLevel spacing");
  assert.match(level, /className="space-y-6"/, "DashboardLevel owns the 24px stack");
  assert.match(
    loading,
    /<SidebarSkeleton \/>/,
    "the loading shell shows the mobile menu trigger like the real sidebar",
  );
  assert.match(
    loading,
    /<ChartCardSkeleton className="lg:col-span-2" \/>/,
    "loading chart shares the overview chart slot",
  );
  assert.match(
    dashboard,
    /<ChartCardSkeleton className="lg:col-span-2" \/>/,
    "overview chart fallback uses the same slot",
  );
  assert.match(
    loading,
    /<SummaryHeaderSkeleton sideCount=\{2\} \/>/,
    "loading summary matches the overview's two side metrics",
  );
});

test("summary header skeleton shares the real row and side-metric frame", () => {
  const source = read("src/components/shared/SummaryHeader.tsx");
  const row = source.match(/const SUMMARY_ROW_CLASS = "([^"]+)"/);
  const side = source.match(/const SUMMARY_SIDE_CLASS =\s*"([^"]+)"/);
  assert.ok(row, "SUMMARY_ROW_CLASS is defined");
  assert.ok(side, "SUMMARY_SIDE_CLASS is defined");
  assert.match(side[1], /lg:border-l lg:border-white\/\[0\.06\] lg:pl-10/);
  assert.ok(
    source.split("SUMMARY_ROW_CLASS").length - 1 >= 2,
    "both header and skeleton use SUMMARY_ROW_CLASS",
  );
  assert.ok(
    source.split("SUMMARY_SIDE_CLASS").length - 1 >= 2,
    "both header and skeleton use SUMMARY_SIDE_CLASS",
  );
  assert.match(
    source,
    /metrics\?: readonly SummaryHeaderSkeletonMetric\[\]/,
    "skeleton accepts per-page metric shapes",
  );
  assert.match(source, /item\.pill !== false/, "skeleton skips the pill for plain metrics");
  assert.match(
    source,
    /item\.sub === true/,
    "skeleton only reserves supporting lines where real metrics have them",
  );
  assert.match(
    source,
    /<dl className=\{SUMMARY_SIDE_CLASS\}>/,
    "skeleton uses the same definition list wrapper",
  );
});

test("metric strip skeletons reuse the real label, caption and value rhythm", () => {
  const metrics = read("src/components/shared/MetricStrip.tsx");
  const settings = read("src/components/Settings.tsx");
  const performance = read("src/components/dashboard/PerformanceChart.tsx");

  assert.match(
    metrics,
    /export function MetricSkeleton[\s\S]*?METRIC_LABEL[\s\S]*?METRIC_SUB[\s\S]*?VALUE_CLASSES\[valueSize\]/,
  );
  assert.match(
    metrics,
    /<MetricStrip variant=\{variant\}/,
    "skeleton renders through the real MetricStrip grid",
  );
  assert.match(metrics, /<MetricSkeleton/, "band cells use the shared MetricSkeleton");

  assertShared(
    metrics,
    settings,
    ["sm:pr-8", "sm:border-l sm:border-white/[0.06] sm:pl-8"],
    "settings metric positions",
  );
  assert.match(
    metrics,
    /variant === "settings"[\s\S]*?size="compact"[\s\S]*?sub=\{false\}/,
    "settings skeleton omits captions like the real compact band",
  );

  assertShared(
    metrics,
    performance,
    ["sm:col-span-3", "col-span-2 sm:col-span-1"],
    "performance metric spans",
  );
});

test("watchlist loading and its fallback share the real panel frame", () => {
  const panel = read("src/components/WatchlistPanel.tsx");
  const overview = read("src/components/dashboard/OverviewSkeleton.tsx");
  const fallbacks = read("src/components/dashboard/fallbacks.tsx");
  const body = sliceBetween(
    overview,
    "export function WatchlistBodySkeleton()",
    "export function WatchlistPanelSkeleton()",
  );

  assert.match(
    panel,
    /import \{ WatchlistBodySkeleton \} from "@\/components\/dashboard\/OverviewSkeleton"/,
  );
  assert.match(body, /<MetricStripSkeleton variant="watchlist" cells=\{2\} \/>/);
  assert.match(panel, /<MetricStrip variant="watchlist">/);
  assert.match(body, /<PanelCardSkeleton/, "watchlist body uses the shared panel card skeleton");
  assertShared(
    overview,
    panel,
    [
      "panel [--card-spacing:--spacing(5)]",
      'className="flex flex-row flex-wrap items-center justify-between gap-3"',
    ],
    "watchlist card frame",
  );
  assertShared(
    body,
    panel,
    ["h-[360px]", "sm:h-[440px]", "xl:h-[480px]"],
    "watchlist chart height",
  );
  assert.match(overview, /export function WatchlistPanelSkeleton\(\)[\s\S]*?className="space-y-6"/);
  assert.match(
    panel,
    /return \(\s*<div className="space-y-6">/,
    "real watchlist panel stacks at 24px",
  );
  assert.match(
    fallbacks,
    /function WatchlistFallback\(\) \{\s*return <WatchlistPanelSkeleton \/>;\s*\}/,
    "chunk fallback uses the shared panel skeleton",
  );
});

test("chart card skeleton matches ValueTimeChart card, controls and legend frame", () => {
  const overview = read("src/components/dashboard/OverviewSkeleton.tsx");
  const chart = read("src/components/dashboard/ValueTimeChart.tsx");
  const skeleton = sliceBetween(
    overview,
    "export function ChartCardSkeleton(",
    "export function AllocationCardSkeleton(",
  );

  assertShared(
    skeleton,
    chart,
    [
      "flex flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2",
      "flex flex-wrap items-center gap-2 max-sm:w-full",
      "text-[15px] font-medium text-white",
      'className="mt-3 flex flex-wrap items-center gap-x-1 gap-y-1.5 text-[11px]"',
    ],
    "chart card frame",
  );
  assert.match(skeleton, /chartHeightClassName = "h-\[320px\]"/);
  assert.match(chart, /heightClassName = "h-\[320px\]"/);
  assert.match(skeleton, /<Card /, "skeleton uses the real Card shell");
  assert.match(skeleton, /<CardHeader/, "skeleton uses the real CardHeader spacing");
  assert.match(skeleton, /<CardContent/, "skeleton uses the real CardContent spacing");
  assert.match(skeleton, /<CardTitle/, "skeleton uses the real CardTitle typography");
  assert.match(skeleton, /showSeriesToggle/);
  assert.match(
    skeleton,
    /rounded-lg bg-white\/\[0\.04\]/,
    "chart placeholder matches ValueTimeChart's own loading block",
  );
});

test("allocation card skeleton matches AllocationCard card, selector and legend height", () => {
  const overview = read("src/components/dashboard/OverviewSkeleton.tsx");
  const card = read("src/components/dashboard/shared/AllocationCard.tsx");
  const fallbacks = read("src/components/dashboard/fallbacks.tsx");
  const lazy = read("src/components/dashboard/lazy.tsx");
  const skeleton = sliceBetween(
    overview,
    "export function AllocationCardSkeleton(",
    "export function WatchlistBodySkeleton(",
  );

  assertShared(
    skeleton,
    card,
    [
      "flex min-h-0 flex-col [--card-spacing:--spacing(5)]",
      "flex flex-row flex-wrap items-center justify-between gap-2",
    ],
    "allocation card frame",
  );
  assert.match(skeleton, /showModeSelector = true/, "skeleton can hide the mode selector");
  assert.match(
    skeleton,
    /showModeSelector && <SegmentedControlSkeleton/,
    "selector frame is conditional like the real card",
  );
  assert.match(card, /showModeSelector && \(/, "real card selector is conditional");
  assert.match(skeleton, /rows \* 41 - 1/, "legend block matches each 41px legend row");
  assert.match(card, /py-2\.5/, "legend rows keep 10px vertical padding");
  assert.ok(
    (fallbacks.match(/AllocationCardSkeleton showModeSelector=\{false\}/g) ?? []).length >= 2,
    "account and provider fallbacks hide the selector",
  );
  assert.match(
    lazy,
    /const PortfolioAllocationCard = dynamic\([\s\S]*?loading: \(\) => <AllocationFallback fillsCard \/>/,
  );
});

test("every Dashboard dynamic chunk keeps its dedicated fallback", () => {
  const lazy = read("src/components/dashboard/lazy.tsx");
  const fallbacks = read("src/components/dashboard/fallbacks.tsx");
  const mappings: Array<[string, RegExp]> = [
    ["Sidebar", /const Sidebar = dynamic\([\s\S]*?loading: \(\) => <SidebarPlaceholder \/>/],
    [
      "PortfolioInsightsSection",
      /const PortfolioInsightsSection = dynamic\([\s\S]*?loading: \(\) => <BelowFoldInsightsFallback \/>/,
    ],
    [
      "PortfolioTradeHistory",
      /const PortfolioTradeHistory = dynamic\([\s\S]*?loading: \(\) => <TradeHistoryFallback \/>/,
    ],
    [
      "SettingsView",
      /const SettingsView = dynamic\([\s\S]*?loading: \(\) => <SettingsFallback \/>/,
    ],
    [
      "PerformanceChart",
      /const PerformanceChart = dynamic\([\s\S]*?loading: \(\) => <PerformanceFallback \/>/,
    ],
    [
      "IndividualDashboard",
      /const IndividualDashboard = dynamic\([\s\S]*?loading: \(\) => <StockFallback \/>/,
    ],
    [
      "AccountDashboard",
      /const AccountDashboard = dynamic\([\s\S]*?loading: \(\) => <AccountFallback \/>/,
    ],
    [
      "ProviderDashboard",
      /const ProviderDashboard = dynamic\([\s\S]*?loading: \(\) => <ProviderFallback \/>/,
    ],
    [
      "PortfolioDashboard",
      /const PortfolioDashboard = dynamic\([\s\S]*?loading: \(\) => <PortfolioFallback \/>/,
    ],
    [
      "HoldingsTable",
      /const HoldingsTable = dynamic\([\s\S]*?loading: \(\) => <HoldingsTableFallback \/>/,
    ],
    [
      "WatchlistPanel",
      /const WatchlistPanel = dynamic\([\s\S]*?loading: \(\) => <WatchlistFallback \/>/,
    ],
    ["GoalPanel", /const GoalPanel = dynamic\([\s\S]*?loading: \(\) => <GoalsFallback \/>/],
    [
      "RetirementPanel",
      /const RetirementPanel = dynamic\([\s\S]*?loading: \(\) => <RetirementFallback \/>/,
    ],
    [
      "CreatePortfolioWizard",
      /const CreatePortfolioWizard = dynamic\([\s\S]*?loading: \(\) => <WizardFallback \/>/,
    ],
    [
      "CustomDashboardView",
      /const CustomDashboardView = dynamic\([\s\S]*?loading: \(\) => <CustomDashboardFallback \/>/,
    ],
    [
      "CustomDashboardHome",
      /const CustomDashboardHome = dynamic\([\s\S]*?loading: \(\) => <DashboardsHomeFallback \/>/,
    ],
    [
      "ValueTimeChart",
      /const ValueTimeChart = dynamic\([\s\S]*?loading: \(\) => <ChartFallback \/>/,
    ],
    [
      "PortfolioValueTimeChart",
      /const PortfolioValueTimeChart = dynamic\([\s\S]*?loading: \(\) => <ChartCardSkeleton showSeriesToggle=\{false\} className="lg:col-span-3" \/>/,
    ],
    [
      "AllocationCard",
      /const AllocationCard = dynamic\([\s\S]*?loading: \(\) => <AllocationFallback \/>/,
    ],
    [
      "AccountBreakdownCard",
      /const AccountBreakdownCard = dynamic\([\s\S]*?loading: \(\) => <BreakdownFallback \/>/,
    ],
  ];
  for (const [name, pattern] of mappings) {
    assert.match(lazy, pattern, `${name} must keep its matching loading frame`);
  }
  assert.doesNotMatch(
    lazy,
    /function ViewFallback/,
    "unrelated screens must not share a generic fallback",
  );
  assert.doesNotMatch(fallbacks, /function ViewFallback/, "fallbacks stay dedicated per screen");
  assert.match(lazy, /const Sidebar = dynamic\([\s\S]*?ssr: false/, "sidebar stays out of SSR");
  assert.match(
    fallbacks,
    /function SidebarPlaceholder\(\)[\s\S]*?useSidebarWidth\(\)[\s\S]*?useSidebarCollapsed\(\)/,
  );
});

test("page-level fallbacks keep the real root spacing and shared frames", () => {
  const fallbacks = read("src/components/dashboard/fallbacks.tsx");
  const settings = read("src/components/Settings.tsx");
  const goals = read("src/components/GoalPanel.tsx");
  const retirement = read("src/components/RetirementPanel.tsx");
  const performance = read("src/components/dashboard/PerformanceChart.tsx");
  const customHome = read("src/components/dashboard/CustomDashboardHome.tsx");
  const custom = read("src/components/dashboard/CustomDashboard.tsx");
  const wizard = read("src/components/CreatePortfolioWizard.tsx");
  const tradeHistory = read("src/components/dashboard/PortfolioTradeHistory.tsx");

  const settingsFallback = sliceBetween(
    fallbacks,
    "const SETTINGS_PREFERENCE_ROWS",
    "function WatchlistFallback()",
  );
  assert.match(settingsFallback, /<section className="space-y-5 pb-16 xl:pb-0" aria-busy="true">/);
  assert.match(settings, /<section className="space-y-5 pb-16 xl:pb-0">/);
  assert.match(settingsFallback, /<PageHeaderSkeleton/);
  assert.match(settingsFallback, /<MetricStripSkeleton variant="settings" \/>/);
  assert.match(
    settingsFallback,
    /<AllocationCardSkeleton showModeSelector=\{false\} rowCount=\{3\} \/>/,
  );
  assert.doesNotMatch(
    settingsFallback,
    /hidden h-\[300px\]/,
    "the palette preview is visible on mobile like the real card",
  );
  assert.match(settingsFallback, /xl:grid-cols-\[minmax\(0,1fr\)_20rem\] xl:gap-10/);
  assert.match(settings, /xl:grid-cols-\[minmax\(0,1fr\)_20rem\] xl:gap-10/);
  assert.match(settingsFallback, /md:grid-cols-\[minmax\(0,1fr\)_15rem\] md:items-center md:gap-8/);
  assert.match(settings, /md:grid-cols-\[minmax\(0,1fr\)_15rem\] md:items-center md:gap-8/);
  assert.equal(
    (settingsFallback.match(/kind: "(?:select|range|toggle)"/g) ?? []).length,
    5,
    "preferences skeleton has all five real rows",
  );

  const goalsFallback = sliceBetween(
    fallbacks,
    "function GoalsFallback()",
    "const WIZARD_STEP_SLOTS",
  );
  assert.match(goalsFallback, /<div className="space-y-8" aria-busy="true">/);
  assert.match(goals, /return \(\s*<div className="space-y-8">/);
  assert.match(goalsFallback, /<MetricStrip variant=\{hasGoal \? "goals" : "goals-empty"\}>/);
  assert.match(goals, /<MetricStrip variant=\{focusGoal \? "goals" : "goals-empty"\}>/);
  assert.match(goalsFallback, /h-\[320px\][\s\S]*?sm:h-\[400px\]/);
  assert.match(goals, /h-\[320px\] sm:h-\[400px\]/);

  const retirementFallback = sliceBetween(
    fallbacks,
    "function RetirementFallback()",
    "const GOALS_METRIC_SLOTS",
  );
  assert.match(retirementFallback, /<div className="space-y-8" aria-busy="true">/);
  assert.match(retirement, /return \(\s*<div className="space-y-8">/);
  assertShared(
    retirementFallback,
    retirement,
    [
      'className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-[1.6fr_1fr_1fr_1fr] lg:gap-x-10"',
      "col-span-2 min-w-0 lg:col-span-1",
      "h-[320px] w-full sm:h-[400px]",
      '<div className="min-w-0">',
    ],
    "retirement panel frame",
  );
  const incomeBreakdown = read("src/components/RetirementIncomeBreakdown.tsx");
  assertShared(
    retirementFallback,
    incomeBreakdown,
    [
      "panel relative [--card-spacing:--spacing(5)]",
      "min-w-0 pr-7",
      "grid gap-6 md:grid-cols-[minmax(0,230px)_minmax(0,1fr)] md:items-center",
      "mt-5 grid grid-cols-3 gap-4 border-t border-white/[0.06] pt-4",
      "h-7 w-7",
    ],
    "retirement income breakdown frame",
  );
  assert.match(
    retirementFallback,
    /<SectionHeading/,
    "retirement fallback includes the income breakdown heading",
  );
  assert.match(
    retirementFallback,
    /<CardContent>/,
    "retirement fallback uses the real panel card content frame",
  );
  assert.doesNotMatch(
    retirementFallback,
    /<aside|xl:grid-cols-\[minmax\(0,1fr\)_340px\]|RETIREMENT_SLIDER_SLOTS/,
    "plan inputs live in the sidebar; the panel no longer renders an assumptions column",
  );
  assert.doesNotMatch(retirement, /<aside|xl:grid-cols-\[minmax\(0,1fr\)_340px\]/);

  const performanceFallback = sliceBetween(
    fallbacks,
    "function PerformanceFallback()",
    "// Individual holding",
  );
  assert.match(performanceFallback, /flex min-h-\[calc\(100vh-6\.5rem\)\] flex-col gap-5/);
  assert.match(performance, /className="flex min-h-\[calc\(100vh-6\.5rem\)\] flex-col gap-5"/);
  assert.match(performanceFallback, /<PageHeaderSkeleton/);
  assert.match(performanceFallback, /<MetricStripSkeleton variant="performance" \/>/);
  assert.match(performanceFallback, /<PanelCardSkeleton/);
  assertShared(
    performanceFallback,
    performance,
    ["flex flex-1 flex-col overflow-hidden"],
    "performance card frame",
  );
  assert.match(
    performanceFallback,
    /h-\[340px\] w-full shrink-0 bg-white\/\[0\.04\] sm:h-\[420px\] lg:h-\[480px\]/,
  );
  assert.match(
    performance,
    /h-\[340px\] w-full shrink-0 select-none sm:h-\[420px\] lg:h-\[480px\]/,
  );
  assert.match(performanceFallback, /<p className="text-xs leading-relaxed text-zinc-400">/);
  assert.match(performance, /<p className="text-xs leading-relaxed text-zinc-400">/);

  const stockFallback = sliceBetween(
    fallbacks,
    "function StockFallback()",
    "const SETTINGS_PREFERENCE_ROWS",
  );
  const stock = read("src/components/StockDetail.tsx");
  assert.match(stockFallback, /<div className="space-y-6" aria-busy="true">/);
  assert.match(stockFallback, /<PageHeaderSkeleton/);
  assert.match(stockFallback, /<SummaryHeaderSkeleton/);
  assert.match(
    stockFallback,
    /<SummaryHeaderSkeleton\s+layout="ledger"\s+metrics=\{\[\s*\{ pill: false, sub: true \},\s*\{ pill: false, sub: true \},\s*\{ pill: false, sub: true \},?\s*\]\}/,
  );
  assert.match(
    stockFallback,
    /<ChartCardSkeleton showSeriesToggle=\{false\} chartHeightClassName="h-\[320px\] sm:h-\[420px\]" \/>/,
  );
  assert.match(stock, /heightClassName="h-\[320px\] sm:h-\[420px\]"/);
  assert.match(
    stockFallback,
    /title=\{<InlineSkeleton className="h-\[0\.8em\] w-16 bg-white\/\[0\.05\]" \/>\}/,
  );

  const homeFallback = sliceBetween(
    fallbacks,
    "function DashboardsHomeFallback()",
    "function CustomDashboardFallback()",
  );
  assert.match(homeFallback, /<div className="space-y-5" aria-busy="true">/);
  assert.match(customHome, /<div className="space-y-5">/);
  assertShared(
    homeFallback,
    customHome,
    [
      'className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"',
      "min-h-44 rounded-2xl bg-white/[0.04]",
    ],
    "dashboard gallery frame",
  );
  assert.match(homeFallback, /<PageHeaderSkeleton/);

  const customFallback = sliceBetween(
    fallbacks,
    "function CustomDashboardFallback()",
    "// Portfolio holdings",
  );
  assert.match(customFallback, /<div className="space-y-5" aria-busy="true">/);
  assert.match(custom, /return \(\s*<div className="space-y-5">/);
  assertShared(
    customFallback,
    custom,
    ['className="grid grid-cols-1 gap-4 lg:grid-cols-2"'],
    "custom dashboard widget grid",
  );
  assert.ok(customFallback.includes("panel min-w-0 overflow-hidden p-5"));
  assert.ok(custom.includes("panel min-w-0 overflow-hidden p-5"));

  const wizardFallback = sliceBetween(
    fallbacks,
    "function WizardFallback()",
    "// Below-fold placeholders",
  );
  assertShared(
    wizardFallback,
    wizard,
    [
      'className="mx-auto my-3 w-full px-0 sm:my-5"',
      'className="relative mx-auto w-full max-w-3xl py-2 sm:py-6"',
      'className="grid grid-cols-3 gap-3"',
      'className="flex min-h-[76px] items-center justify-between gap-4',
      "min-h-[88px]",
    ],
    "wizard frame",
  );
  assert.match(wizardFallback, /<fieldset className="space-y-2\.5">/);
  assert.match(wizardFallback, /space-y-7/);

  const tradeFallback = sliceBetween(
    fallbacks,
    "function TradeHistoryFallback()",
    "function BelowFoldInsightsFallback()",
  );
  const tradeRow = read("src/components/shared/TradeRow.tsx");
  assertShared(
    tradeFallback,
    tradeHistory,
    ["max-h-[320px] divide-y divide-white/[0.05] overflow-auto border-y border-white/[0.06]"],
    "trade history frame",
  );
  assertShared(
    tradeFallback,
    tradeRow,
    ["flex items-center gap-3 px-1 py-2.5"],
    "trade history row frame",
  );
  assert.match(tradeFallback, /<SectionHeading/);
  assert.match(tradeFallback, /divider|meta=/);
});

test("drill-down fallbacks mirror their real page structures", () => {
  const fallbacks = read("src/components/dashboard/fallbacks.tsx");
  const account = read("src/components/dashboard/AccountDashboard.tsx");
  const provider = read("src/components/dashboard/ProviderDashboard.tsx");
  const portfolio = read("src/components/dashboard/PortfolioDashboard.tsx");
  const holdings = read("src/components/dashboard/HoldingsTable.tsx");
  const overview = read("src/components/dashboard/OverviewSkeleton.tsx");

  const drilldownHeader = sliceBetween(
    fallbacks,
    "function DrilldownFallbackHeader(",
    "// Account drill-down",
  );
  const accountFallback = sliceBetween(
    fallbacks,
    "function AccountFallback()",
    "// Provider drill-down",
  );
  const providerFallback = sliceBetween(
    fallbacks,
    "function ProviderFallback()",
    "// Portfolio drill-down",
  );
  assert.match(drilldownHeader, /<PageHeaderSkeleton/);
  assert.ok(
    drilldownHeader.includes("description="),
    "drill-down header reserves the description line",
  );
  assert.ok(
    drilldownHeader.includes("mobileDescription="),
    "drill-down header reserves the mobile metadata line",
  );
  assert.ok(
    /below=\{\s*provider \?/.test(drilldownHeader),
    "provider header reserves the included-holdings row",
  );
  for (const [label, fallback, real, headerCall] of [
    ["account", accountFallback, account, /<DrilldownFallbackHeader \/>/],
    ["provider", providerFallback, provider, /<DrilldownFallbackHeader provider \/>/],
  ] as const) {
    assert.match(
      fallback,
      /<div className="space-y-6" aria-busy="true">/,
      `${label} fallback uses DashboardLevel spacing`,
    );
    assert.match(fallback, headerCall, `${label} fallback uses the shared drill-down header`);
    assert.match(fallback, /<SummaryHeaderSkeleton metrics=\{DRILLDOWN_SUMMARY_METRICS\} \/>/);
    assertShared(
      fallback,
      real,
      [
        'className="grid grid-cols-1 gap-4 lg:grid-cols-5"',
        "min-w-0 lg:col-span-3",
        "min-w-0 lg:col-span-2",
      ],
      `${label} chart/allocation grid`,
    );
    assert.match(fallback, /<ChartCardSkeleton showSeriesToggle=\{false\}/);
    assert.match(fallback, /<AllocationCardSkeleton showModeSelector=\{false\} fillsCard \/>/);
    assert.match(fallback, /<DrilldownTreeSkeleton \/>/);
    assert.match(fallback, /<SectionHeading/);
    assert.match(real, /<SummaryHeader/);
    assert.ok(
      real.includes("mobileDescription="),
      `${label} page renders its mobile metadata line`,
    );
  }

  const portfolioFallback = sliceBetween(
    fallbacks,
    "function PortfolioFallback()",
    "const DASHBOARD_HOME_CARD_SLOTS",
  );
  assert.match(portfolioFallback, /<div className="space-y-6" aria-busy="true">/);
  assert.match(portfolioFallback, /<PageHeaderSkeleton/);
  assert.match(
    portfolioFallback,
    /<SummaryHeaderSkeleton metrics=\{\[\{ pill: true \}, \{ pill: false, sub: true \}\]\} \/>/,
  );
  assert.match(
    portfolioFallback,
    /<ChartCardSkeleton showSeriesToggle=\{false\} className="lg:col-span-3" \/>/,
  );
  assert.match(portfolioFallback, /<AllocationCardSkeleton fillsCard \/>/);
  assert.match(portfolioFallback, /<HoldingsTableSkeleton \/>/);
  assert.match(portfolioFallback, /<TradeHistoryFallback \/>/);
  assert.match(portfolio, /ariaLabel="Portfolio summary"/);
  assert.match(portfolio, /label: "Holdings"/);

  const holdingsSkeleton = sliceBetween(
    overview,
    "const HOLDINGS_ROW_SLOTS",
    "export function InsightsSkeleton()",
  );
  assertShared(
    holdingsSkeleton,
    holdings,
    [
      '<Table className="border-b border-white/[0.06]">',
      "h-9 px-2 text-[11px] font-normal text-zinc-500",
      "hidden md:table-cell",
      "hidden text-right lg:table-cell",
      "hidden text-right xl:table-cell",
      "hidden text-right sm:table-cell",
      "hidden text-right 2xl:table-cell",
    ],
    "holdings table frame",
  );
  assert.match(holdingsSkeleton, /<SectionHeading/);
  assert.match(holdingsSkeleton, /flex flex-wrap items-center gap-2/);
});

test("footer and empty frames reuse the real shared primitives", () => {
  const overview = read("src/components/dashboard/OverviewSkeleton.tsx");
  const fallbacks = read("src/components/dashboard/fallbacks.tsx");

  for (const symbol of ["PageHeader", "SectionHeading", "EmptyState"]) {
    assert.match(
      overview,
      new RegExp(`import \\{[^}]*\\b${symbol}\\b[^}]*\\} from "@/components/shared/`),
      `OverviewSkeleton imports ${symbol}`,
    );
    assert.match(overview, new RegExp(`<${symbol}[\\s>]`), `OverviewSkeleton renders ${symbol}`);
  }
  for (const symbol of ["Card", "CardContent", "CardHeader", "CardTitle"]) {
    assert.match(
      overview,
      new RegExp(`import \\{[^}]*\\b${symbol}\\b[^}]*\\} from "@/components/ui/card"`),
      `OverviewSkeleton imports ${symbol}`,
    );
    assert.match(overview, new RegExp(`<${symbol}[\\s>]`), `OverviewSkeleton renders ${symbol}`);
  }
  assert.match(
    overview,
    /import \{\s*Table,\s*TableBody,\s*TableCell,\s*TableHead,\s*TableHeader,\s*TableRow,?\s*\} from "@\/components\/ui\/table"/,
  );

  const fallbackCode = fallbacks.slice(fallbacks.indexOf("const DRILLDOWN_SUMMARY_METRICS"));
  assert.match(
    fallbackCode,
    /<PageHeaderSkeleton/,
    "headers go through the shared PageHeader skeleton",
  );
  assert.match(
    fallbackCode,
    /<SectionHeading/,
    "section rows go through the shared SectionHeading",
  );
  assert.doesNotMatch(
    fallbackCode,
    /h-\[400px\] rounded-\[1\.25rem\]/,
    "no ad-hoc drill-down chart blocks remain",
  );
  assert.doesNotMatch(
    fallbackCode,
    /Skeleton className="h-5 w-40/,
    "section headings are no longer hand-sized",
  );
  assert.doesNotMatch(
    fallbackCode,
    /className="panel p-4"/,
    "panel skeletons use the Card frame, not manual padding",
  );
});

test("sidebar skeleton mirrors the real sidebar search, rail and loading cards", () => {
  const overview = read("src/components/dashboard/OverviewSkeleton.tsx");
  const sidebarDir = new URL("../src/components/sidebar/", import.meta.url);
  const sidebar = [
    read("src/components/Sidebar.tsx"),
    ...readdirSync(sidebarDir).map((name) => readFileSync(new URL(name, sidebarDir), "utf8")),
  ].join("\n");
  const start = overview.indexOf("export function SidebarSkeleton(");
  assert.ok(start >= 0, "SidebarSkeleton is defined");
  const skeleton = overview.slice(start);

  assertShared(
    skeleton,
    sidebar,
    [
      'className="hidden xl:flex relative shrink-0 flex-col h-screen sticky top-0 border-r',
      "bg-black",
      "xl:hidden fixed top-3 left-3 z-40",
      "size-11",
      'className="flex shrink-0 items-center gap-1.5 px-3 pt-3 pb-2 xl:pt-5"',
      "h-[92px] rounded-2xl bg-white/5",
      "mx-auto h-9 w-9 rounded-lg bg-white/5",
      "px-3 pb-3 pt-1",
      'className="space-y-3"',
    ],
    "sidebar frame",
  );
  assert.match(
    overview,
    /SIDEBAR_DOCK_SLOTS = \[\s*"dashboard",\s*"performance",\s*"watchlist",\s*"goals",\s*"retirement",\s*"settings",?\s*\]/,
  );
  assert.match(skeleton, /collapsed \?/);
  assert.match(skeleton, /p-2 xl:pt-4/);
  assert.match(sidebar, /p-2 xl:pt-4/);
});

test("contextual sidebar panel skeleton shares the real row rhythm", () => {
  const panel = read("src/components/shell/panel-ui.tsx");
  const goals = read("src/components/shell/panels/GoalsSidebarPanel.tsx");
  const watchlist = read("src/components/shell/panels/WatchlistSidebarPanel.tsx");

  assert.match(
    panel,
    /<div className="space-y-0\.5" aria-busy="true">/,
    "PanelSkeleton uses PanelSection's list gap",
  );
  assert.ok(
    (panel.match(/className="space-y-0\.5"/g) ?? []).length >= 2,
    "PanelSection and PanelSkeleton share space-y-0.5",
  );
  assert.match(panel, /variant === "goal" \? "gap-2 py-2" : "gap-2 py-1\.5"/);
  assert.match(goals, /<PanelSkeleton rows=\{2\} variant="goal" \/>/);
  assert.match(watchlist, /<PanelSkeleton rows=\{3\} \/>/);
});

test("the test script discovers every test file under tests via a glob", () => {
  const packageJson = read("package.json");
  assert.match(
    packageJson,
    /"test":\s*"node [^"]*--test \\"tests\/\*\*\/\*\.test\.\*\\""/,
    "npm test uses Node's glob discovery rooted at tests/",
  );
  assert.doesNotMatch(
    packageJson,
    /"test":\s*"[^"]*tests\/returns\.test\.mts/,
    "new test files are not added to a literal list",
  );
});
