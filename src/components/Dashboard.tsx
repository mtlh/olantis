"use client";
import {
  usePortfolios,
  useSnapshots,
  useAccounts,
  useTransactions,
  useProviders,
  useHoldings,
  useSettings,
  useDashboards,
  useWorkspaceBootstrap,
  type Account,
  type Holding,
  type Portfolio,
  type Provider,
  type SavedDashboard,
  type Snapshot,
} from "@/lib/store";
import { workspaceDataNeeds, type WorkspaceSection } from "@/lib/workspace-data";
import { useMemo, useState, useCallback, useDeferredValue } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { Plus, AlertTriangle } from "lucide-react";
import dynamic from "next/dynamic";
import { MainDashboard } from "@/components/dashboard/MainDashboard";
import { useAccountProviderDashboardData } from "@/components/dashboard/useAccountProviderDashboardData";
import { useBrandIconWarmup } from "@/components/useBrandIconWarmup";
import { usePortfolioOverviewInsights } from "@/components/dashboard/usePortfolioOverviewInsights";
import { useStaleHoldings } from "@/components/dashboard/useStaleHoldings";
import { useDashboardChartData } from "@/components/dashboard/useDashboardChartData";
import { useAfterFirstPaint } from "@/components/dashboard/useAfterFirstPaint";
import { useIdleReady } from "@/components/useIdleReady";
import { DashboardGoalCard } from "@/components/dashboard/DashboardGoalCard";
import { PriceFreshnessCard } from "@/components/dashboard/PriceFreshnessCard";
import {
  usePortfolioAllocation,
  type AllocationMode,
} from "@/components/dashboard/usePortfolioAllocation";
import { useHoldingViewData } from "@/components/dashboard/useHoldingViewData";
import {
  EMPTY_SELECTION,
  useDashboardSelection,
} from "@/components/dashboard/useDashboardSelection";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

import { resolvePortfolioColor } from "@/lib/colors";
import { useSidebarCollapsed, useSidebarWidth } from "@/lib/sidebar-layout";
import {
  AccountsBreakdownSkeleton,
  AllocationCardSkeleton,
  ChartCardSkeleton,
  DrilldownTreeSkeleton,
  HoldingsTableSkeleton,
  InsightsSkeleton,
  PageHeaderSkeleton,
  PanelCardSkeleton,
  RangeSelectorSkeleton,
  SegmentedControlSkeleton,
  SidebarSkeleton,
  WatchlistPanelSkeleton,
  type BreakdownSkeletonRow,
} from "@/components/dashboard/OverviewSkeleton";
import { usePalette } from "@/lib/palette";
import {
  filterByRange,
  fmtPrice,
  holdingValueGBP,
  holdingCostGBP,
  holdingsCostGBP,
  holdingsValueGBP,
  lookupQuote,
  pctChange,
  plural,
  todayISODate,
  valueChangeOverRange,
} from "@/lib/format";
import { useRetirementPlan } from "@/lib/use-retirement-plan";
import { returnChangeOverRange, type ReturnPoint } from "@/lib/returns";
import {
  parseSymbolSearchResults,
  resolveNewHoldingSymbol,
  type ResolvedNewHolding,
} from "@/lib/holding-symbol";
import type { ChartRange } from "@/components/dashboard/shared/ChartRangeSelector";
import type { DashboardDraft } from "@/components/dashboard/DashboardCreatorDialog";
import type { HoldingFormData } from "@/components/dashboard/HoldingDialog";
import { MetricSkeleton, MetricStrip, MetricStripSkeleton } from "@/components/shared/MetricStrip";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/EmptyState";
import { SummaryHeaderSkeleton } from "@/components/shared/SummaryHeader";
import { PageHeader } from "@/components/shared/PageHeader";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { TradeRow } from "@/components/shared/TradeRow";
import { InlineSkeleton, Skeleton } from "@/components/ui/skeleton";

// Sections and dialogs that are not part of the default dashboard view each get
// their own chunk, so the first paint of a workspace route never parses views it
// does not show. The placeholders copy each section's stable frame (heading,
// hairlines, card edges) so a late chunk cannot move what is already on screen.
// The sidebar ships in its own chunk and only mounts at idle (see the
// idleReady gate at the render site): its tree, search, dialogs and icon set
// are the largest single block of hydration work on every workspace route,
// and none of it is needed for the first paint of the page it frames. The
// placeholder reserves the exact desktop width (and the mobile menu button's
// fixed spot) so the late mount cannot shift layout.
const Sidebar = dynamic(() => import("@/components/Sidebar").then((module) => module.Sidebar), {
  ssr: false,
  loading: () => <SidebarPlaceholder />,
});
const PortfolioInsightsSection = dynamic(
  () =>
    import("@/components/dashboard/PortfolioInsightsSection").then(
      (module) => module.PortfolioInsightsSection,
    ),
  { ssr: false, loading: () => <BelowFoldInsightsFallback /> },
);
const PortfolioTradeHistory = dynamic(
  () =>
    import("@/components/dashboard/PortfolioTradeHistory").then(
      (module) => module.PortfolioTradeHistory,
    ),
  { ssr: false, loading: () => <TradeHistoryFallback /> },
);
const SettingsView = dynamic(
  () => import("@/components/Settings").then((module) => module.SettingsView),
  { loading: () => <SettingsFallback /> },
);
// Only one dashboard level renders at a time, so the account, provider and
// holding trees (and the performance page) are split out of the overview chunk
// and loaded when the user actually opens them.
const PerformanceChart = dynamic(
  () => import("@/components/dashboard/PerformanceChart").then((module) => module.PerformanceChart),
  { loading: () => <PerformanceFallback /> },
);
const IndividualDashboard = dynamic(
  () =>
    import("@/components/dashboard/IndividualDashboard").then(
      (module) => module.IndividualDashboard,
    ),
  { loading: () => <StockFallback /> },
);
const AccountDashboard = dynamic(
  () => import("@/components/dashboard/AccountDashboard").then((module) => module.AccountDashboard),
  { loading: () => <AccountFallback /> },
);
const ProviderDashboard = dynamic(
  () =>
    import("@/components/dashboard/ProviderDashboard").then((module) => module.ProviderDashboard),
  { loading: () => <ProviderFallback /> },
);
// The portfolio level pulls in HoldingsTable, whose row-actions menu and sort
// select are the only eager users of Base UI's menu/select primitives — and
// those drag the whole floating-ui stack (~65KB gzip) into the first load.
// The overview never shows a holdings table, so the level ships as its own
// chunk like the account and provider drill-downs above.
const PortfolioDashboard = dynamic(
  () =>
    import("@/components/dashboard/PortfolioDashboard").then((module) => module.PortfolioDashboard),
  { loading: () => <PortfolioFallback /> },
);
const HoldingsTable = dynamic(
  () => import("@/components/dashboard/HoldingsTable").then((module) => module.HoldingsTable),
  { loading: () => <HoldingsTableFallback /> },
);
const WatchlistPanel = dynamic(
  () => import("@/components/WatchlistPanel").then((module) => module.WatchlistPanel),
  { loading: () => <WatchlistFallback /> },
);
const GoalPanel = dynamic(
  () => import("@/components/GoalPanel").then((module) => module.GoalPanel),
  { loading: () => <GoalsFallback /> },
);
const RetirementPanel = dynamic(
  () => import("@/components/RetirementPanel").then((module) => module.RetirementPanel),
  { loading: () => <RetirementFallback /> },
);
const CreatePortfolioWizard = dynamic(
  () => import("@/components/CreatePortfolioWizard").then((module) => module.CreatePortfolioWizard),
  { ssr: false, loading: () => <WizardFallback /> },
);
const HoldingDialog = dynamic(
  () => import("@/components/dashboard/HoldingDialog").then((module) => module.HoldingDialog),
  { ssr: false },
);
const TradeDialog = dynamic(
  () => import("@/components/TradeDialog").then((module) => module.TradeDialog),
  { ssr: false },
);
const AssignHoldingDialog = dynamic(
  () =>
    import("@/components/dashboard/AssignHoldingDialog").then(
      (module) => module.AssignHoldingDialog,
    ),
  { ssr: false },
);
const EditPortfolioDialog = dynamic(
  () =>
    import("@/components/dashboard/EditPortfolioDialog").then(
      (module) => module.EditPortfolioDialog,
    ),
  { ssr: false },
);
const DashboardCreatorDialog = dynamic(
  () =>
    import("@/components/dashboard/DashboardCreatorDialog").then(
      (module) => module.DashboardCreatorDialog,
    ),
  { ssr: false },
);
const CustomDashboardView = dynamic(
  () => import("@/components/dashboard/CustomDashboard").then((module) => module.CustomDashboard),
  { loading: () => <CustomDashboardFallback /> },
);
const CustomDashboardHome = dynamic(
  () =>
    import("@/components/dashboard/CustomDashboardHome").then(
      (module) => module.CustomDashboardHome,
    ),
  { loading: () => <DashboardsHomeFallback /> },
);
const DeleteConfirmationDialog = dynamic(
  () =>
    import("@/components/dashboard/shared/DeleteConfirmationDialog").then(
      (module) => module.DeleteConfirmationDialog,
    ),
  { ssr: false },
);
// Recharts pulls ~100KB+ into the critical bundle. The overview and
// portfolio charts load after first paint; the fallbacks below keep their
// panel frames stable so nothing shifts when the chunk lands.
const loadValueTimeChart = () =>
  import("@/components/dashboard/ValueTimeChart").then((module) => ({
    default: module.ValueTimeChart,
  }));
const ValueTimeChart = dynamic(loadValueTimeChart, {
  ssr: false,
  loading: () => <ChartFallback />,
});
const PortfolioValueTimeChart = dynamic(loadValueTimeChart, {
  ssr: false,
  loading: () => <ChartCardSkeleton showSeriesToggle={false} className="lg:col-span-3" />,
});
const loadAllocationCard = () =>
  import("@/components/dashboard/shared/AllocationCard").then((module) => ({
    default: module.AllocationCard,
  }));
const AllocationCard = dynamic(loadAllocationCard, {
  ssr: false,
  loading: () => <AllocationFallback />,
});
const PortfolioAllocationCard = dynamic(loadAllocationCard, {
  ssr: false,
  loading: () => <AllocationFallback fillsCard />,
});
const AccountBreakdownCard = dynamic(
  () =>
    import("@/components/dashboard/AccountBreakdownCard").then((module) => ({
      default: module.AccountBreakdownCard,
    })),
  { ssr: false, loading: () => <BreakdownFallback /> },
);

// Shared summary frame: every dashboard level leads with the hero value and
// its side metrics (SummaryHeader), so one placeholder covers the overview,
// account, provider and portfolio headers. Performance keeps its own
// MetricStrip band below.

// Overview chart/allocation/breakdown chunks load after first paint. Each
// fallback uses the same outer frame and type classes as its real card (see
// OverviewSkeleton), so a late chunk cannot shift what is already on screen.
function ChartFallback() {
  return <ChartCardSkeleton className="lg:col-span-2" />;
}

function AllocationFallback({
  rows,
  fillsCard = false,
}: { rows?: number; fillsCard?: boolean } = {}) {
  return <AllocationCardSkeleton rowCount={rows} fillsCard={fillsCard} />;
}

function BreakdownFallback() {
  return <AccountsBreakdownSkeleton />;
}

function buildBreakdownSkeletonRows(
  accounts: Account[],
  providers: Provider[],
  portfolios: Portfolio[],
  directHoldings: Holding[],
): BreakdownSkeletonRow[] {
  // Same child rows AccountBreakdownCard will paint: one per provider, one per
  // provider-less portfolio, plus at most one "Direct holdings" row per account
  // when it has ungrouped direct holdings.
  const children = new Map(accounts.map((account) => [account.id, [] as string[]]));
  const pushChild = (accountId: string | null | undefined, childId: string) => {
    if (!accountId) return;
    children.get(accountId)?.push(childId);
  };
  for (const provider of providers) pushChild(provider.accountId, provider.id);
  for (const portfolio of portfolios) {
    if (!portfolio.providerId) pushChild(portfolio.accountId, portfolio.id);
  }
  const directAccounts = new Set<string>();
  for (const holding of directHoldings) {
    if (holding.portfolioId || holding.providerId || !holding.accountId) continue;
    if (directAccounts.has(holding.accountId)) continue;
    directAccounts.add(holding.accountId);
    pushChild(holding.accountId, `${holding.accountId}:direct`);
  }
  return accounts.map((account) => ({ id: account.id, childIds: children.get(account.id) ?? [] }));
}

