import { SummaryHeaderSkeleton } from "@/components/shared/SummaryHeader";
import {
  AccountsBreakdownSkeleton,
  AllocationCardSkeleton,
  ChartCardSkeleton,
  DashboardHeaderSkeleton,
  GoalsCardSkeleton,
  InsightsSkeleton,
  PricesCardSkeleton,
  SidebarSkeleton,
} from "@/components/dashboard/OverviewSkeleton";

// Lightweight chrome for the workspace group. Having a loading file also lets
// Next prefetch these dynamic routes, so a cold navigation paints this shell
// immediately instead of waiting on the server. Every block below reuses the
// real dashboard's outer markup and type classes (see OverviewSkeleton), with
// the same section spacing as DashboardLevel, so streaming the data in cannot
// move what is already on screen.
export default function WorkspaceLoading() {
  return (
    <div className="flex min-h-screen" aria-busy="true" aria-live="polite">
      <SidebarSkeleton mobileMenu={false} />
      <main id="main-content" className="flex-1 min-w-0 pt-12 xl:pt-0">
        <div className="w-full max-w-[1600px] mx-auto px-4 md:px-8 lg:px-10 py-4 md:py-5 space-y-5">
          <div className="space-y-6">
            <DashboardHeaderSkeleton />

            <SummaryHeaderSkeleton sideCount={2} />

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="h-full lg:col-span-2">
                <ChartCardSkeleton />
              </div>
              <AllocationCardSkeleton />
            </div>

            <div className="grid grid-cols-1 gap-8 xl:grid-cols-3 xl:gap-0">
              <AccountsBreakdownSkeleton />
              <div className="flex flex-col divide-y divide-white/[0.06] xl:col-span-1 xl:border-l xl:border-white/[0.06] xl:pl-8">
                <GoalsCardSkeleton />
                <PricesCardSkeleton />
              </div>
            </div>

            <InsightsSkeleton />
          </div>
        </div>
      </main>
    </div>
  );
}
