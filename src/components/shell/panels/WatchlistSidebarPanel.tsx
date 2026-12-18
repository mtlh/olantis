"use client";

import { useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { BrandIcon } from "@/components/BrandIcon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmtPct, fmtPrice, lookupQuote } from "@/lib/format";
import { usePalette } from "@/lib/palette";
import { signedTone } from "@/components/shared/SignedValue";
import { cn } from "@/lib/utils";
import {
  addWatchlistItem,
  clearWatchlistError,
  loadWatchlist,
  removeWatchlistItem,
  toggleWatchlistVisibility,
  useWatchlistState,
  type WatchItem,
} from "@/lib/watchlist-store";
import {
  PanelEmpty,
  PanelNote,
  PanelRailButton,
  PanelRowButton,
  PanelSection,
  PanelSkeleton,
  PanelSwitch,
  PanelTop,
} from "@/components/shell/panel-ui";

type SearchResult = {
  symbol: string;
  name: string;
  exchange?: string;
  type?: string;
  price?: number | null;
  currency?: string | null;
};

const EMPTY_ITEMS: WatchItem[] = [];
const EMPTY_RESULTS: SearchResult[] = [];
const FALLBACK_COLOR = "#60a5fa";

function matchesFilter(item: WatchItem, query: string) {
  if (!query) return true;
  const needle = query.trim().toLowerCase();
  return item.symbol.toLowerCase().includes(needle) || item.name.toLowerCase().includes(needle);
}

export function WatchlistSidebarPanel({
  query,
  onClearQuery,
  rail = false,
}: {
  /** Search text from the shared sidebar search slot. */
  query: string;
  onClearQuery: () => void;
  rail?: boolean;
}) {
  const {
    items: storedItems,
    hiddenIds,
    loading,
    saving,
    removingId,
    error,
    quotes,
    range,
    charts,
    stats,
  } = useWatchlistState();
  const palette = usePalette();
  const items = storedItems ?? EMPTY_ITEMS;
  const [symbolQuery, setSymbolQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>(EMPTY_RESULTS);
  const [searching, setSearching] = useState(false);
  const [formError, setFormError] = useState("");
  const [addedSymbol, setAddedSymbol] = useState("");

  const isLoading = storedItems === null && loading;
  const loadFailed = storedItems === null && !loading;
  const shownCount = items.filter((item) => !hiddenIds.has(item.id)).length;
  const visibleItems = items.filter((item) => matchesFilter(item, query));
  const alert = formError || error;
  const itemsKey = items.map((item) => item.id).join("|");
  // Stats are only valid for the same items and chart range they were fetched for.
  const statsCurrent = charts !== null && charts.range === range && charts.ids === itemsKey;
  // Only confirm an add while the symbol is still in the list, so removing
  // it from the page clears the panel's success note too.
  const message =
    addedSymbol && items.some((item) => item.symbol === addedSymbol)
      ? `${addedSymbol} added to your watchlist.`
      : "";

  const runSearch = async (event: FormEvent) => {
    event.preventDefault();
    const q = symbolQuery.trim();
    if (!q) return;
    setSearching(true);
    setFormError("");
    setAddedSymbol("");
    setResults(EMPTY_RESULTS);
    try {
      const response = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
      const data: unknown = response.ok ? await response.json() : [];
      const existing = new Set(items.map((item) => item.symbol.toUpperCase()));
      const matches = Array.isArray(data)
        ? (data as SearchResult[])
            .filter(
              (result) =>
                typeof result.symbol === "string" && !existing.has(result.symbol.toUpperCase()),
            )
            .slice(0, 5)
        : [];
      setResults(matches);
      if (matches.length === 0) setFormError(`No new symbols found for “${q}”.`);
    } catch {
      setFormError("Could not search symbols right now.");
    } finally {
      setSearching(false);
    }
  };

  const add = async (result: SearchResult) => {
    setAddedSymbol("");
    setFormError("");
    const outcome = await addWatchlistItem({
      symbol: result.symbol,
      name: result.name,
      exchange: result.exchange,
      currency: result.currency,
    });
    if (!outcome.ok) {
      setFormError(outcome.error);
      return;
    }
    setSymbolQuery("");
    setResults(EMPTY_RESULTS);
    clearWatchlistError();
    onClearQuery();
    setAddedSymbol(outcome.item.symbol);
  };

  if (rail) {
    return (
      <div className="mt-3 flex flex-col items-center gap-1.5">
        {items.map((item) => {
          const visible = !hiddenIds.has(item.id);
          return (
            <PanelRailButton
              key={item.id}
              title={`${item.symbol} — ${visible ? "shown on chart" : "hidden from chart"}`}
              active={visible}
              onClick={() => toggleWatchlistVisibility(item.id)}
            >
              <span className={cn("transition-opacity", !visible && "opacity-35")}>
                <BrandIcon
                  symbol={item.symbol}
                  name={item.name}
                  exchange={item.exchange ?? undefined}
                  currency={item.currency ?? undefined}
                  size={20}
                />
              </span>
            </PanelRailButton>
          );
        })}
      </div>
    );
  }

  return (
    <div>
      <PanelTop title="Watchlist" meta={items.length > 0 ? `${shownCount} on chart` : undefined} />

      <form
        onSubmit={(event) => {
          void runSearch(event);
        }}
        className="mb-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-2"
      >
        <div className="flex items-center gap-1.5">
          <Input
            value={symbolQuery}
            onChange={(event) => {
              setSymbolQuery(event.target.value);
              clearWatchlistError();
            }}
            placeholder="Ticker or company"
            aria-label="Search symbols to add"
            autoComplete="off"
            className="h-8 min-w-0 flex-1 border-white/10 bg-white/[0.04] text-xs"
          />
          <Button
            type="submit"
            size="sm"
            disabled={!symbolQuery.trim() || searching}
            className="shrink-0"
          >
            {searching ? "Finding…" : "Find"}
          </Button>
        </div>
        {results.length > 0 && (
          <div className="mt-1.5 space-y-0.5">
            {results.map((result) => (
              <button
                key={`${result.symbol}:${result.exchange ?? ""}`}
                type="button"
                disabled={saving}
                onClick={() => {
                  void add(result);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition-colors hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 disabled:opacity-50"
              >
                <BrandIcon
                  symbol={result.symbol}
                  name={result.name}
                  exchange={result.exchange}
                  currency={result.currency}
                  size={22}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-medium text-white">
                    {result.symbol}
                  </span>
                  <span className="block truncate text-[9px] text-zinc-500">{result.name}</span>
                </span>
                {result.price != null && (
                  <span className="shrink-0 text-[10px] tabular-nums text-zinc-400">
                    {fmtPrice(result.price, result.currency)}
                  </span>
                )}
                <Plus className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
        {alert && (
          <p role="alert" className="mt-1.5 px-1 text-[10px] leading-snug text-amber-300">
            {alert}
          </p>
        )}
      </form>

      {message && (
        <p role="status" className="mb-2 px-1 text-[10px] text-emerald-300">
          {message}
        </p>
      )}

      <PanelSection
        first
        label="All symbols"
        meta={items.length > 0 ? `${shownCount} shown` : undefined}
      >
        {isLoading ? (
          <PanelSkeleton rows={3} />
        ) : loadFailed ? (
          <PanelEmpty
            title="Watchlist unavailable"
            description={error || "Could not load your watchlist."}
            action={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  void loadWatchlist(true);
                }}
              >
                Try again
              </Button>
            }
          />
        ) : items.length === 0 ? (
          <PanelEmpty
            title="No symbols yet"
            description="Find a ticker or company above to start your watchlist."
          />
        ) : visibleItems.length === 0 ? (
          <PanelEmpty
            title={`No matches for “${query.trim()}”`}
            description="Try another ticker or company name."
            action={
              <Button variant="ghost" size="sm" onClick={onClearQuery}>
                Clear search
              </Button>
            }
          />
        ) : (
          visibleItems.map((item) => {
            const visible = !hiddenIds.has(item.id);
            const index = items.findIndex((entry) => entry.id === item.id);
            const color = palette[index % Math.max(1, palette.length)]?.value ?? FALLBACK_COLOR;
            const quote = lookupQuote(quotes, item.symbol, item.exchange);
            const stat = statsCurrent ? stats[item.id] : undefined;
            const price = quote?.price ?? stat?.lastPrice ?? null;
            const change = stat?.change ?? null;
            return (
              <div key={item.id} className="group/row flex items-center gap-0.5">
                <PanelRowButton
                  role="switch"
                  aria-checked={visible}
                  aria-label={`${item.symbol} on chart`}
                  onClick={() => toggleWatchlistVisibility(item.id)}
                  className={cn(
                    "min-w-0 flex-1 gap-2 pr-1.5",
                    !visible && "opacity-55 hover:opacity-100",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{
                      backgroundColor: visible ? color : "transparent",
                      boxShadow: visible ? undefined : `inset 0 0 0 1.5px ${color}`,
                    }}
                  />
                  <span className="shrink-0">
                    <BrandIcon
                      symbol={item.symbol}
                      name={item.name}
                      exchange={item.exchange ?? undefined}
                      currency={item.currency ?? undefined}
                      size={22}
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block truncate text-xs font-medium",
                        visible ? "text-zinc-200" : "text-zinc-400",
                      )}
                    >
                      {item.name || item.symbol}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] text-zinc-500">
                      {item.symbol}
                      {item.exchange ? ` · ${item.exchange}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span
                      className={cn(
                        "block text-[11px] font-medium tabular-nums",
                        visible ? "text-zinc-200" : "text-zinc-400",
                      )}
                    >
                      {price != null ? fmtPrice(price, quote?.currency ?? item.currency) : "—"}
                    </span>
                    <span
                      title={`Change over ${range}`}
                      className={cn(
                        "mt-0.5 block text-[10px] tabular-nums",
                        change == null ? "text-zinc-500" : signedTone(change),
                      )}
                    >
                      {change == null ? "—" : fmtPct(change)}
                    </span>
                  </span>
                  <PanelSwitch on={visible} />
                </PanelRowButton>
                <button
                  type="button"
                  onClick={() => {
                    void removeWatchlistItem(item.id);
                  }}
                  disabled={removingId === item.id}
                  aria-label={`Remove ${item.symbol}`}
                  title="Remove from watchlist"
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-zinc-600 transition-colors hover:bg-white/[0.06] hover:text-red-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })
        )}
      </PanelSection>

      <PanelNote>
        Click a symbol to show or hide it on the chart. Prices and change follow the chart range;
        remove symbols with the bin.
      </PanelNote>
    </div>
  );
}
