"use client";

import { useSyncExternalStore } from "react";
import type { Goal } from "@/lib/store";

/**
 * Goals are shared by the page (editor) and the Goals sidebar panel (list +
 * focus + add). Bootstrap seeds the page; the page publishes every load/save
 * here so both views stay on one list without a syncing effect.
 */
let goals: Goal[] | null = null;
const listeners = new Set<() => void>();

function sameGoals(a: Goal[], b: Goal[]) {
  return (
    a.length === b.length &&
    a.every((goal, index) => {
      const other = b[index];
      return (
        goal.id === other.id &&
        goal.name === other.name &&
        goal.targetValue === other.targetValue &&
        goal.targetDate === other.targetDate
      );
    })
  );
}

function emit() {
  for (const listener of listeners) listener();
}

export function setStoredGoals(next: Goal[]) {
  if (goals !== null && sameGoals(goals, next)) return;
  goals = next;
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useStoredGoals(): Goal[] | null {
  return useSyncExternalStore(
    subscribe,
    () => goals,
    () => null,
  );
}
