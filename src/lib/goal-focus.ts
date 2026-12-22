"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const GOALS_PATH = "/goals";
const EMPTY_IDS: ReadonlySet<string> = new Set();

function goalFromLocation(location: string): string | null {
  const [pathname, query = ""] = location.split("?");
  if (pathname !== GOALS_PATH) return null;
  return new URLSearchParams(query).get("goal");
}

// Mirrors useDashboardSelection: raw History API writes keep focus instant
// and update both the sidebar panel and the page without an RSC round trip.
let writtenLocation: string | null = null;
// Null until the user toggles a goal in this session, so a `?goal=` deep link
// starts as a solo view of that goal until the user changes it.
let hiddenOverride: ReadonlySet<string> | null = null;
const listeners = new Set<() => void>();

function readBrowserLocation() {
  return `${window.location.pathname}${window.location.search}`;
}

function readWrittenLocation() {
  if (writtenLocation === null || readBrowserLocation() !== writtenLocation) return null;
  return writtenLocation;
}

function readHiddenOverride() {
  return hiddenOverride;
}

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

function writeLocation(url: string, mode: "push" | "replace") {
  if (mode === "push") window.history.pushState(window.history.state, "", url);
  else window.history.replaceState(window.history.state, "", url);
  writtenLocation = url;
  notify();
}

function clearGoalParam() {
  if (window.location.pathname !== GOALS_PATH) return;
  if (readBrowserLocation() === GOALS_PATH) return;
  writeLocation(GOALS_PATH, "replace");
}

function setHiddenOverride(next: ReadonlySet<string> | null) {
  hiddenOverride = next;
  notify();
}

export function useGoalVisibility(goalIds: readonly string[]) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routerLocation = searchParams.size > 0 ? `${pathname}?${searchParams}` : pathname;
  const written = useSyncExternalStore(subscribe, readWrittenLocation, () => null);
  const override = useSyncExternalStore(subscribe, readHiddenOverride, () => null);
  const location = written !== null && pathname === GOALS_PATH ? written : routerLocation;
  const pinnedGoalId = useMemo(() => goalFromLocation(location), [location]);
  const hiddenGoalIds = useMemo(() => {
    if (override !== null) return override;
    if (!pinnedGoalId || !goalIds.includes(pinnedGoalId)) return EMPTY_IDS;
    return new Set(goalIds.filter((id) => id !== pinnedGoalId));
  }, [goalIds, override, pinnedGoalId]);

  const toggleGoal = useCallback(
    (id: string) => {
      const next = new Set(hiddenGoalIds);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setHiddenOverride(next);
      clearGoalParam();
    },
    [hiddenGoalIds],
  );

  const showAllGoals = useCallback(() => {
    setHiddenOverride(new Set());
    clearGoalParam();
  }, []);

  const forgetGoal = useCallback(
    (id: string) => {
      if (hiddenGoalIds.has(id)) {
        const next = new Set(hiddenGoalIds);
        next.delete(id);
        setHiddenOverride(next);
      }
      if (pinnedGoalId === id) clearGoalParam();
    },
    [hiddenGoalIds, pinnedGoalId],
  );

  return { hiddenGoalIds, toggleGoal, showAllGoals, forgetGoal };
}
