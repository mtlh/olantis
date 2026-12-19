import assert from "node:assert/strict";
import test from "node:test";
import type { LogoSource } from "../src/lib/brands.ts";
import { createIconCache, iconSourceKey } from "../src/lib/icon-cache.ts";

const A: LogoSource = { src: "https://assets.example.test/a.png", label: "A" };
const B: LogoSource = { src: "https://assets.example.test/b.png", label: "B", allowWideMark: true };

test("iconSourceKey keys on ordered sources, tint and renderer version", () => {
  const key = iconSourceKey([A, B], "#123456", "11");
  assert.equal(key, iconSourceKey([{ ...A }, { ...B }], "#123456", "11"));
  assert.notEqual(key, iconSourceKey([B, A], "#123456", "11"));
  assert.notEqual(key, iconSourceKey([A, B], "#654321", "11"));
  assert.notEqual(key, iconSourceKey([A, B], "#123456", "12"));
  assert.notEqual(key, iconSourceKey([A, { ...B, allowWideMark: false }], "#123456", "11"));
  assert.equal(
    iconSourceKey([A], undefined, "11"),
    iconSourceKey([{ src: A.src, label: "Renamed" }], undefined, "11"),
  );
});

test("icon cache dedupes in-flight work and keeps successful marks", async () => {
  const cache = createIconCache<string>({ maxEntries: 10, negativeTtlMs: 20 });
  let calls = 0;
  const load = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return "logo";
  };
  const [first, second] = await Promise.all([cache.get("key", load), cache.get("key", load)]);
  assert.equal(first, "logo");
  assert.equal(second, "logo");
  assert.equal(calls, 1);
  assert.equal(await cache.get("key", load), "logo");
  assert.equal(calls, 1);
});

test("icon cache retries negative results after the negative TTL", async () => {
  const cache = createIconCache<string>({ maxEntries: 10, negativeTtlMs: 20 });
  let failures = 0;
  const failing = () => {
    failures += 1;
    return Promise.resolve(null);
  };
  assert.equal(await cache.get("key", failing), null);
  assert.equal(await cache.get("key", failing), null);
  assert.equal(failures, 1, "null should be cached briefly");

  await new Promise((resolve) => setTimeout(resolve, 35));
  assert.equal(await cache.get("key", failing), null);
  assert.equal(failures, 2, "expired null should be retried");

  let successes = 0;
  const succeeding = () => {
    successes += 1;
    return Promise.resolve("recovered");
  };
  assert.equal(await cache.get("recovered-key", succeeding), "recovered");
  assert.equal(await cache.get("recovered-key", succeeding), "recovered");
  assert.equal(successes, 1);
});

test("icon cache evicts the least-recently-used entry when full", async () => {
  const cache = createIconCache<string>({ maxEntries: 2, negativeTtlMs: 1000 });
  const counters = { a: 0, b: 0, c: 0 };
  const load = (key: keyof typeof counters) => () => {
    counters[key] += 1;
    return Promise.resolve(key);
  };
  await cache.get("a", load("a"));
  await new Promise((resolve) => setTimeout(resolve, 2));
  await cache.get("b", load("b"));
  await new Promise((resolve) => setTimeout(resolve, 2));
  await cache.get("b", load("b"));
  await new Promise((resolve) => setTimeout(resolve, 2));
  await cache.get("c", load("c"));
  assert.equal(await cache.get("b", load("b")), "b");
  assert.equal(counters.b, 1, "recently used entry should survive eviction");
  assert.equal(await cache.get("a", load("a")), "a");
  assert.equal(counters.a, 2, "oldest entry should have been evicted");
});
