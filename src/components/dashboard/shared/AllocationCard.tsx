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
  /** @deprecated The card always stacks now; kept so callers need not change. */
  layout?: "fill" | "stacked";
  showModeSelector?: boolean;
  /** @deprecated Ignored — see `layout`. */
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
  emptyMessage = "No holdings — add one to see allocation",
  emptyContent,
  surface = "glass",
}: AllocationCardProps) {
  // One stacked layout everywhere: the old "fill" side-by-side variant shrank
  // the donut into a half-ring and left the legend floating in empty space.
  // Keeping `layout` in the props preserves every call site.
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
    <Card
      className={cn(
        "flex min-h-0 flex-col [--card-spacing:--spacing(5)]",
        surface === "panel" ? "panel" : "glass-card",
        fillsCard && "h-full",
      )}
    >
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-[15px] font-medium text-white">Allocation</CardTitle>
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
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="relative mx-auto h-[190px] w-full max-w-[240px] shrink-0">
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
                    onMouseEnter={(_data, index) => {
                      setActiveIndex(index);
                    }}
                    onMouseLeave={() => {
                      setActiveIndex(null);
                    }}
                  >
                    {allocation.map((item, index) => (
                      <Cell
                        key={`${mode}-${item.name}`}
                        fill={item.color}
                        fillOpacity={activeItem === undefined || index === activeIndex ? 1 : 0.3}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      background: "#18181b",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: 12,
                    }}
                    formatter={(value) => fmtGBP(Number(value))}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 grid place-items-center">
                <div className="w-full max-w-[110px] text-center">
                  {activeItem ? (
                    <>
                      <p className="truncate text-[11px] text-zinc-500">{activeItem.name}</p>
                      <p className="mt-0.5 truncate text-lg font-semibold leading-tight text-white tabular-nums">
                        {fmtGBP(activeItem.value)}
                      </p>
                      <p className="text-[11px] text-zinc-500 tabular-nums">
                        {activeItem.pct.toFixed(1)}% of total
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-[11px] text-zinc-500">Total</p>
                      <p className="mt-0.5 truncate text-lg font-semibold leading-tight text-white tabular-nums">
                        {fmtGBP(total)}
                      </p>
                      <p className="truncate text-[11px] text-zinc-500">
                        {plural(allocation.length, modeNoun)}
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>
            {/* One quiet line per slice: the donut already encodes share, so
                the per-row progress bars only duplicated it. The legend block
                centres in whatever height the card row gives it. */}
            <div
              className="mt-2 flex min-h-0 flex-1 flex-col justify-center overflow-y-auto"
              onMouseLeave={() => {
                setActiveIndex(null);
              }}
            >
              {allocation.map((item, index) => (
                <div
                  key={`${mode}-${item.name}`}
                  onMouseEnter={() => {
                    setActiveIndex(index);
                  }}
                  className={cn(
                    "flex items-center gap-2.5 border-b border-white/[0.05] px-1 py-2.5 last:border-b-0",
                    activeIndex === index && "rounded-md bg-white/[0.04]",
                  )}
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ background: item.color }}
                    />
                    <span
                      className={cn(
                        "truncate",
                        activeIndex === index ? "text-white" : "text-zinc-300",
                      )}
                    >
                      {item.name}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-zinc-500 tabular-nums">
                    {fmtGBP(item.value)}
                  </span>
                  <span
                    className={cn(
                      "w-12 shrink-0 text-right text-sm font-medium tabular-nums",
                      activeIndex === index ? "text-white" : "text-zinc-200",
                    )}
                  >
                    {item.pct.toFixed(1)}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
});
