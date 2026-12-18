import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, test } from "node:test";
import {
  cached,
  getCachedEntry,
  isFresh,
  setCachedEntry,
  withRetry,
} from "../src/lib/http-cache.ts";
// Every test uses its own key prefix: the cache is module-global and there is
// no exported reset (invalidateCache was dead code and has been removed).

test("setCachedEntry/getCachedEntry/isFresh round-trip per kind", () => {
  const now = Date.now();
  setCachedEntry("quote", "t1-AAA", 123);
  const entry = getCachedEntry<number>("quote", "t1-AAA");
  assert.ok(entry);
  assert.equal(entry.value, 123);
  assert.ok(Math.abs(entry.at - now) < 1000);
  assert.equal(entry.at, entry.staleAt);
  assert.equal(isFresh("quote", "t1-AAA"), true);
  assert.equal(isFresh("quote", "t1-missing"), false);
  assert.equal(getCachedEntry("chart", "t1-AAA"), undefined);
});

test("cached() serves fresh hits without refetching and dedupes concurrent calls", async () => {
  let calls = 0;
  const fetcher = () => {
    calls += 1;
    return Promise.resolve(calls);
  };
  assert.equal(await cached("search", "t2-hit", fetcher), 1);
  assert.equal(await cached("search", "t2-hit", fetcher), 1);
  assert.equal(calls, 1);

  let slowCalls = 0;
  const slow = async () => {
    slowCalls += 1;
    await new Promise((r) => setTimeout(r, 30));
    return "slow-value";
  };
  const [a, b] = await Promise.all([
    cached("search", "t3-concurrent", slow),
    cached("search", "t3-concurrent", slow),
  ]);
  assert.equal(a, "slow-value");
  assert.equal(b, "slow-value");
  assert.equal(slowCalls, 1);
});

test("cached() serves soft-stale data immediately, then refreshes in the background", async () => {
  // Backdate past the 90s soft TTL but well within the 24h hard TTL by
  // rewinding Date.now for the seed then restoring it.
  const realNow = Date.now;
  mock.method(Date, "now", () => realNow() - 5 * 60_000);
  setCachedEntry("quote", "t4-STALE", "old");
  mock.restoreAll();

  let refreshed = 0;
  const value = await cached("quote", "t4-STALE", () => {
    refreshed += 1;
    return Promise.resolve("new");
  });
  assert.equal(value, "old");
  // The background refresh lands in the cache for the next caller.
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(refreshed, 1);
  assert.equal(await cached("quote", "t4-STALE", () => Promise.resolve("unused")), "new");
});

test("withRetry retries rate limits and throws the last error, but not other errors", async () => {
  const rateLimited = Object.assign(new Error("429 Too Many Requests"), { retryAfterMs: 1 });

  let attempts = 0;
  await assert.rejects(
    withRetry(() => {
      attempts += 1;
      return Promise.reject(rateLimited);
    }, 3),
    /429/,
  );
  assert.equal(attempts, 3);

  let otherAttempts = 0;
  await assert.rejects(
    withRetry(() => {
      otherAttempts += 1;
      return Promise.reject(new Error("boom"));
    }, 3),
    /boom/,
  );
  assert.equal(otherAttempts, 1);

  let flakyAttempts = 0;
  const recovered = await withRetry(() => {
    flakyAttempts += 1;
    return flakyAttempts === 1 ? Promise.reject(rateLimited) : Promise.resolve("recovered");
  }, 3);
  assert.equal(recovered, "recovered");
  assert.equal(flakyAttempts, 2);
});

