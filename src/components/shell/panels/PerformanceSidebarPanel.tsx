"use client";

import { Lock, RotateCcw, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BENCHMARK_OPTIONS, NO_BENCHMARK, benchmarkLabel, type PerformanceSeries } from "@/lib/performance";
import { cn } from "@/lib/utils";
import {
  PANEL_ROW_HOVER_CLASS,
  PanelEmpty,
  PanelNote,
  PanelRadio,
  PanelRailButton,
  PanelRowButton,
  PanelSection,
  PanelSwitch,
  PanelTop,
} from "@/components/shell/panel-ui";

export function PerformanceSidebarPanel({
  series,
  hiddenSeries,
  onToggleSeries,
  onResetSeries,
  benchmark,
  onBenchmarkChange,
  query,
  onClearQuery,
  rail = false,
}: {
  series: PerformanceSeries[];
  hiddenSeries: ReadonlySet<string>;
  onToggleSeries: (key: string) => void;
  onResetSeries: () => void;
  benchmark: string;
  onBenchmarkChange: (benchmark: string) => void;
  /** Search text from the shared sidebar search slot. */
  query: string;
  onClearQuery: () => void;
  rail?: boolean;
}) {
  const shownCount = 1 + series.filter((item) => !hiddenSeries.has(item.key)).length;
  const hiddenSeriesCount = series.filter((item) => hiddenSeries.has(item.key)).length;
  const needle = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(needle);
  const showTotal = needle === "" || matches("Total portfolio");
  const visibleSeries = needle === "" ? series : series.filter((item) => matches(item.name));
  const visibleBenchmarks = needle === ""
    ? BENCHMARK_OPTIONS
    : BENCHMARK_OPTIONS.filter((option) => matches(option.label) || matches(option.value));
  const hasScopeMatches = showTotal || visibleSeries.length > 0;
  const hasMatches = hasScopeMatches || visibleBenchmarks.length > 0;

  const cycleBenchmark = () => {
    const current = BENCHMARK_OPTIONS.findIndex((option) => option.value === benchmark);
    const next = BENCHMARK_OPTIONS[(current + 1) % BENCHMARK_OPTIONS.length];
    onBenchmarkChange(next.value);
  };

  if (rail) {
    return (
      <div className="mt-3 flex flex-col items-center gap-1.5">
        <div
          title="Total portfolio — always shown"
          className="grid h-9 w-9 place-items-center rounded-lg bg-white/[0.09] text-white ring-1 ring-inset ring-white/10"
        >
          <TrendingUp className="h-4 w-4" />
        </div>
        {series.map((item) => {
          const visible = !hiddenSeries.has(item.key);
          return (
            <PanelRailButton
              key={item.key}
              title={`${item.name} — ${visible ? "shown on chart" : "hidden from chart"}`}
              active={visible}
              onClick={() => onToggleSeries(item.key)}
            >
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-full transition-opacity"
                style={{ backgroundColor: item.color, opacity: visible ? 1 : 0.35 }}
              />
            </PanelRailButton>
          );
        })}
        <div className="my-1 h-px w-6 bg-white/10" />
        <PanelRailButton
          title={`Benchmark: ${benchmarkLabel(benchmark)} — click to change`}
          active={benchmark !== NO_BENCHMARK}
          onClick={cycleBenchmark}
        >
          <span className="text-[9px] font-semibold uppercase tracking-wider">
            {benchmark === NO_BENCHMARK ? "—" : "BM"}
          </span>
        </PanelRailButton>
      </div>
    );
  }

  return (
    <div>
      <PanelTop title="Performance" meta="Scope & benchmark" />

      {!hasMatches ? (
        <PanelEmpty
          title={`No series or benchmarks match “${query.trim()}”`}
          description="Try a portfolio name, ticker or benchmark such as VWRL."
          action={<Button variant="ghost" size="sm" onClick={onClearQuery}>Clear search</Button>}
        />
      ) : (
        <>
          {hasScopeMatches && (
            <PanelSection first label="Scope" meta={`${shownCount} of ${series.length + 1} shown`} groupRole="group" groupLabel="Chart series">
              {showTotal && (
                <div className={cn("flex items-center gap-2 rounded-lg px-2 py-1.5", PANEL_ROW_HOVER_CLASS)}>
                  <Lock className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-200">Total portfolio</span>
                  <span className="shrink-0 text-[10px] text-zinc-500">Always on</span>
                </div>
              )}

              {visibleSeries.map((item) => {
                const visible = !hiddenSeries.has(item.key);
                return (
                  <PanelRowButton
                    key={item.key}
                    role="switch"
                    aria-checked={visible}
                    aria-label={`${item.name} on chart`}
                    onClick={() => onToggleSeries(item.key)}
                    className={cn(!visible && "opacity-55 hover:opacity-100")}
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: item.color, opacity: visible ? 1 : 0.4 }}
                    />
                    <span className={cn("min-w-0 flex-1 truncate text-xs font-medium", visible ? "text-zinc-200" : "text-zinc-400")}>
                      {item.name}
                    </span>
                    <PanelSwitch on={visible} />
                  </PanelRowButton>
                );
              })}

              {needle === "" && series.length === 0 && (
                <p className="px-2 py-2 text-[11px] leading-relaxed text-zinc-500">
                  Series appear once there is portfolio history to chart.
                </p>
              )}

              {hiddenSeriesCount > 0 && (
                <button
                  type="button"
                  onClick={onResetSeries}
                  className="mt-1 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[10px] text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Show all series
                </button>
              )}
            </PanelSection>
          )}

          {visibleBenchmarks.length > 0 && (
            <PanelSection
              first={!hasScopeMatches}
              label="Benchmark"
              meta="Price only"
              groupRole="radiogroup"
              groupLabel="Benchmark"
            >
              {visibleBenchmarks.map((option) => {
                const selected = benchmark === option.value;
                return (
                  <PanelRowButton
                    key={option.value}
                    selected={selected}
                    role="radio"
                    aria-checked={selected}
                    aria-label={`Benchmark ${option.label}`}
                    onClick={() => onBenchmarkChange(option.value)}
                  >
                    <PanelRadio selected={selected} />
                    <span className={cn("min-w-0 flex-1 truncate text-xs font-medium", selected ? "text-white" : "text-zinc-300")}>
                      {option.label}
                    </span>
                  </PanelRowButton>
                );
              })}
            </PanelSection>
          )}
        </>
      )}

      <PanelNote>Range, zoom and the chart stay on the page. Hiding a series here removes it from the chart and its summary.</PanelNote>
    </div>
  );
}
