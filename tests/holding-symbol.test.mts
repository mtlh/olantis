import assert from "node:assert/strict";
import test from "node:test";
import { parseSymbolSearchResults, resolveNewHoldingSymbol } from "../src/lib/holding-symbol.ts";

test("parses symbol search results and drops unusable entries", () => {
  const parsed = parseSymbolSearchResults([
    {
      symbol: " vwrp.l ",
      name: "Vanguard FTSE All-World UCITS ETF",
      exchange: "LSE",
      price: 139.64,
      currency: "GBP",
    },
    { symbol: "", name: "Blank" },
    null,
    { symbol: "BAD", price: "not-a-number" },
  ]);
  assert.deepEqual(parsed, [
    {
      symbol: "VWRP.L",
      name: "Vanguard FTSE All-World UCITS ETF",
      exchange: "LSE",
      price: 139.64,
      currency: "GBP",
    },
    {
      symbol: "BAD",
      name: "BAD",
      exchange: null,
      price: null,
      currency: null,
    },
  ]);
  assert.deepEqual(parseSymbolSearchResults({ error: "nope" }), []);
});

test("matches a plain ticker to its suffixed listing and keeps the plain symbol", () => {
  const results = parseSymbolSearchResults([
    {
      symbol: "VWRP.L",
      name: "Vanguard FTSE All-World UCITS ETF",
      exchange: "LSE",
      price: 139.64,
      currency: "GBP",
    },
    {
      symbol: "VWRP.AQ",
      name: "Vanguard Funds plc",
      exchange: "AQS",
      price: 139.64,
      currency: "GBP",
    },
  ]);
  assert.deepEqual(resolveNewHoldingSymbol(" vwrp ", results), {
    symbol: "VWRP",
    name: "Vanguard FTSE All-World UCITS ETF",
    exchange: "LSE",
    currency: "GBP",
    price: 139.64,
  });
});

test("prefers exact matches, priced hits and preserves a typed suffix", () => {
  const results = parseSymbolSearchResults([
    {
      symbol: "VWRL.L",
      name: "Vanguard FTSE All-World",
      exchange: "LSE",
      price: null,
      currency: "GBP",
    },
    { symbol: "VWRL.AQ", name: "Other listing", exchange: "AQS", price: 112.5, currency: "GBP" },
  ]);
  assert.deepEqual(resolveNewHoldingSymbol("VWRL", results), {
    symbol: "VWRL",
    name: "Other listing",
    exchange: "AQS",
    currency: "GBP",
    price: 112.5,
  });
  assert.deepEqual(resolveNewHoldingSymbol("vwrl.l", results), {
    symbol: "VWRL.L",
    name: "Vanguard FTSE All-World",
    exchange: "LSE",
    currency: "GBP",
    price: null,
  });
  assert.equal(resolveNewHoldingSymbol("   ", results), null);
  assert.equal(resolveNewHoldingSymbol("UNKNOWN", results), null);
});
