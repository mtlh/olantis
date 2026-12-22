"use client";

import type { ReactNode } from "react";
import { Menu } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InlineSkeleton, Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageHeader } from "@/components/shared/PageHeader";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { METRIC_LABEL } from "@/components/shared/MetricStrip";
import {
  ACCOUNT_BREAKDOWN_CHILD_CLASS,
  ACCOUNT_BREAKDOWN_HEADER_CLASS,
  ACCOUNT_BREAKDOWN_ROW_CLASS,
} from "@/components/dashboard/AccountBreakdownCard";
import {
  BREAKDOWN_HEADER_CLASS,
  BREAKDOWN_ROW_CLASS,
} from "@/components/dashboard/shared/BreakdownList";
import { SIDEBAR_COLLAPSED_WIDTH, SIDEBAR_DEFAULT_WIDTH } from "@/lib/sidebar-layout";
import { cn } from "@/lib/utils";

/**
 * Stable frames for the workspace loading states.
 *
 * Every skeleton here reuses the real component's outer grid, card and padding
 * classes, with compact blocks sized to the same line boxes. Keeping the
 * markup small matters as much as matching heights: a late chunk swaps in over
 * these placeholders, and a huge skeleton makes mobile parse/paint the real
 * content noticeably later.
 */

type PageHeaderSkeletonProps = {
  titleWidth?: string;
  icon?: ReactNode;
  titleAdornment?: ReactNode;
  actions?: ReactNode;
  description?: ReactNode;
  mobileDescription?: ReactNode;
  below?: ReactNode;
  className?: string;
};

/** PageHeader owns every page title row; this only swaps the content for bars. */
export function PageHeaderSkeleton({
  titleWidth = "w-28",
  icon,
  titleAdornment,
  actions,
  description,
  mobileDescription,
  below,
  className,
}: PageHeaderSkeletonProps) {
  return (
    <PageHeader
      className={className}
      icon={icon}
      title={<InlineSkeleton className={cn("h-[0.8em] bg-white/10", titleWidth)} />}
      titleAdornment={titleAdornment}
      actions={actions}
      description={description}
      mobileDescription={mobileDescription}
      below={below}
    />
  );
}

export function DashboardHeaderSkeleton() {
  return (
    <PageHeaderSkeleton
      titleWidth="w-28"
      actions={<Skeleton className="h-7 w-32 rounded-full bg-white/10" />}
      description={
        <>
          <div>
            <InlineSkeleton className="h-[0.75em] w-56 max-w-full bg-white/5" />
          </div>
          <div className="sm:hidden">
            <InlineSkeleton className="h-[0.75em] w-40 bg-white/5" />
          </div>
        </>
      }
    />
  );
}

/** Mirrors the SegmentedControl pill's border, padding and 21px button row. */
export function SegmentedControlSkeleton({
  width = "w-40",
  innerHeight = "h-[21px]",
  className,
}: {
  width?: string;
  innerHeight?: string;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex w-fit items-center gap-0.5 rounded-full border border-white/[0.05] bg-white/[0.02] p-0.5",
        width,
        className,
      )}
    >
      <Skeleton className={cn("w-full rounded-full bg-white/[0.04]", innerHeight)} />
    </div>
  );
}

export function RangeSelectorSkeleton({
  width = "w-[9.75rem]",
  className,
}: {
  width?: string;
  className?: string;
}) {
  return <SegmentedControlSkeleton width={width} className={className} />;
}

/** Shared panel card frame: title row, controls slot and a Content area. */
export function PanelCardSkeleton({
  titleWidth = "w-40",
  titleAdornment,
  subtitleWidth,
  controls,
  controlsClassName = "flex flex-wrap items-center gap-2",
  className,
  contentClassName,
  children,
}: {
  titleWidth?: string;
  titleAdornment?: ReactNode;
  subtitleWidth?: string;
  controls?: ReactNode;
  controlsClassName?: string;
  className?: string;
  contentClassName?: string;
  children: ReactNode;
}) {
  return (
    <Card className={cn("panel [--card-spacing:--spacing(5)]", className)} aria-busy="true">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <CardTitle className="text-[15px] font-medium text-white">
              <InlineSkeleton className={cn("h-[0.8em] bg-white/5", titleWidth)} />
            </CardTitle>
            {titleAdornment}
          </div>
          {subtitleWidth != null && (
            <p className="mt-1 text-[11px] text-zinc-500">
              <InlineSkeleton className={cn("h-[0.8em] bg-white/[0.04]", subtitleWidth)} />
            </p>
          )}
        </div>
        {controls != null && <div className={controlsClassName}>{controls}</div>}
      </CardHeader>
      <CardContent className={contentClassName}>{children}</CardContent>
    </Card>
  );
}

