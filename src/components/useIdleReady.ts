"use client";

import { useSyncExternalStore } from "react";

/**
 * True once the browser first reports an idle period after mount (with a
 * timeout fallback so busy pages still converge). Non-critical work — the
 * deployment watcher chunk, the Recharts bundle — gates on this so it loads
 * into genuinely idle slots instead of competing with first paint and
 * hydration, while still arriving promptly for real users.
 *
 * Page-level singleton: one idle callback serves every subscriber, and the
 * flag never resets (idle-ness is a property of the loads already done).
 */
let idleReady = false;
let scheduled = false;
const listeners = new Set<() => void>();

function fireIdle() {
  scheduled = false;
  idleReady = true;
  for (const listener of listeners) listener();
}

function scheduleIdle() {
  if (scheduled || idleReady) return;
  scheduled = true;
  const win = window as Omit<Window, "requestIdleCallback"> & {
    requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  };
  // Without an idle scheduler the fallback still waits a beat past mount;
  // the gated work is non-critical either way.
  if (win.requestIdleCallback) win.requestIdleCallback(fireIdle, { timeout: 2_000 });
  else window.setTimeout(fireIdle, 1_000);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  scheduleIdle();
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): boolean {
  return idleReady;
}

function getServerSnapshot(): boolean {
  return false;
}

export function useIdleReady(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
