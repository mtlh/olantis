/** Shared between the Performance canvas (chart) and its contextual panel. */
export type PerformanceSeries = {
  key: string;
  name: string;
  color: string;
  /** Owning provider, used for the row's brand mark in the Performance panel. */
  provider?: { name: string; icon?: string | null } | null;
};

export const NO_BENCHMARK = "__none__";

export type BenchmarkOption = {
  value: string;
  label: string;
  /** Brand mark lookup for a listed benchmark or fund issuer. */
  brand?: { symbol: string; name: string; exchange: string };
  /** Monogram fallback for indices with no single brand mark. */
  monogram?: string;
};

// Base UI renders the raw selected value unless `items` is passed to the
// select, so every option needs a human label here.
export const BENCHMARK_OPTIONS: readonly BenchmarkOption[] = [
  { value: NO_BENCHMARK, label: "None" },
  {
    value: "VWRL.L",
    label: "VWRL",
    brand: { symbol: "VWRL", name: "Vanguard FTSE All-World", exchange: "LSE" },
  },
  { value: "^FTSE", label: "FTSE 100", monogram: "FT" },
  { value: "^GSPC", label: "S&P 500", monogram: "S&P" },
  { value: "MSFT", label: "Microsoft", brand: { symbol: "MSFT", name: "Microsoft", exchange: "NASDAQ" } },
];

export function benchmarkLabel(value: string): string {
  return BENCHMARK_OPTIONS.find((option) => option.value === value)?.label ?? value;
}
