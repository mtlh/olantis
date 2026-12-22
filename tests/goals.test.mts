import assert from "node:assert/strict";
import test from "node:test";
import {
  GOAL_FALLBACK_COLOR,
  defaultTargetDate,
  formatGoalDate,
  goalColorFor,
  goalStats,
  sortGoals,
} from "../src/lib/goals.ts";

test("sortGoals orders by target date then name without mutating the input", () => {
  const goals = [
    { id: "late", name: "Late", targetValue: 100, targetDate: "2027-01-01" },
    { id: "z", name: "Zebra", targetValue: 100, targetDate: "2026-06-01" },
    { id: "a", name: "Alpha", targetValue: 100, targetDate: "2026-06-01" },
  ];
  const sorted = sortGoals(goals);
  assert.deepEqual(
    sorted.map((goal) => goal.id),
    ["a", "z", "late"],
  );
  assert.deepEqual(
    goals.map((goal) => goal.id),
    ["late", "z", "a"],
  );
  assert.notEqual(sorted, goals);
});

test("formatGoalDate matches toLocaleDateString and passes invalid input through", () => {
  const expected = new Date("2026-01-05T00:00:00").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  assert.equal(formatGoalDate("2026-01-05", "en-GB"), expected);
  assert.equal(formatGoalDate("2026-01-05", "en-GB"), "5 Jan 2026");
  assert.equal(formatGoalDate("2026-01-05", "en-US"), "Jan 5, 2026");
  assert.equal(formatGoalDate("nope", "en-GB"), "nope");
});

test("defaultTargetDate adds one UTC year and returns an ISO day", () => {
  assert.equal(defaultTargetDate(new Date(Date.UTC(2026, 0, 15, 12, 30))), "2027-01-15");
  assert.equal(defaultTargetDate(new Date(Date.UTC(2026, 11, 31, 23, 59))), "2027-12-31");
});

test("goalStats computes progress, remaining days and monthly pace", () => {
  const stats = goalStats(
    { id: "g", name: "House", targetValue: 10_000, targetDate: "2026-01-31" },
    2_500,
    "2026-01-01",
  );
  assert.equal(stats.progress, 25);
  assert.equal(stats.remaining, 7_500);
  assert.equal(stats.daysLeft, 30);
  assert.equal(stats.monthlyPace, 7_500 / (30 / 30.4375));
  assert.equal(stats.reached, false);
});

test("goalStats clamps past target dates and reports reached goals", () => {
  const overdue = goalStats(
    { id: "g", name: "House", targetValue: 10_000, targetDate: "2025-12-01" },
    7_500,
    "2026-01-01",
  );
  assert.equal(overdue.daysLeft, 0);
  assert.equal(overdue.monthlyPace, 2_500 / (1 / 30.4375));
  assert.equal(overdue.reached, false);

  const reached = goalStats(
    { id: "g", name: "House", targetValue: 10_000, targetDate: "2026-01-31" },
    12_000,
    "2026-01-01",
  );
  assert.equal(reached.progress, 120);
  assert.equal(reached.remaining, 0);
  assert.equal(reached.monthlyPace, 0);
  assert.equal(reached.reached, true);
});

test("goalColorFor wraps the palette and falls back for empty or negative indexes", () => {
  const palette = [{ value: "#111111" }, { value: "#222222" }];
  assert.equal(goalColorFor(palette, 0), "#111111");
  assert.equal(goalColorFor(palette, 3), "#222222");
  assert.equal(goalColorFor([], 0), GOAL_FALLBACK_COLOR);
  assert.equal(goalColorFor(palette, -1), GOAL_FALLBACK_COLOR);
});
