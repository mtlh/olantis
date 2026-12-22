import { paletteColorAt } from "./colors.ts";
import type { WatchItem } from "./watchlist-store.ts";

/** Last-resort watchlist colour when the user palette is empty. */
export const WATCHLIST_FALLBACK_COLOR = "#60a5fa";
export const WATCHLIST_LOAD_ERROR_FALLBACK = "Could not load your watchlist.";
export const EMPTY_WATCH_ITEMS: WatchItem[] = [];

export function watchlistColor(palette: ReadonlyArray<{ value: string }>, index: number): string {
  return paletteColorAt(palette, index, WATCHLIST_FALLBACK_COLOR);
}

export function watchlistItemsKey(items: ReadonlyArray<{ id: string }>): string {
  return items.map((item) => item.id).join("|");
}

/**
 * Rank symbols by period return (descending) and size each bar against the
 * largest absolute move. Symbols without history keep their original order at
 * the bottom with an empty bar; zero-only lists never divide by zero.
 */
export function rankWatchlistRows<T extends { change: number | null }>(
  rows: readonly T[],
): Array<T & { barWidth: number }> {
  const sorted = rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const aChange = a.row.change;
      const bChange = b.row.change;
      if (aChange == null && bChange == null) return a.index - b.index;
      if (aChange == null) return 1;
      if (bChange == null) return -1;
      return bChange - aChange || a.index - b.index;
    })
    .map(({ row }) => row);
  const maxAbs = sorted.reduce(
    (max, row) => (row.change == null ? max : Math.max(max, Math.abs(row.change))),
    0,
  );
  return sorted.map((row) => ({
    ...row,
    barWidth: row.change == null || maxAbs === 0 ? 0 : (Math.abs(row.change) / maxAbs) * 50,
  }));
}
