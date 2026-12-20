import assert from "node:assert/strict";
import test from "node:test";
import nextConfig from "../next.config.ts";

test("every response carries the baseline security headers", async () => {
  assert.ok(nextConfig.headers, "next.config must define headers()");
  const rules = await nextConfig.headers();
  const global = rules.find((rule) => rule.source === "/(.*)");
  assert.ok(global, "missing catch-all header rule");
  const headers = new Map(global.headers.map((header) => [header.key.toLowerCase(), header.value]));

  assert.equal(headers.get("x-content-type-options"), "nosniff");
  assert.equal(headers.get("x-frame-options"), "DENY");
  assert.equal(headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.match(headers.get("permissions-policy") ?? "", /camera=\(\)/);
  assert.match(headers.get("strict-transport-security") ?? "", /max-age=\d+/);
  const csp = headers.get("content-security-policy") ?? "";
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'self'/);
});

test("the framework banner is switched off", () => {
  assert.equal(nextConfig.poweredByHeader, false);
});

test("cache rules stay scoped to the two stale-tolerant endpoints", async () => {
  const { headers } = nextConfig;
  assert.ok(headers);
  const rules = await headers();
  const cached = rules
    .filter((rule) => rule.headers.some((header) => header.key === "Cache-Control"))
    .map((rule) => rule.source);
  assert.deepEqual(cached.sort(), ["/api/fx", "/api/snapshots"]);
});
