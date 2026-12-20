import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { quoteDaily } from "@/lib/db/schema";
import { todayISODate } from "@/lib/format";

export interface QuoteDaily {
  price: number;
  currency: string;
}

const FIFTEEN_MIN_SECONDS = 15 * 60;

export async function readQuoteDailyBatch(symbols: string[]): Promise<Map<string, QuoteDaily>> {
  const out = new Map<string, QuoteDaily>();
  try {
    if (!symbols.length) return out;
    const db = getDb();
    const cutoff = Math.floor(Date.now() / 1000) - FIFTEEN_MIN_SECONDS;
    const syms = [...new Set(symbols.map((s) => s.toUpperCase()))];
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
    for (const r of rows) {
      const price = typeof r.price === "string" ? Number(r.price) : r.price;
      if (!Number.isFinite(price)) continue;
      const currency = r.currency?.trim() ?? "";
      out.set(String(r.symbol).toUpperCase(), { price, currency: currency || "USD" });
    }
  } catch {
    /* table may not exist yet; fall back silently */
  }
  return out;
}

export async function writeQuoteDailyBatch(
  entries: Array<{ symbol: string; price: number; currency: string }>,
): Promise<void> {
  try {
    if (!entries.length) return;
    const db = getDb();
    const now = Math.floor(Date.now() / 1000);
    const date = todayISODate();
    // De-duplicate by symbol before building the VALUES list: Postgres rejects
    // an ON CONFLICT DO UPDATE that touches the same row twice in one command,
    // and duplicate request symbols would otherwise drop the whole write.
    const unique = new Map<string, (typeof entries)[number]>();
    for (const entry of entries) unique.set(entry.symbol.toUpperCase(), entry);
    const values = [...unique.values()].map((e) => ({
      symbol: e.symbol.toUpperCase(),
      date,
      price: e.price,
      currency: e.currency,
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
