import { chartDateLabel } from "./format.ts";

export type WatchlistChartPoint = { date: string; price: number };
export type WatchlistChartSource = Partial<
  Record<string, readonly WatchlistChartPoint[] | undefined>
>;
export type WatchlistChartStat = { change: number | null; lastPrice: number | null };
export type WatchlistChartRow = {
  date: string;
  label: string;
  [key: string]: string | number | null;
};
export type WatchlistChartModel = {
  rows: WatchlistChartRow[];
  stats: Partial<Record<string, WatchlistChartStat>>;
  /** First ISO day plotted for the visible series, or null when none is plotted. */
  startDate: string | null;
};

type PreparedSeries = {
  prices: Map<string, number>;
  dates: string[];
  lastPrice: number;
};

function prepareSeries(raw: readonly WatchlistChartPoint[] | undefined): PreparedSeries | null {
  if (!raw || raw.length === 0) return null;
  const prices = new Map<string, number>();
  for (const point of raw) {
    if (!Number.isFinite(point.price) || point.price <= 0) continue;
    prices.set(point.date, point.price);
  }
  if (prices.size === 0) return null;
  const dates = [...prices.keys()].sort((a, b) => a.localeCompare(b));
  const lastDate = dates.at(-1);
  if (lastDate == null) return null;
  const lastPrice = prices.get(lastDate);
  if (lastPrice == null) return null;
  return { prices, dates, lastPrice };
}

function prepareAll(
  items: ReadonlyArray<{ id: string }>,
  charts: WatchlistChartSource,
): Map<string, PreparedSeries> {
  const prepared = new Map<string, PreparedSeries>();
  for (const item of items) {
    const series = prepareSeries(charts[item.id]);
    if (series) prepared.set(item.id, series);
  }
  return prepared;
}

/**
 * For MAX, the earliest day every visible symbol has history for. A symbol's
 * own first day bounds the shared window from below, so hiding the late
 * starters extends the window back to the longest span the rest share.
 */
function sharedMaxStart(
  prepared: Map<string, PreparedSeries>,
  items: ReadonlyArray<{ id: string }>,
  hiddenIds: ReadonlySet<string>,
): string | null {
  let latest: string | null = null;
  for (const item of items) {
    if (hiddenIds.has(item.id)) continue;
    const series = prepared.get(item.id);
    if (!series) continue;
    const first = series.dates.at(0);
    if (first == null) continue;
    if (latest == null || first > latest) latest = first;
  }
  return latest;
}

function priceAtOrAfter(series: PreparedSeries, cutoff: string | null): number | null {
  for (const date of series.dates) {
    if (cutoff != null && date < cutoff) continue;
    return series.prices.get(date) ?? null;
  }
  return null;
}

function statsFor(
  prepared: Map<string, PreparedSeries>,
  items: ReadonlyArray<{ id: string }>,
  cutoff: string | null,
): Partial<Record<string, WatchlistChartStat>> {
  const stats: Partial<Record<string, WatchlistChartStat>> = {};
  for (const item of items) {
    const series = prepared.get(item.id);
    if (!series) {
      stats[item.id] = { change: null, lastPrice: null };
      continue;
    }
    const base = priceAtOrAfter(series, cutoff);
    stats[item.id] =
      base == null || base <= 0
        ? { change: null, lastPrice: null }
        : { change: (series.lastPrice / base - 1) * 100, lastPrice: series.lastPrice };
  }
  return stats;
}

function rowsFor(
  prepared: Map<string, PreparedSeries>,
  items: ReadonlyArray<{ id: string }>,
  hiddenIds: ReadonlySet<string>,
  cutoff: string | null,
): WatchlistChartRow[] {
  const active: Array<{ id: string; series: PreparedSeries; base: number }> = [];
  for (const item of items) {
    if (hiddenIds.has(item.id)) continue;
    const series = prepared.get(item.id);
    if (!series) continue;
    const base = priceAtOrAfter(series, cutoff);
    if (base == null || base <= 0) continue;
    active.push({ id: item.id, series, base });
  }
  if (active.length === 0) return [];

  const dates = new Set<string>();
  for (const entry of active) {
    for (const date of entry.series.dates) {
      if (cutoff == null || date >= cutoff) dates.add(date);
    }
  }
  return [...dates]
    .sort((a, b) => a.localeCompare(b))
    .map((date) => {
      const row: WatchlistChartRow = { date, label: chartDateLabel(date) };
      for (const entry of active) {
        const price = entry.series.prices.get(date);
        row[entry.id] = price == null ? null : (price / entry.base - 1) * 100;
      }
      return row;
    });
}

/**
 * Build the watchlist chart rows and per-symbol stats for a range. Short
 * ranges keep the server window (each series starts at its own first point);
 * MAX anchors every visible series to the earliest day they all have history.
 * Stats for hidden rows follow the same shared start so toggling a symbol
 * back on does not change what the period means.
 */
export function buildWatchlistChartModel(
  items: ReadonlyArray<{ id: string }>,
  hiddenIds: ReadonlySet<string>,
  charts: WatchlistChartSource,
  range: string,
): WatchlistChartModel {
  const prepared = prepareAll(items, charts);
  const cutoff = range === "MAX" ? sharedMaxStart(prepared, items, hiddenIds) : null;
  return {
    rows: rowsFor(prepared, items, hiddenIds, cutoff),
    stats: statsFor(prepared, items, cutoff),
    startDate: cutoff,
  };
}

/** Stats-only variant for the shared store (sidebar changes and hero average). */
export function buildWatchlistStats(
  items: ReadonlyArray<{ id: string }>,
  hiddenIds: ReadonlySet<string>,
  charts: WatchlistChartSource,
  range: string,
): Partial<Record<string, WatchlistChartStat>> {
  const prepared = prepareAll(items, charts);
  const cutoff = range === "MAX" ? sharedMaxStart(prepared, items, hiddenIds) : null;
  return statsFor(prepared, items, cutoff);
}
