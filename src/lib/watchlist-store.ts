"use client";

import { useSyncExternalStore } from "react";
import { buildWatchlistStats } from "@/lib/watchlist-chart";
import { watchlistItemsKey } from "@/lib/watchlist-ui";

export type WatchItem = {
  id: string;
  symbol: string;
  name: string;
  exchange: string | null;
  currency: string | null;
};

export type WatchlistRange = "1M" | "3M" | "1Y" | "MAX";

export type WatchQuote = {
  price?: number;
  currency?: string | null;
};

export type WatchPricePoint = {
  date: string;
  price: number;
};

export type WatchStat = {
  change: number | null;
  lastPrice: number | null;
};

export type WatchCharts = {
  range: WatchlistRange;
  /** Item ids the rows belong to (joined), so a stale response never paints. */
  ids: string;
  rows: Partial<Record<string, WatchPricePoint[]>>;
};

export type WatchlistState = {
  /** Null until the first load lands. */
  items: WatchItem[] | null;
  hiddenIds: ReadonlySet<string>;
  loading: boolean;
  saving: boolean;
  removingId: string;
  error: string;
  /** Live quotes and range-chart stats shared by the page and the sidebar panel. */
  quotes: Record<string, WatchQuote>;
  range: WatchlistRange;
  charts: WatchCharts | null;
  stats: Partial<Record<string, WatchStat>>;
};

const EMPTY_HIDDEN: ReadonlySet<string> = new Set();
const EMPTY_QUOTES: Record<string, WatchQuote> = {};
const EMPTY_STATS: Partial<Record<string, WatchStat>> = {};

const SERVER_SNAPSHOT: WatchlistState = {
  items: null,
  hiddenIds: EMPTY_HIDDEN,
  loading: true,
  saving: false,
  removingId: "",
  error: "",
  quotes: EMPTY_QUOTES,
  range: "1Y",
  charts: null,
  stats: EMPTY_STATS,
};

let snapshot: WatchlistState = SERVER_SNAPSHOT;
const listeners = new Set<() => void>();
let inflight: Promise<void> | null = null;
let quotesToken = 0;
let chartsToken = 0;

function publish(patch: Partial<WatchlistState>) {
  snapshot = { ...snapshot, ...patch };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useWatchlistState(): WatchlistState {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => SERVER_SNAPSHOT,
  );
}

function messageOf(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

function apiError(data: unknown, fallback: string) {
  return data && typeof data === "object" && "error" in data && typeof data.error === "string"
    ? data.error
    : fallback;
}

function parseItems(data: unknown): WatchItem[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((row): WatchItem[] => {
    if (!row || typeof row !== "object") return [];
    const item = row as Record<string, unknown>;
    if (typeof item.id !== "string" || typeof item.symbol !== "string") return [];
    return [
      {
        id: item.id,
        symbol: item.symbol,
        name: typeof item.name === "string" && item.name ? item.name : item.symbol,
        exchange: typeof item.exchange === "string" ? item.exchange : null,
        currency: typeof item.currency === "string" ? item.currency : null,
      },
    ];
  });
}

function parseQuotes(data: unknown): Record<string, WatchQuote> {
  if (!data || typeof data !== "object") return {};
  const quotes: Record<string, WatchQuote> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    if (typeof row.price !== "number" || !Number.isFinite(row.price)) continue;
    quotes[key] = {
      price: row.price,
      currency: typeof row.currency === "string" ? row.currency : null,
    };
  }
  return quotes;
}

function parsePricePoints(data: unknown): WatchPricePoint[] {
  if (!data || typeof data !== "object" || !("chart" in data) || !Array.isArray(data.chart))
    return [];
  return data.chart.flatMap((point): WatchPricePoint[] => {
    if (!point || typeof point !== "object") return [];
    const row = point as Record<string, unknown>;
    if (typeof row.date !== "string" || typeof row.price !== "number") return [];
    return [{ date: row.date, price: row.price }];
  });
}

function parseBatchCharts(data: unknown): Partial<Record<string, WatchPricePoint[]>> {
  if (!data || typeof data !== "object" || !("charts" in data)) return {};
  const charts = data.charts;
  if (!charts || typeof charts !== "object") return {};
  const out: Partial<Record<string, WatchPricePoint[]>> = {};
  for (const [id, value] of Object.entries(charts)) {
    out[id] = parsePricePoints(value);
  }
  return out;
}

/** Load the watchlist once (or force a refresh). Safe to call from an existing effect. */
export function loadWatchlist(force = false): Promise<void> {
  if (!force && snapshot.items !== null) return Promise.resolve();
  if (!force && inflight) return inflight;
  publish({ loading: true, error: "" });
  const run = fetch("/api/watchlist")
    .then(async (response) => {
      const data: unknown = await response.json();
      if (!response.ok) throw new Error(apiError(data, "Could not load watchlist"));
      publish({ items: parseItems(data), loading: false, error: "" });
    })
    .catch((cause: unknown) => {
      publish({ loading: false, error: messageOf(cause, "Could not load watchlist") });
    });
  inflight = run;
  void run.finally(() => {
    if (inflight === run) inflight = null;
  });
  return run;
}

/**
 * Refresh live quotes for the current watchlist. The page triggers the initial
 * read; an explicit Refresh surfaces the error so the page can show it.
 */
