/** Shared between the Performance canvas (chart) and its contextual panel. */
export type PerformanceSeries = { key: string; name: string; color: string };

export const NO_BENCHMARK = "__none__";

// Base UI renders the raw selected value unless `items` is passed to the
// select, so every option needs a human label here.
export const BENCHMARK_OPTIONS = [
  { value: NO_BENCHMARK, label: "None" },
  { value: "VWRL.L", label: "VWRL" },
  { value: "^FTSE", label: "FTSE 100" },
  { value: "^GSPC", label: "S&P 500" },
  { value: "MSFT", label: "Microsoft" },
] as const;

export function benchmarkLabel(value: string): string {
  return BENCHMARK_OPTIONS.find((option) => option.value === value)?.label ?? value;
}