function SidebarPlaceholder() {
  // Same stored width/collapsed choice the real sidebar will mount with, so
  // the deferred chunk never pushes the workspace sideways when it lands.
  const { width } = useSidebarWidth();
  const { collapsed } = useSidebarCollapsed();
  return <SidebarSkeleton width={width} collapsed={collapsed} />;
}

const DRILLDOWN_SUMMARY_METRICS = [
  { pill: true },
  { pill: true, sub: true },
  { pill: false, sub: true },
] as const;

function DrilldownFallbackHeader({ provider = false }: { provider?: boolean }) {
  return (
    <PageHeaderSkeleton
      titleWidth="w-40"
      icon={provider ? <Skeleton className="h-6 w-6 rounded-lg bg-white/5" /> : undefined}
      description={<InlineSkeleton className="h-[0.75em] w-48 bg-white/5" />}
      mobileDescription={<InlineSkeleton className="h-[0.75em] w-56 bg-white/5" />}
      below={
        provider ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-[11px] text-zinc-500">
              <InlineSkeleton className="h-[0.8em] w-24 bg-white/5" />
            </span>
            <Skeleton className="h-[23px] w-28 rounded-full border border-white/10 bg-white/[0.04]" />
            <Skeleton className="h-[23px] w-24 rounded-full border border-white/10 bg-white/[0.04]" />
          </div>
        ) : undefined
      }
      actions={
        <>
          <Skeleton className="h-7 w-12 rounded-full bg-white/[0.05]" />
          <Skeleton className="h-7 w-32 rounded-full bg-white/[0.09]" />
          <Skeleton className="h-7 w-9 rounded-full bg-white/[0.05] sm:w-20" />
        </>
      }
    />
  );
}

// Account drill-down: header, metric band, chart/allocation row and tree.
function AccountFallback() {
  return (
    <div className="space-y-6" aria-busy="true">
      <DrilldownFallbackHeader />
      <SummaryHeaderSkeleton metrics={DRILLDOWN_SUMMARY_METRICS} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <ChartCardSkeleton showSeriesToggle={false} className="min-w-0 lg:col-span-3" />
        <div className="min-w-0 lg:col-span-2">
          <AllocationCardSkeleton showModeSelector={false} fillsCard />
        </div>
      </div>
      <section>
        <SectionHeading title={<InlineSkeleton className="h-[0.8em] w-40 bg-white/5" />} />
        <DrilldownTreeSkeleton />
      </section>
    </div>
  );
}

// Provider drill-down: same skeleton as an account plus the included-holdings row.
function ProviderFallback() {
  return (
    <div className="space-y-6" aria-busy="true">
      <DrilldownFallbackHeader provider />
      <SummaryHeaderSkeleton metrics={DRILLDOWN_SUMMARY_METRICS} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <ChartCardSkeleton showSeriesToggle={false} className="min-w-0 lg:col-span-3" />
        <div className="min-w-0 lg:col-span-2">
          <AllocationCardSkeleton showModeSelector={false} fillsCard />
        </div>
      </div>
      <section>
        <SectionHeading title={<InlineSkeleton className="h-[0.8em] w-40 bg-white/5" />} />
        <DrilldownTreeSkeleton />
      </section>
    </div>
  );
}

// Portfolio drill-down: header, two metric cells, chart + allocation, holdings
// table and trade history — the same children PortfolioDashboard renders.
function PortfolioFallback() {
  return (
    <div className="space-y-6" aria-busy="true">
      <PageHeaderSkeleton
        titleWidth="w-40"
        icon={<Skeleton className="h-6 w-6 rounded-lg bg-white/5" />}
        titleAdornment={<InlineSkeleton className="h-[0.75em] w-16 bg-white/5" />}
        actions={
          <>
            <Skeleton className="h-7 w-7 rounded-full bg-white/[0.05]" />
            <Skeleton className="h-7 w-32 rounded-full bg-white/[0.09]" />
            <Skeleton className="h-7 w-9 rounded-full bg-white/[0.05] sm:w-20" />
          </>
        }
      />
      <SummaryHeaderSkeleton metrics={[{ pill: true }, { pill: false, sub: true }]} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <ChartCardSkeleton showSeriesToggle={false} className="lg:col-span-3" />
        <div className="min-w-0 lg:col-span-2">
          <AllocationCardSkeleton fillsCard />
        </div>
      </div>
      <HoldingsTableSkeleton />
      <TradeHistoryFallback />
    </div>
  );
}

const DASHBOARD_HOME_CARD_SLOTS = [
  "dashboard-card-1",
  "dashboard-card-2",
  "dashboard-card-3",
] as const;
const CUSTOM_WIDGET_SLOTS = ["widget-1", "widget-2", "widget-3", "widget-4"] as const;

function DashboardsHomeFallback() {
  return (
    <div className="space-y-5" aria-busy="true">
      <PageHeaderSkeleton
        titleWidth="w-32"
        description={<InlineSkeleton className="h-[0.75em] w-80 max-w-full bg-white/[0.05]" />}
        actions={<Skeleton className="h-7 w-36 rounded-full bg-white/[0.09]" />}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {DASHBOARD_HOME_CARD_SLOTS.map((slot) => (
          <Skeleton key={slot} className="min-h-44 rounded-2xl bg-white/[0.04]" />
        ))}
      </div>
    </div>
  );
}

function CustomDashboardFallback() {
  return (
    <div className="space-y-5" aria-busy="true">
      <PageHeaderSkeleton
        titleWidth="w-40"
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Skeleton className="h-1.5 w-1.5 rounded-full bg-white/[0.04]" />
            <InlineSkeleton className="h-[0.75em] w-16 bg-white/[0.05]" />
            <span className="text-zinc-600">·</span>
            <InlineSkeleton className="h-[0.75em] w-24 bg-white/[0.05]" />
          </span>
        }
        actions={
          <>
            <Skeleton className="h-7 w-28 rounded-lg bg-white/[0.05]" />
            <Skeleton className="h-7 w-20 rounded-lg bg-white/[0.05]" />
          </>
        }
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {CUSTOM_WIDGET_SLOTS.map((slot) => (
          <div key={slot} className="panel min-w-0 overflow-hidden p-5">
            <Skeleton className="h-[200px] w-full bg-white/[0.04]" />
          </div>
        ))}
      </div>
    </div>
  );
}

// Portfolio holdings: shared table skeleton using the real table primitives.
function HoldingsTableFallback() {
  return <HoldingsTableSkeleton />;
}

// Performance keeps a viewport-tall chart card, so its placeholder has to grow
// with the section instead of using the fixed drill-down chart height.
function PerformanceFallback() {
  return (
    <div className="flex min-h-[calc(100vh-6.5rem)] flex-col gap-5" aria-busy="true">
      <PageHeaderSkeleton
        titleWidth="w-40"
        description={<InlineSkeleton className="h-[0.75em] w-72 max-w-full bg-white/[0.05]" />}
      />

      <MetricStripSkeleton variant="performance" />

      <PanelCardSkeleton
        titleWidth="w-40"
        controls={<RangeSelectorSkeleton />}
        controlsClassName="flex flex-wrap items-center gap-1"
        className="flex flex-1 flex-col overflow-hidden"
        contentClassName="flex flex-1 flex-col"
      >
        <Skeleton className="h-[340px] w-full shrink-0 bg-white/[0.04] sm:h-[420px] lg:h-[480px]" />
      </PanelCardSkeleton>

      <p className="text-xs leading-relaxed text-zinc-400">
        <InlineSkeleton className="h-[0.75em] w-full max-w-3xl bg-white/[0.04]" />
      </p>
    </div>
  );
}

// Individual holding: brand + ticker header, the summary hero, chart and trades.
function StockFallback() {
  return (
    <div className="space-y-6" aria-busy="true">
      <PageHeaderSkeleton
        titleWidth="w-32"
        icon={<Skeleton className="h-7 w-7 rounded-full bg-white/[0.05]" />}
        description={
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <InlineSkeleton className="h-[0.75em] w-40 bg-white/[0.05]" />
            <Skeleton className="h-5 w-16 rounded-full bg-white/[0.04]" />
            <Skeleton className="h-5 w-20 rounded-full bg-white/[0.04]" />
          </div>
        }
        actions={
          <>
            <Skeleton className="h-7 w-16 rounded-full bg-white/[0.09]" />
            <Skeleton className="h-7 w-16 rounded-full bg-white/[0.05]" />
            <Skeleton className="h-7 w-32 rounded-full bg-white/[0.05]" />
            <Skeleton className="h-7 w-7 rounded-full bg-white/[0.05]" />
          </>
        }
      />

      <SummaryHeaderSkeleton
        metrics={[
          { pill: true },
          { pill: false, sub: true },
          { pill: false, sub: true },
          { pill: true, sub: true },
        ]}
      />

      <div className="flex flex-col gap-6">
        <ChartCardSkeleton showSeriesToggle={false} chartHeightClassName="h-[320px] sm:h-[420px]" />

        <section className="min-w-0">
          <SectionHeading
            title={<InlineSkeleton className="h-[0.8em] w-16 bg-white/[0.05]" />}
            meta={<InlineSkeleton className="h-[0.8em] w-16 bg-white/[0.04]" />}
            divider
            spacing="tight"
          />
          <EmptyState
            bordered="top"
            size="sm"
            className="border-b border-white/[0.06]"
            title={<InlineSkeleton className="h-[0.8em] w-64 max-w-full bg-white/[0.04]" />}
          />
        </section>
      </div>
    </div>
  );
}

const SETTINGS_PREFERENCE_ROWS = [
  { id: "currency", hint: true, kind: "select" },
  { id: "date-format", hint: false, kind: "select" },
  { id: "chart-range", hint: true, kind: "range" },
  { id: "trade-markers", hint: true, kind: "toggle" },
  { id: "custom-dashboards", hint: true, kind: "toggle" },
] as const;
const SETTINGS_ENTITY_SLOTS = ["entity-1", "entity-2", "entity-3"] as const;
const SETTINGS_SWATCH_SLOTS = [
  "swatch-1",
  "swatch-2",
  "swatch-3",
  "swatch-4",
  "swatch-5",
  "swatch-6",
] as const;
const SETTINGS_TINT_SLOTS = ["tint-1", "tint-2", "tint-3", "tint-4"] as const;
const PALETTE_CHIP_SLOTS = ["chip-1", "chip-2", "chip-3", "chip-4", "chip-5", "chip-6"] as const;

