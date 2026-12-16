"use client";

import { Menu } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { InlineSkeleton, Skeleton } from "@/components/ui/skeleton";
import { SIDEBAR_COLLAPSED_WIDTH, SIDEBAR_DEFAULT_WIDTH } from "@/lib/sidebar-layout";
import { cn } from "@/lib/utils";

/**
 * Stable frames for the workspace loading states.
 *
 * Every skeleton here reuses the real component's outer grid, card and padding
 * classes, with compact blocks sized to the same line boxes. Keeping the
 * markup small matters as much as matching heights: the fallback is serialized
 * into the streamed HTML before the dashboard chunk swaps in, and a huge
 * skeleton makes mobile parse/paint the real content noticeably later.
 */

export function DashboardHeaderSkeleton() {
  return (
    <header>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 className="min-w-0 text-[26px] font-semibold leading-tight tracking-tight text-white">
          <InlineSkeleton className="h-[0.8em] w-32 bg-white/10" />
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-7 items-center rounded-full bg-white/10 px-2.5">
            <InlineSkeleton className="h-3 w-24 bg-black/30" />
          </span>
        </div>
      </div>
      <div className="mt-1.5 text-[13px] leading-relaxed text-zinc-500">
        <div><InlineSkeleton className="h-[0.75em] w-64 bg-white/5" /></div>
        <div className="sm:hidden"><InlineSkeleton className="h-[0.75em] w-44 bg-white/5" /></div>
      </div>
    </header>
  );
}

