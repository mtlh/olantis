"use client";

import { PerformanceChart } from "@/components/dashboard/lazy";
import { useWorkspaceShell } from "@/components/dashboard/workspace-context";
import { WorkspaceSectionFrame } from "@/components/dashboard/WorkspaceSectionFrame";

export function PerformanceSection() {
  const {
    snapshots,
    byPortfolio,
    returns,
    performanceSeries,
    range,
    pickRange,
    benchmark,
    hiddenPerformanceSeries,
  } = useWorkspaceShell();
  return (
    <WorkspaceSectionFrame>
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
    </WorkspaceSectionFrame>
  );
}
