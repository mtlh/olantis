"use client";

import {
  useWorkspaceBootstrap,
  type Account,
  type Holding,
  type Portfolio,
  type Provider,
} from "@/lib/store";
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
import { EmptyState } from "@/components/shared/EmptyState";
import { MetricSkeleton, MetricStrip, MetricStripSkeleton } from "@/components/shared/MetricStrip";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { SummaryHeaderSkeleton } from "@/components/shared/SummaryHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InlineSkeleton, Skeleton } from "@/components/ui/skeleton";

// Shared summary frame: every dashboard level leads with the hero value and
// its side metrics (SummaryHeader), so one placeholder covers the overview,
// account, provider and portfolio headers. Performance keeps its own
// MetricStrip band below.

// Overview chart/allocation/breakdown chunks load after first paint. Each
// fallback uses the same outer frame and type classes as its real card (see
// OverviewSkeleton), so a late chunk cannot shift what is already on screen.
export function ChartFallback() {
  return <ChartCardSkeleton className="lg:col-span-2" />;
}

export function AllocationFallback({
  rows,
  fillsCard = false,
}: { rows?: number; fillsCard?: boolean } = {}) {
  return <AllocationCardSkeleton rowCount={rows} fillsCard={fillsCard} />;
}

export function BreakdownFallback() {
  return <AccountsBreakdownSkeleton />;
}

export function buildBreakdownSkeletonRows(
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

export function SidebarPlaceholder() {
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

export function DrilldownFallbackHeader({ provider = false }: { provider?: boolean }) {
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
export function AccountFallback() {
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
export function ProviderFallback() {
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
export function PortfolioFallback() {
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

export function DashboardsHomeFallback() {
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

export function CustomDashboardFallback() {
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
export function HoldingsTableFallback() {
  return <HoldingsTableSkeleton />;
}

// Performance keeps a viewport-tall chart card, so its placeholder has to grow
// with the section instead of using the fixed drill-down chart height.
export function PerformanceFallback() {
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
export function StockFallback() {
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
        layout="ledger"
        metrics={[
          { pill: false, sub: true },
          { pill: false, sub: true },
          { pill: false, sub: true },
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

export function SettingsFallback() {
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

export function WatchlistFallback() {
  return <WatchlistPanelSkeleton />;
}

const RETIREMENT_STAT_SLOTS = ["stat-1", "stat-2", "stat-3"] as const;
const RETIREMENT_INCOME_ROW_SLOTS = ["income-1", "income-2", "income-3"] as const;
const RETIREMENT_FOOTER_SLOTS = ["footer-1", "footer-2", "footer-3"] as const;
const RETIREMENT_LEGEND_SLOTS = ["legend-1", "legend-2", "legend-3"] as const;
const RETIREMENT_INSIGHT_SLOTS = ["insight-1", "insight-2", "insight-3", "insight-4"] as const;
const RETIREMENT_SCENARIO_SLOTS = ["scenario-1", "scenario-2", "scenario-3"] as const;

export function RetirementFallback() {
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

export function GoalsFallback() {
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

export function WizardFallback() {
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
export function BelowFoldAccountsFallback({ rows }: { rows?: BreakdownSkeletonRow[] }) {
  return <AccountsBreakdownSkeleton rows={rows} />;
}

const TRADE_SKELETON_SLOTS = ["trade-1", "trade-2", "trade-3"] as const;

export function TradeHistoryFallback() {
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

export function BelowFoldInsightsFallback() {
  return <InsightsSkeleton />;
}
