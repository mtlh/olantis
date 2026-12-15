"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Maximize2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { chartDateLabel, evenAxisTicks, fmtPct, fmtPrice } from "@/lib/format";
import { usePalette } from "@/lib/palette";
import { cn } from "@/lib/utils";
import { useChartAnimation } from "@/lib/use-chart-animation";
import { ChartRangeSelector, type ChartRange } from "@/components/dashboard/shared/ChartRangeSelector";
import { BrandIcon } from "@/components/BrandIcon";
import { EmptyState } from "@/components/shared/EmptyState";
import { Metric, MetricStrip, MetricSkeleton } from "@/components/shared/MetricStrip";
import { SearchField } from "@/components/shared/SearchField";
import { signedTone } from "@/components/shared/SignedValue";

type WatchItem = { id: string; symbol: string; name: string; exchange: string | null; currency: string | null };
type Quote = { price: number; currency?: string | null };
type SearchResult = {
  symbol: string;
  name: string;
  exchange?: string;
  type?: string;
  price?: number | null;
  currency?: string | null;
};
type PricePoint = { date: string; price: number };
type WatchSeries = { id: string; symbol: string; name: string; color: string };
type WatchChartRow = {
  date: string;
  label: string;
  [key: string]: string | number | null;
};
type ItemStat = { change: number | null; lastPrice: number | null };
type ChartsState = { range: ChartRange; ids: string; rows: Partial<Record<string, PricePoint[]>> };

const FALLBACK_COLOR = "#60a5fa";
const EMPTY_CHARTS: Partial<Record<string, PricePoint[]>> = {};
const SKELETON_CARDS = [1, 2, 3, 4] as const;

function apiError(data: unknown, fallback: string) {
  return data && typeof data === "object" && "error" in data && typeof data.error === "string"
    ? data.error
    : fallback;
}

function quoteFor(item: WatchItem, quotes: Partial<Record<string, Quote>>) {
  return quotes[`${item.symbol.toUpperCase()}:${(item.exchange ?? "").toUpperCase()}`]
    ?? quotes[item.symbol.toUpperCase()]
    ?? quotes[item.symbol];
}

function chartRowsFrom(data: unknown): PricePoint[] {
  return data && typeof data === "object" && "chart" in data && Array.isArray(data.chart)
    ? data.chart as PricePoint[]
    : [];
}

function percentTick(value: number) {
  if (value === 0) return "0%";
  return `${value > 0 ? "+" : ""}${Number(value.toFixed(2))}%`;
}

type WatchlistChartProps = {
  data: WatchChartRow[];
  series: WatchSeries[];
  loading: boolean;
  emptyMessage: string;
  heightClassName: string;
};

