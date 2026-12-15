"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { memo, useState, type ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SegmentedControl } from "@/components/shared/SegmentedControl";
import { fmtGBP, plural } from "@/lib/format";
import { cn } from "@/lib/utils";

export type AllocationItem = {
  name: string;
  value: number;
  color: string;
  pct: number;
};

type AllocationMode = "holding" | "account" | "sector";

type AllocationCardProps = {
  allocation: AllocationItem[];
  mode: AllocationMode;
  onModeChange: (mode: AllocationMode) => void;
  layout?: "fill" | "stacked";
  showModeSelector?: boolean;
  compactChart?: boolean;
  emptyMessage?: string;
  emptyContent?: ReactNode;
  /** `panel` uses the quieter overview surface; `glass` keeps the classic card. */
  surface?: "glass" | "panel";
};

const MODES: Array<{ value: AllocationMode; label: string }> = [
  { value: "holding", label: "Holdings" },
  { value: "account", label: "Accounts" },
  { value: "sector", label: "Sectors" },
];

export const AllocationCard = memo(function AllocationCard({
  allocation,
  mode,
  onModeChange,
  layout = "stacked",
  showModeSelector = true,
  compactChart = false,
  emptyMessage = "No holdings — add one to see allocation",
  emptyContent,
  surface = "glass",
}: AllocationCardProps) {
  const fillsCard = layout === "fill";
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const activeItem = activeIndex === null ? undefined : allocation.at(activeIndex);
  const total = allocation.reduce((sum, item) => sum + item.value, 0);
  const modeNoun = mode === "holding" ? "holding" : mode === "account" ? "account" : "sector";

  const handleModeChange = (next: AllocationMode) => {
    setActiveIndex(null);
    onModeChange(next);
  };

  return (
    <Card className={cn("flex min-h-0 flex-col @container", surface === "panel" ? "panel" : "glass-card", fillsCard && "h-full min-h-[420px]")}>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-sm font-medium text-white">Allocation</CardTitle>
        {showModeSelector && (
          <SegmentedControl
            value={mode}
            ariaLabel="Allocation grouping"
            onChange={handleModeChange}
            options={MODES}
          />
        )}
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col">
        {allocation.length === 0 ? (
          <div className="grid min-h-40 flex-1 place-items-center text-center">
            {emptyContent ?? <p className="text-sm text-zinc-400">{emptyMessage}</p>}
          </div>
        ) : (
          <div className={cn("flex min-h-0 flex-1 flex-col gap-4", fillsCard && "@sm:flex-row")}>
            <div
              className={cn(
                "relative mx-auto min-h-[170px] w-full max-w-[320px] flex-1",
                fillsCard && cn("min-h-[150px] @sm:min-h-0 @sm:mx-0 @sm:max-w-none @sm:flex-none", compactChart ? "@sm:w-[52%]" : "@sm:w-[58%]"),
              )}
            >
              <ResponsiveContainer width="100%" height="100%">
                <PieChart key={mode}>
                  <Pie
                    data={allocation}
                    dataKey="value"
                    nameKey="name"
                    innerRadius="63%"
                    outerRadius="92%"
                    paddingAngle={allocation.length > 1 ? 2 : 0}
                    cornerRadius={4}
                    stroke="none"
                    onMouseEnter={(_data, index) => { setActiveIndex(index); }}
                    onMouseLeave={() => { setActiveIndex(null); }}
                  >
                    {allocation.map((item, index) => (
                      <Cell
                        key={`${mode}-${item.name}`}
                        fill={item.color}
                        fillOpacity={activeItem === undefined || index === activeIndex ? 1 : 0.3}
                      />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ background: "#18181b", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12 }} formatter={(value) => fmtGBP(Number(value))} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 grid place-items-center">
                <div className="w-full max-w-[100px] text-center">
                  {activeItem ? (
                    <>
                      <p className="truncate text-[10px] font-medium tracking-wide text-zinc-500 uppercase">{activeItem.name}</p>
                      <p className={cn("truncate leading-tight font-semibold text-white tabular-nums", fillsCard ? "text-lg" : "text-base")}>{fmtGBP(activeItem.value)}</p>
                      <p className="text-[10px] text-zinc-400 tabular-nums">{activeItem.pct.toFixed(1)}% of total</p>
                    </>
                  ) : (
                    <>
                      <p className="text-[10px] font-medium tracking-wide text-zinc-500 uppercase">Total</p>
                      <p className={cn("truncate leading-tight font-semibold text-white tabular-nums", fillsCard ? "text-lg" : "text-base")}>{fmtGBP(total)}</p>
                      <p className="truncate text-[10px] text-zinc-400">{plural(allocation.length, modeNoun)}</p>
                    </>
                  )}
                </div>
              </div>
            </div>
            <div
              className={cn(
                "flex max-h-56 min-h-0 min-w-0 shrink-0 flex-col overflow-y-auto pr-1",
                fillsCard && "@sm:max-h-none @sm:flex-1",
              )}
              onMouseLeave={() => { setActiveIndex(null); }}
            >
              {allocation.map((item, index) => (
                <div
                  key={`${mode}-${item.name}`}
                  onMouseEnter={() => { setActiveIndex(index); }}
                  className={cn(
                    "border-b border-white/[0.05] px-2 last:border-b-0",
                    fillsCard ? "flex min-h-[52px] flex-1 flex-col justify-center py-2" : "flex items-center gap-3 py-2",
                    activeIndex === index && "rounded-lg bg-white/[0.04]",
                  )}
                >
                  {fillsCard ? (
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2 text-sm">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: item.color }} />
                        <span className={cn("truncate", activeIndex === index ? "text-white" : "text-zinc-300")}>{item.name}</span>
                      </span>
                      <span className="shrink-0 text-xs text-zinc-500 tabular-nums">{fmtGBP(item.value)}</span>
                    </div>
                  ) : (
                    <span className="flex min-w-0 items-center gap-2 text-sm">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: item.color }} />
                      <span className={cn("truncate", activeIndex === index ? "text-white" : "text-zinc-300")}>{item.name}</span>
                    </span>
                  )}
                  {fillsCard ? (
                    <div className="mt-2 flex items-center gap-2.5 pl-4">
                      <span className="h-1.5 min-w-4 flex-1 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden="true">
                        <span
                          className="block h-full rounded-full transition-[width] duration-300"
                          style={{ width: `${Math.min(100, Math.max(0, item.pct))}%`, background: item.color, opacity: activeItem === undefined || index === activeIndex ? 1 : 0.4 }}
                        />
                      </span>
                      <span className={cn("min-w-11 shrink-0 text-right text-sm font-medium tabular-nums", activeIndex === index ? "text-white" : "text-zinc-200")}>{item.pct.toFixed(1)}%</span>
                    </div>
                  ) : (
                    <>
                      <span className="mx-1 h-1 min-w-6 flex-1 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden="true">
                        <span
                          className="block h-full rounded-full transition-[width] duration-300"
                          style={{ width: `${Math.min(100, Math.max(0, item.pct))}%`, background: item.color, opacity: activeItem === undefined || index === activeIndex ? 1 : 0.4 }}
                        />
                      </span>
                      <span className="hidden shrink-0 text-xs text-zinc-500 tabular-nums @min-[300px]:inline">{fmtGBP(item.value)}</span>
                      <span className={cn("min-w-11 shrink-0 text-right text-sm font-medium tabular-nums", activeIndex === index ? "text-white" : "text-zinc-200")}>{item.pct.toFixed(1)}%</span>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
});