function SettingsFallback() {
  return (
    <section className="space-y-5 pb-16 xl:pb-0" aria-busy="true">
      <PageHeaderSkeleton titleWidth="w-24" />

      <MetricStripSkeleton variant="settings" />

      <div className="divide-y divide-white/[0.06] border-b border-white/[0.06]">
        <section className="py-6">
          <SectionHeading
            title={<InlineSkeleton className="h-[0.8em] w-28 bg-white/[0.05]" />}
            spacing="none"
          />
          <div className="mt-4 divide-y divide-white/[0.05]">
            {SETTINGS_PREFERENCE_ROWS.map((row, index) => (
              <div
                key={row.id}
                className={`grid gap-2 md:grid-cols-[minmax(0,1fr)_15rem] md:items-center md:gap-8 ${
                  index === 0
                    ? "py-3.5 pt-0"
                    : index === SETTINGS_PREFERENCE_ROWS.length - 1
                      ? "py-3.5 pb-0"
                      : "py-3.5"
                }`}
              >
                <div>
                  {row.kind === "select" ? (
                    <div className="flex items-center gap-2 text-sm leading-none font-medium">
                      <InlineSkeleton className="h-[0.8em] w-32 bg-white/[0.05]" />
                    </div>
                  ) : (
                    <p className="text-sm font-medium text-zinc-200">
                      <InlineSkeleton className="h-[0.8em] w-32 bg-white/[0.05]" />
                    </p>
                  )}
                  {row.hint && (
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      <InlineSkeleton className="h-[0.8em] w-48 bg-white/[0.04]" />
                    </p>
                  )}
                </div>
                {row.kind === "select" ? (
                  <Skeleton className="h-8 w-full rounded-lg bg-white/[0.04]" />
                ) : row.kind === "range" ? (
                  <SegmentedControlSkeleton width="w-[9.75rem]" className="md:justify-self-end" />
                ) : (
                  <SegmentedControlSkeleton width="w-[5.5rem]" className="md:justify-self-end" />
                )}
              </div>
            ))}
          </div>
        </section>

        <div className="py-6">
          <div className="flex cursor-pointer list-none items-center justify-between gap-4">
            <span className="text-sm font-medium text-white">
              <InlineSkeleton className="h-[0.8em] w-32 bg-white/[0.05]" />
            </span>
            <Skeleton className="h-4 w-4 shrink-0 rounded bg-white/[0.04]" />
          </div>
          <div className="grid gap-6 pt-4 xl:grid-cols-[minmax(0,1fr)_20rem] xl:gap-10">
            <div className="min-w-0">
              <SegmentedControlSkeleton width="w-full sm:w-64" innerHeight="h-[25px]" />
              <p className="mt-3 text-[11px] text-zinc-400">
                <InlineSkeleton className="h-[0.8em] w-full max-w-md bg-white/[0.04]" />
              </p>
              <div className="mt-3 divide-y divide-white/[0.05] border-t border-white/[0.05]">
                {SETTINGS_ENTITY_SLOTS.map((slot) => (
                  <div key={slot} className="py-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Skeleton className="size-7 shrink-0 rounded-lg bg-white/5" />
                        <span className="truncate text-sm font-medium text-white">
                          <InlineSkeleton className="h-[0.8em] w-32 bg-white/5" />
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Skeleton className="h-6 w-14 rounded-full bg-white/[0.04]" />
                        <Skeleton className="h-6 w-16 rounded-full bg-white/[0.04]" />
                      </div>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {SETTINGS_SWATCH_SLOTS.map((swatch) => (
                        <Skeleton key={swatch} className="h-7 w-7 rounded-full bg-white/5" />
                      ))}
                      <div className="ml-1 hidden items-center gap-1.5 border-l border-white/[0.08] pl-2.5 sm:flex">
                        {SETTINGS_TINT_SLOTS.map((tint) => (
                          <Skeleton key={tint} className="h-6 w-6 rounded-full bg-white/[0.04]" />
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="min-w-0 xl:self-start">
              <AllocationCardSkeleton showModeSelector={false} rowCount={3} />
            </div>
          </div>
        </div>

        <section className="py-6">
          <SectionHeading
            title={<InlineSkeleton className="h-[0.8em] w-32 bg-white/[0.05]" />}
            spacing="none"
          />
          <div className="mt-4 divide-y divide-white/[0.05]">
            <div className="flex flex-col gap-3 py-3.5 pt-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <div>
                <p className="text-sm text-zinc-200">
                  <InlineSkeleton className="h-[0.8em] w-32 bg-white/[0.05]" />
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  <InlineSkeleton className="h-[0.8em] w-56 bg-white/[0.04]" />
                </p>
              </div>
              <Skeleton className="h-7 w-28 rounded-full bg-white/[0.04]" />
            </div>
            <div className="flex items-center justify-between gap-3 py-3.5">
              <div>
                <p className="text-sm text-zinc-200">
                  <InlineSkeleton className="h-[0.8em] w-24 bg-white/[0.05]" />
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  <InlineSkeleton className="h-[0.8em] w-56 bg-white/[0.04]" />
                </p>
              </div>
              <Skeleton className="h-4 w-4 shrink-0 rounded bg-white/[0.04]" />
            </div>
            <div className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <div>
                <p className="text-sm text-zinc-200">
                  <InlineSkeleton className="h-[0.8em] w-24 bg-white/[0.05]" />
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  <InlineSkeleton className="h-[0.8em] w-64 bg-white/[0.04]" />
                </p>
              </div>
              <Skeleton className="h-7 w-28 rounded-full bg-white/[0.04]" />
            </div>
            <div className="flex items-center justify-between gap-3 py-3.5">
              <div>
                <p className="text-sm font-medium">
                  <InlineSkeleton className="h-[0.8em] w-24 bg-white/[0.05]" />
                </p>
                <p className="mt-0.5 text-[11px]">
                  <InlineSkeleton className="h-[0.8em] w-48 bg-white/[0.04]" />
                </p>
              </div>
              <Skeleton className="h-4 w-4 shrink-0 rounded bg-white/[0.04]" />
            </div>
          </div>
        </section>

        <section className="py-6">
          <SectionHeading
            title={<InlineSkeleton className="h-[0.8em] w-20 bg-white/[0.05]" />}
            meta={<InlineSkeleton className="h-[0.8em] w-24 bg-white/[0.04]" />}
            spacing="none"
            action={<Skeleton className="h-6 w-32 rounded-full bg-white/[0.04]" />}
          />
          <p className="mt-1 text-[11px] text-zinc-400">
            <InlineSkeleton className="h-[0.8em] w-80 max-w-full bg-white/[0.04]" />
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {PALETTE_CHIP_SLOTS.map((chip) => (
              <Skeleton key={chip} className="h-[34px] w-24 rounded-full bg-white/[0.04]" />
            ))}
          </div>
          <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Skeleton className="h-8 w-8 shrink-0 rounded-lg bg-white/5" />
              <Skeleton className="h-8 w-full rounded-lg bg-white/[0.04] sm:w-44" />
              <Skeleton className="h-8 w-full rounded-lg bg-white/[0.04] sm:w-32" />
              <Skeleton className="h-8 w-28 rounded-full bg-white/[0.04]" />
            </div>
            <p className="mt-2 text-[11px] text-zinc-400">
              <InlineSkeleton className="h-[0.8em] w-72 max-w-full bg-white/[0.04]" />
            </p>
          </div>
        </section>
      </div>
    </section>
  );
}

function WatchlistFallback() {
  return <WatchlistPanelSkeleton />;
}

const RETIREMENT_STAT_SLOTS = ["stat-1", "stat-2", "stat-3"] as const;
const RETIREMENT_INCOME_ROW_SLOTS = ["income-1", "income-2", "income-3"] as const;
const RETIREMENT_FOOTER_SLOTS = ["footer-1", "footer-2", "footer-3"] as const;
const RETIREMENT_LEGEND_SLOTS = ["legend-1", "legend-2", "legend-3"] as const;
const RETIREMENT_INSIGHT_SLOTS = ["insight-1", "insight-2", "insight-3", "insight-4"] as const;
const RETIREMENT_SCENARIO_SLOTS = ["scenario-1", "scenario-2", "scenario-3"] as const;

function RetirementFallback() {
  return (
    <div className="space-y-8" aria-busy="true">
      <section aria-hidden="true" className="border-y border-white/[0.06] py-4">
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-[1.6fr_1fr_1fr_1fr] lg:gap-x-10">
          <div className="col-span-2 min-w-0 lg:col-span-1">
            <p className="text-[11px] text-zinc-500">
              <InlineSkeleton className="h-[0.75em] w-44 bg-white/[0.05]" />
            </p>
            <div className="mt-2 w-full max-w-md">
              <p className="text-[28px] font-medium leading-none tracking-tight tabular-nums text-white sm:text-[32px]">
                <InlineSkeleton className="h-[1em] w-44 bg-white/[0.07]" />
              </p>
              <div className="mt-3 flex h-1 w-full min-w-40 overflow-hidden rounded-full bg-white/[0.07]">
                <Skeleton className="h-full w-2/3 bg-white/[0.05]" />
              </div>
              <p className="mt-2 text-[11px] leading-snug text-zinc-500">
                <InlineSkeleton className="h-[0.75em] w-56 max-w-full bg-white/[0.04]" />
              </p>
            </div>
          </div>
          {RETIREMENT_STAT_SLOTS.map((slot) => (
            <div key={slot} className="min-w-0 lg:border-l lg:border-white/[0.06] lg:pl-8">
              <p className="text-[11px] text-zinc-500">
                <InlineSkeleton className="h-[0.75em] w-20 bg-white/[0.05]" />
              </p>
              <p className="mt-2 text-lg font-medium leading-none tracking-tight tabular-nums text-white sm:text-xl">
                <InlineSkeleton className="h-[1em] w-24 bg-white/[0.06]" />
              </p>
              <p className="mt-1 text-[11px] leading-snug text-zinc-500">
                <InlineSkeleton className="h-[0.75em] w-20 bg-white/[0.04]" />
              </p>
            </div>
          ))}
        </div>
      </section>

      <section aria-hidden="true" className="space-y-4">
        <SectionHeading
          title={<InlineSkeleton className="h-[0.8em] w-56 bg-white/[0.05]" />}
          spacing="tight"
          divider
          action={<SegmentedControlSkeleton width="w-[11.5rem]" />}
        />
        <Card className="panel relative [--card-spacing:--spacing(5)]" aria-busy="true">
          <div
            aria-hidden="true"
            className="absolute right-3 top-3 z-10 grid h-7 w-7 place-items-center rounded-full"
          >
            <Skeleton className="h-4 w-4 rounded-full bg-white/[0.04]" />
          </div>
          <CardContent>
            <div className="grid gap-6 md:grid-cols-[minmax(0,230px)_minmax(0,1fr)] md:items-center">
              <div className="relative mx-auto grid h-[190px] w-full max-w-[230px] shrink-0 place-items-center">
                <Skeleton className="h-[130px] w-[130px] rounded-full bg-white/5" />
              </div>
              <ul className="min-w-0 pr-7">
                {RETIREMENT_INCOME_ROW_SLOTS.map((slot) => (
                  <li
                    key={slot}
                    className="flex items-center justify-between gap-4 border-b border-white/[0.05] px-1 py-2.5 last:border-b-0"
                  >
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-sm text-zinc-200">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-white/10" />
                        <span className="truncate">
                          <InlineSkeleton className="h-[0.8em] w-24 bg-white/5" />
                        </span>
                      </p>
                      <p className="mt-0.5 pl-4 text-[11px] text-zinc-500">
                        <InlineSkeleton className="h-[0.8em] w-32 bg-white/5" />
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-medium tabular-nums text-white">
                        <InlineSkeleton className="ml-auto h-[0.8em] w-16 bg-white/5" />
                      </p>
                      <p className="text-[11px] tabular-nums text-zinc-500">
                        <InlineSkeleton className="ml-auto h-[0.8em] w-14 bg-white/5" />
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            <dl className="mt-5 grid grid-cols-3 gap-4 border-t border-white/[0.06] pt-4">
              {RETIREMENT_FOOTER_SLOTS.map((slot) => (
                <div key={slot}>
                  <dt className="text-[11px] text-zinc-500">
                    <InlineSkeleton className="h-[0.8em] w-12 bg-white/5" />
                  </dt>
                  <dd className="mt-1 text-sm font-medium tabular-nums text-white sm:text-base">
                    <InlineSkeleton className="h-[0.8em] w-20 bg-white/5" />
                  </dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      </section>

      <div className="min-w-0">
        <Card className="panel [--card-spacing:--spacing(5)]" aria-busy="true">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
            <CardTitle className="min-w-0 truncate text-[15px] font-medium text-white">
              <InlineSkeleton className="h-[0.8em] w-48 bg-white/5" />
            </CardTitle>
            <SegmentedControlSkeleton width="w-[11.5rem]" />
          </CardHeader>
          <CardContent>
            <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2">
              {RETIREMENT_LEGEND_SLOTS.map((slot) => (
                <span key={slot} className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/10" />
                  <span className="text-[11px] text-zinc-400">
                    <InlineSkeleton className="h-[0.8em] w-14 bg-white/5" />
                  </span>
                </span>
              ))}
            </div>
            <div className="h-[320px] w-full sm:h-[400px]">
              <Skeleton className="h-full w-full rounded-lg bg-white/[0.04]" />
            </div>
            <p className="mt-3 text-[11px] text-zinc-400">
              <InlineSkeleton className="h-[0.8em] w-full max-w-2xl bg-white/[0.04]" />
            </p>
          </CardContent>
        </Card>

        <section className="mt-8 space-y-4" aria-hidden="true">
          <SectionHeading
            title={<InlineSkeleton className="h-[0.8em] w-56 bg-white/5" />}
            divider
            spacing="tight"
          />
          <ul className="divide-y divide-white/[0.05] text-sm">
            {RETIREMENT_INSIGHT_SLOTS.map((slot) => (
              <li
                key={slot}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3"
              >
                <span className="text-zinc-300">
                  <InlineSkeleton className="h-[0.8em] w-72 max-w-full bg-white/5" />
                </span>
                <span className="tabular-nums text-zinc-400">
                  <InlineSkeleton className="h-[0.8em] w-24 bg-white/5" />
                </span>
              </li>
            ))}
          </ul>
          <div className="grid gap-3 sm:grid-cols-3">
            {RETIREMENT_SCENARIO_SLOTS.map((slot) => (
              <div
                key={slot}
                className="rounded-xl border border-white/[0.055] bg-white/[0.02] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs text-zinc-300">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/10" />
                    <InlineSkeleton className="h-[0.8em] w-14 bg-white/5" />
                  </span>
                  <span className="text-[11px] tabular-nums text-zinc-500">
                    <InlineSkeleton className="h-[0.8em] w-14 bg-white/5" />
                  </span>
                </div>
                <p className="mt-3 text-lg font-medium tabular-nums leading-none text-white">
                  <InlineSkeleton className="h-[0.8em] w-20 bg-white/5" />
                </p>
                <p className="mt-1.5 text-[11px] tabular-nums text-zinc-500">
                  <InlineSkeleton className="h-[0.8em] w-24 bg-white/5" />
                </p>
              </div>
            ))}
          </div>
          <p className="text-[11px] leading-relaxed text-zinc-400">
            <span className="block">
              <InlineSkeleton className="h-[0.75em] w-full bg-white/[0.04]" />
            </span>
            <span className="block">
              <InlineSkeleton className="h-[0.75em] w-full bg-white/[0.04]" />
            </span>
            <span className="block">
              <InlineSkeleton className="h-[0.75em] w-2/3 bg-white/[0.04]" />
            </span>
          </p>
        </section>
      </div>
    </div>
  );
}

const GOALS_METRIC_SLOTS = ["goal-metric-1", "goal-metric-2", "goal-metric-3"] as const;

function GoalsFallback() {
  // Match the real panel's frame, which depends on whether a goal exists:
  // the saved goal adds a fourth metric column and a progress bar under the hero.
  const boot = useWorkspaceBootstrap();
  const hasGoal = Boolean(boot?.goals?.length);
  return (
    <div className="space-y-8" aria-busy="true">
      <MetricStrip variant={hasGoal ? "goals" : "goals-empty"}>
        <MetricSkeleton
          emphasis
          wide
          progress={hasGoal}
          position="first"
          className={hasGoal ? "sm:col-span-3" : "sm:col-span-2"}
        />
        {GOALS_METRIC_SLOTS.slice(0, hasGoal ? 3 : 2).map((slot, index, list) => (
          <MetricSkeleton
            key={slot}
            position={index === list.length - 1 ? "last" : "middle"}
            className={
              hasGoal && index === list.length - 1 ? "col-span-2 sm:col-span-1" : undefined
            }
          />
        ))}
      </MetricStrip>

      <PanelCardSkeleton
        titleWidth="w-40"
        controls={
          <>
            <RangeSelectorSkeleton />
            <Skeleton className="h-[26px] w-[26px] rounded-full bg-white/[0.04]" />
          </>
        }
        controlsClassName="flex items-center gap-2"
      >
        <Skeleton className="h-[320px] w-full rounded-lg bg-white/[0.04] sm:h-[400px]" />
      </PanelCardSkeleton>
    </div>
  );
}

const WIZARD_STEP_SLOTS = ["details", "holdings", "review"] as const;
const WIZARD_FIELD_SLOTS = ["account", "provider"] as const;
const WIZARD_TYPE_SLOTS = ["live", "manual"] as const;

function WizardFallback() {
  return (
    <div className="mx-auto my-3 w-full px-0 sm:my-5" aria-busy="true">
      <main className="relative mx-auto w-full max-w-3xl py-2 sm:py-6">
        <header className="mb-5 flex items-end justify-between gap-4 sm:mb-6">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[.2em] text-zinc-400">
              <InlineSkeleton className="h-[0.8em] w-24 bg-white/[0.04]" />
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-[28px]">
              <InlineSkeleton className="h-[0.8em] w-56 bg-white/[0.09]" />
            </h1>
            <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-zinc-400">
              <InlineSkeleton className="h-[0.75em] w-80 max-w-full bg-white/[0.05]" />
            </p>
          </div>
          <Skeleton className="mb-0.5 h-7 w-16 rounded-lg bg-white/[0.04]" />
        </header>

        <section className="rounded-2xl border border-white/[.09] bg-[#0b0b0d]/85 shadow-[0_24px_80px_rgba(0,0,0,.42)] backdrop-blur-xl">
          <div className="rounded-t-2xl border-b border-white/[.07] px-5 py-5 sm:px-7">
            <div className="grid grid-cols-3 gap-3">
              {WIZARD_STEP_SLOTS.map((slot) => (
                <div key={slot}>
                  <div className="h-1 rounded-full bg-white/[.08]">
                    <Skeleton className="h-full w-1/3 rounded-full bg-white/10" />
                  </div>
                  <div className="mt-2.5 flex items-center gap-2 text-xs font-medium text-zinc-400">
                    <Skeleton className="h-5 w-5 shrink-0 rounded-full bg-white/[0.05]" />
                    <InlineSkeleton className="h-[0.8em] w-16 bg-white/[0.04]" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-6 px-5 py-6 sm:px-7 sm:py-7">
            <div className="space-y-7">
              <div className="flex items-start gap-3.5">
                <Skeleton className="h-10 w-10 shrink-0 rounded-xl bg-white/[0.04]" />
                <div className="min-w-0 pt-0.5">
                  <h2 className="text-base font-semibold tracking-tight text-white">
                    <InlineSkeleton className="h-[0.8em] w-40 bg-white/[0.05]" />
                  </h2>
                  <p className="mt-1 text-sm leading-relaxed text-zinc-400">
                    <InlineSkeleton className="h-[0.75em] w-72 max-w-full bg-white/[0.04]" />
                  </p>
                </div>
              </div>
              <div className="space-y-5">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm leading-none font-medium">
                    <InlineSkeleton className="h-[0.8em] w-24 bg-white/[0.04]" />
                  </div>
                  <Skeleton className="h-11 w-full rounded-xl bg-white/[0.04]" />
                  <div className="flex items-center justify-between gap-3 text-xs text-zinc-400">
                    <InlineSkeleton className="h-[0.75em] w-24 bg-white/[0.04]" />
                    <InlineSkeleton className="h-[0.75em] w-10 bg-white/[0.04]" />
                  </div>
                </div>
                <div className="grid gap-5 sm:grid-cols-2">
                  {WIZARD_FIELD_SLOTS.map((slot) => (
                    <div key={slot} className="space-y-2">
                      <div className="flex items-center gap-2 text-sm leading-none font-medium">
                        <InlineSkeleton className="h-[0.8em] w-20 bg-white/[0.04]" />
                      </div>
                      <Skeleton className="h-11 w-full rounded-xl bg-white/[0.04]" />
                      <p className="text-xs leading-relaxed text-zinc-400">
                        <InlineSkeleton className="h-[0.75em] w-full bg-white/[0.04]" />
                      </p>
                    </div>
                  ))}
                </div>
                <fieldset className="space-y-2.5">
                  <legend className="text-sm font-medium text-zinc-200">
                    <InlineSkeleton className="h-[0.8em] w-24 bg-white/[0.04]" />
                  </legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {WIZARD_TYPE_SLOTS.map((slot) => (
                      <Skeleton
                        key={slot}
                        className="min-h-[88px] w-full rounded-xl border border-white/[.09] bg-white/[.025]"
                      />
                    ))}
                  </div>
                </fieldset>
              </div>
            </div>
          </div>

          <div className="flex min-h-[76px] items-center justify-between gap-4 rounded-b-2xl border-t border-white/[.07] bg-white/[.012] px-4 py-3.5 sm:px-7">
            <p className="hidden text-xs text-zinc-400 sm:block">
              <InlineSkeleton className="h-[0.75em] w-40 bg-white/[0.04]" />
            </p>
            <Skeleton className="h-10 w-32 rounded-xl bg-white/[0.08]" />
          </div>
        </section>
      </main>
    </div>
  );
}

// Below-fold placeholders for the deferred overview sections. They use the
// same outer frame and type classes as AccountBreakdownCard and
// PortfolioInsightsSection so the deferred mount cannot move the chart above.
function BelowFoldAccountsFallback({ rows }: { rows?: BreakdownSkeletonRow[] }) {
  return <AccountsBreakdownSkeleton rows={rows} />;
}

const TRADE_SKELETON_SLOTS = ["trade-1", "trade-2", "trade-3"] as const;

function TradeHistoryFallback() {
  return (
    <section aria-busy="true" aria-label="Loading trade history">
      <SectionHeading
        title="Trade history"
        meta={<InlineSkeleton className="h-[0.8em] w-12 bg-white/[0.04]" />}
        spacing="tight"
      />
      <div className="max-h-[320px] divide-y divide-white/[0.05] overflow-auto border-y border-white/[0.06]">
        {TRADE_SKELETON_SLOTS.map((slot) => (
          <div key={slot} className="flex items-center gap-3 px-1 py-2.5">
            <Skeleton className="h-6 w-6 shrink-0 rounded-full bg-white/5" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-1.5 text-sm">
                <span className="font-medium text-white">
                  <InlineSkeleton className="h-[0.8em] w-12 bg-white/[0.05]" />
                </span>
                <span className="text-zinc-400">
                  <InlineSkeleton className="h-[0.8em] w-10 bg-white/[0.05]" />
                </span>
                <span className="tabular-nums text-zinc-400">
                  <InlineSkeleton className="h-[0.8em] w-24 bg-white/[0.05]" />
                </span>
              </div>
              <div className="mt-0.5 text-[11px] tabular-nums text-zinc-400 sm:hidden">
                <InlineSkeleton className="h-[0.8em] w-32 bg-white/[0.05]" />
              </div>
            </div>
            <span className="hidden shrink-0 text-xs tabular-nums text-zinc-400 sm:block">
              <InlineSkeleton className="h-[0.8em] w-16 bg-white/[0.05]" />
            </span>
            <span className="hidden shrink-0 text-[11px] tabular-nums text-zinc-400 sm:block">
              <InlineSkeleton className="h-[0.8em] w-14 bg-white/[0.05]" />
            </span>
            <Skeleton className="h-6 w-6 shrink-0 rounded-lg bg-white/[0.05]" />
          </div>
        ))}
      </div>
    </section>
  );
}

function BelowFoldInsightsFallback() {
  return <InsightsSkeleton />;
}

type PortfolioUpdateBody = {
  id: string;
  name?: string;
  type?: string;
  accountId?: string | null;
  providerId?: string | null;
};
type DeleteRequest =
  | { kind: "account"; item: Account }
  | { kind: "provider"; item: Provider }
  | { kind: "portfolio"; item: Portfolio }
  | { kind: "holding"; item: Pick<Holding, "id" | "symbol"> };

export type DashboardSection = WorkspaceSection;

// Persist the chart range across Dashboard ↔ Performance navigation so the
// same window stays selected when switching tabs (module-level: no effect and
// SSR always starts from the user's default range).
let stickyRange: ChartRange | null = null;

export function Dashboard({
  isDemo,
  section: requestedSection,
}: {
  isDemo?: boolean;
  section?: DashboardSection;
}) {
  const pathname = usePathname();
  const section: DashboardSection =
    requestedSection ??
    (pathname.startsWith("/performance")
      ? "performance"
      : pathname.startsWith("/watchlist")
        ? "watchlist"
        : pathname.startsWith("/goals")
          ? "goals"
          : pathname.startsWith("/retirement")
            ? "retirement"
            : pathname.startsWith("/settings")
              ? "settings"
              : pathname.startsWith("/dashboards")
                ? "dashboards"
                : "dashboard");
  // /dashboards is the gallery; /dashboards/<id> opens one saved layout.
  const activeDashboardId =
    section === "dashboards" ? (pathname.split("/").filter(Boolean)[1] ?? null) : null;
  const boot = useWorkspaceBootstrap();
  const router = useRouter();
  // Seeded once from the URL so deep links open the right view, then owned by
  // React state: selecting mirrors the URL with a history entry instead of
  // waiting on an RSC round trip.
  const { selection, select, reset: resetSelection } = useDashboardSelection();
  const {
    portfolioId: activeId,
    providerId: providerFromUrl,
    accountId: accountFromUrl,
    holdingId: holdingFromUrl,
  } = selection;
  const {
    accounts,
    create: createAccount,
    remove: removeAccount,
    rename: renameAccount,
    ready: accountsReady,
    error: accountsError,
    refresh: refreshAccounts,
  } = useAccounts();

  const {
    providers,
    remove: removeProvider,
    rename: renameProvider,
    refresh: refreshProviders,
  } = useProviders();
  const {
    portfolios,
    create,
    remove,
    upsertHolding,
    deleteHolding,
    moveHolding,
    refresh: refreshPortfolios,
    setPortfolios,
    ready: portfoliosReady,
    error: portfoliosError,
  } = usePortfolios();
  const {
    holdings: allHoldingsList,
    refresh: refreshAllHoldings,
    setHoldings: setAllHoldings,
    error: holdingsError,
  } = useHoldings();
  const directHoldings = useMemo(
    () => allHoldingsList.filter((h: Holding) => !h.portfolioId),
    [allHoldingsList],
  );
  // Marks for collapsed sidebar portfolios and views the user has not opened
  // yet are fetched in the background, so expanding a portfolio does not kick
  // off a cold remote lookup at that moment.
  useBrandIconWarmup({ providers, portfolios, holdings: allHoldingsList });
  const { settings } = useSettings();
  const dataNeeds = workspaceDataNeeds(section, {
    activeDashboardId,
    showCustomDashboards: settings.showCustomDashboards,
    hasBootstrap: boot !== null,
  });
  const palette = usePalette();
  const [hiddenPerformanceSeries, setHiddenPerformanceSeries] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const togglePerformanceSeries = useCallback((key: string) => {
    setHiddenPerformanceSeries((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const resetPerformanceSeries = useCallback(() => setHiddenPerformanceSeries(new Set()), []);
  // The sidebar panel and the Retirement page share one controlled plan, with
  // autosave handled here so edits work from either surface.
  const {
    plans: retirementPlans,
    activePlan: retirementPlan,
    updatePlan: changeRetirementPlan,
    selectPlan: selectRetirementPlan,
    createPlan: createRetirementPlan,
    duplicatePlan: duplicateRetirementPlan,
    renamePlan: renameRetirementPlan,
    deletePlan: deleteRetirementPlan,
    saveHint: retirementSaveHint,
    saveError: retirementSaveError,
  } = useRetirementPlan();
  const {
    dashboards,
    ready: dashboardsReady,
    error: dashboardsError,
    create: createDashboard,
    update: updateDashboard,
    remove: removeDashboard,
  } = useDashboards({ enabled: dataNeeds.dashboards });
  const activeDashboard = useMemo(
    () =>
      activeDashboardId
        ? (dashboards.find((dashboard) => dashboard.id === activeDashboardId) ?? null)
        : null,
    [activeDashboardId, dashboards],
  );
  const { snapshots, byPortfolio, byHolding, moverChanges, returns, historyLoading } = useSnapshots(
    portfolios,
    directHoldings,
    settings.fxRates,
    {
      enabled: dataNeeds.snapshots,
    },
  );
  const { toast } = useToast();
  const [tradeRequest, setTradeRequest] = useState<{
    holding: Holding;
    type: "buy" | "sell";
  } | null>(null);
  const [wizardContext, setWizardContext] = useState<{
    accountId: string | null;
    providerId: string | null;
  } | null>(null);
  const [dashboardEditor, setDashboardEditor] = useState<{
    dashboard: SavedDashboard | null;
  } | null>(null);
  const [dashboardToDelete, setDashboardToDelete] = useState<SavedDashboard | null>(null);
  const [holdingDialog, setHoldingDialog] = useState<Holding | "new" | null>(null);
  // Derived rather than synced: the preference is the fallback and a manual
  // pick is an override tagged with the section it was made in. No effect writes
  // state on a settings change, so there is nothing to loop or race.
  const [rangeOverride, setRangeOverride] = useState<ChartRange | null>(() => stickyRange);
  const range: ChartRange = rangeOverride ?? settings.defaultRange;
  const pickRange = useCallback((value: ChartRange) => {
    stickyRange = value;
    setRangeOverride(value);
  }, []);
  // Held here rather than in PerformanceChart so the pick survives navigating
  // between sections, which unmounts the chart.
  const [benchmark, setBenchmark] = useState(isDemo ? "VWRL.L" : "__none__");
  const changeBenchmark = useCallback((value: string) => {
    setBenchmark(value);
    setHiddenPerformanceSeries((previous) => {
      if (!previous.has("benchmark")) return previous;
      const next = new Set(previous);
      next.delete("benchmark");
      return next;
    });
  }, []);
  const [allocMode, setAllocMode] = useState<AllocationMode>("holding");
  const active = useMemo(
    () => portfolios.find((p) => p.id === activeId) ?? null,
    [portfolios, activeId],
  );
  const activeProvider = useMemo(
    () => providers.find((provider) => provider.id === providerFromUrl) ?? null,
    [providers, providerFromUrl],
  );
  const activeAccount = useMemo(
    () => accounts.find((account) => account.id === accountFromUrl) ?? null,
    [accounts, accountFromUrl],
  );
  const { account: accountData, provider: providerData } = useAccountProviderDashboardData({
    activeAccount,
    activeProvider,
    accounts,
    providers,
    portfolios,
    directHoldings,
    byPortfolio,
    byHolding,
    returns,
    fxRates: settings.fxRates,
    palette,
  });
  const holdingViewId = holdingFromUrl;
  const {
    holding: viewHolding,
    portfolio: viewPortfolio,
    color: viewColor,
    scopeValue: holdingScopeValue,
  } = useHoldingViewData({
    holdingId: holdingViewId,
    activePortfolioId: activeId,
    holdings: allHoldingsList,
    portfolios,
    providers,
    accounts,
    fxRates: settings.fxRates,
    palette,
  });
  const activeBaseColor = useMemo(() => {
    if (!active) return null;
    return resolvePortfolioColor(active, portfolios, providers, accounts, palette);
  }, [active, accounts, palette, portfolios, providers]);
  const overviewTx = useTransactions(null, null, null, { enabled: dataNeeds.transactions });
  const { create: createTx, refresh: refreshTx, remove: removeTx } = overviewTx;
  const displayTx = useMemo(() => {
    if (activeId)
      return overviewTx.transactions.filter((transaction) => transaction.portfolioId === activeId);
    if (activeProvider) {
      const portfolioIds = new Set(providerData.portfolios.map((portfolio) => portfolio.id));
      const holdingIds = new Set(providerData.holdings.map((holding) => holding.id));
      return overviewTx.transactions.filter((transaction) =>
        transaction.portfolioId
          ? portfolioIds.has(transaction.portfolioId)
          : transaction.holdingId
            ? holdingIds.has(transaction.holdingId)
            : false,
      );
    }
    return overviewTx.transactions;
  }, [
    activeId,
    activeProvider,
    overviewTx.transactions,
    providerData.holdings,
    providerData.portfolios,
  ]);
  const transactions = displayTx;

  const openTrade = (holding: Holding, type: "buy" | "sell") => setTradeRequest({ holding, type });
  // Merge rows returned by a mutation into both holdings views so the table,
  // portfolio totals and trade list update before the reconciliation reads land.
  const applyHoldings = useCallback(
    (rows: Holding[]) => {
      if (!rows.length) return;
      const byId = new Map(rows.map((h) => [h.id, h]));
      const removed = new Set(rows.filter((h) => h.shares <= 0).map((h) => h.id));
      setAllHoldings((prev) => {
        const next = prev.filter((h) => !removed.has(h.id)).map((h) => byId.get(h.id) ?? h);
        for (const h of rows) if (h.shares > 0 && !prev.some((p) => p.id === h.id)) next.push(h);
        return next;
      });
      setPortfolios((prev) =>
        prev.map((p) => {
          const next = p.holdings.filter((h) => !removed.has(h.id)).map((h) => byId.get(h.id) ?? h);
          for (const h of rows)
            if (h.portfolioId === p.id && h.shares > 0 && !p.holdings.some((x) => x.id === h.id))
              next.push(h);
          return next.length === p.holdings.length && next.every((h, i) => h === p.holdings[i])
            ? p
            : { ...p, holdings: next };
        }),
      );
    },
    [setAllHoldings, setPortfolios],
  );
  const handleTrade = async (data: { shares: number; price: number; date: string }) => {
    if (!tradeRequest) {
      toast({ title: "Cannot trade", description: "No holding selected", variant: "error" });
      return;
    }
    try {
      const result = await createTx({
        portfolioId: tradeRequest.holding.portfolioId ?? null,
        holdingId: tradeRequest.holding.id,
        type: tradeRequest.type,
        shares: data.shares,
        price: data.price,
        date: data.date,
      });
      applyHoldings(result.holding ? [result.holding] : []);
      await Promise.all([refreshPortfolios(), refreshTx()]);
      toast({
        title: tradeRequest.type === "buy" ? "Buy recorded" : "Sell recorded",
        description: `${tradeRequest.type === "buy" ? "+" : "-"}${data.shares} ${tradeRequest.holding.symbol} @ ${fmtPrice(data.price, tradeRequest.holding.currency)}`,
        variant: "success",
      });
    } catch (e: unknown) {
      toast({
        title: "Trade failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
      throw e;
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    if (!window.confirm("Delete this trade and recalculate the position?")) return;
    try {
      const result = await removeTx(id);
      applyHoldings(result.holding ? [result.holding] : []);
      await Promise.all([refreshPortfolios(), refreshAllHoldings(), refreshTx()]);
      toast({
        title: "Trade deleted",
        description: "The affected position was recalculated.",
        variant: "success",
      });
    } catch (error) {
      toast({
        title: "Could not delete trade",
        description: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
    }
  };

  const { totalValue, totalCost, totalGain, totalGainPct } = useMemo(() => {
    const vPort = portfolios.reduce(
      (s, p) => s + holdingsValueGBP(p.holdings, settings.fxRates),
      0,
    );
    const cPort = portfolios.reduce((s, p) => s + holdingsCostGBP(p.holdings, settings.fxRates), 0);
    const vDirect = holdingsValueGBP(directHoldings, settings.fxRates);
    const cDirect = holdingsCostGBP(directHoldings, settings.fxRates);
    const v = vPort + vDirect;
    const c = cPort + cDirect;
    return { totalValue: v, totalCost: c, totalGain: v - c, totalGainPct: pctChange(v - c, c) };
  }, [portfolios, directHoldings, settings.fxRates]);

  const overviewPeriodChange = useMemo(() => {
    const base = valueChangeOverRange(snapshots, range, totalValue);
    if (!base) return null;
    const adjusted = returns ? returnChangeOverRange(returns.total, range) : null;
    return adjusted ? { ...base, percent: adjusted.percent } : base;
  }, [snapshots, range, totalValue, returns]);

  const staleHoldings = useStaleHoldings(allHoldingsList, portfolios);

  // Staleness counts are needed by whichever level is open. Derive them once
  // per render instead of filtering the stale list against each level's
  // holdings (three O(stale × holdings) scans in the JSX).
  const staleCounts = useMemo(() => {
    const accountIds = new Set(accountData.holdings.map((holding) => holding.id));
    const providerIds = new Set(providerData.holdings.map((holding) => holding.id));
    let account = 0;
    let provider = 0;
    let portfolio = 0;
    for (const holding of staleHoldings) {
      if (accountIds.has(holding.id)) account += 1;
      if (providerIds.has(holding.id)) provider += 1;
      if (active && holding.portfolioId === active.id) portfolio += 1;
    }
    return { account, provider, portfolio };
  }, [accountData.holdings, active, providerData.holdings, staleHoldings]);

  const holdingCount = useMemo(
    () =>
      portfolios.reduce((sum, portfolio) => sum + portfolio.holdings.length, 0) +
      directHoldings.length,
    [directHoldings.length, portfolios],
  );

  // Below-fold work stays out of the first paint: the mount flag is false
  // during SSR and hydration, then flips, and the deferred value schedules the
  // breakdown/insights/series-toggle tree in a low-priority render. The metric
  // strip, chart and holdings table never wait on it.
  const mounted = useAfterFirstPaint();
  const showBelowFold = useDeferredValue(mounted);
  // The Recharts chunk (~112KB gz) waits for a genuine idle slot rather than
  // just the post-hydration commit, so hero paint + hydration never compete
  // with its download/parse. The skeleton frames hold the layout meanwhile.
  const idleReady = useIdleReady();

  const {
    breakdown: overviewBreakdown,
    insights: accountInsights,
    periodMovers,
  } = usePortfolioOverviewInsights({
    accounts,
    providers,
    portfolios,
    allHoldings: allHoldingsList,
    directHoldings,
    moverChanges,
    fxRates: settings.fxRates,
    range,
    defer: !showBelowFold,
  });

  const { chartData, returnData, chartDots, overviewSeries, performanceSeries } =
    useDashboardChartData({
      activePortfolio: active,
      activeProvider,
      providerHistory: providerData.history,
      providerValue: providerData.value,
      snapshots,
      byPortfolio,
      returns,
      transactions: displayTx,
      portfolios,
      providers,
      accounts,
      totalValue,
      fxRates: settings.fxRates,
      range,
      historyLoading,
      // The performance page leads with its series toggle. The overview defers
      // that metadata until the chart's own idle slot, so the legend arrives in
      // the chart's first paint instead of wrapping onto extra rows a beat later.
      deferSeries: section === "performance" ? false : !idleReady,
      palette,
    });
  const chartLoading = historyLoading && chartData.length === 0;
  // Period change per chart series lives in the Performance sidebar. Returns
  // are time-weighted (flow-adjusted) when available, falling back to value
  // movement only for history that predates per-holding snapshots.
  const performanceChanges = useMemo<Record<string, number | null>>(() => {
    const changeForValues = (rows: Snapshot[]): number | null => {
      const ordered = [...rows].sort((a, b) => a.date.localeCompare(b.date));
      const inRange = filterByRange(ordered, range);
      const first = inRange.at(0)?.value;
      const last = inRange.at(-1)?.value;
      if (inRange.length < 2 || first == null || last == null || !(first > 0)) return null;
      return (last / first - 1) * 100;
    };
    const changeForReturns = (rows?: ReturnPoint[]): number | null => {
      const adjusted = rows?.length ? returnChangeOverRange(rows, range) : null;
      return adjusted?.percent ?? null;
    };
    const changes: Record<string, number | null> = {
      total: changeForReturns(returns?.total) ?? changeForValues(snapshots),
    };
    for (const [id, info] of Object.entries(byPortfolio)) {
      changes[id] = changeForReturns(returns?.byPortfolio[id]) ?? changeForValues(info.data);
    }
    return changes;
  }, [snapshots, byPortfolio, range, returns]);
  const allocation = usePortfolioAllocation({
    activePortfolio: active,
    portfolios,
    directHoldings,
    accounts,
    providers,
    fxRates: settings.fxRates,
    activeBaseColor,
    mode: allocMode,
    palette,
  });

  const handleCreate = async (
    name: string,
    type: "live" | "manual",
    accountId?: string | null,
    providerId?: string | null,
  ) => {
    try {
      const r = await create(name, type, accountId ?? null, providerId ?? null);
      toast({ title: "Portfolio created", description: name, variant: "success" });
      return r;
    } catch (e: unknown) {
      toast({
        title: "Failed to create portfolio",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
      throw e;
    }
  };
  const handleCreateAccount = useCallback(
    async (name: string) => {
      try {
        return await createAccount(name);
      } catch (e: unknown) {
        toast({
          title: "Failed",
          description: e instanceof Error ? e.message : String(e),
          variant: "error",
        });
        throw e;
      }
    },
    [createAccount, toast],
  );
  const handleRenameAccount = useCallback(
    async (id: string, name: string) => {
      await renameAccount(id, name);
    },
    [renameAccount],
  );
  const handleRenameProvider = useCallback(
    async (id: string, name: string) => {
      await renameProvider(id, name);
    },
    [renameProvider],
  );
  const handleRenamePortfolio = useCallback(
    async (
      id: string,
      patch: {
        name?: string;
        type?: string;
        accountId?: string | null;
        providerId?: string | null;
      },
    ) => {
      if (
        patch.accountId !== undefined ||
        patch.providerId !== undefined ||
        patch.name !== undefined ||
        patch.type !== undefined
      ) {
        const body: PortfolioUpdateBody = { id };
        if (patch.name !== undefined) body.name = patch.name;
        if (patch.type !== undefined) body.type = patch.type;
        if (patch.accountId !== undefined) body.accountId = patch.accountId;
        if (patch.providerId !== undefined) body.providerId = patch.providerId;
        const r = await fetch("/api/portfolios", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!r.ok) throw new Error(await r.text());
        const derivedAccountId = patch.providerId
          ? (providers.find((p) => p.id === patch.providerId)?.accountId ?? patch.accountId ?? null)
          : (patch.accountId ?? null);
        setPortfolios((prev) =>
          prev.map((p) => {
            if (p.id !== id) return p;
            const next = { ...p };
            if (patch.name !== undefined) next.name = patch.name;
            if (patch.type !== undefined) next.type = patch.type as "live" | "manual";
            if (patch.providerId !== undefined) {
              next.providerId = patch.providerId;
              next.accountId = derivedAccountId;
            } else if (patch.accountId !== undefined) {
              next.accountId = patch.accountId;
            }
            return next;
          }),
        );
      }
    },
    [setPortfolios, providers],
  );
  const handleRemoveAccount = async (id: string) => {
    try {
      await removeAccount(id);
      await refreshProviders();
      await refreshPortfolios();
      toast({ title: "Account deleted", variant: "success" });
    } catch (e: unknown) {
      toast({
        title: "Delete failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
    }
  };
  const handleRemoveProvider = async (id: string) => {
    try {
      await removeProvider(id);
      await refreshPortfolios();
      toast({ title: "Provider deleted", variant: "success" });
    } catch (e: unknown) {
      toast({
        title: "Delete failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
    }
  };

  const openCreateDashboard = useCallback(() => setDashboardEditor({ dashboard: null }), []);
  const openEditDashboard = useCallback(
    (dashboard: SavedDashboard) => setDashboardEditor({ dashboard }),
    [],
  );
  const handleSaveDashboard = useCallback(
    async (draft: DashboardDraft) => {
      const editing = dashboardEditor?.dashboard ?? null;
      try {
        if (editing) {
          await updateDashboard(editing.id, draft);
          toast({ title: "Dashboard updated", description: draft.name, variant: "success" });
          return;
        }
        const created = await createDashboard(draft.name, draft.widgets, draft.color);
        toast({ title: "Dashboard created", description: draft.name, variant: "success" });
        router.push(`/dashboards/${created.id}`);
      } catch (error: unknown) {
        toast({
          title: "Could not save dashboard",
          description: error instanceof Error ? error.message : String(error),
          variant: "error",
        });
        throw error;
      }
    },
    [createDashboard, dashboardEditor, router, toast, updateDashboard],
  );
  const confirmDeleteDashboard = useCallback(async () => {
    if (!dashboardToDelete) return;
    try {
      await removeDashboard(dashboardToDelete.id);
      if (activeDashboardId === dashboardToDelete.id) router.push("/dashboards");
      toast({
        title: "Dashboard deleted",
        description: dashboardToDelete.name,
        variant: "success",
      });
    } catch (error: unknown) {
      toast({
        title: "Could not delete dashboard",
        description: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
      throw error;
    }
  }, [activeDashboardId, dashboardToDelete, removeDashboard, router, toast]);
  const goToGoals = useCallback(() => router.push("/goals"), [router]);
  const goToRetirement = useCallback(() => router.push("/retirement"), [router]);

  const openAdd = () => {
    setHoldingDialog("new");
  };

  const openEdit = (holding: Holding) => {
    setHoldingDialog(holding);
  };
  const saveHolding = async (holdingId: string | null, data: HoldingFormData) => {
    // Editing from the holding detail header has no portfolio in the URL, so
    // fall back to the holding's own portfolio; direct holdings keep their
    // (null) portfolio/provider/account linkage instead of being moved.
    const existing = holdingId
      ? (allHoldingsList.find((holding) => holding.id === holdingId) ??
        portfolios
          .flatMap((portfolio) => portfolio.holdings)
          .find((holding) => holding.id === holdingId))
      : undefined;
    const targetId = activeId ?? existing?.portfolioId ?? null;
    if (targetId === null && !existing)
      throw new Error("Select a portfolio before saving a holding");
    await upsertHolding(targetId ?? "", {
      ...data,
      id: holdingId ?? undefined,
      ...(existing
        ? {
            portfolioId: existing.portfolioId ?? null,
            providerId: existing.providerId ?? null,
            accountId: existing.accountId ?? null,
          }
        : {}),
    });
  };

  const {
    value: activeValue,
    cost: activeCost,
    gain: activeGain,
    gainPct: activeGainPct,
  } = useMemo(() => {
    if (!active)
      return { value: totalValue, cost: totalCost, gain: totalGain, gainPct: totalGainPct };
    let value = 0;
    let cost = 0;
    for (const holding of active.holdings) {
      value += holdingValueGBP(holding, settings.fxRates);
      cost += holdingCostGBP(holding, settings.fxRates);
    }
    const gain = value - cost;
    return { value, cost, gain, gainPct: pctChange(gain, cost) };
  }, [active, settings.fxRates, totalCost, totalGain, totalGainPct, totalValue]);
  const portfolioChartColor = activeBaseColor ?? palette.at(0)?.value ?? "#60a5fa";

  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest | null>(null);
  const [editPortfolio, setEditPortfolio] = useState<Portfolio | null>(null);
  const openEditPortfolio = (portfolio: Portfolio) => setEditPortfolio(portfolio);

  const openWizard = useCallback(
    (accountId: string | null = null, providerId: string | null = null) => {
      setWizardContext({ accountId, providerId });
    },
    [],
  );
  // Stable element so the memoised allocation chart does not re-render just
  // because the dashboard re-rendered.
  const emptyAllocationContent = useMemo(
    () => (
      <div>
        <p className="text-sm text-zinc-400">No holdings</p>
        <p className="mt-1 text-xs text-zinc-400">Create a portfolio and add holdings</p>
        <Button size="sm" className="mt-3" onClick={() => openWizard(null)}>
          <Plus className="h-3.5 w-3.5" />
          New portfolio
        </Button>
      </div>
    ),
    [openWizard],
  );

  const [assignHolding, setAssignHolding] = useState<Holding | null>(null);
  const openAssign = (holding: Holding) => setAssignHolding(holding);

  const handleWizardCreate = async (
    name: string,
    type: "live" | "manual",
    accountId: string | null,
    providerId: string | null,
    extra?: { symbol?: string; shares?: string },
  ) => {
    const created = await handleCreate(name, type, accountId, providerId);
    if (extra?.symbol && created.id) {
      try {
        const input = extra.symbol.toUpperCase().trim();
        let resolved: ResolvedNewHolding | null = null;
        try {
          const response = await fetch(`/api/search?q=${encodeURIComponent(input)}`);
          if (response.ok)
            resolved = resolveNewHoldingSymbol(
              input,
              parseSymbolSearchResults(await response.json()),
            );
        } catch {}
        let price = resolved?.price ?? null;
        if (price == null) {
          try {
            const params = new URLSearchParams({ symbol: resolved?.symbol ?? input });
            if (resolved?.exchange) params.set("exchange", resolved.exchange);
            const response = await fetch(`/api/quote?${params.toString()}`);
            const data: unknown = await response.json();
            const quotes =
              data && typeof data === "object" && !Array.isArray(data)
                ? (data as Record<string, { price?: number } | undefined>)
                : {};
            const hit = lookupQuote(quotes, resolved?.symbol ?? input, resolved?.exchange);
            if (typeof hit?.price === "number" && Number.isFinite(hit.price) && hit.price > 0)
              price = hit.price;
          } catch {}
        }
        const finalPrice = price ?? 100;
        await fetch("/api/holdings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            portfolioId: created.id,
            symbol: resolved?.symbol ?? input,
            name: resolved?.name ?? input,
            shares: Number(extra.shares ?? 1),
            avgPrice: finalPrice,
            currentPrice: finalPrice,
            currency: resolved?.currency ?? (settings.currency || "GBP"),
            exchange: resolved?.exchange ?? undefined,
            purchaseDate: todayISODate(),
          }),
        });
        await refreshPortfolios();
      } catch {}
    }
  };

  const isLoading = !portfoliosReady;
  // Identity of the active main-content view. Changing tabs, custom dashboards
  // or drill-down selections swaps this key so the new view replays its own
  // calmer entrance (a sibling of the contextual sidebar swap).
  const activeViewKey =
    section !== "dashboard"
      ? section === "dashboards"
        ? `dashboards:${activeDashboardId ?? "home"}`
        : section
      : wizardContext
        ? `wizard:${wizardContext.accountId ?? "none"}:${wizardContext.providerId ?? "none"}`
        : viewHolding
          ? `holding:${viewHolding.id}`
          : activeAccount
            ? `account:${activeAccount.id}`
            : activeProvider
              ? `provider:${activeProvider.id}`
              : active
                ? `portfolio:${active.id}`
                : "overview";
  // Only play the entrance after a real view swap: animating opacity from 0
  // on first load keeps the main content out of LCP until the fade finishes.
  // Render-time state adjustment (same pattern as StockDetail) flips this on
  // the first key change without an effect.
  const [previousViewKey, setPreviousViewKey] = useState(activeViewKey);
  const [viewHasSwapped, setViewHasSwapped] = useState(false);
  if (activeViewKey !== previousViewKey) {
    setPreviousViewKey(activeViewKey);
    setViewHasSwapped(true);
  }
  const breakdownSkeletonRows = useMemo(
    () => buildBreakdownSkeletonRows(accounts, providers, portfolios, directHoldings),
    [accounts, providers, portfolios, directHoldings],
  );

  const selectPortfolio = useCallback(
    (id: string | null) => {
      select(id ? { ...EMPTY_SELECTION, portfolioId: id } : EMPTY_SELECTION);
    },
    [select],
  );
  const selectProvider = useCallback(
    (id: string) => {
      select({ ...EMPTY_SELECTION, providerId: id });
    },
    [select],
  );
  const selectAccount = useCallback(
    (id: string) => {
      select({ ...EMPTY_SELECTION, accountId: id });
    },
    [select],
  );
  const selectHolding = useCallback(
    (h: Holding) => {
      select({ ...EMPTY_SELECTION, holdingId: h.id });
    },
    [select],
  );
  const requestDeleteAccount = useCallback(
    (account: Account) => setDeleteRequest({ kind: "account", item: account }),
    [],
  );
  const requestDeleteProvider = useCallback(
    (provider: Provider) => setDeleteRequest({ kind: "provider", item: provider }),
    [],
  );
  const requestDeletePortfolio = useCallback(
    (portfolio: Portfolio) => setDeleteRequest({ kind: "portfolio", item: portfolio }),
    [],
  );
  const requestDeleteHolding = useCallback(
    (holding: Holding) =>
      setDeleteRequest({ kind: "holding", item: { id: holding.id, symbol: holding.symbol } }),
    [],
  );

  const confirmDelete = async () => {
    if (!deleteRequest) return;

    if (deleteRequest.kind === "portfolio") {
      await remove(deleteRequest.item.id);
      await refreshAllHoldings();
      if (activeId === deleteRequest.item.id) resetSelection();
      toast({ title: "Portfolio deleted", variant: "success" });
    } else if (deleteRequest.kind === "account") {
      await handleRemoveAccount(deleteRequest.item.id);
      if (accountFromUrl === deleteRequest.item.id) resetSelection();
    } else if (deleteRequest.kind === "provider") {
      await handleRemoveProvider(deleteRequest.item.id);
      if (providerFromUrl === deleteRequest.item.id) resetSelection();
    } else {
      const holdingId = deleteRequest.item.id;
      await deleteHolding(holdingId);
      await refreshAllHoldings();
      if (holdingFromUrl === holdingId) resetSelection();
      toast({ title: "Holding deleted", variant: "success" });
    }
  };

  return (
    <div className="flex min-h-screen">
      {idleReady ? (
        <Sidebar
          accounts={accounts}
          providers={providers}
          portfolios={portfolios}
          holdings={directHoldings}
          activeId={activeId}
          activeHoldingId={viewHolding?.id ?? null}
          activeProviderId={activeProvider?.id ?? null}
          activeAccountId={activeAccount?.id ?? null}
          onSelect={selectPortfolio}
          onSelectProvider={selectProvider}
          onSelectAccount={selectAccount}
          onSelectHolding={selectHolding}
          onCreateAccount={handleCreateAccount}
          onOpenWizard={openWizard}
          onRefresh={refreshAllHoldings}
          isDemo={isDemo}
          accountsReady={accountsReady}
          portfoliosReady={portfoliosReady}
          onRenameAccount={handleRenameAccount}
          onRenameProvider={handleRenameProvider}
          onRenamePortfolio={handleRenamePortfolio}
          dashboards={dashboards}
          dashboardsReady={dashboardsReady}
          onCreateDashboard={openCreateDashboard}
          onEditDashboard={openEditDashboard}
          onDeleteDashboard={setDashboardToDelete}
          onDeleteAccount={requestDeleteAccount}
          onDeletePortfolio={requestDeletePortfolio}
          performanceSeries={performanceSeries}
          hiddenSeries={hiddenPerformanceSeries}
          onTogglePerformanceSeries={togglePerformanceSeries}
          onResetPerformanceSeries={resetPerformanceSeries}
          benchmark={benchmark}
          onBenchmarkChange={changeBenchmark}
          performanceChanges={performanceChanges}
          retirementPlans={retirementPlans}
          onRetirementPlanChange={changeRetirementPlan}
          onSelectRetirementPlan={selectRetirementPlan}
          onCreateRetirementPlan={createRetirementPlan}
          onDuplicateRetirementPlan={duplicateRetirementPlan}
          onRenameRetirementPlan={renameRetirementPlan}
          onDeleteRetirementPlan={deleteRetirementPlan}
          retirementSaveHint={retirementSaveHint}
          retirementSaveError={retirementSaveError}
        />
      ) : (
        <SidebarPlaceholder />
      )}
      <main id="main-content" className="flex-1 min-w-0 pt-12 xl:pt-0">
        <div className="w-full max-w-[1600px] mx-auto px-4 md:px-8 lg:px-10 py-4 md:py-5 space-y-5">
          {(portfoliosError ?? holdingsError ?? accountsError) && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
            >
              <span>
                <AlertTriangle className="inline w-4 h-4 mr-2" />
                Some portfolio data could not be loaded. Your saved data has not been deleted.{" "}
                {portfoliosError ?? holdingsError ?? accountsError}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="border-amber-500/30 bg-black/20"
                onClick={() =>
                  void Promise.all([
                    refreshPortfolios(),
                    refreshAllHoldings(),
                    refreshAccounts(),
                    refreshProviders(),
                  ])
                }
              >
                Retry
              </Button>
            </div>
          )}
          <div key={activeViewKey} className={viewHasSwapped ? "content-panel-enter" : undefined}>
            {section === "settings" ? (
              <SettingsView isDemo={isDemo} />
            ) : section === "watchlist" ? (
              <section className="space-y-4">
                <PageHeader
                  title="Watchlist"
                  description="Keep an eye on symbols before adding them to a portfolio."
                />
                <WatchlistPanel />
              </section>
            ) : section === "goals" ? (
              <section className="space-y-5">
                <PageHeader title="Goals" />
                <GoalPanel
                  currentValue={totalValue}
                  history={snapshots}
                  dateFormat={settings.dateFormat}
                />
              </section>
            ) : section === "retirement" ? (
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
            ) : section === "performance" ? (
              <PerformanceChart
                snapshots={snapshots}
                byPortfolio={byPortfolio}
                returns={returns}
                series={performanceSeries}
                range={range}
                onRangeChange={pickRange}
                benchmark={benchmark}
                hiddenSeries={hiddenPerformanceSeries}
              />
            ) : section === "dashboards" ? (
              activeDashboard ? (
                <CustomDashboardView
                  dashboard={activeDashboard}
                  totalValue={totalValue}
                  totalCost={totalCost}
                  totalGain={totalGain}
                  totalGainPct={totalGainPct}
                  periodChange={overviewPeriodChange}
                  range={range}
                  onRangeChange={pickRange}
                  chartData={chartData}
                  returnData={returnData}
                  chartDots={chartDots}
                  overviewSeries={overviewSeries}
                  allocation={allocation}
                  allocMode={allocMode}
                  onAllocModeChange={setAllocMode}
                  emptyAllocationContent={emptyAllocationContent}
                  breakdown={overviewBreakdown}
                  insights={accountInsights}
                  periodMovers={periodMovers}
                  portfolios={portfolios}
                  directHoldings={directHoldings}
                  transactions={displayTx}
                  staleHoldings={staleHoldings}
                  fxRates={settings.fxRates}
                  dateFormat={settings.dateFormat}
                  showTradeMarkers={settings.showTradeMarkers}
                  onOpenAccount={selectAccount}
                  onOpenProvider={selectProvider}
                  onOpenPortfolio={selectPortfolio}
                  onSelectHolding={selectHolding}
                  retirementPlan={retirementPlan}
                  onViewGoals={goToGoals}
                  onViewRetirement={goToRetirement}
                  onEdit={() => openEditDashboard(activeDashboard)}
                  onDelete={() => setDashboardToDelete(activeDashboard)}
                />
              ) : (
                <CustomDashboardHome
                  dashboards={dashboards}
                  ready={dashboardsReady}
                  error={
                    activeDashboardId && dashboardsReady
                      ? "That dashboard could not be found."
                      : dashboardsError
                  }
                  onCreate={openCreateDashboard}
                  onEdit={openEditDashboard}
                  onDelete={setDashboardToDelete}
                />
              )
            ) : wizardContext ? (
              <CreatePortfolioWizard
                // Remounting is the reset: a new wizard context means fresh
                // defaults, so no effect has to copy props into state.
                key={`${wizardContext.accountId ?? "none"}:${wizardContext.providerId ?? "none"}`}
                open
                onOpenChange={(open) => {
                  if (!open) setWizardContext(null);
                }}
                accounts={accounts}
                providers={providers}
                defaultAccountId={wizardContext.accountId}
                defaultProviderId={wizardContext.providerId}
                onCreate={handleWizardCreate}
                onCreateAccount={handleCreateAccount}
                inline
              />
            ) : viewHolding ? (
              <IndividualDashboard
                holding={viewHolding}
                portfolioId={viewPortfolio?.id ?? null}
                portfolioType={viewPortfolio?.type ?? null}
                portfolioValue={holdingScopeValue}
                portfolioName={
                  viewPortfolio?.name ??
                  providers.find((provider) => provider.id === viewHolding.providerId)?.name ??
                  accounts.find((account) => account.id === viewHolding.accountId)?.name
                }
                color={viewColor}
                onBuy={() => openTrade(viewHolding, "buy")}
                onSell={() => openTrade(viewHolding, "sell")}
                onAddToPortfolio={() => openAssign(viewHolding)}
                onEdit={() => openEdit(viewHolding)}
                onDelete={() => requestDeleteHolding(viewHolding)}
              >
                {assignHolding && (
                  <AssignHoldingDialog
                    holding={assignHolding}
                    portfolios={portfolios}
                    accounts={accounts}
                    providers={providers}
                    onOpenChange={(open) => {
                      if (!open) setAssignHolding(null);
                    }}
                    onCreatePortfolio={create}
                    onMoveHolding={moveHolding}
                    onRefreshPortfolios={refreshPortfolios}
                    onRefreshHoldings={refreshAllHoldings}
                  />
                )}
              </IndividualDashboard>
            ) : activeAccount ? (
              <AccountDashboard
                name={activeAccount.name}
                color={accountData.color ?? palette.at(0)?.value ?? "#60a5fa"}
                dateFormat={settings.dateFormat}
                providers={accountData.providers}
                portfolios={accountData.portfolios}
                directHoldings={accountData.directHoldings}
                history={accountData.history}
                returnHistory={accountData.returnHistory}
                allocation={accountData.allocation}
                portfolioCount={accountData.allPortfolios.length}
                holdingCount={accountData.holdings.length}
                latestRefresh={accountData.latestRefresh}
                staleCount={staleCounts.account}
                historyLoading={historyLoading}
                value={accountData.value}
                cost={accountData.cost}
                gain={accountData.gain}
                gainPct={accountData.gainPct}
                onRename={(name) => handleRenameAccount(activeAccount.id, name)}
                onNewPortfolio={() => openWizard(activeAccount.id, null)}
                onDelete={() => requestDeleteAccount(activeAccount)}
                onOpenProvider={selectProvider}
                onOpenPortfolio={selectPortfolio}
                onOpenHolding={(id) => {
                  const holding = allHoldingsList.find((item) => item.id === id);
                  if (holding) selectHolding(holding);
                }}
              />
            ) : activeProvider ? (
              <ProviderDashboard
                name={activeProvider.name}
                accountName={
                  activeProvider.accountId
                    ? (accounts.find((account) => account.id === activeProvider.accountId)?.name ??
                      null)
                    : null
                }
                icon={activeProvider.icon}
                color={providerData.color ?? palette.at(0)?.value ?? "#60a5fa"}
                dateFormat={settings.dateFormat}
                portfolios={providerData.portfolioSummaries}
                directHoldings={providerData.directHoldingSummaries}
                history={providerData.history}
                returnHistory={providerData.returnHistory}
                allocation={providerData.allocation}
                holdingCount={providerData.holdings.length}
                latestRefresh={providerData.latestRefresh}
                staleCount={staleCounts.provider}
                historyLoading={historyLoading}
                value={providerData.value}
                cost={providerData.cost}
                gain={providerData.gain}
                gainPct={providerData.gainPct}
                onRename={(name) => handleRenameProvider(activeProvider.id, name)}
                onNewPortfolio={() => openWizard(activeProvider.accountId, activeProvider.id)}
                onDelete={() => requestDeleteProvider(activeProvider)}
                onOpenPortfolio={selectPortfolio}
                onOpenHolding={(id) => {
                  const holding = allHoldingsList.find((item) => item.id === id);
                  if (holding) selectHolding(holding);
                }}
              />
            ) : active ? (
              <PortfolioDashboard
                portfolio={active}
                accounts={accounts}
                providers={providers}
                dateFormat={settings.dateFormat}
                value={activeValue}
                cost={activeCost}
                gain={activeGain}
                gainPct={activeGainPct}
                staleCount={staleCounts.portfolio}
                onEdit={() => openEditPortfolio(active)}
                onAddHolding={openAdd}
                onDelete={() => requestDeletePortfolio(active)}
              >
                <>
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
                    <PortfolioValueTimeChart
                      data={chartData}
                      returnData={returnData}
                      defaultMode="value"
                      title="Value over time"
                      range={range}
                      onRangeChange={pickRange}
                      color={portfolioChartColor}
                      totalName={active.name}
                      dots={chartDots}
                      showTradeMarkers={settings.showTradeMarkers}
                      surface="panel"
                      className="lg:col-span-3"
                      loading={chartLoading}
                    />
                    <div className="min-w-0 lg:col-span-2">
                      <PortfolioAllocationCard
                        allocation={allocation}
                        mode={allocMode}
                        onModeChange={setAllocMode}
                        layout="fill"
                        compactChart
                        surface="panel"
                      />
                    </div>
                  </div>

                  <HoldingsTable
                    portfolio={active}
                    fxRates={settings.fxRates}
                    dateFormat={settings.dateFormat}
                    totalValue={activeValue}
                    staleHoldings={staleHoldings}
                    onAdd={openAdd}
                    onSelect={selectHolding}
                    onTrade={openTrade}
                    onEdit={openEdit}
                    onDelete={requestDeleteHolding}
                  />

                  <PortfolioTradeHistory
                    holdings={active.holdings}
                    transactions={transactions}
                    dateFormat={settings.dateFormat}
                    onTrade={openTrade}
                    onDelete={(transactionId) => {
                      void handleDeleteTransaction(transactionId);
                    }}
                  />
                </>
              </PortfolioDashboard>
            ) : (
              <MainDashboard
                accountsCount={accounts.length}
                providersCount={providers.length}
                portfoliosCount={portfolios.length}
                latestSnapshot={snapshots.at(-1)?.date ?? "—"}
                holdingCount={holdingCount}
                totalValue={totalValue}
                totalCost={totalCost}
                totalGain={totalGain}
                totalGainPct={totalGainPct}
                periodChange={overviewPeriodChange}
                range={range}
                isLoading={isLoading}
                onNewPortfolio={() => openWizard(null)}
                onCreateFirstPortfolio={() => openWizard(null)}
              >
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                  {idleReady ? (
                    !historyLoading ? (
                      <>
                        <ValueTimeChart
                          data={chartData}
                          returnData={returnData}
                          defaultMode="percent"
                          headerAction={
                            <Link
                              href="/performance"
                              prefetch={false}
                              className="rounded-md px-2 py-1 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
                            >
                              Analyze performance →
                            </Link>
                          }
                          title="Value over time"
                          range={range}
                          onRangeChange={pickRange}
                          series={overviewSeries}
                          dots={chartDots}
                          showTradeMarkers={settings.showTradeMarkers}
                          showSeriesToggle
                          surface="panel"
                          className="lg:col-span-2"
                          loading={chartLoading}
                        />
                        <AllocationCard
                          allocation={allocation}
                          mode={allocMode}
                          onModeChange={setAllocMode}
                          surface="panel"
                          emptyContent={emptyAllocationContent}
                        />
                      </>
                    ) : (
                      <>
                        <ChartFallback />
                        <AllocationFallback rows={allocation.length} />
                      </>
                    )
                  ) : (
                    <>
                      <ChartFallback />
                      <AllocationFallback rows={allocation.length} />
                    </>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-8 xl:grid-cols-3 xl:gap-0">
                  {showBelowFold ? (
                    <AccountBreakdownCard
                      accounts={overviewBreakdown}
                      totalValue={totalValue}
                      onOpenAccount={selectAccount}
                      onOpenProvider={selectProvider}
                      onOpenPortfolio={selectPortfolio}
                    />
                  ) : (
                    <BelowFoldAccountsFallback rows={breakdownSkeletonRows} />
                  )}

                  <div className="flex flex-col divide-y divide-white/[0.06] xl:col-span-1 xl:border-l xl:border-white/[0.06] xl:pl-8">
                    <DashboardGoalCard
                      currentValue={totalValue}
                      onViewGoals={() => router.push("/goals")}
                    />
                    <PriceFreshnessCard
                      staleHoldings={staleHoldings}
                      dateFormat={settings.dateFormat}
                      onSelectHolding={selectHolding}
                    />
                  </div>
                </div>

                {showBelowFold ? (
                  <PortfolioInsightsSection
                    insights={accountInsights}
                    periodMovers={periodMovers}
                    totalValue={totalValue}
                    range={range}
                  />
                ) : (
                  <BelowFoldInsightsFallback />
                )}

                {overviewTx.transactions.length > 0 && (
                  <section>
                    <SectionHeading
                      title="Recent trades"
                      meta={plural(overviewTx.transactions.length, "trade")}
                      divider
                      spacing="tight"
                    />
                    <div className="max-h-[240px] divide-y divide-white/[0.05] overflow-auto">
                      {overviewTx.transactions.slice(0, 20).map((t) => (
                        <TradeRow
                          key={t.id}
                          symbol={t.symbol}
                          type={t.type}
                          shares={t.shares}
                          price={Number(t.price)}
                          date={t.date}
                          dateFormat={settings.dateFormat}
                          showTotal={false}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </MainDashboard>
            )}
          </div>

          {holdingDialog !== null && (
            <HoldingDialog
              open
              onOpenChange={(open) => {
                if (!open) setHoldingDialog(null);
              }}
              portfolio={
                holdingDialog === "new"
                  ? active
                  : (portfolios.find((item) => item.id === holdingDialog.portfolioId) ?? active)
              }
              holding={holdingDialog === "new" ? null : holdingDialog}
              defaultCurrency={settings.currency || "GBP"}
              onSave={saveHolding}
            />
          )}

          {editPortfolio && (
            <EditPortfolioDialog
              key={editPortfolio.id}
              portfolio={editPortfolio}
              accounts={accounts}
              providers={providers}
              onOpenChange={(open) => {
                if (!open) setEditPortfolio(null);
              }}
              onSave={handleRenamePortfolio}
            />
          )}

          {deleteRequest && (
            <DeleteConfirmationDialog
              title={
                deleteRequest.kind === "portfolio"
                  ? "Delete portfolio"
                  : deleteRequest.kind === "account"
                    ? "Delete account"
                    : deleteRequest.kind === "provider"
                      ? "Delete provider"
                      : "Delete holding"
              }
              description={
                deleteRequest.kind === "portfolio" ? (
                  <>
                    This will permanently delete{" "}
                    <span className="text-white font-medium">{deleteRequest.item.name}</span> and
                    its {deleteRequest.item.holdings.length} holdings. This cannot be undone.
                  </>
                ) : deleteRequest.kind === "account" ? (
                  <>
                    This will permanently delete account{" "}
                    <span className="text-white font-medium">{deleteRequest.item.name}</span>, its{" "}
                    {
                      providers.filter((provider) => provider.accountId === deleteRequest.item.id)
                        .length
                    }{" "}
                    providers and{" "}
                    {
                      portfolios.filter(
                        (portfolio) => portfolio.accountId === deleteRequest.item.id,
                      ).length
                    }{" "}
                    portfolios. This cannot be undone.
                  </>
                ) : deleteRequest.kind === "provider" ? (
                  <>
                    Delete provider{" "}
                    <span className="text-white font-medium">{deleteRequest.item.name}</span> and
                    its{" "}
                    {
                      portfolios.filter(
                        (portfolio) => portfolio.providerId === deleteRequest.item.id,
                      ).length
                    }{" "}
                    portfolios? Portfolios will not be deleted; they will move to &quot;No
                    provider&quot;.
                  </>
                ) : (
                  <>
                    Delete{" "}
                    <span className="text-white font-medium">{deleteRequest.item.symbol}</span>?
                    This cannot be undone.
                  </>
                )
              }
              confirmLabel={
                deleteRequest.kind === "account"
                  ? "Delete account"
                  : deleteRequest.kind === "provider"
                    ? "Delete provider"
                    : deleteRequest.kind === "portfolio"
                      ? "Delete portfolio"
                      : "Delete"
              }
              confirmationText={
                deleteRequest.kind === "holding" ? undefined : deleteRequest.item.name
              }
              onOpenChange={(open) => {
                if (!open) setDeleteRequest(null);
              }}
              onConfirm={confirmDelete}
            />
          )}

          {dashboardEditor && (
            <DashboardCreatorDialog
              key={dashboardEditor.dashboard?.id ?? "new-dashboard"}
              dashboard={dashboardEditor.dashboard}
              onOpenChange={(open) => {
                if (!open) setDashboardEditor(null);
              }}
              onSubmit={handleSaveDashboard}
            />
          )}

          {dashboardToDelete && (
            <DeleteConfirmationDialog
              title="Delete dashboard"
              description={
                <>
                  Delete <span className="text-white font-medium">{dashboardToDelete.name}</span>?
                  Its layout is removed. Your accounts, portfolios and holdings are untouched.
                </>
              }
              confirmLabel="Delete dashboard"
              onOpenChange={(open) => {
                if (!open) setDashboardToDelete(null);
              }}
              onConfirm={confirmDeleteDashboard}
            />
          )}

          {tradeRequest && (
            <TradeDialog
              key={`trade-${tradeRequest.holding.id}-${tradeRequest.type}`}
              open
              onOpenChange={(open) => {
                if (!open) setTradeRequest(null);
              }}
              holding={tradeRequest.holding}
              type={tradeRequest.type}
              onSubmit={handleTrade}
            />
          )}
        </div>
      </main>
    </div>
  );
}
