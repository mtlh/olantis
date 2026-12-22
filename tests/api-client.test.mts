import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { ApiError, apiErrorMessage, apiFetch, apiJson } from "../src/lib/api-client.ts";

test("apiErrorMessage prefers a JSON error string and falls back to the raw body", () => {
  assert.equal(apiErrorMessage('{"error":"not found"}'), "not found");
  assert.equal(apiErrorMessage('{"error":""}'), '{"error":""}');
  assert.equal(apiErrorMessage("plain failure"), "plain failure");
  assert.equal(apiErrorMessage("", "fallback"), "fallback");
  assert.equal(apiErrorMessage("plain failure", "fallback"), "fallback");
});

test("apiFetch adds the JSON Content-Type but keeps an explicit header", async () => {
  const calls: Array<{ input: RequestInfo | URL; init: RequestInit | undefined }> = [];
  mock.method(globalThis, "fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ input, init });
    return Promise.resolve(new Response("{}", { status: 200 }));
  });
  try {
    await apiFetch("/api/accounts");
    const first = calls[0];
    assert.ok(first);
    const headers = new Headers(first.init?.headers);
    assert.equal(headers.get("Content-Type"), "application/json");

    await apiFetch("/api/accounts", { headers: { "Content-Type": "text/plain" } });
    const second = calls[1];
    assert.ok(second);
    assert.equal(new Headers(second.init?.headers).get("Content-Type"), "text/plain");
  } finally {
    mock.restoreAll();
  }
});

test("apiJson returns the parsed payload", async () => {
  mock.method(globalThis, "fetch", () => Promise.resolve(Response.json({ id: "abc" })));
  try {
    const data = await apiJson<{ id: string }>("/api/accounts", {
      method: "POST",
      body: JSON.stringify({ name: "Household" }),
    });
    assert.deepEqual(data, { id: "abc" });
  } finally {
    mock.restoreAll();
  }
});

test("apiJson throws the route's error message and status on !ok", async () => {
  mock.method(globalThis, "fetch", () =>
    Promise.resolve(Response.json({ error: "name must be 2-64 characters" }, { status: 400 })),
  );
  try {
    await assert.rejects(apiJson("/api/accounts", { method: "POST" }), (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.message, "name must be 2-64 characters");
      assert.equal(error.status, 400);
      return true;
    });
  } finally {
    mock.restoreAll();
  }
});

test("apiJson uses the fallback message when the error body has no JSON error", async () => {
  mock.method(globalThis, "fetch", () => Promise.resolve(new Response("", { status: 503 })));
  try {
    await assert.rejects(
      apiJson("/api/retirement", {
        method: "POST",
        body: "{}",
        fallbackErrorMessage: "Could not save your retirement plans",
      }),
      { message: "Could not save your retirement plans" },
    );
  } finally {
    mock.restoreAll();
  }
});
