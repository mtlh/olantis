import { paletteColorAt } from "./colors.ts";
import { pctOf, todayISODate } from "./format.ts";

/** Last-resort goal colour when the user palette is empty. */
export const GOAL_FALLBACK_COLOR = "#34d399";

export type GoalLike = {
  id: string;
  name: string;
  targetValue: number;
  targetDate: string;
};

export type GoalStats = {
  progress: number;
  remaining: number;
  daysLeft: number;
  monthlyPace: number;
  reached: boolean;
};

export function sortGoals<T extends GoalLike>(goals: readonly T[]): T[] {
  return [...goals].sort(
    (a, b) => a.targetDate.localeCompare(b.targetDate) || a.name.localeCompare(b.name),
  );
}

export function defaultTargetDate(now: Date = new Date()): string {
  const date = new Date(now.getTime());
  date.setUTCFullYear(date.getUTCFullYear() + 1);
  return date.toISOString().slice(0, 10);
}

export function formatGoalDate(iso: string, dateFormat: string): string {
  const date = new Date(`${iso}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString(dateFormat, { day: "numeric", month: "short", year: "numeric" });
}

export function goalColorFor(palette: ReadonlyArray<{ value: string }>, index: number): string {
  return paletteColorAt(palette, index, GOAL_FALLBACK_COLOR);
}

export function goalStats(
  goal: GoalLike,
  currentValue: number,
  today: string = todayISODate(),
): GoalStats {
  const progress = pctOf(currentValue, goal.targetValue);
  const remaining = Math.max(0, goal.targetValue - currentValue);
  const daysLeft = Math.max(
    0,
    Math.ceil(
      (new Date(`${goal.targetDate}T00:00:00`).getTime() -
        new Date(`${today}T00:00:00`).getTime()) /
        86400000,
    ),
  );
  const monthsLeft = Math.max(daysLeft / 30.4375, 1 / 30.4375);
  return {
    progress,
    remaining,
    daysLeft,
    monthlyPace: remaining / monthsLeft,
    reached: remaining === 0,
  };
}
