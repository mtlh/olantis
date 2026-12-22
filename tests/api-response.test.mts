import assert from "node:assert/strict";
import test from "node:test";
import {
  badRequest,
  forbidden,
  jsonError,
  notFound,
  parseJsonBody,
  unauthorized,
} from "../src/lib/api-response.ts";

test("error helpers keep the { error } shape and status", async () => {
  const bad = badRequest("id required");
  assert.equal(bad.status, 400);
  assert.deepEqual(await bad.json(), { error: "id required" });

  assert.equal((await unauthorized().json()).error, "unauthorized");
  assert.equal(unauthorized().status, 401);
  assert.equal((await forbidden().json()).error, "forbidden");
  assert.equal(notFound("holding not found").status, 404);
  assert.deepEqual(await notFound("holding not found").json(), {
    error: "holding not found",
  });

  const limited = jsonError("daily limit", 429, { ok: false, skipped: 3 });
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), {
    ok: false,
    skipped: 3,
    error: "daily limit",
  });
});

test("parseJsonBody accepts a JSON object", async () => {
  const result = await parseJsonBody<{ name?: string }>(
    new Request("http://localhost/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Household" }),
    }),
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.body, { name: "Household" });
});

test("parseJsonBody rejects malformed JSON and non-object payloads as 400", async () => {
  for (const body of ["{not json", "null", "[]", '"text"']) {
    const result = await parseJsonBody(
      new Request("http://localhost/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      }),
    );
    assert.equal(result.ok, false);
    assert.equal(result.response.status, 400);
    assert.deepEqual(await result.response.json(), { error: "invalid body" });
  }
});
