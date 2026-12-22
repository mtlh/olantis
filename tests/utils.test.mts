import assert from "node:assert/strict";
import test from "node:test";
import { bySortOrder, clamp, cn, sortedByOrder } from "../src/lib/utils.ts";

test("clamp keeps values inside the inclusive range", () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(14, 0, 10), 10);
  assert.equal(clamp(0, 0, 10), 0);
  assert.equal(clamp(10, 0, 10), 10);
  assert.equal(clamp(7, 7, 7), 7);
  assert.equal(clamp(-7, -10, -3), -7);
});

test("cn merges conditional classes and resolves Tailwind conflicts", () => {
  assert.equal(cn("px-2 py-1", "px-4"), "py-1 px-4");
  assert.equal(
    cn("text-sm", false, undefined, ["font-bold", { italic: true, underline: false }]),
    "text-sm font-bold italic",
  );
  assert.equal(cn(), "");
});

test("bySortOrder ascends by sortOrder and puts missing orders last", () => {
  const rows = [
    { id: "late", sortOrder: 3 },
    { id: "missing-null", sortOrder: null },
    { id: "first", sortOrder: 1 },
    { id: "missing-undefined" },
    { id: "second", sortOrder: 2 },
    { id: "same-order", sortOrder: 2 },
  ];
  const sorted = sortedByOrder(rows);
  assert.deepEqual(
    sorted.map((row) => row.id),
    ["first", "second", "same-order", "late", "missing-null", "missing-undefined"],
  );
  assert.equal(bySortOrder({ sortOrder: 1 }, { sortOrder: 2 }) < 0, true);
  assert.equal(bySortOrder({ sortOrder: 2 }, { sortOrder: 1 }) > 0, true);
  assert.equal(bySortOrder({ sortOrder: 1 }, { sortOrder: 1 }), 0);
  assert.equal(bySortOrder({ sortOrder: null }, {}), 0);
});

test("sortedByOrder returns a new array without mutating the input", () => {
  const rows = [
    { id: "a", sortOrder: 2 },
    { id: "b", sortOrder: 1 },
  ];
  const snapshot = rows.map((row) => ({ ...row }));
  const sorted = sortedByOrder(rows);
  assert.notEqual(sorted, rows);
  assert.deepEqual(rows, snapshot);
  assert.deepEqual(
    sorted.map((row) => row.id),
    ["b", "a"],
  );
});
