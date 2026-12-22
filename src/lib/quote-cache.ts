import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { quoteDaily } from "@/lib/db/schema";
import { todayISODate } from "@/lib/format";
import {
  normalizeQuoteWriteEntries,
  quoteFromDailyRow,
  uniqueQuoteSymbols,
  type QuoteDaily,
  type QuoteWriteEntry,
} from "./quote-cache-entries.ts";

export type { QuoteDaily };

const FIFTEEN_MIN_SECONDS = 15 * 60;

export async function readQuoteDailyBatch(symbols: string[]): Promise<Map<string, QuoteDaily>> {
  const out = new Map<string, QuoteDaily>();
  try {
    if (!symbols.length) return out;
    const db = getDb();
    const cutoff = Math.floor(Date.now() / 1000) - FIFTEEN_MIN_SECONDS;
    const syms = uniqueQuoteSymbols(symbols);
    const rows = await db
      .select({
        symbol: quoteDaily.symbol,
        price: quoteDaily.price,
        currency: quoteDaily.currency,
      })
      .from(quoteDaily)
      .where(
        and(
          inArray(quoteDaily.symbol, syms),
          eq(quoteDaily.date, todayISODate()),
          gte(quoteDaily.updatedAt, cutoff),
        ),
      );
    for (const row of rows) {
      const parsed = quoteFromDailyRow(row);
      if (parsed) out.set(parsed.symbol, parsed.quote);
    }
  } catch {
    /* table may not exist yet; fall back silently */
  }
  return out;
}

export async function writeQuoteDailyBatch(entries: QuoteWriteEntry[]): Promise<void> {
  try {
    if (!entries.length) return;
    const db = getDb();
    const now = Math.floor(Date.now() / 1000);
    const date = todayISODate();
    // De-duplicate by symbol before building the VALUES list: Postgres rejects
    // an ON CONFLICT DO UPDATE that touches the same row twice in one command,
    // and duplicate request symbols would otherwise drop the whole write.
    const values = normalizeQuoteWriteEntries(entries).map((entry) => ({
      ...entry,
      date,
      updatedAt: now,
    }));
    await db
      .insert(quoteDaily)
      .values(values)
      .onConflictDoUpdate({
        target: [quoteDaily.symbol, quoteDaily.date],
        set: {
          price: sql`excluded.price`,
          currency: sql`excluded.currency`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  } catch {
    /* table may not exist yet; fall back silently to in-memory cache */
  }
}