export function ChartCardSkeleton({
  showSeriesToggle = true,
  className,
}: {
  showSeriesToggle?: boolean;
  className?: string;
}) {
  return (
    <Card className={cn("panel h-full [--card-spacing:--spacing(5)]", className)} aria-busy="true">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <div className="font-heading text-[15px] font-medium leading-snug text-white">
            <InlineSkeleton className="h-[0.8em] w-32 bg-white/5" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          <Skeleton className="h-[30px] w-[5.25rem] rounded-full bg-white/[0.03]" />
          <Skeleton className="h-[30px] w-[8rem] rounded-full bg-white/[0.03]" />
          <Skeleton className="h-[26px] w-[26px] rounded-full bg-white/[0.03]" />
        </div>
      </CardHeader>
      <CardContent>
        <Skeleton className="h-[320px] w-full bg-white/5" />
        {showSeriesToggle && (
          <div className="mt-3 flex flex-wrap items-center gap-x-1 gap-y-1.5">
            <span className="h-6 w-[52px] rounded-full bg-white/5" />
            <span className="h-6 w-[132px] rounded-full bg-white/5" />
            <span className="h-6 w-[148px] rounded-full bg-white/5" />
            <span className="h-6 w-[125px] rounded-full bg-white/5" />
            <span className="h-6 w-[58px] rounded-full bg-white/5" />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function AllocationCardSkeleton({ rowCount = 5 }: { rowCount?: number }) {
  const rows = Math.max(0, rowCount);
  return (
    <Card className="panel flex h-full min-h-0 flex-col [--card-spacing:--spacing(5)]" aria-busy="true">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div className="font-heading text-[15px] font-medium leading-snug text-white">
          <InlineSkeleton className="h-[0.8em] w-20 bg-white/5" />
        </div>
        <Skeleton className="h-[30px] w-[202px] rounded-full bg-white/[0.03]" />
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col">
        {rows === 0 ? (
          <div className="grid min-h-40 flex-1 place-items-center">
            <Skeleton className="h-4 w-48 bg-white/5" />
          </div>
        ) : (
          <>
            <div className="relative mx-auto grid h-[190px] w-full max-w-[240px] shrink-0 place-items-center">
              <Skeleton className="h-[130px] w-[130px] rounded-full bg-white/5" />
            </div>
            <Skeleton className="mt-2 w-full bg-white/5" style={{ height: rows * 41 - 1 }} />
          </>
        )}
      </CardContent>
    </Card>
  );
}

export type BreakdownSkeletonRow = {
  id: string;
  childIds: string[];
};

export const DEFAULT_BREAKDOWN_SKELETON_ROWS: BreakdownSkeletonRow[] = [
  { id: "account-skeleton-1", childIds: ["account-skeleton-1-child-1", "account-skeleton-1-child-2"] },
  { id: "account-skeleton-2", childIds: ["account-skeleton-2-child-1"] },
];

export function AccountsBreakdownSkeleton({
  rows = DEFAULT_BREAKDOWN_SKELETON_ROWS,
}: {
  rows?: BreakdownSkeletonRow[];
}) {
  return (
    <section className="min-w-0 xl:col-span-2 xl:pr-8" aria-busy="true" aria-label="Loading accounts">
      <div className="flex flex-wrap items-baseline justify-between gap-3 pb-3">
        <Skeleton className="h-[23px] w-40 bg-white/5" />
        <Skeleton className="h-4 w-16 bg-white/5" />
      </div>
      {rows.length === 0 ? (
        <div className="border-y border-white/[0.06] px-1 py-4">
          <Skeleton className="h-4 w-52 bg-white/5" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_5rem_6.5rem] gap-3 border-b border-white/[0.06] px-1 py-2.5">
            <Skeleton className="h-4 w-14 bg-white/5" />
            <Skeleton className="ml-auto h-4 w-10 bg-white/5" />
            <Skeleton className="ml-auto h-4 w-24 bg-white/5" />
          </div>
          <div className="divide-y divide-white/[0.05]">
            {rows.map((account) => (
              <div key={account.id}>
                <div className="grid grid-cols-[minmax(0,1fr)_5rem_6.5rem] items-center gap-3 px-1 py-3.5">
                  <div className="min-w-0">
                    <Skeleton className="h-5 w-24 bg-white/5" />
                    <Skeleton className="mt-0.5 h-4 w-16 bg-white/5" />
                  </div>
                  <Skeleton className="ml-auto h-5 w-14 bg-white/5" />
                  <Skeleton className="ml-auto h-4 w-12 bg-white/5" />
                </div>
                {account.childIds.map((childId) => (
                  <div
                    key={childId}
                    className="grid grid-cols-[minmax(0,1fr)_5rem_6.5rem] items-center gap-3 px-1 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2 pl-6">
                      <Skeleton className="h-4 w-4 shrink-0 bg-white/5" />
                      <Skeleton className="h-4 w-28 bg-white/5" />
                    </div>
                    <Skeleton className="ml-auto h-4 w-12 bg-white/5" />
                    <Skeleton className="ml-auto h-4 w-10 bg-white/5" />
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

export function InsightsSkeleton() {
  return (
    <section aria-busy="true" aria-label="Loading positions">
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-white/[0.06] pb-2">
        <Skeleton className="h-[23px] w-24 bg-white/5" />
        <Skeleton className="h-4 w-14 bg-white/5" />
      </div>
      <div className="grid grid-cols-1 gap-6 pt-5 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-white/[0.06]">
        <div className="sm:pr-7">
          <Skeleton className="h-[17px] w-16 bg-white/5" />
          <Skeleton className="mt-1.5 h-7 w-12 bg-white/5" />
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]" />
          <Skeleton className="mt-2 h-[17px] w-28 bg-white/5" />
        </div>
        <div className="sm:px-7">
          <Skeleton className="h-[17px] w-24 bg-white/5" />
          <Skeleton className="mt-1.5 h-7 w-16 bg-white/5" />
          <Skeleton className="mt-2 h-[17px] w-32 bg-white/5" />
        </div>
        <div className="sm:pl-7">
          <Skeleton className="h-[17px] w-20 bg-white/5" />
          <Skeleton className="mt-1.5 h-7 w-20 bg-white/5" />
          <Skeleton className="mt-2 h-[17px] w-36 bg-white/5" />
        </div>
      </div>
    </section>
  );
}

export function GoalsCardSkeleton() {
  return (
    <section className="pb-4" aria-busy="true" aria-label="Loading goals">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <Skeleton className="h-[23px] w-12 bg-white/5" />
        <div className="flex items-baseline gap-2">
          <Skeleton className="h-4 w-12 bg-white/5" />
          <Skeleton className="h-4 w-6 bg-white/5" />
        </div>
      </div>
      <Skeleton className="mt-1 h-4 w-48 bg-white/5" />
      <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
        <Skeleton className="h-full w-2/3" />
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-3">
        <Skeleton className="h-4 w-28 bg-white/5" />
        <Skeleton className="h-4 w-6 bg-white/5" />
      </div>
    </section>
  );
}

export function PricesCardSkeleton() {
  return (
    <section className="py-4" aria-busy="true" aria-label="Loading prices">
      <div className="flex items-center gap-2">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
        <Skeleton className="h-5 w-12 bg-white/5" />
        <InlineSkeleton className="h-4 w-16 bg-white/5" />
      </div>
    </section>
  );
}

export function SidebarSkeleton({
  width = SIDEBAR_DEFAULT_WIDTH,
  collapsed = false,
  mobileMenu = true,
}: {
  width?: number;
  collapsed?: boolean;
  mobileMenu?: boolean;
}) {
  return (
    <>
      {mobileMenu && (
        <div
          aria-hidden="true"
          className="xl:hidden fixed top-3 left-3 z-40 grid size-11 place-items-center rounded-md border border-white/10 bg-black/70 backdrop-blur"
        >
          <Menu className="h-4 w-4" />
        </div>
      )}
      <aside
        aria-hidden="true"
        className="hidden xl:flex relative shrink-0 flex-col h-screen sticky top-0 border-r border-white/[0.07] bg-black"
        style={{ width: collapsed ? SIDEBAR_COLLAPSED_WIDTH : width }}
      >
        <nav className="flex-1 overflow-y-auto p-3 xl:pt-5">
          {collapsed ? (
            <>
              <Skeleton className="mx-auto h-9 w-9 bg-white/5" />
              <Skeleton className="mx-auto mt-1.5 h-9 w-9 bg-white/5" />
              <Skeleton className="mx-auto mt-1.5 h-9 w-9 bg-white/5" />
            </>
          ) : (
            <>
              <Skeleton className="h-9 w-full bg-white/5" />
              <Skeleton className="mt-3 h-2.5 w-24 bg-white/5" />
              <Skeleton className="mt-3 h-[92px] w-full rounded-2xl bg-white/[0.03]" />
              <Skeleton className="mt-3 h-[92px] w-full rounded-2xl bg-white/[0.03]" />
            </>
          )}
        </nav>
        <div className="border-t border-white/[0.06] p-2">
          <Skeleton className="h-7 w-full bg-white/5" />
        </div>
      </aside>
    </>
  );
}
