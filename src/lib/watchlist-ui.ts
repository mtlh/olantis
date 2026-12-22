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