export async function loadWatchlistQuotes({
  throwOnError = false,
}: { throwOnError?: boolean } = {}): Promise<void> {
  const items = snapshot.items ?? [];
  if (items.length === 0) {
    publish({ quotes: EMPTY_QUOTES });
    return;
  }
  const token = ++quotesToken;
  try {
    const response = await fetch("/api/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        symbols: items.map((item) => ({
          symbol: item.symbol,
          exchange: item.exchange ?? undefined,
        })),
      }),
    });
    const data: unknown = await response.json();
    if (!response.ok) {
      throw new Error(
        apiError(data, throwOnError ? "Could not refresh prices" : "Could not load prices"),
      );
    }
    if (token !== quotesToken) return;
    publish({ quotes: parseQuotes(data) });
  } catch (cause: unknown) {
    if (token !== quotesToken) return;
    if (throwOnError) throw new Error(messageOf(cause, "Could not refresh prices"));
    publish({ quotes: EMPTY_QUOTES });
  }
}

/**
 * Fetch price history for every watched symbol at the shared range, then
 * publish the raw rows plus period stats for the sidebar rows.
 */
export async function loadWatchlistCharts(): Promise<void> {
  const items = snapshot.items ?? [];
  const range = snapshot.range;
  if (items.length === 0) {
    chartsToken += 1;
    publish({ charts: { range, ids: "", rows: {} }, stats: EMPTY_STATS });
    return;
  }
  const token = ++chartsToken;
  const ids = watchlistItemsKey(items);
  let rows: Partial<Record<string, WatchPricePoint[]>> = {};
  try {
    const response = await fetch("/api/charts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        range,
        items: items.map((item) => ({
          id: item.id,
          symbol: item.symbol,
          exchange: item.exchange ?? undefined,
        })),
      }),
    });
    const data: unknown = response.ok ? await response.json() : null;
    rows = parseBatchCharts(data);
  } catch {
    rows = {};
  }
  if (token !== chartsToken) return;
  const stats = buildWatchlistStats(items, snapshot.hiddenIds, rows, range);
  publish({ charts: { range, ids, rows }, stats });
}

export function setWatchlistRange(range: WatchlistRange) {
  if (snapshot.range === range) return;
  publish({ range });
}

export type AddWatchResult = { ok: true; item: WatchItem } | { ok: false; error: string };

export async function addWatchlistItem(input: {
  symbol: string;
  name?: string;
  exchange?: string;
  currency?: string | null;
}): Promise<AddWatchResult> {
  if (snapshot.saving) return { ok: false, error: "Still adding the previous symbol…" };
  publish({ saving: true, error: "" });
  try {
    const response = await fetch("/api/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        symbol: input.symbol,
        name: input.name,
        exchange: input.exchange,
        currency: input.currency,
      }),
    });
    const data: unknown = await response.json();
    if (!response.ok) throw new Error(apiError(data, "Could not add symbol"));
    const id =
      data && typeof data === "object" && "id" in data && typeof data.id === "string"
        ? data.id
        : null;
    if (!id) throw new Error("Could not add symbol");
    const symbol = input.symbol.trim().toUpperCase();
    const trimmedName = input.name?.trim() ?? "";
    const trimmedExchange = input.exchange?.trim() ?? "";
    const item: WatchItem = {
      id,
      symbol,
      name: trimmedName === "" ? symbol : trimmedName,
      exchange: trimmedExchange === "" ? null : trimmedExchange,
      currency: input.currency ?? null,
    };
    publish({
      saving: false,
      items: [item, ...(snapshot.items ?? [])],
      error: "",
    });
    return { ok: true, item };
  } catch (cause: unknown) {
    const error = messageOf(cause, "Could not add symbol");
    publish({ saving: false, error });
    return { ok: false, error };
  }
}

export async function removeWatchlistItem(id: string): Promise<boolean> {
  if (snapshot.removingId) return false;
  publish({ removingId: id, error: "" });
  try {
    const response = await fetch(`/api/watchlist?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      const data: unknown = await response.json().catch(() => null);
      throw new Error(apiError(data, "Could not remove symbol"));
    }
    const hidden = new Set(snapshot.hiddenIds);
    hidden.delete(id);
    publish({
      removingId: "",
      items: (snapshot.items ?? []).filter((item) => item.id !== id),
      hiddenIds: hidden,
      error: "",
    });
    return true;
  } catch (cause: unknown) {
    publish({ removingId: "", error: messageOf(cause, "Could not remove symbol") });
    return false;
  }
}

function statsForVisibility(hiddenIds: ReadonlySet<string>) {
  const items = snapshot.items ?? [];
  const charts = snapshot.charts;
  if (!charts) return null;
  const ids = watchlistItemsKey(items);
  if (charts.range !== snapshot.range || charts.ids !== ids) return null;
  return buildWatchlistStats(items, hiddenIds, charts.rows, charts.range);
}

export function toggleWatchlistVisibility(id: string) {
  const next = new Set(snapshot.hiddenIds);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  // On MAX the shared start moves with the visible set, so the stats need
  // recomputing from the already-fetched histories.
  const stats = statsForVisibility(next);
  publish(stats ? { hiddenIds: next, stats } : { hiddenIds: next });
}

export function showAllWatchlist() {
  if (snapshot.hiddenIds.size === 0) return;
  const next = new Set<string>();
  const stats = statsForVisibility(next);
  publish(stats ? { hiddenIds: next, stats } : { hiddenIds: next });
}

export function clearWatchlistError() {
  if (!snapshot.error) return;
  publish({ error: "" });
}
