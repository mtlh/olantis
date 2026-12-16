"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const GOALS_PATH = "/goals";

function goalFromLocation(location: string): string | null {
  const [pathname, query = ""] = location.split("?");
  if (pathname !== GOALS_PATH) return null;
  return new URLSearchParams(query).get("goal");
}

// Mirrors useDashboardSelection: raw History API writes keep focus instant
// and update both the sidebar panel and the page without an RSC round trip.
let writtenLocation: string | null = null;
const listeners = new Set<() => void>();

function readBrowserLocation() {
  return `${window.location.pathname}${window.location.search}`;
}

function readWrittenLocation() {
  if (writtenLocation === null || readBrowserLocation() !== writtenLocation) return null;
  return writtenLocation;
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
  for (const listener of listeners) listener();
}

export function useGoalFocus() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routerLocation = searchParams.size > 0 ? `${pathname}?${searchParams}` : pathname;
  const written = useSyncExternalStore(subscribe, readWrittenLocation, () => null);
  const location = written !== null && pathname === GOALS_PATH ? written : routerLocation;
  const goalId = useMemo(() => goalFromLocation(location), [location]);

  const focusGoal = useCallback((id: string | null, mode: "push" | "replace" = "replace") => {
    const url = id ? `${GOALS_PATH}?goal=${encodeURIComponent(id)}` : GOALS_PATH;
    if (window.location.pathname !== GOALS_PATH) return;
    if (readBrowserLocation() === url) return;
    writeLocation(url, mode);
  }, []);

  return { goalId, focusGoal };
}
