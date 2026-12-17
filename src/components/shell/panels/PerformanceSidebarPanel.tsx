"use client";

import { Layers, Lock, Minus, TrendingUp } from "lucide-react";
import { BrandIcon, ProviderIcon } from "@/components/BrandIcon";
import { Button } from "@/components/ui/button";
import { fmtPct } from "@/lib/format";
import { signedTone } from "@/components/shared/SignedValue";
import {
  BENCHMARK_OPTIONS,
  NO_BENCHMARK,
  benchmarkLabel,
  type BenchmarkOption,
  type PerformanceSeries,
} from "@/lib/performance";
import { cn } from "@/lib/utils";
import {
  PANEL_ROW_HOVER_CLASS,
  PanelEmpty,
  PanelNote,
  PanelRadio,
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
  const totalCount = series.length + 1;
  const shownCount = 1 + series.filter((item) => !hiddenSeries.has(item.key)).length;
  const hiddenSeriesCount = series.filter((item) => hiddenSeries.has(item.key)).length;
  const needle = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(needle);
  const showTotal = needle === "" || matches("Total portfolio");
  const totalChange = changes.total ?? null;
  const visibleSeries = needle === ""
    ? series
    : series.filter((item) => matches(item.name) || (item.provider != null && matches(item.provider.name)));
  const visibleBenchmarks = needle === ""
    ? BENCHMARK_OPTIONS
    : BENCHMARK_OPTIONS.filter((option) => (
      matches(option.label)
      || matches(option.value)
      || (option.brand != null && matches(option.brand.name))
    ));
  const hasScopeMatches = showTotal || visibleSeries.length > 0;
  const hasMatches = hasScopeMatches || visibleBenchmarks.length > 0;
  const noneOption = visibleBenchmarks.find((option) => option.value === NO_BENCHMARK);
  const marketOptions = visibleBenchmarks.filter((option) => option.value !== NO_BENCHMARK);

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
          {visibleBenchmarks.length > 0 && (
            <section className={cn(hasScopeMatches && "mb-5")} aria-label="Benchmark">
              <div className="mb-1.5 flex min-h-5 items-center gap-2 px-1">
                <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">Benchmark</span>
                <span className="min-w-0 flex-1 truncate text-right text-[10px] tabular-nums text-zinc-500">Price only</span>
              </div>

              <div className="space-y-1" role="radiogroup" aria-label="Benchmark">
                {noneOption != null && (
                  <PanelRowButton
                    selected={benchmark === noneOption.value}
                    role="radio"
                    aria-checked={benchmark === noneOption.value}
                    aria-label={`Benchmark ${noneOption.label}`}
                    onClick={() => onBenchmarkChange(noneOption.value)}
                    className="gap-2"
                  >
                    <PanelRadio selected={benchmark === noneOption.value} />
                    <BenchmarkIcon option={noneOption} />
                    <span className={cn(
                      "min-w-0 flex-1 truncate text-xs font-medium",
                      benchmark === noneOption.value ? "text-white" : "text-zinc-300",
                    )}>
                      {noneOption.label}
                    </span>
                  </PanelRowButton>
                )}

                {marketOptions.length > 0 && (
                  <div className="grid grid-cols-2 gap-1">
                    {marketOptions.map((option) => {
                      const selected = benchmark === option.value;
                      return (
                        <PanelRowButton
                          key={option.value}
                          selected={selected}
                          role="radio"
                          aria-checked={selected}
                          aria-label={`Benchmark ${option.label}`}
                          onClick={() => onBenchmarkChange(option.value)}
                          className={cn("min-w-0 gap-2", marketOptions.length === 1 && "col-span-2")}
                        >
                          <PanelRadio selected={selected} />
                          <BenchmarkIcon option={option} />
                          <span className={cn(
                            "min-w-0 flex-1 truncate text-xs font-medium",
                            selected ? "text-white" : "text-zinc-300",
                          )}>
                            {option.label}
                          </span>
                        </PanelRowButton>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          )}

          {hasScopeMatches && (
            <section aria-label="Chart series">
              <div className="mb-2 flex min-h-5 items-center gap-2 px-1">
                <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-200">Scope</span>
                <span className="min-w-0 flex-1 truncate text-right text-[11px] tabular-nums text-zinc-500">
                  {shownCount} of {totalCount} shown
                </span>
                {hiddenSeriesCount > 0 && <InlineResetButton onReset={onResetSeries} />}
              </div>

              <div className="space-y-1" role="group" aria-label="Chart series">
                {showTotal && (
                  <div className={cn("flex items-center gap-2.5 rounded-lg px-2.5 py-2.5", PANEL_ROW_HOVER_CLASS)}>
                    <span
                      aria-hidden="true"
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-white/[0.08] bg-white/[0.05] text-zinc-300"
                    >
                      <Lock className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-zinc-100">Total portfolio</span>
                    <span className="shrink-0 text-right">
                      {totalChange != null && (
                        <span className={cn("block text-[11px] font-medium tabular-nums", signedTone(totalChange))}>
                          {fmtPct(totalChange)}
                        </span>
                      )}
                      <span className="block text-[10px] text-zinc-500">Always on</span>
                    </span>
                  </div>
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
                      className={cn("gap-2 px-2 py-2.5", !visible && "opacity-55 hover:opacity-100")}
                    >
                      <ProviderMark provider={item.provider} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: item.color, opacity: visible ? 1 : 0.4 }}
                          />
                          <span className={cn(
                            "min-w-0 flex-1 truncate text-[13px] font-medium",
                            visible ? "text-zinc-100" : "text-zinc-400",
                          )}>
                            {item.name}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate pl-4 text-[10px] leading-tight text-zinc-500">
                          {item.provider?.name ?? "Portfolio"}
                        </span>
                      </span>
                      <span
                        title="Change over the chart range"
                        className={cn(
                          "shrink-0 text-[11px] font-medium tabular-nums",
                          change == null ? "text-zinc-500" : signedTone(change),
                        )}
                      >
                        {change == null ? "—" : fmtPct(change)}
                      </span>
                      <PanelSwitch on={visible} />
                    </PanelRowButton>
                  );
                })}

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

      <PanelNote>Range, zoom and the chart stay on the page. Hiding a series here removes it from the chart and its summary.</PanelNote>
    </div>
  );
}
