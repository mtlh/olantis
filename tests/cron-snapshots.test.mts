import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildCronSnapshotRows, missingSectorLookups } from "../src/lib/cron-snapshots.ts";

const TODAY = "2026-12-18";

test("buildCronSnapshotRows groups totals, portfolios and holdings per user", () => {
  const rows = buildCronSnapshotRows(
    [
      { id: "h1", userId: "u1", portfolioId: "p1", shares: 2, currentPrice: 100, currency: "GBP" },
      { id: "h2", userId: "u1", portfolioId: "p2", shares: 4, currentPrice: 50, currency: "USD" },
      { id: "h3", userId: "u1", portfolioId: null, shares: 1, currentPrice: 25, currency: "GBP" },
      { id: "h4", userId: "u2", portfolioId: "p3", shares: 3, currentPrice: 10, currency: "EUR" },
      {
        id: "orphan",
        userId: null,
        portfolioId: "p1",
        shares: 1,
        currentPrice: 999,
        currency: "GBP",
      },
    ],
    [
      { id: "p1", userId: "u1" },
      { id: "p2", userId: "u1" },
      { id: "p2-empty", userId: "u1" },
      { id: "p3", userId: "u2" },
    ],
    { USD: 0.8, EUR: 0.85 },
    TODAY,
  );

  // u1: 2*100 + 4*50*0.8 + 1*25 = 385; u2: 3*10*0.85 = 25.5
  assert.deepEqual(rows.snapshotRows, [
    { userId: "u1", date: TODAY, value: 385 },
    { userId: "u2", date: TODAY, value: 25.5 },
  ]);
  assert.deepEqual(rows.portfolioSnapshotRows, [
    { userId: "u1", portfolioId: "p1", date: TODAY, value: 200 },
    { userId: "u1", portfolioId: "p2", date: TODAY, value: 160 },
    { userId: "u1", portfolioId: "p2-empty", date: TODAY, value: 0 },
    { userId: "u2", portfolioId: "p3", date: TODAY, value: 25.5 },
  ]);
  assert.deepEqual(rows.holdingSnapshotRows, [
    { userId: "u1", holdingId: "h1", date: TODAY, value: 200 },
    { userId: "u1", holdingId: "h2", date: TODAY, value: 160 },
    { userId: "u1", holdingId: "h3", date: TODAY, value: 25 },
    { userId: "u2", holdingId: "h4", date: TODAY, value: 25.5 },
  ]);
});

test("buildCronSnapshotRows returns empty batches without users or holdings", () => {
  assert.deepEqual(buildCronSnapshotRows([], [{ id: "p1", userId: "u1" }], {}, TODAY), {
    snapshotRows: [],
    portfolioSnapshotRows: [],
    holdingSnapshotRows: [],
  });
});

test("cron refresh sends bulk snapshot writes through jsonb_to_recordset", () => {
  const route = readFileSync(
    new URL("../src/app/api/cron/refresh/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(route, /FROM jsonb_to_recordset\(\$\{JSON\.stringify\(snapshotRows\)\}::jsonb\)/);
  assert.match(
    route,
    /FROM jsonb_to_recordset\(\$\{JSON\.stringify\(portfolioSnapshotRows\)\}::jsonb\)/,
  );
  assert.match(
    route,
    /FROM jsonb_to_recordset\(\$\{JSON\.stringify\(holdingSnapshotRows\)\}::jsonb\)/,
  );
  assert.equal(
    (route.match(/jsonb_to_recordset\(/g) ?? []).length,
    3,
    "all three snapshot tables use the bulk jsonb path",
  );
});

test("missingSectorLookups skips static, explicit and cash symbols and caps the batch", () => {
  const holdings = [
    { symbol: "AAPL", sector: null },
    { symbol: "VWRP.L", sector: null },
    { symbol: "CASH", sector: null },
    { symbol: "XYZ", sector: "Technology" },
    { symbol: "ZZZ", exchange: "LSE", sector: null },
    { symbol: "ZZZ", exchange: "LSE", sector: null },
    { symbol: "AAA", sector: "" },
    { symbol: "BBB", sector: "   " },
  ];
  assert.deepEqual(missingSectorLookups(holdings), [
    { symbol: "ZZZ", exchange: "LSE" },
    { symbol: "AAA", exchange: undefined },
    { symbol: "BBB", exchange: undefined },
  ]);
  assert.deepEqual(missingSectorLookups(holdings, 1), [{ symbol: "ZZZ", exchange: "LSE" }]);
  assert.deepEqual(missingSectorLookups(holdings, 0), []);
});

test("scheduled refresh prunes stale demo tenants before refreshing holdings", () => {
  const route = readFileSync(
    new URL("../src/app/api/cron/refresh/route.ts", import.meta.url),
    "utf8",
  );
  const getHandler = route.slice(route.indexOf("async function GET_unwrapped"));
  const pruneAt = getHandler.indexOf("await pruneDemoSessions()");
  const refreshAt = getHandler.indexOf("await doRefresh({})");
  assert.ok(pruneAt > 0 && refreshAt > 0, "GET runs prune and refresh");
  assert.ok(
    pruneAt < refreshAt,
    "prune runs before doRefresh so expired tenants are not refreshed",
  );
});
