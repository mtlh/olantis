import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { windowSeries } from "../src/lib/snapshot-window.ts";

const FIXED_NOW = Date.UTC(2026, 9, 15, 12, 0, 0); // 2026-10-15

function daysAgo(days: number): string {
  return new Date(FIXED_NOW - days * 86400000).toISOString().slice(0, 10);
}

function withFixedNow(fn: () => void): void {
  mock.method(Date, "now", () => FIXED_NOW);
  try {
    fn();
  } finally {
    mock.restoreAll();
  }
}

test("windowSeries keeps empty and single-point series intact", () => {
  withFixedNow(() => {
    assert.deepEqual(windowSeries([]), []);
    const single = [{ date: "2020-01-01", value: 7 }];
    assert.deepEqual(windowSeries(single), single);
  });
});

test("windowSeries keeps recent points daily, sorts, and does not mutate input", () => {
  withFixedNow(() => {
    const input = [
      { date: daysAgo(2), value: 3 },
      { date: daysAgo(10), value: 2 },
      { date: daysAgo(1), value: 4 },
    ];
    const snapshot = [...input];
    const out = windowSeries(input);
    assert.deepEqual(out.map((p) => p.value), [2, 3, 4]);
    assert.deepEqual(input, snapshot);
  });
});

test("windowSeries downsamples older points to the last point of each ISO week", () => {
  withFixedNow(() => {
    // 2026-01-05 is a Monday; Jan 7 (Wed) and Jan 11 (Sun) share its week.
    const input = [
      { date: "2026-01-07", value: 2 },
      { date: "2026-01-05", value: 1 },
      { date: "2026-01-11", value: 3 },
      { date: "2026-01-12", value: 4 },
    ];
    assert.deepEqual(windowSeries(input), [
      { date: "2026-01-11", value: 3 },
      { date: "2026-01-12", value: 4 },
    ]);
  });
});

test("windowSeries keeps the point exactly at the 92-day cutoff as recent", () => {
  withFixedNow(() => {
    // Cutoff week (Mon 2026-07-13 .. Sun 2026-07-19): the point before the
    // cutoff is the week's older representative, the boundary point and the
    // later one are recent and both kept. If the boundary were weekly
    // instead, the pre-cutoff point would be collapsed away.
    const input = [
      { date: "2026-07-13", value: 1 },
      { date: "2026-07-15", value: 2 },
      { date: "2026-07-17", value: 3 },
    ];
    assert.equal(daysAgo(92), "2026-07-15");
    assert.deepEqual(windowSeries(input).map((p) => p.value), [1, 2, 3]);
  });
});

test("windowSeries dedupes by date keeping the first, and survives invalid dates", () => {
  withFixedNow(() => {
    const dup = [
      { date: daysAgo(3), value: 1 },
      { date: daysAgo(3), value: 2 },
    ];
    assert.deepEqual(windowSeries(dup), [{ date: daysAgo(3), value: 1 }]);

    const withInvalid = [
      { date: "1999-13-40", value: 9 },
      { date: daysAgo(1), value: 5 },
    ];
    assert.deepEqual(windowSeries(withInvalid).map((p) => p.value), [9, 5]);
  });
});