// One plot for every visible symbol, normalised to percent change so shares
// with different price levels can be compared on the same axis.
function WatchlistChart({ data, series, loading, emptyMessage, heightClassName }: WatchlistChartProps) {
  const animateSeries = useChartAnimation(data.length);
  const axisValues = useMemo(() => {
    const values = [0];
    for (const row of data) {
      for (const item of series) {
        const value = row[item.id];
        if (typeof value === "number" && Number.isFinite(value)) values.push(value);
      }
    }
    return values;
  }, [data, series]);
  const axis = useMemo(() => evenAxisTicks(axisValues), [axisValues]);

  return (
    <div className={cn(heightClassName, "w-full select-none")} role="img" aria-label="Watchlist performance chart">
      {loading ? (
        <div className="grid h-full place-items-center text-xs text-zinc-400">Loading price history…</div>
      ) : series.length === 0 || data.length === 0 ? (
        <div className="grid h-full place-items-center px-6 text-center text-xs text-zinc-400">{emptyMessage}</div>
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" vertical={false} syncWithTicks />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#a1a1aa" }} axisLine={false} tickLine={false} minTickGap={32} />
            <YAxis
              domain={axis?.domain ?? ["auto", "auto"]}
              ticks={axis?.ticks}
              tick={{ fontSize: 11, fill: "#a1a1aa" }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(value: number) => percentTick(value)}
              width={58}
            />
            <ReferenceLine y={0} stroke="rgba(255,255,255,0.16)" strokeDasharray="3 3" />
            <Tooltip
              cursor={{ stroke: "rgba(255,255,255,0.14)", strokeWidth: 1 }}
              contentStyle={{ background: "#18181b", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 12, color: "#fff", fontSize: 12 }}
              labelStyle={{ color: "#a1a1aa", marginBottom: 4 }}
              formatter={(value) => fmtPct(Number(value))}
            />
            {series.map((item) => (
              <Line
                key={item.id}
                type="monotone"
                dataKey={item.id}
                name={item.symbol}
                stroke={item.color}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 0 }}
                connectNulls
                isAnimationActive={animateSeries}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

function SeriesLegend({
  series,
  hiddenIds,
  onToggle,
  onShowAll,
}: {
  series: WatchSeries[];
  hiddenIds: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onShowAll: () => void;
}) {
  const hiddenCount = series.filter((entry) => hiddenIds.has(entry.id)).length;

  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-4">
      {series.map((entry) => {
        const visible = !hiddenIds.has(entry.id);
        return (
          <button
            key={entry.id}
            type="button"
            onClick={() => onToggle(entry.id)}
            aria-pressed={visible}
            title={`${visible ? "Hide" : "Show"} ${entry.symbol} on chart`}
            className={cn(
              "flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors",
              visible
                ? "border-white/[0.1] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.07]"
                : "border-white/[0.05] text-zinc-500 hover:border-white/[0.09] hover:text-zinc-300",
            )}
          >
            <span
              aria-hidden="true"
              className="size-2 rounded-full transition-opacity"
              style={{ backgroundColor: entry.color, opacity: visible ? 1 : 0.3 }}
            />
            {entry.symbol}
          </button>
        );
      })}
      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={onShowAll}
          className="ml-auto rounded-full px-2 py-1 text-[11px] text-zinc-400 transition-colors hover:text-white"
        >
          Show all
        </button>
      )}
    </div>
  );
}

