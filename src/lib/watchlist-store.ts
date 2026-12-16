"use client";

import { useSyncExternalStore } from "react";

export type WatchItem = {
  id: string;
  symbol: string;
  name: string;
  exchange: string | null;
  currency: string | null;
};

export type WatchlistState = {
  /** Null until the first load lands. */
  items: WatchItem[] | null;
  hiddenIds: ReadonlySet<string>;
  loading: boolean;
  saving: boolean;
  removingId: string;
  error: string;
};

const EMPTY_HIDDEN: ReadonlySet<string> = new Set();

const SERVER_SNAPSHOT: WatchlistState = {
  items: null,
  hiddenIds: EMPTY_HIDDEN,
  loading: true,
  saving: false,
  removingId: "",
  error: "",
};

let snapshot: WatchlistState = SERVER_SNAPSHOT;
const listeners = new Set<() => void>();
let inflight: Promise<void> | null = null;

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
  return useSyncExternalStore(subscribe, () => snapshot, () => SERVER_SNAPSHOT);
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
    return [{
      id: item.id,
      symbol: item.symbol,
      name: typeof item.name === "string" && item.name ? item.name : item.symbol,
      exchange: typeof item.exchange === "string" ? item.exchange : null,
      currency: typeof item.currency === "string" ? item.currency : null,
    }];
  });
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
    const id = data && typeof data === "object" && "id" in data && typeof data.id === "string" ? data.id : null;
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
    const response = await fetch(`/api/watchlist?id=${encodeURIComponent(id)}`, { method: "DELETE" });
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

export function toggleWatchlistVisibility(id: string) {
  const next = new Set(snapshot.hiddenIds);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  publish({ hiddenIds: next });
}

export function showAllWatchlist() {
  if (snapshot.hiddenIds.size === 0) return;
  publish({ hiddenIds: new Set() });
}

export function clearWatchlistError() {
  if (!snapshot.error) return;
  publish({ error: "" });
}
