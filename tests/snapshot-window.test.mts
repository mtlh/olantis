import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { DAILY_HISTORY_DAYS, isoWeekKey } from "../src/lib/backfill-series.ts";
import { valueChangeOverRange } from "../src/lib/format.ts";
import { snapshotWindowCutoff, windowSeries } from "../src/lib/snapshot-window.ts";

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
    assert.equal(daysAgo(DAILY_HISTORY_DAYS), "2023-07-03");
    const input = [
      { date: daysAgo(2), value: 3 },
      { date: daysAgo(DAILY_HISTORY_DAYS - 10), value: 2 },
      { date: daysAgo(1), value: 4 },
    ];
    const snapshot = [...input];
    const out = windowSeries(input);
    assert.deepEqual(
      out.map((p) => p.value),
      [2, 3, 4],
    );
    assert.deepEqual(input, snapshot);
  });
});

test("windowSeries downsamples older points to the last point of each ISO week", () => {
  withFixedNow(() => {
    // 2023-01-02 is a Monday; Jan 4 (Wed) and Jan 8 (Sun) share its ISO week.
    // Both are older than the ~3-year daily window in 2026.
    const input = [
      { date: "2023-01-04", value: 2 },
      { date: "2023-01-02", value: 1 },
      { date: "2023-01-08", value: 3 },
      { date: "2023-01-09", value: 4 },
    ];
    assert.deepEqual(windowSeries(input), [
      { date: "2023-01-08", value: 3 },
      { date: "2023-01-09", value: 4 },
    ]);
  });
});

test("windowSeries keeps the point exactly at the daily cutoff as recent", () => {
  withFixedNow(() => {
    // Cutoff is Mon 2023-07-03. The Friday before belongs to the older weekly
    // bucket, while the boundary point and the later one are recent and kept.
    // If the boundary were weekly too, the pre-cutoff point would be collapsed.
    const input = [
      { date: "2023-06-30", value: 1 },
      { date: "2023-07-03", value: 2 },
      { date: "2023-07-05", value: 3 },
    ];
    assert.deepEqual(
      windowSeries(input).map((p) => p.value),
      [1, 2, 3],
    );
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
    assert.deepEqual(
      windowSeries(withInvalid).map((p) => p.value),
      [9, 5],
    );
  });
});

test("snapshotWindowCutoff exposes the same daily boundary as windowSeries", () => {
  assert.equal(snapshotWindowCutoff(FIXED_NOW), daysAgo(DAILY_HISTORY_DAYS));
  assert.equal(snapshotWindowCutoff(FIXED_NOW), "2023-07-03");
});

test("SQL window selection matches windowSeries output and range baselines", () => {
  withFixedNow(() => {
    const cutoff = snapshotWindowCutoff(FIXED_NOW);
    assert.equal(cutoff, daysAgo(DAILY_HISTORY_DAYS));

    // ~5 years of daily closes, so both the daily window and the older weekly
    // tail are populated with multiple points per ISO week.
    const rows: Array<{ date: string; value: number }> = [];
    for (let i = 1825; i >= 0; i--) {
      rows.push({ date: daysAgo(i), value: 100 + (1825 - i) * 0.25 });
    }

    // Mirrors lib/snapshot-queries.ts: keep rows on/after the cutoff, plus the
    // latest row per ISO week from before it.
    const olderByWeek = new Map<string, { date: string; value: number }>();
    const recent: Array<{ date: string; value: number }> = [];
    for (const row of rows) {
      if (row.date >= cutoff) recent.push(row);
      else olderByWeek.set(isoWeekKey(row.date), row);
    }
    const sqlRows = [...olderByWeek.values(), ...recent].sort((a, b) =>
      a.date.localeCompare(b.date),
    );

    assert.ok(sqlRows.length < rows.length, "the SQL window must drop old daily rows");
    const expected = windowSeries(rows);
    const fromSqlWindow = windowSeries(sqlRows);
    assert.deepEqual(fromSqlWindow, expected);

    const current = rows[rows.length - 1].value;
    for (const range of ["1M", "3M", "1Y", "MAX"]) {
      assert.deepEqual(
        valueChangeOverRange(fromSqlWindow, range, current),
        valueChangeOverRange(expected, range, current),
        `${range} baseline must be unchanged`,
      );
    }
  });
});
