import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { serverError } from "../src/lib/api-error.ts";

test("returns only a generic message and logs the cause", async () => {
  const logged: unknown[][] = [];
  const errorSpy = mock.method(console, "error", (...args: unknown[]) => {
    logged.push(args);
  });
  try {
    const response = serverError("holdings:list", new Error('relation "holdings" does not exist'));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "Request failed" });
    assert.equal(errorSpy.mock.callCount(), 1);
    assert.match(String(logged[0]?.[0]), /relation "holdings" does not exist/);
  } finally {
    mock.restoreAll();
  }
});

test("keeps an explicit status, message and extra body fields", async () => {
  const errorSpy = mock.method(console, "error", () => {});
  try {
    const response = serverError("snapshots:backfill", new Error("boom"), {
      message: "History backfill failed",
      status: 503,
      extra: { ok: false },
    });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { ok: false, error: "History backfill failed" });
    assert.equal(errorSpy.mock.callCount(), 1);
  } finally {
    mock.restoreAll();
  }
});

test("truncates very long messages in the log", () => {
  const logged: unknown[][] = [];
  mock.method(console, "error", (...args: unknown[]) => {
    logged.push(args);
  });
  try {
    serverError("db", new Error("x".repeat(5_000)));
    const line = String(logged[0]?.[0]);
    assert.ok(line.length < 500, `log line was ${line.length} characters`);
  } finally {
    mock.restoreAll();
  }
});
