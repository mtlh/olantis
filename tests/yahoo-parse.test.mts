import assert from "node:assert/strict";
import test from "node:test";
import {
  parseYahooChartQuotes,
  parseYahooQuoteResults,
  parseYahooSearchResults,
  parseYahooSectorProfile,
} from "../src/lib/yahoo-parse.ts";

test("parseYahooQuoteResults handles array and object responses and drops unusable entries", () => {
  const fromArray = parseYahooQuoteResults([
    {
      symbol: "vwrl.l",
      regularMarketPrice: 110.5,
      regularMarketPreviousClose: 109,
      regularMarketTime: "2026-01-02T10:00:00Z",
      currency: "GBP",
    },
    { regularMarketPrice: 12 },
    { symbol: "", regularMarketPrice: 3 },
    "junk",
    { symbol: "bad", regularMarketPrice: "120", currency: 5, regularMarketTime: true },
  ]);
  assert.deepEqual(fromArray, [
    {
      symbol: "vwrl.l",
      quote: {
        regularMarketPrice: 110.5,
        regularMarketPreviousClose: 109,
        regularMarketTime: "2026-01-02T10:00:00Z",
        currency: "GBP",
      },
    },
    { symbol: "bad", quote: {} },
  ]);

  const fromObject = parseYahooQuoteResults({
    AAPL: { symbol: "AAPL", regularMarketPrice: 200, regularMarketPreviousClose: null },
  });
  assert.deepEqual(fromObject, [
    {
      symbol: "AAPL",
      quote: { regularMarketPrice: 200, regularMarketPreviousClose: null },
    },
  ]);
  assert.deepEqual(parseYahooQuoteResults(null), []);
  assert.deepEqual(parseYahooQuoteResults("nope"), []);
});

test("parseYahooSectorProfile prefers the asset sector and falls back to fund category", () => {
  assert.equal(
    parseYahooSectorProfile({
      assetProfile: { sector: " Technology " },
      fundProfile: { categoryName: "Large Blend" },
    }),
    "Technology",
  );
  assert.equal(
    parseYahooSectorProfile({
      assetProfile: { sector: "  " },
      fundProfile: { categoryName: " ETF " },
    }),
    "ETF",
  );
  assert.equal(parseYahooSectorProfile({ assetProfile: null, fundProfile: null }), null);
  assert.equal(parseYahooSectorProfile(null), null);
});

test("parseYahooChartQuotes keeps only dated numeric closes", () => {
  assert.deepEqual(
    parseYahooChartQuotes({
      quotes: [
        { date: "2026-01-02", close: 100.5 },
        { date: 1700000000, close: 90 },
        { date: new Date("2026-01-03T00:00:00Z"), close: 95 },
        { date: "2026-01-04", close: null },
        { date: null, close: 99 },
        { date: "2026-01-05", close: "not-a-number" },
        { close: 50 },
        null,
      ],
    }),
    [
      { date: "2026-01-02", close: 100.5 },
      { date: 1700000000, close: 90 },
      { date: new Date("2026-01-03T00:00:00Z"), close: 95 },
    ],
  );
  assert.deepEqual(parseYahooChartQuotes({ quotes: "junk" }), []);
  assert.deepEqual(parseYahooChartQuotes({}), []);
});

test("parseYahooSearchResults normalises exchanges, falls back names and caps at eight", () => {
  const results = parseYahooSearchResults({
    quotes: [
      {
        symbol: "VWRL.L",
        longname: "Vanguard All-World",
        shortname: "Short",
        exchange: "LSE",
        exchDisp: "London",
        quoteType: "ETF",
      },
      {
        symbol: "AAPL",
        shortname: "Apple",
        longName: "Apple Inc.",
        exchDisp: "NASDAQ",
        quotedType: "EQUITY",
      },
      { symbol: "MSFT", longName: "Microsoft", exchange: "NMS", exchDisp: "NasdaqGS" },
      { symbol: "", longname: "No symbol" },
      null,
      ...Array.from({ length: 8 }, (_, index) => ({
        symbol: `S${index}`,
        shortname: `Stock ${index}`,
      })),
    ],
  });
  // The cap applies to the raw response before unusable entries are dropped.
  assert.equal(results.length, 6);
  assert.equal(results.at(-1)?.symbol, "S2");
  assert.deepEqual(results[0], {
    symbol: "VWRL.L",
    name: "Vanguard All-World",
    exchange: "LSE",
    rawExchange: "LSE",
    exchDisp: "London",
    type: "ETF",
    longname: "Vanguard All-World",
  });
  assert.deepEqual(results[1], {
    symbol: "AAPL",
    name: "Apple",
    exchange: "NASDAQ",
    rawExchange: "NASDAQ",
    exchDisp: "NASDAQ",
    type: "EQUITY",
    longname: "Apple",
  });
  assert.deepEqual(results[2], {
    symbol: "MSFT",
    name: "Microsoft",
    exchange: "NASDAQ",
    rawExchange: "NMS",
    exchDisp: "NasdaqGS",
    type: "",
    longname: "Microsoft",
  });
  assert.deepEqual(parseYahooSearchResults({ quotes: [] }), []);
  assert.deepEqual(parseYahooSearchResults({}), []);
});

test("parseYahooSearchResults maps OTC codes and keeps the exchange fallback", () => {
  const results = parseYahooSearchResults({
    quotes: [
      { symbol: "PNK", exchange: "PNK" },
      { symbol: "OTCM", exchange: "OTC" },
      { symbol: "UNKNOWN", exchange: "XYZ" },
      { symbol: "FALLBACK", exchDisp: "LON" },
    ],
  });
  assert.deepEqual(
    results.map((item) => [item.symbol, item.rawExchange, item.exchange, item.name]),
    [
      ["PNK", "PNK", "OTC", "PNK"],
      ["OTCM", "OTC", "OTC", "OTCM"],
      ["UNKNOWN", "XYZ", "XYZ", "UNKNOWN"],
      ["FALLBACK", "LON", "LSE", "FALLBACK"],
    ],
  );
});
