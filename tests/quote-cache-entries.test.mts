import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeQuoteWriteEntries,
  quoteFromDailyRow,
  uniqueQuoteSymbols,
} from "../src/lib/quote-cache-entries.ts";

test("uniqueQuoteSymbols upper-cases and de-duplicates in first-seen order", () => {
  assert.deepEqual(uniqueQuoteSymbols([]), []);
  assert.deepEqual(uniqueQuoteSymbols(["aapl", "MSFT", "aapl", "msft", "VWRL.L"]), [
    "AAPL",
    "MSFT",
    "VWRL.L",
  ]);
});

test("quoteFromDailyRow parses prices, defaults blank currency and normalises the symbol", () => {
  assert.deepEqual(quoteFromDailyRow({ symbol: "aapl", price: 123.45, currency: "USD" }), {
    symbol: "AAPL",
    quote: { price: 123.45, currency: "USD" },
  });
  assert.deepEqual(quoteFromDailyRow({ symbol: "vwrl.l", price: "42.5", currency: " gbp " }), {
    symbol: "VWRL.L",
    quote: { price: 42.5, currency: "gbp" },
  });
  assert.deepEqual(quoteFromDailyRow({ symbol: "zero", price: 0, currency: null }), {
    symbol: "ZERO",
    quote: { price: 0, currency: "USD" },
  });
  assert.deepEqual(quoteFromDailyRow({ symbol: "blank", price: 1, currency: "   " }), {
    symbol: "BLANK",
    quote: { price: 1, currency: "USD" },
  });
});

test("quoteFromDailyRow rejects non-finite prices", () => {
  assert.equal(quoteFromDailyRow({ symbol: "BAD", price: "not-a-number", currency: "USD" }), null);
  assert.equal(quoteFromDailyRow({ symbol: "BAD", price: Number.NaN, currency: "USD" }), null);
  assert.equal(quoteFromDailyRow({ symbol: "BAD", price: "Infinity", currency: "USD" }), null);
  assert.equal(
    quoteFromDailyRow({ symbol: "BAD", price: Number.NEGATIVE_INFINITY, currency: "USD" }),
    null,
  );
});

test("normalizeQuoteWriteEntries keeps the last duplicate by symbol and first position", () => {
  assert.deepEqual(normalizeQuoteWriteEntries([]), []);
  const input = [
    { symbol: "aapl", price: 1, currency: "USD" },
    { symbol: "MSFT", price: 2, currency: "USD" },
    { symbol: "AAPL", price: 3, currency: "GBP" },
    { symbol: "msft", price: 4, currency: "EUR" },
  ];
  const snapshot = input.map((entry) => ({ ...entry }));
  assert.deepEqual(normalizeQuoteWriteEntries(input), [
    { symbol: "AAPL", price: 3, currency: "GBP" },
    { symbol: "MSFT", price: 4, currency: "EUR" },
  ]);
  assert.deepEqual(input, snapshot);
});