test("withRetry never runs more than the concurrency cap at once, even for later arrivals", async () => {
  let inside = 0;
  let maxInside = 0;
  const task = (ms: number) =>
    withRetry(async () => {
      inside += 1;
      maxInside = Math.max(maxInside, inside);
      await new Promise((r) => setTimeout(r, ms));
      inside -= 1;
      return "done";
    });

  // First wave: 8 tasks against a cap of 4, so several go through the waiter
  // queue. A second wave arrives while woken waiters are still running: if a
  // woken waiter does not take over the released slot in the counter, the
  // newcomers see a free slot that is not really free and breach the cap.
  const firstWave = Array.from({ length: 8 }, () => task(600));
  await new Promise((r) => setTimeout(r, 1100));
  const secondWave = Array.from({ length: 4 }, () => task(600));

  const results = await Promise.all([...firstWave, ...secondWave]);
  assert.deepEqual(results, Array(12).fill("done"));
  assert.ok(maxInside <= 4, `concurrency cap breached: ${maxInside} concurrent upstream calls`);
  assert.ok(maxInside >= 2, `expected real parallelism, saw max ${maxInside}`);
});

test("withRetry wraps the throttle queue wait in a yahoo.throttle span", () => {
  const source = readFileSync(new URL("../src/lib/http-cache.ts", import.meta.url), "utf8");
  assert.match(
    source,
    /withSpan\(\s*"yahoo\.throttle",\s*\{ "olantis\.provider": "yahoo", "olantis\.operation": "throttle" \},\s*\(\) => acquire\(\)/,
  );
});

test("withRetry releases its throttle slot during a rate-limit backoff", async () => {
  const limited = Object.assign(new Error("429 Too Many Requests"), { retryAfterMs: 600 });
  const attempts = [0, 0, 0, 0];
  let entered = 0;
  let openGate = () => {};
  const gate = new Promise<void>((resolve) => {
    openGate = resolve;
  });
  const blockers = attempts.map((_, index) =>
    withRetry(async () => {
      attempts[index] += 1;
      if (attempts[index] === 1) {
        entered += 1;
        if (entered === 4) openGate();
        await gate;
        throw limited;
      }
      return `retry-${index}`;
    }, 2),
  );
  await gate;
  // Let the four failing attempts enter their backoff sleep.
  await new Promise((resolve) => setTimeout(resolve, 0));
  const started = Date.now();
  const result = await withRetry(() => Promise.resolve("fast"), 1);
  const elapsed = Date.now() - started;
  assert.equal(result, "fast");
  assert.ok(elapsed < 400, `queued call waited ${elapsed}ms behind a rate-limit backoff`);
  assert.deepEqual(await Promise.all(blockers), ["retry-0", "retry-1", "retry-2", "retry-3"]);
});

// NOTE: this test must stay LAST in the file. It stubs Date.now() a day ahead,
// which poisons the module-level request-spacing clock (`lastStart`) for any
// later real-time acquire in this process.
test("cached() falls back to stale on error only when allowed and within the hard TTL", async () => {
  const realNow = Date.now;
  const t0 = realNow();
  let now = t0;
  mock.method(Date, "now", () => now);
  try {
    setCachedEntry("quote", "t6-ERR-A", "stale-value");
    now = t0 + 5 * 60_000; // soft-stale, hard-fresh
    const failing = (): Promise<string> => Promise.reject(new Error("upstream down"));
    // allowStaleOnError defaults to true: stale value served (immediately).
    assert.equal(await cached("quote", "t6-ERR-A", failing), "stale-value");
    // Let the background refresh settle so the next call starts its own fetch
    // instead of joining the stale-ok caller's in-flight refresh.
    await new Promise((r) => setTimeout(r, 10));
    // Explicitly disallowed: the error propagates.
    await assert.rejects(
      cached("quote", "t6-ERR-A", failing, { allowStaleOnError: false }),
      /upstream down/,
    );

    // Past the 24h hard TTL the stale value must never be served.
    now = t0;
    setCachedEntry("quote", "t6-ERR-B", "ancient");
    now = t0 + 25 * 60 * 60_000;
    await assert.rejects(cached("quote", "t6-ERR-B", failing), /upstream down/);
  } finally {
    mock.restoreAll();
  }
});
