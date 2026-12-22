"use client";

import { PanelLeftOpen } from "lucide-react";
import type { SpaceDefinition } from "@/lib/spaces";
import type { Goal } from "@/lib/store";
import type { RetirementPlan, RetirementPlanProfile } from "@/lib/retirement";
import type { PerformanceSeries } from "@/lib/performance";
import { PerformanceSidebarPanel } from "@/components/shell/panels/PerformanceSidebarPanel";
import { WatchlistSidebarPanel } from "@/components/shell/panels/WatchlistSidebarPanel";
import { GoalsSidebarPanel } from "@/components/shell/panels/GoalsSidebarPanel";
import { RetirementSidebarPanel } from "@/components/shell/panels/RetirementSidebarPanel";
import { SettingsSidebarPanel } from "@/components/shell/panels/SettingsSidebarPanel";
import { Button } from "@/components/ui/button";
import { RailTip } from "@/components/sidebar/Rail";

export type SidebarPanelProps = {
  activeSpace: SpaceDefinition;
  query: string;
  onClearQuery: () => void;
  performanceSeries: PerformanceSeries[];
  hiddenSeries: ReadonlySet<string>;
  onTogglePerformanceSeries?: (key: string) => void;
  onResetPerformanceSeries?: () => void;
  benchmark: string;
  onBenchmarkChange?: (benchmark: string) => void;
  performanceChanges: Record<string, number | null>;
  initialGoals?: Goal[];
  workspaceTotal: number;
  dateFormat: string;
  onNavigate: () => void;
  retirementPlans: RetirementPlanProfile[];
  onRetirementPlanChange?: (patch: Partial<RetirementPlan>) => void;
  onSelectRetirementPlan?: (id: string) => Promise<void>;
  onCreateRetirementPlan?: (name: string) => Promise<unknown>;
  onDuplicateRetirementPlan?: (id: string) => Promise<unknown>;
  onRenameRetirementPlan?: (id: string, name: string) => Promise<unknown>;
  onDeleteRetirementPlan?: (id: string) => Promise<unknown>;
  retirementSaveHint: string;
  retirementSaveError: string;
  onExpand: () => void;
  jumpToTarget: (targetId: string) => void;
};

function SidebarActivePanel({
  activeSpace,
  rail,
  query,
  onClearQuery,
  performanceSeries,
  hiddenSeries,
  onTogglePerformanceSeries,
  onResetPerformanceSeries,
  benchmark,
  onBenchmarkChange,
  performanceChanges,
  initialGoals,
  workspaceTotal,
  dateFormat,
  onNavigate,
  retirementPlans,
  onRetirementPlanChange,
  onSelectRetirementPlan,
  onCreateRetirementPlan,
  onDuplicateRetirementPlan,
  onRenameRetirementPlan,
  onDeleteRetirementPlan,
  retirementSaveHint,
  retirementSaveError,
  onExpand,
  jumpToTarget,
}: SidebarPanelProps & { rail: boolean }) {
  const queryProps = { query, onClearQuery };

  switch (activeSpace.id) {
    case "performance":
      return (
        <PerformanceSidebarPanel
          rail={rail}
          series={performanceSeries}
          hiddenSeries={hiddenSeries}
          onToggleSeries={(key) => onTogglePerformanceSeries?.(key)}
          onResetSeries={() => onResetPerformanceSeries?.()}
          benchmark={benchmark}
          onBenchmarkChange={(value) => {
            onBenchmarkChange?.(value);
            if (hiddenSeries.has("benchmark")) onTogglePerformanceSeries?.("benchmark");
          }}
          changes={performanceChanges}
          {...queryProps}
        />
      );
    case "watchlist":
      return <WatchlistSidebarPanel rail={rail} {...queryProps} />;
    case "goals":
      return (
        <GoalsSidebarPanel
          rail={rail}
          initialGoals={initialGoals}
          currentValue={workspaceTotal}
          dateFormat={dateFormat}
          onNavigate={onNavigate}
          {...queryProps}
        />
      );
    case "retirement":
      return (
        <RetirementSidebarPanel
          rail={rail}
          plans={retirementPlans}
          currentValue={workspaceTotal}
          onPlanChange={(patch) => onRetirementPlanChange?.(patch)}
          onSelectPlan={async (id) => {
            await onSelectRetirementPlan?.(id);
          }}
          onCreatePlan={async (name) => {
            await onCreateRetirementPlan?.(name);
          }}
          onDuplicatePlan={async (id) => {
            await onDuplicateRetirementPlan?.(id);
          }}
          onRenamePlan={async (id, name) => {
            await onRenameRetirementPlan?.(id, name);
          }}
          onDeletePlan={async (id) => {
            await onDeleteRetirementPlan?.(id);
          }}
          saveHint={retirementSaveHint}
          saveError={retirementSaveError}
          onExpand={onExpand}
          {...queryProps}
        />
      );
    case "settings":
      return <SettingsSidebarPanel rail={rail} onJump={jumpToTarget} {...queryProps} />;
    case "dashboard":
      return null;
    default:
      return null;
  }
}

export function SidebarSpaceContent(props: SidebarPanelProps & { rail: boolean }) {
  if (!props.rail) return <SidebarActivePanel {...props} />;
  return (
    <div className="flex flex-col items-center gap-1.5">
      <RailTip title="Expand sidebar" subtitle={props.activeSpace.label}>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={props.onExpand}
          aria-label="Expand sidebar"
          aria-expanded={false}
          className="text-zinc-400 hover:text-white"
        >
          <PanelLeftOpen className="h-4 w-4" />
        </Button>
      </RailTip>
      <SidebarActivePanel {...props} />
    </div>
  );
}
