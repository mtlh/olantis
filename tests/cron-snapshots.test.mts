import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { neon, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { writeCronSnapshotRows } from "../src/lib/cron-snapshot-writes.ts";
import {
  buildCronSnapshotRows,
  chunkCronSnapshotRows,
  CRON_SNAPSHOT_CHUNK_SIZE,
} from "../src/lib/cron-snapshots.ts";
import * as schema from "../src/lib/db/schema.ts";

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

test("buildCronSnapshotRows computes each holding's value once", () => {
  let priceReads = 0;
  const rows = buildCronSnapshotRows(
    [
      {
        id: "h1",
        userId: "u1",
        portfolioId: "p1",
        shares: 2,
        get currentPrice() {
          priceReads += 1;
          return 50;
        },
        currency: "GBP",
      },
    ],
    [{ id: "p1", userId: "u1" }],
    {},
    TODAY,
  );
  assert.equal(priceReads, 1);
  assert.deepEqual(rows.snapshotRows, [{ userId: "u1", date: TODAY, value: 100 }]);
  assert.deepEqual(rows.portfolioSnapshotRows, [
    { userId: "u1", portfolioId: "p1", date: TODAY, value: 100 },
  ]);
  assert.deepEqual(rows.holdingSnapshotRows, [
    { userId: "u1", holdingId: "h1", date: TODAY, value: 100 },
  ]);
});

test("chunkCronSnapshotRows keeps order and bounds each write", () => {
  assert.deepEqual(chunkCronSnapshotRows([], 2), []);
  assert.deepEqual(chunkCronSnapshotRows([1, 2, 3, 4], 2), [
    [1, 2],
    [3, 4],
  ]);
  assert.deepEqual(chunkCronSnapshotRows([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunkCronSnapshotRows([1, 2, 3], 10), [[1, 2, 3]]);

  const rows = Array.from({ length: 1201 }, (_, index) => index);
  const chunks = chunkCronSnapshotRows(rows);
  assert.equal(CRON_SNAPSHOT_CHUNK_SIZE, 500);
  assert.deepEqual(
    chunks.map((chunk) => chunk.length),
    [500, 500, 201],
  );
  assert.deepEqual(chunks.flat(), rows);
  assert.throws(() => chunkCronSnapshotRows([1], 0), RangeError);
});

test("cron refresh delegates snapshot writes to the atomic batch writer", () => {
  const route = readFileSync(
    new URL("../src/app/api/cron/refresh/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(
    route,
    /const rows = buildCronSnapshotRows\(allHoldings, allPortfolios, fxRates, today\);\s*await writeCronSnapshotRows\(db, rows\);/,
  );
  assert.doesNotMatch(route, /Promise\.all\(writes\)/);
  assert.doesNotMatch(route, /jsonb_to_recordset/);
  assert.doesNotMatch(route, /WITH total_rows AS/);
});

type SnapshotBatchBody = {
  queries: Array<{ query: string; params: unknown[] }>;
};

function withFakeNeonFetch(
  handler: (body: SnapshotBatchBody) => Response | Promise<Response>,
  run: (requests: SnapshotBatchBody[]) => Promise<void>,
): Promise<void> {
  const previousFetch = neonConfig.fetchFunction;
  const requests: SnapshotBatchBody[] = [];
  const fakeFetch: typeof fetch = async (_input, init) => {
    const raw = typeof init?.body === "string" ? init.body : "{}";
    const body = JSON.parse(raw) as SnapshotBatchBody;
    requests.push(body);
    return handler(body);
  };
  neonConfig.fetchFunction = fakeFetch;
  return run(requests).finally(() => {
    neonConfig.fetchFunction = previousFetch;
  });
}

function snapshotBatchDb() {
  const sql = neon("postgresql://user:password@ep-test.eu-west-2.aws.neon.tech/neondb");
  return drizzle(sql, { schema });
}

function snapshotRowsForBatch(missingHoldingId?: string) {
  const holdingSnapshotRows = Array.from({ length: 1201 }, (_, index) => ({
    userId: "u1",
    holdingId: index === 0 && missingHoldingId ? missingHoldingId : `h${index}`,
    date: TODAY,
    value: 100,
  }));
  return {
    snapshotRows: [{ userId: "u1", date: TODAY, value: 100 }],
    portfolioSnapshotRows: [{ userId: "u1", portfolioId: "p1", date: TODAY, value: 100 }],
    holdingSnapshotRows,
  };
}

test("writeCronSnapshotRows sends all bounded upserts in one atomic batch request", async () => {
  const db = snapshotBatchDb();
  const rows = snapshotRowsForBatch();
  await withFakeNeonFetch(
    (body) =>
      new Response(
        JSON.stringify({
          results: body.queries.map(() => ({
            fields: [],
            rows: [],
            command: "INSERT",
            rowCount: 0,
            rowAsArray: true,
          })),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    async (requests) => {
      await writeCronSnapshotRows(db, rows);

      assert.equal(requests.length, 1, "all tables and chunks travel in one batch request");
      const queries = requests[0]?.queries ?? [];
      assert.equal(queries.length, 5, "1 total + 1 portfolio + 3 holding chunks (500/500/201)");
      const counts = queries.map((query) => {
        const payload = query.params[0];
        assert.equal(typeof payload, "string");
        return (JSON.parse(String(payload)) as unknown[]).length;
      });
      assert.deepEqual(counts, [1, 1, 500, 500, 201]);

      const sqlText = queries.map((query) => query.query);
      assert.match(sqlText[0] ?? "", /insert into "snapshots"/);
      assert.match(sqlText[1] ?? "", /insert into "portfolio_snapshots"/);
      for (const text of sqlText.slice(2)) {
        assert.match(text, /insert into "holding_snapshots"/);
      }
      for (const text of sqlText) {
        assert.match(text, /FROM jsonb_to_recordset\(\$1::jsonb\)/);
        assert.match(text, /on conflict \(/);
        assert.match(text, /IS DISTINCT FROM \(EXCLUDED\.value, EXCLUDED\.origin\)/);
      }
      assert.match(sqlText[0] ?? "", /"snapshots"\."value"/);
      assert.match(sqlText[1] ?? "", /"portfolio_snapshots"\."value"/);
      assert.match(sqlText[2] ?? "", /"holding_snapshots"\."value"/);
    },
  );
});

test("writeCronSnapshotRows propagates one failed batch without independent writes", async () => {
  const db = snapshotBatchDb();
  const rows = snapshotRowsForBatch("missing-holding");
  let successfulBatches = 0;

  await withFakeNeonFetch(
    (body) => {
      const failed = body.queries.some((query) =>
        JSON.stringify(query.params).includes("missing-holding"),
      );
      if (failed) {
        return new Response(JSON.stringify({ message: "foreign key violation" }), {
          status: 400,
          headers: { "content-type": "application/json" },
        });
      }
      successfulBatches += 1;
      return new Response(
        JSON.stringify({
          results: body.queries.map(() => ({
            fields: [],
            rows: [],
            command: "INSERT",
            rowCount: 0,
            rowAsArray: true,
          })),
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    },
    async (requests) => {
      await assert.rejects(() => writeCronSnapshotRows(db, rows), /foreign key violation/);
      assert.equal(requests.length, 1, "the failed refresh issued only one batch transaction");
      assert.equal(requests[0]?.queries.length, 5);
      assert.equal(successfulBatches, 0, "a failed batch commits nothing");
    },
  );
});

test("cron starts sector lookups before the snapshot write so the queue wait overlaps", () => {
  const route = readFileSync(
    new URL("../src/app/api/cron/refresh/route.ts", import.meta.url),
    "utf8",
  );
  const doRefresh = route.slice(
    route.indexOf("async function doRefresh"),
    route.indexOf("async function createSnapshots"),
  );
  const sectorsAt = doRefresh.indexOf('"cron.sectors"');
  const snapshotsAt = doRefresh.indexOf('"cron.snapshots"');
  const awaitSectorAt = doRefresh.indexOf("await sectorFetch");
  assert.ok(sectorsAt > 0 && snapshotsAt > 0 && awaitSectorAt > 0);
  assert.ok(sectorsAt < snapshotsAt, "sector fetch starts before the snapshot write");
  assert.ok(
    snapshotsAt < awaitSectorAt,
    "sector fetch is awaited after the snapshot write to overlap both waits",
  );
});

test("scheduled refresh prunes stale demo tenants before refreshing holdings", () => {
  const route = readFileSync(
    new URL("../src/app/api/cron/refresh/route.ts", import.meta.url),
    "utf8",
  );
  const getHandler = route.slice(route.indexOf("async function GET_unwrapped"));
  const pruneAt = getHandler.indexOf("pruneDemoSessions()");
  const refreshAt = getHandler.indexOf("await doRefresh({})");
  assert.ok(pruneAt > 0 && refreshAt > 0, "GET runs prune and refresh");
  assert.match(getHandler.slice(0, pruneAt + 40), /withSpan\("cron\.prune"/);
  assert.ok(
    pruneAt < refreshAt,
    "prune runs before doRefresh so expired tenants are not refreshed",
  );
});