export function ChartCardSkeleton({
  showSeriesToggle = true,
  chartHeightClassName = "h-[320px]",
  className,
}: {
  showSeriesToggle?: boolean;
  chartHeightClassName?: string;
  className?: string;
}) {
  return (
    <Card className={cn(className, "[--card-spacing:--spacing(5)] panel")} aria-busy="true">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <CardTitle className="text-[15px] font-medium text-white">
            <InlineSkeleton className="h-[0.8em] w-32 bg-white/5" />
          </CardTitle>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          <SegmentedControlSkeleton width="w-[5.5rem]" />
          <RangeSelectorSkeleton />
          <Skeleton className="h-[26px] w-[26px] rounded-full bg-white/[0.04]" />
        </div>
      </CardHeader>
      <CardContent>
        <div className={cn(chartHeightClassName, "select-none")}>
          <Skeleton className="h-full w-full rounded-lg bg-white/[0.04]" />
        </div>
        {showSeriesToggle && (
          <div className="mt-3 flex flex-wrap items-center gap-x-1 gap-y-1.5 text-[11px]">
            <span className="inline-flex items-center rounded-full px-2 py-1">
              <InlineSkeleton className="h-[1.2em] w-8 bg-white/5" />
            </span>
            <span className="inline-flex items-center rounded-full px-2 py-1">
              <InlineSkeleton className="h-[1.2em] w-16 bg-white/5" />
            </span>
            <span className="inline-flex items-center rounded-full px-2 py-1">
              <InlineSkeleton className="h-[1.2em] w-20 bg-white/5" />
            </span>
            <span className="inline-flex items-center rounded-full px-2 py-1">
              <InlineSkeleton className="h-[1.2em] w-16 bg-white/5" />
            </span>
            <span className="inline-flex items-center rounded-full px-2 py-1">
              <InlineSkeleton className="h-[1.2em] w-8 bg-white/5" />
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function AllocationCardSkeleton({
  rowCount = 5,
  showModeSelector = true,
  fillsCard = false,
  className,
}: {
  rowCount?: number;
  showModeSelector?: boolean;
  fillsCard?: boolean;
  className?: string;
}) {
  const rows = Math.max(0, rowCount);
  return (
    <Card
      className={cn(
        "flex min-h-0 flex-col [--card-spacing:--spacing(5)]",
        fillsCard && "h-full",
        "panel",
        className,
      )}
      aria-busy="true"
    >
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-[15px] font-medium text-white">
          <InlineSkeleton className="h-[0.8em] w-20 bg-white/5" />
        </CardTitle>
        {showModeSelector && <SegmentedControlSkeleton width="w-[12.5rem]" />}
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col">
        {rows === 0 ? (
          <div className="grid min-h-40 flex-1 place-items-center text-center">
            <Skeleton className="h-4 w-48 bg-white/5" />
          </div>
        ) : (
          <>
            <div className="relative mx-auto grid h-[190px] w-full max-w-[240px] shrink-0 place-items-center">
              <Skeleton className="h-[130px] w-[130px] rounded-full bg-white/5" />
            </div>
            <div className="mt-2 flex min-h-0 flex-1 flex-col justify-center overflow-y-auto">
              <Skeleton className="w-full bg-white/5" style={{ height: rows * 41 - 1 }} />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

const WATCHLIST_BREAKDOWN_SKELETON_ROWS = ["row-1", "row-2", "row-3", "row-4"] as const;

export function WatchlistBodySkeleton() {
  return (
    <PanelCardSkeleton
      titleWidth="w-24"
      titleAdornment={<InlineSkeleton className="h-[0.8em] w-14 bg-white/5" />}
      subtitleWidth="w-32"
      controls={
        <>
          <RangeSelectorSkeleton />
          <Skeleton className="min-h-8 w-20 rounded-full border border-white/[0.06] bg-white/[0.04]" />
          <Skeleton className="h-[26px] w-[26px] rounded-full bg-white/[0.04]" />
        </>
      }
    >
      <div className="h-[360px] w-full select-none sm:h-[440px] xl:h-[480px]">
        <Skeleton className="h-full w-full rounded-lg bg-white/[0.04]" />
      </div>
      <div className="mt-3 border-t border-white/[0.06] pt-2.5" aria-hidden="true">
        <div className="flex items-center justify-between">
          <InlineSkeleton className="h-[0.75em] w-16 bg-white/[0.04]" />
          <InlineSkeleton className="h-[0.75em] w-16 bg-white/[0.04]" />
        </div>
        <div className="mt-1 flex flex-col">
          {WATCHLIST_BREAKDOWN_SKELETON_ROWS.map((slot) => (
            <div
              key={slot}
              className="grid min-h-7 grid-cols-[16px_6px_minmax(0,1fr)_54px] grid-rows-[auto_auto] items-center gap-x-2.5 gap-y-1 py-1 sm:h-[27px] sm:grid-cols-[16px_6px_190px_minmax(80px,1fr)_58px] sm:grid-rows-1 sm:gap-y-0 sm:py-0"
            >
              <InlineSkeleton className="col-start-1 row-start-1 h-2 w-2 justify-self-end rounded-full bg-white/[0.04]" />
              <Skeleton className="col-start-2 row-start-1 h-[5px] w-[5px] rounded-full bg-white/[0.06]" />
              <InlineSkeleton className="col-start-3 row-start-1 h-[0.75em] w-24 bg-white/[0.05]" />
              <Skeleton className="col-span-2 col-start-3 row-start-2 h-1 rounded-full bg-white/[0.04] sm:col-span-1 sm:col-start-4 sm:row-start-1" />
              <InlineSkeleton className="col-start-4 row-start-1 h-[0.75em] w-10 justify-self-end bg-white/[0.05] sm:col-start-5" />
            </div>
          ))}
        </div>
      </div>
    </PanelCardSkeleton>
  );
}

export function WatchlistPanelSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true">
      <WatchlistBodySkeleton />
    </div>
  );
}

export type BreakdownSkeletonRow = {
  id: string;
  childIds: string[];
};

export const DEFAULT_BREAKDOWN_SKELETON_ROWS: BreakdownSkeletonRow[] = [
  {
    id: "account-skeleton-1",
    childIds: ["account-skeleton-1-child-1", "account-skeleton-1-child-2"],
  },
  { id: "account-skeleton-2", childIds: ["account-skeleton-2-child-1"] },
];

export function AccountsBreakdownSkeleton({
  rows = DEFAULT_BREAKDOWN_SKELETON_ROWS,
}: {
  rows?: BreakdownSkeletonRow[];
}) {
  return (
    <section
      className="min-w-0 xl:col-span-2 xl:pr-8"
      aria-busy="true"
      aria-label="Loading accounts"
    >
      <SectionHeading
        title={<InlineSkeleton className="h-[0.8em] w-40 bg-white/5" />}
        meta={<InlineSkeleton className="h-[0.8em] w-10 bg-white/5" />}
      />
      {rows.length === 0 ? (
        <EmptyState
          bordered
          size="sm"
          title={<InlineSkeleton className="h-[0.8em] w-52 bg-white/5" />}
        />
      ) : (
        <>
          <div className={ACCOUNT_BREAKDOWN_HEADER_CLASS}>
            <span>
              <InlineSkeleton className="h-[0.8em] w-14 bg-white/5" />
            </span>
            <span className="ml-auto">
              <InlineSkeleton className="h-[0.8em] w-10 bg-white/5" />
            </span>
            <span className="ml-auto whitespace-nowrap">
              <InlineSkeleton className="h-[0.8em] w-24 bg-white/5" />
            </span>
          </div>
          <div className="divide-y divide-white/[0.05]">
            {rows.map((account) => (
              <div key={account.id}>
                <div className={ACCOUNT_BREAKDOWN_ROW_CLASS}>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-white">
                      <InlineSkeleton className="h-[0.8em] w-24 bg-white/5" />
                    </div>
                    <div className="mt-0.5 text-[11px] tabular-nums text-zinc-400">
                      <InlineSkeleton className="h-[0.8em] w-16 bg-white/5" />
                    </div>
                  </div>
                  <div className="text-right text-sm tabular-nums text-zinc-200">
                    <InlineSkeleton className="ml-auto h-[0.8em] w-14 bg-white/5" />
                  </div>
                  <div className="text-right text-xs">
                    <InlineSkeleton className="ml-auto h-[0.8em] w-12 bg-white/5" />
                  </div>
                </div>
                {account.childIds.map((childId) => (
                  <div
                    key={childId}
                    className={`${ACCOUNT_BREAKDOWN_CHILD_CLASS} text-xs text-zinc-400`}
                  >
                    <div className="flex min-w-0 items-center gap-2 pl-6">
                      <Skeleton className="h-4 w-4 shrink-0 bg-white/5" />
                      <div className="min-w-0 truncate">
                        <InlineSkeleton className="h-[0.8em] w-28 bg-white/5" />
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <InlineSkeleton className="ml-auto h-[0.8em] w-12 bg-white/5" />
                    </div>
                    <div className="text-right text-xs">
                      <InlineSkeleton className="ml-auto h-[0.8em] w-10 bg-white/5" />
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** Breakdown rows shared by the account and provider drill-down frames. */
export function DrilldownTreeSkeleton({ rowCount = 3 }: { rowCount?: number }) {
  const slots = ["row-1", "row-2", "row-3", "row-4"];
  return (
    <>
      <div className={BREAKDOWN_HEADER_CLASS}>
        <span>
          <InlineSkeleton className="h-[0.8em] w-14 bg-white/5" />
        </span>
        <span className="text-right">
          <InlineSkeleton className="ml-auto h-[0.8em] w-10 bg-white/5" />
        </span>
        <span className="hidden text-right sm:block">
          <InlineSkeleton className="ml-auto whitespace-nowrap h-[0.8em] w-24 bg-white/5" />
        </span>
      </div>
      <div className="divide-y divide-white/[0.05]">
        {slots.slice(0, rowCount).map((slot) => (
          <div key={slot} className={BREAKDOWN_ROW_CLASS}>
            <span className="flex min-w-0 items-center gap-2.5">
              <Skeleton className="h-7 w-7 shrink-0 rounded-lg bg-white/5" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-white">
                  <InlineSkeleton className="h-[0.8em] w-36 bg-white/5" />
                </span>
                <span className="mt-0.5 block truncate text-[11px] tabular-nums text-zinc-400">
                  <InlineSkeleton className="h-[0.8em] w-24 bg-white/5" />
                </span>
              </span>
            </span>
            <span className="text-right">
              <span className="block text-sm tabular-nums text-zinc-200">
                <InlineSkeleton className="ml-auto h-[0.8em] w-16 bg-white/5" />
              </span>
              <span className="mt-0.5 block text-[11px] sm:hidden">
                <InlineSkeleton className="ml-auto h-[0.8em] w-12 bg-white/5" />
              </span>
            </span>
            <span className="hidden text-right text-xs sm:block">
              <InlineSkeleton className="ml-auto h-[0.8em] w-14 bg-white/5" />
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

const HOLDINGS_ROW_SLOTS = ["holding-1", "holding-2", "holding-3", "holding-4"] as const;
const HOLDINGS_HEAD = "h-9 px-2 text-[11px] font-normal text-zinc-500";

/** Table frame for the portfolio holdings chunk, using the real table primitives. */
export function HoldingsTableSkeleton() {
  return (
    <section aria-busy="true" aria-label="Loading holdings">
      <SectionHeading
        title={<InlineSkeleton className="h-[0.8em] w-24 bg-white/5" />}
        meta={<InlineSkeleton className="h-[0.8em] w-4 bg-white/5" />}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="h-8 w-full rounded-lg bg-white/[0.04] sm:w-44" />
            <Skeleton className="h-8 w-28 rounded-lg bg-white/[0.04]" />
            <Skeleton className="h-8 w-20 rounded-lg bg-white/[0.04]" />
          </div>
        }
      />
      <Table className="border-b border-white/[0.06]">
        <TableHeader>
          <TableRow className="border-white/[0.06] hover:bg-transparent">
            <TableHead className={`${HOLDINGS_HEAD} first:pl-1`}>
              <InlineSkeleton className="h-[0.8em] w-12 bg-white/5" />
            </TableHead>
            <TableHead className={`${HOLDINGS_HEAD} hidden md:table-cell`}>
              <InlineSkeleton className="h-[0.8em] w-24 bg-white/5" />
            </TableHead>
            <TableHead className={`${HOLDINGS_HEAD} hidden text-right lg:table-cell`}>
              <InlineSkeleton className="ml-auto h-[0.8em] w-16 bg-white/5" />
            </TableHead>
            <TableHead className={`${HOLDINGS_HEAD} hidden text-right xl:table-cell`}>
              <InlineSkeleton className="ml-auto h-[0.8em] w-16 bg-white/5" />
            </TableHead>
            <TableHead className={`${HOLDINGS_HEAD} text-right`}>
              <InlineSkeleton className="ml-auto h-[0.8em] w-10 bg-white/5" />
            </TableHead>
            <TableHead className={`${HOLDINGS_HEAD} text-right`}>
              <InlineSkeleton className="ml-auto h-[0.8em] w-20 bg-white/5" />
            </TableHead>
            <TableHead className={`${HOLDINGS_HEAD} hidden text-right sm:table-cell`}>
              <InlineSkeleton className="ml-auto h-[0.8em] w-12 bg-white/5" />
            </TableHead>
            <TableHead className={`${HOLDINGS_HEAD} hidden text-right 2xl:table-cell`}>
              <InlineSkeleton className="ml-auto h-[0.8em] w-14 bg-white/5" />
            </TableHead>
            <TableHead className={`${HOLDINGS_HEAD} hidden w-10 sm:table-cell`}>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {HOLDINGS_ROW_SLOTS.map((slot) => (
            <TableRow key={slot} className="border-white/[0.05] hover:bg-white/[0.025]">
              <TableCell className="pl-1">
                <div className="flex max-w-full items-center gap-3">
                  <Skeleton className="h-8 w-8 shrink-0 rounded-lg bg-white/5" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-white">
                      <InlineSkeleton className="h-[0.8em] w-20 bg-white/5" />
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      <InlineSkeleton className="h-[0.8em] w-32 bg-white/5" />
                    </div>
                    <div className="text-[11px] tabular-nums text-zinc-400 md:hidden">
                      <InlineSkeleton className="h-[0.8em] w-24 bg-white/5" />
                    </div>
                  </div>
                </div>
              </TableCell>
              <TableCell className="hidden text-sm tabular-nums text-zinc-400 md:table-cell">
                <InlineSkeleton className="h-[0.8em] w-24 bg-white/5" />
              </TableCell>
              <TableCell className="hidden text-right text-sm tabular-nums text-zinc-400 lg:table-cell">
                <InlineSkeleton className="ml-auto h-[0.8em] w-16 bg-white/5" />
              </TableCell>
              <TableCell className="hidden text-right text-sm tabular-nums text-zinc-400 xl:table-cell">
                <InlineSkeleton className="ml-auto h-[0.8em] w-16 bg-white/5" />
              </TableCell>
              <TableCell className="text-right text-sm font-medium tabular-nums text-white">
                <InlineSkeleton className="ml-auto h-[0.8em] w-16 bg-white/5" />
              </TableCell>
              <TableCell className="text-right">
                <div className="text-sm font-medium tabular-nums text-zinc-300">
                  <InlineSkeleton className="ml-auto h-[0.8em] w-16 bg-white/5" />
                </div>
                <div className="text-[11px] tabular-nums text-zinc-500">
                  <InlineSkeleton className="ml-auto h-[0.8em] w-10 bg-white/5" />
                </div>
              </TableCell>
              <TableCell className="hidden text-right text-xs tabular-nums text-zinc-400 sm:table-cell">
                <InlineSkeleton className="ml-auto h-[0.8em] w-10 bg-white/5" />
              </TableCell>
              <TableCell className="hidden text-right text-xs tabular-nums 2xl:table-cell">
                <InlineSkeleton className="ml-auto h-[0.8em] w-14 bg-white/5" />
              </TableCell>
              <TableCell className="hidden sm:table-cell">
                <div className="flex justify-end">
                  <Skeleton className="h-6 w-6 rounded-lg bg-white/5" />
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

export function InsightsSkeleton() {
  return (
    <section aria-busy="true" aria-label="Loading positions">
      <SectionHeading
        title={<InlineSkeleton className="h-[0.8em] w-24 bg-white/5" />}
        meta={<InlineSkeleton className="h-[0.8em] w-14 bg-white/5" />}
        divider
        spacing="tight"
      />
      <div className="grid grid-cols-1 gap-6 pt-5 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-white/[0.06]">
        <div className="sm:pr-7">
          <p className={METRIC_LABEL}>
            <InlineSkeleton className="h-[0.8em] w-16 bg-white/5" />
          </p>
          <p className="mt-1.5 text-lg font-semibold tabular-nums text-white">
            <InlineSkeleton className="h-[1em] w-12 bg-white/5" />
          </p>
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]" />
          <p className="mt-2 text-[11px] tabular-nums text-zinc-400">
            <InlineSkeleton className="h-[0.8em] w-28 bg-white/5" />
          </p>
        </div>
        <div className="sm:px-7">
          <p className={METRIC_LABEL}>
            <InlineSkeleton className="h-[0.8em] w-24 bg-white/5" />
          </p>
          <p className="mt-1.5 text-lg font-semibold tabular-nums text-white">
            <InlineSkeleton className="h-[1em] w-16 bg-white/5" />
          </p>
          <p className="mt-2 truncate text-[11px] text-zinc-400">
            <InlineSkeleton className="h-[0.8em] w-32 bg-white/5" />
          </p>
        </div>
        <div className="sm:pl-7">
          <p className={METRIC_LABEL}>
            <InlineSkeleton className="h-[0.8em] w-20 bg-white/5" />
          </p>
          <p className="mt-1.5 text-lg font-semibold tabular-nums text-white">
            <InlineSkeleton className="h-[1em] w-20 bg-white/5" />
          </p>
          <p className="mt-2 text-[11px] text-zinc-400">
            <InlineSkeleton className="h-[0.8em] w-36 bg-white/5" />
          </p>
        </div>
      </div>
    </section>
  );
}

export function GoalsCardSkeleton() {
  return (
    <section className="pb-4" aria-busy="true" aria-label="Loading goals">
      <SectionHeading
        title={<InlineSkeleton className="h-[0.8em] w-12 bg-white/5" />}
        spacing="none"
        action={
          <div className="flex items-baseline gap-2">
            <span className="text-xs tabular-nums text-zinc-400">
              <InlineSkeleton className="h-[0.8em] w-10 bg-white/5" />
            </span>
            <span className="text-xs font-medium tabular-nums">
              <InlineSkeleton className="h-[0.8em] w-6 bg-white/5" />
            </span>
          </div>
        }
      />
      <p className="mt-1 truncate text-xs text-zinc-400">
        <InlineSkeleton className="h-[0.8em] w-48 bg-white/5" />
      </p>
      <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
        <Skeleton className="h-full w-2/3 bg-white/5" />
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-3 text-[11px] text-zinc-400">
        <span className="tabular-nums">
          <InlineSkeleton className="h-[0.75em] w-28 bg-white/5" />
        </span>
        <span className="inline-flex min-h-6 items-center">
          <InlineSkeleton className="h-[0.75em] w-6 bg-white/5" />
        </span>
      </div>
    </section>
  );
}

export function PricesCardSkeleton() {
  return (
    <section className="py-4" aria-busy="true" aria-label="Loading prices">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
          <h2 className="text-sm font-medium text-white">
            <InlineSkeleton className="h-[0.8em] w-12 bg-white/5" />
          </h2>
          <span className="truncate text-[11px] text-zinc-400">
            <InlineSkeleton className="h-[0.8em] w-16 bg-white/5" />
          </span>
        </div>
      </div>
    </section>
  );
}

const SIDEBAR_DOCK_SLOTS = [
  "dashboard",
  "performance",
  "watchlist",
  "goals",
  "retirement",
  "settings",
] as const;
const SIDEBAR_RAIL_SLOTS = ["rail-1", "rail-2", "rail-3"] as const;
const SIDEBAR_CARD_SLOTS = ["card-1", "card-2", "card-3"] as const;

export function SidebarSkeleton({
  width = SIDEBAR_DEFAULT_WIDTH,
  collapsed = false,
  mobileMenu = true,
}: {
  width?: number;
  collapsed?: boolean;
  mobileMenu?: boolean;
}) {
  const dockRow = SIDEBAR_DOCK_SLOTS.map((slot) => (
    <Skeleton key={slot} className="h-7 w-7 rounded-lg bg-white/5" />
  ));

  return (
    <>
      {mobileMenu && (
        <div
          aria-hidden="true"
          className="xl:hidden fixed top-3 left-3 z-40 grid size-11 place-items-center rounded-lg border border-white/10 bg-black/70 backdrop-blur"
        >
          <Menu className="h-4 w-4" />
        </div>
      )}
      <aside
        aria-hidden="true"
        className="hidden xl:flex relative shrink-0 flex-col h-screen sticky top-0 border-r border-white/[0.07] bg-black"
        style={{ width: collapsed ? SIDEBAR_COLLAPSED_WIDTH : width }}
      >
        {collapsed ? (
          <>
            <nav className="flex-1 overflow-y-auto p-2 xl:pt-4">
              <div className="flex flex-col items-center gap-1.5">
                <Skeleton className="h-7 w-7 rounded-lg bg-white/5" />
                <Skeleton className="h-7 w-7 rounded-lg bg-white/5" />
              </div>
              <div className="mt-3 space-y-1 pt-1">
                {SIDEBAR_RAIL_SLOTS.map((slot) => (
                  <Skeleton key={slot} className="mx-auto h-9 w-9 rounded-lg bg-white/5" />
                ))}
              </div>
            </nav>
            <div className="border-t border-white/[0.06] p-2">
              <div className="flex flex-col items-center gap-1">
                {dockRow}
                <div className="my-1 h-px w-6 bg-white/10" />
                <Skeleton className="h-7 w-7 rounded-lg bg-white/5" />
              </div>
            </div>
          </>
        ) : (
          <>
            <div
              role="search"
              aria-hidden="true"
              className="flex shrink-0 items-center gap-1.5 px-3 pt-3 pb-2 xl:pt-5"
            >
              <Skeleton className="h-9 min-w-0 flex-1 rounded-lg bg-white/[0.04]" />
              <Skeleton className="h-7 w-7 shrink-0 rounded-lg bg-white/5" />
            </div>
            <nav aria-hidden="true" className="flex-1 overflow-y-auto px-3 pb-3 pt-1">
              <div className="mb-2 flex items-center gap-2 px-1">
                <Skeleton className="h-3 w-20 bg-white/5" />
                <Skeleton className="h-3 min-w-0 flex-1 bg-white/[0.04]" />
                <div className="flex shrink-0 items-center gap-0.5">
                  <Skeleton className="h-7 w-7 rounded-lg bg-white/5" />
                  <Skeleton className="h-7 w-7 rounded-lg bg-white/5" />
                </div>
              </div>
              <div className="space-y-3">
                {SIDEBAR_CARD_SLOTS.map((slot) => (
                  <Skeleton key={slot} className="h-[92px] rounded-2xl bg-white/5" />
                ))}
              </div>
            </nav>
            <div className="border-t border-white/[0.06] p-2">
              <div className="flex items-center gap-1">
                <div className="relative flex items-center gap-1">{dockRow}</div>
                <div className="ml-auto flex shrink-0 items-center gap-1">
                  <Skeleton className="h-7 w-7 rounded-lg bg-white/5" />
                  <Skeleton className="h-7 w-7 rounded-lg bg-white/5" />
                </div>
              </div>
            </div>
          </>
        )}
      </aside>
    </>
  );
}
