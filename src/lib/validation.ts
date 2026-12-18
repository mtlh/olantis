import { isListedSymbol, SUPPORTED_CURRENCIES } from "./format.ts";

/**
 * Shared shape checks for values that come back out of the database and into
 * the UI. Each helper returns null (or undefined where the distinction matters)
 * rather than throwing, so a route can answer 400 without a try/catch.
 */
/** Canonical `#rrggbb` colour shape, shared by every colour input. */
export const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_CURRENCY = new Set<string>(Intl.supportedValuesOf("currency"));
// Yahoo reports pence as GBp/GBX, which the formatters and FX conversion handle.
const HOLDING_CURRENCIES = new Set([...ISO_CURRENCY, "GBX"]);

export const MAX_NOTE_LENGTH = 500;
export const MAX_NAME_LENGTH = 80;

/**
 * `#rrggbb` colour. `null`/empty clears it; anything else invalid returns
 * `undefined` so the caller can reject instead of silently storing junk that
 * later lands in an inline style.
 */
export function normalizeColor(value: unknown): string | null | undefined {
  if (value == null) return null;
  if (typeof value !== "string") return undefined;
  const color = value.trim();
  if (!color) return null;
  return HEX_COLOR.test(color) ? color.toLowerCase() : undefined;
}

/** Settings' default currency: exactly the three the UI offers. */
export function parseSettingCurrency(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(code) ? code : null;
}

/** Currency of a quoted instrument; `GBp` is kept because it means pence. */
export function parseHoldingCurrency(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (raw === "GBp") return raw;
  const code = raw.toUpperCase();
  return HOLDING_CURRENCIES.has(code) ? code : null;
}

/** A real calendar day in `YYYY-MM-DD` form (rejects 2026-02-30). */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [, year, month, day] = match;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() + 1 === Number(month) &&
    date.getUTCDate() === Number(day)
  );
}

/** Canonical ticker (uppercase, trimmed) or null when it cannot be quoted. */
export function normalizeSymbol(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const symbol = value.trim().toUpperCase();
  return isListedSymbol(symbol) ? symbol : null;
}

const MAX_PRICE_UPDATES = 5_000;

/**
 * Bulk quote refresh payload → validated `symbol → { price, currency }`.
 * Invalid entries are dropped rather than written: these values go straight
 * into the numeric/currency columns and drive FX conversion and formatting.
 */
export function parsePriceUpdates(
  value: unknown,
  limit = MAX_PRICE_UPDATES,
): Map<string, { price: number; currency: string }> {
  const updates = new Map<string, { price: number; currency: string }>();
  if (!value || typeof value !== "object") return updates;
  for (const [symbol, entry] of Object.entries(value as Record<string, unknown>).slice(0, limit)) {
    if (!entry || typeof entry !== "object") continue;
    const key = normalizeSymbol(symbol);
    const price = Number((entry as { price?: unknown }).price);
    const currency = parseHoldingCurrency((entry as { currency?: unknown }).currency);
    if (!key || !Number.isFinite(price) || price <= 0 || !currency) continue;
    updates.set(key, { price, currency });
  }
  return updates;
}

/** Cap a free-text field and strip control characters that break rendering. */
export function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, maxLength);
}
