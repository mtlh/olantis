import assert from "node:assert/strict";
import test from "node:test";
import {
  clientAddress,
  rateLimit,
  rateLimitBucketCount,
  rateLimited,
  resetRateLimits,
} from "../src/lib/rate-limit.ts";

test("allows a burst up to the limit, then rejects until the window resets", () => {
  resetRateLimits();
  const windowMs = 1_000;
  for (let i = 0; i < 3; i += 1) {
    const decision = rateLimit("k", 3, windowMs, 0);
    assert.equal(decision.allowed, true);
  }
  const blocked = rateLimit("k", 3, windowMs, 10);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.retryAfterSeconds, 1);

  // A new window starts once the old one expires.
  assert.equal(rateLimit("k", 3, windowMs, 1_000).allowed, true);
});

test("keys are independent", () => {
  resetRateLimits();
  assert.equal(rateLimit("a", 1, 1_000, 0).allowed, true);
  assert.equal(rateLimit("a", 1, 1_000, 0).allowed, false);
  assert.equal(rateLimit("b", 1, 1_000, 0).allowed, true);
});

test("a flood of unique keys stays memory-bounded", () => {
  resetRateLimits();
  for (let i = 0; i < 10_050; i += 1) rateLimit(`flood-${i}`, 1, 60_000, 0);
  assert.ok(rateLimitBucketCount() <= 10_000, `tracked ${rateLimitBucketCount()} buckets`);
});

test("identifies the caller from the proxy headers", () => {
  const withRealIp = new Request("https://example.test/", {
    headers: { "x-real-ip": "203.0.113.9", "x-forwarded-for": "10.0.0.1" },
  });
  assert.equal(clientAddress(withRealIp), "203.0.113.9");

  // Only the hop that reached the edge counts; a client can prepend anything.
  const forwardedOnly = new Request("https://example.test/", {
    headers: { "x-forwarded-for": "1.2.3.4, 198.51.100.7" },
  });
  assert.equal(clientAddress(forwardedOnly), "198.51.100.7");

  assert.equal(clientAddress(new Request("https://example.test/")), "unknown");
});

test("rateLimited returns a 429 with Retry-After once the budget is spent", async () => {
  resetRateLimits();
  const request = new Request("https://example.test/api/demo", {
    headers: { "x-real-ip": "203.0.113.11" },
  });
  assert.equal(rateLimited(request, { scope: "demo", limit: 2, windowMs: 60_000 }), null);
  assert.equal(rateLimited(request, { scope: "demo", limit: 2, windowMs: 60_000 }), null);

  const response = rateLimited(request, { scope: "demo", limit: 2, windowMs: 60_000 });
  assert.ok(response);
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "60");
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { error: "Too many requests", retryAfterSeconds: 60 });
});

test("an explicit key wins over the network address", () => {
  resetRateLimits();
  const request = new Request("https://example.test/api/quote", {
    headers: { "x-real-ip": "203.0.113.12" },
  });
  assert.equal(
    rateLimited(request, { scope: "quote", limit: 1, windowMs: 60_000, key: "user_a" }),
    null,
  );
  assert.ok(rateLimited(request, { scope: "quote", limit: 1, windowMs: 60_000, key: "user_a" }));
  // A different signed-in user behind the same address is unaffected.
  assert.equal(
    rateLimited(request, { scope: "quote", limit: 1, windowMs: 60_000, key: "user_b" }),
    null,
  );
});
