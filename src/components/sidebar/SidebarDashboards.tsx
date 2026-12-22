"use client";

import Link from "next/link";
import { LayoutGrid, MoreVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { plural } from "@/lib/format";
import type { SavedDashboard } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { RailButton, RailTip } from "@/components/sidebar/Rail";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/sidebar/dynamic-ui";
import { ROW_HOVER_CLASS, SELECTED_ROW_CLASS } from "@/components/sidebar/sidebar-styles";

export function SidebarDashboardSection({
  dashboards,
  activeDashboardId,
  editMode,
  dashboardsReady,
  onCreateDashboard,
  onEditDashboard,
  onDeleteDashboard,
  onCloseMobile,
}: {
  dashboards: SavedDashboard[];
  activeDashboardId: string | null;
  editMode: boolean;
  dashboardsReady?: boolean;
  onCreateDashboard?: () => void;
  onEditDashboard?: (dashboard: SavedDashboard) => void;
  onDeleteDashboard?: (dashboard: SavedDashboard) => void;
  onCloseMobile: () => void;
}) {
  return (
    <div className="mt-4 border-t border-white/[0.06] pt-3" aria-label="Custom dashboards">
      <div className="mb-1.5 flex items-center gap-1 px-1">
        <Link
          href="/dashboards"
          prefetch={false}
          onClick={onCloseMobile}
          className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400 transition-colors hover:text-zinc-200"
        >
          Dashboards
        </Link>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onCreateDashboard}
          aria-label="Create dashboard"
          title="Create dashboard"
          className="ml-auto shrink-0 text-zinc-400 hover:text-white"
        >
          <Plus className="h-3.5 w-3.5" />
        </Button>
      </div>

      {dashboardsReady === false ? (
        <div className="space-y-1">
          {[1, 2].map((index) => (
            <Skeleton key={index} className="h-7 rounded-lg bg-white/5" />
          ))}
        </div>
      ) : dashboards.length === 0 ? (
        <button
          type="button"
          onClick={onCreateDashboard}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[11px] text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
        >
          <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
          Build a dashboard
        </button>
      ) : (
        <div className="space-y-0.5">
          {dashboards.map((dashboard) => {
            const active = activeDashboardId === dashboard.id;
            return (
              <div
                key={dashboard.id}
                className={`group/dashboard flex items-center gap-0.5 rounded-lg pr-1 transition-colors ${active ? SELECTED_ROW_CLASS : ROW_HOVER_CLASS}`}
              >
                <Link
                  href={`/dashboards/${dashboard.id}`}
                  prefetch={false}
                  onClick={onCloseMobile}
                  aria-current={active ? "page" : undefined}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1.5 pl-2 pr-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
                >
                  <span
                    aria-hidden
                    className="h-1.5 w-1.5 shrink-0 rounded-full ring-2 ring-white/[0.06]"
                    style={{ background: dashboard.color ?? "#71717a" }}
                  />
                  <span
                    className={`min-w-0 flex-1 truncate text-[12px] ${active ? "text-white" : "text-zinc-300"}`}
                  >
                    {dashboard.name}
                  </span>
                  <span className="shrink-0 text-[10px] tabular-nums text-zinc-500">
                    {dashboard.widgets.length}
                  </span>
                </Link>
                {editMode && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`${dashboard.name} actions`}
                          className="text-zinc-400 hover:text-white"
                        >
                          <MoreVertical className="h-3.5 w-3.5" />
                        </Button>
                      }
                    />
                    <DropdownMenuContent className="bg-zinc-900 border-white/10 text-white min-w-40">
                      <DropdownMenuItem onClick={() => onEditDashboard?.(dashboard)}>
                        <Pencil className="w-3.5 h-3.5" />
                        Edit layout
                      </DropdownMenuItem>
                      <DropdownMenuSeparator className="bg-white/10" />
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => onDeleteDashboard?.(dashboard)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete dashboard
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function SidebarRailDashboards({
  dashboards,
  activeDashboardId,
  onCreateDashboard,
  onCloseMobile,
}: {
  dashboards: SavedDashboard[];
  activeDashboardId: string | null;
  onCreateDashboard?: () => void;
  onCloseMobile: () => void;
}) {
  return (
    <div className="mt-2 flex flex-col items-center gap-1 border-t border-white/[0.06] pt-2">
      {dashboards.map((dashboard) => (
        <RailButton
          key={dashboard.id}
          icon={<LayoutGrid className="h-[17px] w-[17px]" />}
          label={dashboard.name}
          subtitle={plural(dashboard.widgets.length, "widget")}
          rows={[
            {
              label: "Widgets",
              value: String(dashboard.widgets.length),
              icon: <LayoutGrid className="h-3 w-3" />,
            },
          ]}
          href={`/dashboards/${dashboard.id}`}
          active={activeDashboardId === dashboard.id}
          color={dashboard.color ?? undefined}
          onClick={onCloseMobile}
        />
      ))}
      <RailTip title="New dashboard" subtitle="Pick your own widgets">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onCreateDashboard}
          aria-label="Create dashboard"
          className="text-zinc-400 hover:text-white"
        >
          <Plus className="h-4 w-4" />
        </Button>
      </RailTip>
    </div>
  );
}
