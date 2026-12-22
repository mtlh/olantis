"use client";

import { Layers, Minus, TrendingUp } from "lucide-react";
import { BrandIcon, ProviderIcon } from "@/components/BrandIcon";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { fmtPct } from "@/lib/format";
import { signedTone } from "@/components/shared/SignedValue";
import {
  BENCHMARK_COLOR,
  BENCHMARK_OPTIONS,
  NO_BENCHMARK,
  benchmarkLabel,
  type BenchmarkOption,
  type PerformanceSeries,
} from "@/lib/performance";
import { cn } from "@/lib/utils";
import {
  PanelEmpty,
  PanelNote,
  PanelRailButton,
  PanelRowButton,
  PanelSwitch,
  PanelTop,
} from "@/components/shell/panel-ui";

function BenchmarkIcon({ option, size = 24 }: { option: BenchmarkOption; size?: number }) {
  if (option.value === NO_BENCHMARK) {
    return (
      <span
        aria-hidden="true"
        className="grid shrink-0 place-items-center rounded-md border border-dashed border-white/10 bg-white/[0.02] text-zinc-600"
        style={{ width: size, height: size }}
      >
        <Minus className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (option.brand != null) {
    return (
      <BrandIcon
        symbol={option.brand.symbol}
        name={option.brand.name}
        exchange={option.brand.exchange}
        size={size}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-grid shrink-0 place-items-center border border-white/[0.08] bg-white/[0.06] font-semibold uppercase tracking-wide text-zinc-400"
      style={{
        width: size,
        height: size,
        borderRadius: Math.max(4, Math.round(size * 0.24)),
        fontSize: 8,
      }}
    >
      {option.monogram ?? option.label.slice(0, 2).toUpperCase()}
    </span>
  );
}

function ProviderMark({ provider }: { provider?: PerformanceSeries["provider"] }) {
  if (provider != null) {
    return <ProviderIcon provider={provider} size={28} />;
  }
  return (
    <span
      aria-hidden="true"
      className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-zinc-400"
    >
      <Layers className="h-3.5 w-3.5" />
    </span>
  );
}

function InlineResetButton({ onReset }: { onReset: () => void }) {
  return (
    <button
      type="button"
      onClick={onReset}
      aria-label="Show all series"
      title="Show all series"
      className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[10px] text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30"
    >
      Show all
    </button>
  );
}

export function PerformanceSidebarPanel({
  series,
  hiddenSeries,
  onToggleSeries,
  onResetSeries,
  benchmark,
  onBenchmarkChange,
  changes,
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
  /** Period change (%) per series key (plus `total`) for the chart's range. */
  changes: Record<string, number | null>;
  /** Search text from the shared sidebar search slot. */
  query: string;
  onClearQuery: () => void;
  rail?: boolean;
}) {
  const totalVisible = !hiddenSeries.has("total");
  const benchmarkSelected = benchmark !== NO_BENCHMARK;
  const benchmarkVisible = benchmarkSelected && !hiddenSeries.has("benchmark");
  const totalCount = series.length + 1 + (benchmarkSelected ? 1 : 0);
  const shownCount =
    (totalVisible ? 1 : 0) +
    series.filter((item) => !hiddenSeries.has(item.key)).length +
    (benchmarkVisible ? 1 : 0);
  const hiddenSeriesCount =
    (totalVisible ? 0 : 1) +
    series.filter((item) => hiddenSeries.has(item.key)).length +
    (benchmarkSelected && !benchmarkVisible ? 1 : 0);
  const needle = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(needle);
  const showTotal = needle === "" || matches("Total portfolio");
  const totalChange = changes.total ?? null;
  const visibleSeries =
    needle === ""
      ? series
      : series.filter(
          (item) => matches(item.name) || (item.provider != null && matches(item.provider.name)),
        );
  const visibleBenchmarks =
    needle === ""
      ? BENCHMARK_OPTIONS
      : BENCHMARK_OPTIONS.filter(
          (option) =>
            matches(option.label) ||
            matches(option.value) ||
            (option.brand != null && matches(option.brand.name)),
        );
  const selectedBenchmark =
    BENCHMARK_OPTIONS.find((option) => option.value === benchmark) ?? BENCHMARK_OPTIONS[0];
  const showBenchmarkRow =
    benchmarkSelected &&
    (needle === "" ||
      matches(selectedBenchmark.label) ||
      matches(selectedBenchmark.value) ||
      matches("benchmark") ||
      (selectedBenchmark.brand != null && matches(selectedBenchmark.brand.name)));
  const hasScopeMatches = showTotal || visibleSeries.length > 0 || showBenchmarkRow;
  const hasMatches = hasScopeMatches || visibleBenchmarks.length > 0;

  const cycleBenchmark = () => {
    const current = BENCHMARK_OPTIONS.findIndex((option) => option.value === benchmark);
    const next = BENCHMARK_OPTIONS[(current + 1) % BENCHMARK_OPTIONS.length];
    onBenchmarkChange(next.value);
  };

  if (rail) {
    return (
      <div className="mt-3 flex flex-col items-center gap-1.5">
        <PanelRailButton
          title="Total portfolio"
          subtitle={
            totalVisible ? "Shown on chart — click to hide" : "Hidden — click to show on chart"
          }
          active={totalVisible}
          accentColor="#e4e4e7"
          onClick={() => onToggleSeries("total")}
        >
          <TrendingUp className="h-[17px] w-[17px]" />
        </PanelRailButton>
        {series.map((item) => {
          const visible = !hiddenSeries.has(item.key);
          return (
            <PanelRailButton
              key={item.key}
              title={item.name}
              subtitle={
                visible ? "Shown on chart — click to hide" : "Hidden — click to show on chart"
              }
              active={visible}
              accentColor={item.color}
              onClick={() => onToggleSeries(item.key)}
            >
              {item.provider != null ? (
                <ProviderIcon provider={item.provider} size={20} />
              ) : (
                <Layers className="h-4 w-4" />
              )}
            </PanelRailButton>
          );
        })}
        <div className="my-1 h-px w-6 bg-white/10" />
        <PanelRailButton
          title={benchmark === NO_BENCHMARK ? "No benchmark" : benchmarkLabel(benchmark)}
          subtitle={
            benchmark === NO_BENCHMARK
              ? "Benchmark: none — click to choose"
              : "Benchmark — click to change"
          }
          active={benchmark !== NO_BENCHMARK}
          accentColor={benchmark !== NO_BENCHMARK ? BENCHMARK_COLOR : undefined}
          onClick={cycleBenchmark}
        >
          <BenchmarkIcon option={selectedBenchmark} size={20} />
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
          action={
            <Button variant="ghost" size="sm" onClick={onClearQuery}>
              Clear search
            </Button>
          }
        />
      ) : (
        <>
          {visibleBenchmarks.length > 0 && (
            <section className={cn(hasScopeMatches && "mb-5")} aria-label="Benchmark">
              <div className="mb-1.5 flex min-h-5 items-center gap-2 px-1">
                <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                  Benchmark
                </span>
                <span className="min-w-0 flex-1 truncate text-right text-[10px] tabular-nums text-zinc-500">
                  Price only
                </span>
              </div>

              <Select
                value={benchmark}
                onValueChange={(value) => {
                  if (value != null) onBenchmarkChange(value);
                }}
              >
                <SelectTrigger
                  aria-label={`Benchmark: ${benchmarkLabel(benchmark)}`}
                  className="h-9 w-full justify-start gap-2 rounded-lg border-white/[0.08] bg-white/[0.03] px-2.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.06] focus-visible:border-white/25 focus-visible:ring-white/15 data-[popup-open]:border-white/20 data-[popup-open]:bg-white/[0.06]"
                >
                  <BenchmarkIcon option={selectedBenchmark} size={20} />
                  <span className="min-w-0 flex-1 truncate text-left">
                    {selectedBenchmark.label}
                  </span>
                </SelectTrigger>
                <SelectContent
                  align="start"
                  className="border border-white/10 bg-zinc-900 text-white"
                >
                  {visibleBenchmarks.map((option) => (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      className="gap-2 py-1.5 pl-2 text-xs focus:bg-white/[0.07] focus:text-white"
                    >
                      <BenchmarkIcon option={option} size={20} />
                      <span className="truncate">{option.label}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </section>
          )}

          {hasScopeMatches && (
            <section aria-label="Chart series">
              <div className="mb-2 flex min-h-5 items-center gap-2 px-1">
                <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-200">
                  Scope
                </span>
                <span className="min-w-0 flex-1 truncate text-right text-[11px] tabular-nums text-zinc-500">
                  {shownCount} of {totalCount} shown
                </span>
                {hiddenSeriesCount > 0 && <InlineResetButton onReset={onResetSeries} />}
              </div>

              <div className="space-y-1" role="group" aria-label="Chart series">
                {showTotal && (
                  <PanelRowButton
                    role="switch"
                    aria-checked={totalVisible}
                    aria-label="Total portfolio on chart"
                    onClick={() => onToggleSeries("total")}
                    className={cn(
                      "gap-2.5 px-2.5 py-2.5",
                      !totalVisible && "opacity-55 hover:opacity-100",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/[0.08] bg-white/[0.05] text-zinc-300"
                    >
                      <TrendingUp className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block truncate text-[13px] font-medium",
                          totalVisible ? "text-zinc-100" : "text-zinc-400",
                        )}
                      >
                        Total portfolio
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] leading-tight text-zinc-500">
                        All portfolios
                      </span>
                    </span>
                    <span
                      title="Return over the chart range"
                      className={cn(
                        "shrink-0 text-[11px] font-medium tabular-nums",
                        totalChange == null ? "text-zinc-500" : signedTone(totalChange),
                      )}
                    >
                      {totalChange == null ? "—" : fmtPct(totalChange)}
                    </span>
                    <PanelSwitch on={totalVisible} />
                  </PanelRowButton>
                )}

                {visibleSeries.map((item) => {
                  const visible = !hiddenSeries.has(item.key);
                  const change = changes[item.key] ?? null;
                  return (
                    <PanelRowButton
                      key={item.key}
                      role="switch"
                      aria-checked={visible}
                      aria-label={`${item.name} on chart`}
                      onClick={() => onToggleSeries(item.key)}
                      className={cn(
                        "gap-2 px-2 py-2.5",
                        !visible && "opacity-55 hover:opacity-100",
                      )}
                    >
                      <ProviderMark provider={item.provider} />
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            "block truncate text-[13px] font-medium",
                            visible ? "text-zinc-100" : "text-zinc-400",
                          )}
                        >
                          {item.name}
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] leading-tight text-zinc-500">
                          {item.provider?.name ?? "Portfolio"}
                        </span>
                      </span>
                      <span
                        title="Return over the chart range"
                        className={cn(
                          "shrink-0 text-[11px] font-medium tabular-nums",
                          change == null ? "text-zinc-500" : signedTone(change),
                        )}
                      >
                        {change == null ? "—" : fmtPct(change)}
                      </span>
                      <PanelSwitch on={visible} color={item.color} />
                    </PanelRowButton>
                  );
                })}

                {showBenchmarkRow && (
                  <PanelRowButton
                    role="switch"
                    aria-checked={benchmarkVisible}
                    aria-label={`${selectedBenchmark.label} benchmark on chart`}
                    onClick={() => onToggleSeries("benchmark")}
                    className={cn(
                      "gap-2 px-2 py-2.5",
                      !benchmarkVisible && "opacity-55 hover:opacity-100",
                    )}
                  >
                    <BenchmarkIcon option={selectedBenchmark} size={28} />
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block truncate text-[13px] font-medium",
                          benchmarkVisible ? "text-zinc-100" : "text-zinc-400",
                        )}
                      >
                        {selectedBenchmark.label}
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] leading-tight text-zinc-500">
                        Benchmark · Price only
                      </span>
                    </span>
                    <PanelSwitch on={benchmarkVisible} color={BENCHMARK_COLOR} />
                  </PanelRowButton>
                )}

                {series.length === 0 && needle === "" && (
                  <p className="px-2 py-2 text-[11px] leading-relaxed text-zinc-500">
                    Series appear once there is portfolio history to chart.
                  </p>
                )}
              </div>
            </section>
          )}
        </>
      )}

      <PanelNote>
        Range, zoom and the chart stay on the page. Hiding a series here removes it from the chart
        and its summary.
      </PanelNote>
    </div>
  );
}