export function WatchlistPanel() {
  const palette = usePalette();
  const [items, setItems] = useState<WatchItem[]>([]);
  const [quotes, setQuotes] = useState<Partial<Record<string, Quote>>>({});
  const [symbol, setSymbol] = useState("");
  const [suggestions, setSuggestions] = useState<SearchResult[]>([]);
  const [range, setRange] = useState<ChartRange>("1M");
  const [chartsState, setChartsState] = useState<ChartsState | null>(null);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [removingId, setRemovingId] = useState("");
  const [expanded, setExpanded] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch("/api/watchlist");
    const data: unknown = await response.json();
    if (!response.ok) throw new Error(apiError(data, "Could not load watchlist"));
    const nextItems = Array.isArray(data) ? (data as WatchItem[]) : [];
    setItems(nextItems);
    setLoading(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/watchlist")
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) throw new Error(apiError(data, "Could not load watchlist"));
        if (!cancelled) {
          setItems(Array.isArray(data) ? (data as WatchItem[]) : []);
          setLoading(false);
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Could not load watchlist");
          setLoading(false);
        }
      });
    return () => { cancelled = true; };
  }, []);

  const refreshQuotes = useCallback(async () => {
    if (!items.length) return;
    const response = await fetch("/api/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbols: items.map((item) => ({ symbol: item.symbol, exchange: item.exchange ?? undefined })) }),
    });
    const data: unknown = await response.json();
    if (!response.ok) throw new Error(apiError(data, "Could not refresh prices"));
    setQuotes(data && typeof data === "object" ? data : {});
  }, [items]);

  useEffect(() => {
    let cancelled = false;
    if (!items.length) return;
    fetch("/api/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbols: items.map((item) => ({ symbol: item.symbol, exchange: item.exchange ?? undefined })) }),
    })
      .then(async (response) => {
        const data: unknown = await response.json();
        if (!response.ok) throw new Error(apiError(data, "Could not load prices"));
        if (!cancelled) setQuotes(data && typeof data === "object" ? data : {});
      })
      .catch(() => { if (!cancelled) setQuotes({}); });
    return () => { cancelled = true; };
  }, [items]);

  useEffect(() => {
    const query = symbol.trim();
    if (!query) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(query)}`)
        .then(async (response) => response.ok ? await response.json() as SearchResult[] : [])
        .then((data) => {
          if (!cancelled) {
            const existing = new Set(items.map((item) => item.symbol.toUpperCase()));
            setSuggestions(Array.isArray(data) ? data.filter((result) => !existing.has(result.symbol.toUpperCase())) : []);
          }
        })
        .catch(() => { if (!cancelled) setSuggestions([]); });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [items, symbol]);

  const itemsKey = items.map((item) => item.id).join("|");

  // Fetch every watched symbol's history for the active range in one pass;
  // toggling visibility only filters the finished series, it never refetches.
  useEffect(() => {
    if (!items.length) return;
    let cancelled = false;
    void Promise.all(items.map(async (item): Promise<[string, PricePoint[]]> => {
      try {
        const response = await fetch(`/api/chart?symbol=${encodeURIComponent(item.symbol)}&exchange=${encodeURIComponent(item.exchange ?? "")}&range=${range}`);
        const data: unknown = response.ok ? await response.json() : null;
        return [item.id, chartRowsFrom(data)];
      } catch {
        return [item.id, []];
      }
    })).then((entries) => {
      if (!cancelled) setChartsState({ range, ids: itemsKey, rows: Object.fromEntries(entries) });
    });
    return () => { cancelled = true; };
  }, [items, itemsKey, range]);

  const charts = chartsState?.range === range && chartsState.ids === itemsKey
    ? chartsState.rows
    : EMPTY_CHARTS;
  const chartsLoading = items.length > 0 && charts === EMPTY_CHARTS;

  const series = useMemo<WatchSeries[]>(
    () => items.map((item, index) => ({
      id: item.id,
      symbol: item.symbol,
      name: item.name || item.symbol,
      color: palette[index % Math.max(1, palette.length)]?.value ?? FALLBACK_COLOR,
    })),
    [items, palette],
  );
  const visibleSeries = useMemo(
    () => series.filter((entry) => !hiddenIds.has(entry.id)),
    [series, hiddenIds],
  );
  const seriesById = useMemo(() => new Map(series.map((entry) => [entry.id, entry])), [series]);
  const visibleCount = visibleSeries.length;

  const chartModel = useMemo(() => {
    type PreparedSeries = { points: Map<string, number>; base: number; last: number };
    const dates = new Set<string>();
    const prepared = new Map<string, PreparedSeries>();
    for (const item of items) {
      const raw: PricePoint[] | undefined = charts[item.id];
      if (!raw || raw.length === 0) continue;
      const points = new Map<string, number>();
      let first: PricePoint | null = null;
      let last: PricePoint | null = null;
      for (const point of raw) {
        if (!Number.isFinite(point.price) || point.price <= 0) continue;
        points.set(point.date, point.price);
        dates.add(point.date);
        first ??= point;
        last = point;
      }
      if (!first || !last) continue;
      prepared.set(item.id, { points, base: first.price, last: last.price });
    }

    const rows: WatchChartRow[] = [...dates].sort((a, b) => a.localeCompare(b)).map((date) => {
      const row: WatchChartRow = { date, label: chartDateLabel(date) };
      for (const item of items) {
        const entry = prepared.get(item.id);
        if (!entry) {
          row[item.id] = null;
          continue;
        }
        const price = entry.points.get(date);
        row[item.id] = price == null ? null : ((price / entry.base) - 1) * 100;
      }
      return row;
    });

    const stats: Partial<Record<string, ItemStat>> = {};
    for (const item of items) {
      const entry = prepared.get(item.id);
      stats[item.id] = entry
        ? { change: ((entry.last / entry.base) - 1) * 100, lastPrice: entry.last }
        : { change: null, lastPrice: null };
    }
    return { rows, stats };
  }, [charts, items]);

  const visibleChanges = visibleSeries.flatMap((entry) => {
    const change = chartModel.stats[entry.id]?.change;
    return change == null ? [] : [change];
  });
  const averageChange = visibleChanges.length > 0
    ? visibleChanges.reduce((sum, value) => sum + value, 0) / visibleChanges.length
    : null;
  const pricedCount = items.filter((item) => quoteFor(item, quotes)?.price != null).length;

  const toggleItem = (id: string) => {
    setHiddenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const showAll = () => setHiddenIds(new Set());

  const add = async (result?: SearchResult) => {
    const ticker = (result?.symbol ?? symbol).trim().toUpperCase();
    if (!ticker) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/watchlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: ticker,
          name: result?.name,
          exchange: result?.exchange,
          currency: result?.currency,
        }),
      });
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(apiError(data, "Could not add symbol"));
      setSymbol("");
      setSuggestions([]);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    setRemovingId(id);
    setError("");
    try {
      const response = await fetch(`/api/watchlist?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const data: unknown = response.ok ? null : await response.json();
      if (!response.ok) throw new Error(apiError(data, "Could not remove symbol"));
      if (items.length <= 1) setExpanded(false);
      setItems((current) => current.filter((watchItem) => watchItem.id !== id));
      setHiddenIds((current) => {
        if (!current.has(id)) return current;
        const next = new Set(current);
        next.delete(id);
        return next;
      });
      setQuotes((current) => {
        const item = items.find((watchItem) => watchItem.id === id);
        if (!item) return current;
        const next = { ...current };
        delete next[item.symbol.toUpperCase()];
        delete next[`${item.symbol.toUpperCase()}:${(item.exchange ?? "").toUpperCase()}`];
        return next;
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRemovingId("");
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    setError("");
    try {
      await Promise.all([load(), refreshQuotes()]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not refresh watchlist");
    } finally {
      setRefreshing(false);
    }
  };

  const chartEmptyMessage = visibleCount === 0
    ? "No symbols shown. Toggle a symbol above to add it to the chart."
    : `No price history is available for the selected period.`;
  const heroSub = loading || chartsLoading
    ? "Loading price history…"
    : averageChange == null
      ? (visibleCount === 0 ? "No symbols shown" : "No price history for shown symbols")
      : `Equal-weight · ${visibleChanges.length} of ${items.length} shown`;

  return (
    <div className="space-y-6">
      {loading ? (
        <MetricStrip variant="watchlist" aria-busy="true">
          <MetricSkeleton emphasis wide position="first" />
          <MetricSkeleton position="middle" />
          <MetricSkeleton position="last" />
        </MetricStrip>
      ) : items.length > 0 ? (
        <MetricStrip variant="watchlist">
          <Metric
            wide
            size="hero"
            position="first"
            label={`Watchlist · ${range}`}
            tone={signedTone(averageChange)}
            value={averageChange == null ? "—" : fmtPct(averageChange)}
            sub={heroSub}
          />

          <Metric
            position="middle"
            label="Tracking"
            value={items.length}
            sub={`${items.length === 1 ? "Symbol" : "Symbols"} watched`}
          />

          <Metric
            position="last"
            label="Live prices"
            value={
              <>
                {pricedCount}
                <span className="ml-1 text-sm font-normal text-zinc-400">of {items.length}</span>
              </>
            }
            sub={pricedCount === items.length ? "All up to date" : "Awaiting quotes"}
          />
        </MetricStrip>
      ) : null}

      <section aria-labelledby="watchlist-symbols-heading">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <h2 id="watchlist-symbols-heading" className="text-sm font-medium text-white">Symbols</h2>
            {!loading && items.length > 0 && (
              <span className="text-[11px] tabular-nums text-zinc-400">{visibleCount} of {items.length} shown</span>
            )}
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <form className="relative flex min-w-0 flex-1 gap-2 sm:flex-none" onSubmit={(event) => { event.preventDefault(); void add(suggestions[0]); }}>
              <SearchField
                className="min-w-0 flex-1 sm:w-72"
                label="Search symbols to add"
                ariaAutocomplete="list"
                placeholder="Search a company or ticker"
                value={symbol}
                onChange={(value) => { setSymbol(value); setSuggestions([]); }}
                onClear={() => setSuggestions([])}
                maxLength={50}
                autoComplete="off"
              >
                {suggestions.length > 0 && symbol.trim() && (
                  <div className="absolute left-0 top-full z-30 mt-2 max-h-72 w-full overflow-auto rounded-xl border border-white/10 bg-zinc-950 p-1 shadow-2xl sm:w-[380px]">
                    {suggestions.slice(0, 5).map((result) => (
                      <button key={`${result.symbol}:${result.exchange ?? ""}`} type="button" onClick={() => void add(result)} disabled={saving} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition hover:bg-white/[0.06] disabled:opacity-50">
                        <BrandIcon symbol={result.symbol} name={result.name} exchange={result.exchange} currency={result.currency} size={36} />
                        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-white">{result.name}</span><span className="block truncate text-xs text-zinc-400">{result.symbol}{result.exchange ? ` · ${result.exchange}` : ""}{result.type ? ` · ${result.type}` : ""}</span></span>
                        {result.price != null && <span className="text-sm tabular-nums text-zinc-300">{fmtPrice(result.price, result.currency)}</span>}
                        <Plus className="size-4 text-zinc-400" />
                      </button>
                    ))}
                  </div>
                )}
              </SearchField>
              <Button type="submit" size="icon" disabled={saving || !symbol.trim()} aria-label="Add symbol"><Plus className="size-4" /></Button>
            </form>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/[0.06] px-3 text-[11px] text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={cn("size-3", refreshing && "animate-spin")} />
              Refresh
            </button>
          </div>
        </div>

        {error && <p role="alert" className="mt-3 border-l-2 border-amber-500/50 py-0.5 pl-3 text-xs text-amber-300">{error}</p>}

        {loading ? (
          <div className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-2" aria-label="Loading watchlist">
            {SKELETON_CARDS.map((id) => (
              <div key={id} className="flex items-center gap-3 rounded-2xl border border-white/[0.05] bg-white/[0.015] px-3 py-3.5">
                <Skeleton className="size-8 shrink-0 rounded-full bg-white/[0.04]" />
                <div className="min-w-0 flex-1">
                  <Skeleton className="h-3.5 w-32 bg-white/[0.05]" />
                  <Skeleton className="mt-1.5 h-2.5 w-20 bg-white/[0.04]" />
                </div>
                <Skeleton className="h-3.5 w-16 bg-white/[0.05]" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            bordered="top"
            className="mt-4"
            title="Nothing on your watchlist yet"
            description="Search above to follow a company’s market price."
          />
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {items.map((item) => {
              const entry = seriesById.get(item.id);
              if (!entry) return null;
              const isVisible = !hiddenIds.has(item.id);
              const quote = quoteFor(item, quotes);
              const stat = chartModel.stats[item.id];
              const price = quote?.price ?? stat?.lastPrice ?? null;
              const change = stat?.change ?? null;
              return (
                <div
                  key={item.id}
                  className={cn(
                    "group flex items-center rounded-2xl border transition-colors",
                    isVisible
                      ? "border-white/[0.09] bg-white/[0.035] hover:border-white/[0.14]"
                      : "border-white/[0.05] bg-white/[0.01] hover:border-white/[0.09]",
                  )}
                >
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isVisible}
                    aria-label={`${isVisible ? "Hide" : "Show"} ${item.name || item.symbol} on chart`}
                    onClick={() => toggleItem(item.id)}
                    className={cn(
                      "flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-3 py-3 text-left transition-opacity",
                      !isVisible && "opacity-60 hover:opacity-80",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-full border-2"
                      style={{ backgroundColor: isVisible ? entry.color : "transparent", borderColor: entry.color }}
                    />
                    <BrandIcon symbol={item.symbol} name={item.name} exchange={item.exchange} currency={item.currency ?? quote?.currency} size={34} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-white">{item.name || item.symbol}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-zinc-400">{item.symbol}{item.exchange ? ` · ${item.exchange}` : ""}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className={cn("block text-sm tabular-nums", isVisible ? "text-zinc-100" : "text-zinc-400")}>
                        {price != null ? fmtPrice(price, quote?.currency ?? item.currency) : "—"}
                      </span>
                      <span className={cn("mt-0.5 block text-[11px] font-medium tabular-nums", signedTone(change))}>
                        {change == null ? `— · ${range}` : `${fmtPct(change)} · ${range}`}
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "relative ml-1 h-5 w-9 shrink-0 rounded-full border transition-colors",
                        isVisible ? "border-white/20 bg-white/20" : "border-white/10 bg-white/[0.04]",
                      )}
                    >
                      <span
                        className={cn(
                          "absolute top-1/2 size-3.5 -translate-y-1/2 rounded-full shadow-sm transition-all",
                          isVisible ? "left-[18px] bg-white" : "left-[3px] bg-zinc-400",
                        )}
                      />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(item.id)}
                    disabled={removingId === item.id}
                    aria-label={`Remove ${item.symbol}`}
                    className="mr-2 shrink-0 rounded-lg p-1.5 text-zinc-500 opacity-70 transition-all hover:bg-white/[0.06] hover:text-red-400 focus-visible:opacity-100 disabled:opacity-30 sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {!loading && items.length > 0 && (
        <section aria-label="Watchlist chart">
          <Card className="panel">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <CardTitle className="text-sm font-medium text-white">Performance</CardTitle>
                <p className="mt-1 text-[11px] text-zinc-400">
                  {chartsLoading ? "Loading price history…" : `${range} · Percent change from period start · ${visibleCount} of ${items.length} shown`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <ChartRangeSelector range={range} onRangeChange={setRange} segmented />
                <button type="button" onClick={() => setExpanded(true)} aria-label="Expand chart" className="rounded-full p-1.5 text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white">
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </CardHeader>
            <CardContent>
              <WatchlistChart
                data={chartModel.rows}
                series={visibleSeries}
                loading={chartsLoading && visibleCount > 0}
                emptyMessage={chartEmptyMessage}
                heightClassName="h-[360px] sm:h-[440px] xl:h-[480px]"
              />
              <SeriesLegend series={series} hiddenIds={hiddenIds} onToggle={toggleItem} onShowAll={showAll} />
            </CardContent>
          </Card>
        </section>
      )}

      {!loading && items.length > 0 && (
        <Dialog open={expanded} onOpenChange={setExpanded}>
          {/* Same focus treatment as the dashboard chart: a pointer-opened
              dialog skips focus so the plot does not show a focus ring. */}
          <DialogContent
            className="max-w-[95vw] sm:max-w-[95vw]"
            initialFocus={(openType) => openType === "keyboard"}
          >
            <DialogHeader className="flex-row items-center justify-between gap-3 pr-10">
              <div className="min-w-0">
                <DialogTitle>Watchlist performance</DialogTitle>
                <p className="mt-1 truncate text-[11px] text-zinc-400">
                  {range} · Percent change · {visibleCount} of {items.length} shown
                </p>
              </div>
              <ChartRangeSelector range={range} onRangeChange={setRange} segmented />
            </DialogHeader>
            <WatchlistChart
              data={chartModel.rows}
              series={visibleSeries}
              loading={chartsLoading && visibleCount > 0}
              emptyMessage={chartEmptyMessage}
              heightClassName="h-[64vh]"
            />
            <SeriesLegend series={series} hiddenIds={hiddenIds} onToggle={toggleItem} onShowAll={showAll} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
