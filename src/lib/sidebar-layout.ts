"use client";

import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { clamp } from "@/lib/utils";

/**
 * The sidebar's persisted layout (width + collapsed rail), shared by the
 * Sidebar itself and by the Dashboard's placeholder shell. The placeholder
 * must occupy exactly the width the real sidebar will take — including a
 * returning user's stored choice — or mounting the deferred sidebar would
 * shift the whole workspace sideways.
 *
 * A collapsed rail keeps navigation one click away without stealing width from
 * the charts. The choice is remembered per device, like the sidebar width.
 */
export const SIDEBAR_WIDTH_KEY = "olantis.sidebar-width";
export const SIDEBAR_COLLAPSED_KEY = "olantis.sidebar-collapsed";
export const SIDEBAR_DEFAULT_WIDTH = 360;
export const SIDEBAR_MIN_WIDTH = 280;
export const SIDEBAR_MAX_WIDTH = 560;
export const SIDEBAR_COLLAPSED_WIDTH = 68;

export function clampSidebarWidth(value: number) {
  return clamp(Math.round(value), SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH);
}

// A tiny external store so the stored width can be read during hydration without
// a mount effect (and so other tabs on the same device stay in sync).
const sidebarWidthListeners = new Set<() => void>();

function readStoredSidebarWidth() {
  try {
    const stored = Number(window.localStorage.getItem(SIDEBAR_WIDTH_KEY));
    if (Number.isFinite(stored) && stored > 0) {
      // Keep the sidebar from dominating a narrower laptop screen.
      return clampSidebarWidth(Math.min(stored, Math.round(window.innerWidth * 0.45)));
    }
  } catch {
    // Storage can be unavailable (private mode / blocked cookies).
  }
  return SIDEBAR_DEFAULT_WIDTH;
}

function subscribeSidebarWidth(listener: () => void) {
  sidebarWidthListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    sidebarWidthListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function writeStoredSidebarWidth(width: number) {
  try {
    window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(clampSidebarWidth(width)));
  } catch {
    // Resizing still works for this session when storage is unavailable.
  }
  sidebarWidthListeners.forEach((listener) => listener());
}

export function useSidebarWidth() {
  const storedWidth = useSyncExternalStore(
    subscribeSidebarWidth,
    readStoredSidebarWidth,
    () => SIDEBAR_DEFAULT_WIDTH,
  );
  const [overrideWidth, setOverrideWidth] = useState<number | null>(null);
  const width = overrideWidth ?? storedWidth;
  // The resize drag reads/writes this ref directly (and paints width onto the
  // aside's style between commits). applyWidth keeps it in sync synchronously
  // during a drag; persistWidth below writes the rendered width, so an external
  // change (another tab) is never overwritten by a stale ref.
  const widthRef = useRef(width);

  const applyWidth = useCallback((next: number) => {
    const clamped = clampSidebarWidth(next);
    widthRef.current = clamped;
    setOverrideWidth(clamped);
  }, []);

  const persistWidth = useCallback(() => {
    writeStoredSidebarWidth(width);
  }, [width]);

  return { width, widthRef, applyWidth, persistWidth };
}

const sidebarCollapsedListeners = new Set<() => void>();

function readStoredSidebarCollapsed() {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribeSidebarCollapsed(listener: () => void) {
  sidebarCollapsedListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    sidebarCollapsedListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function writeStoredSidebarCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    // The toggle still works for this session when storage is unavailable.
  }
  sidebarCollapsedListeners.forEach((listener) => listener());
}

export function useSidebarCollapsed() {
  const collapsed = useSyncExternalStore(
    subscribeSidebarCollapsed,
    readStoredSidebarCollapsed,
    () => false,
  );
  const setCollapsed = useCallback((next: boolean) => writeStoredSidebarCollapsed(next), []);
  return { collapsed, setCollapsed };
}
