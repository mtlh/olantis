"use client";

import { useSyncExternalStore } from "react";

// Tailwind's `xl` breakpoint. The account tree is only mounted in the container
// that is actually visible, so a phone never renders a `display:none` copy.
const DESKTOP_LAYOUT_QUERY = "(min-width: 80rem)";

function subscribeDesktopLayout(listener: () => void) {
  const query = window.matchMedia(DESKTOP_LAYOUT_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

function readDesktopLayout() {
  return window.matchMedia(DESKTOP_LAYOUT_QUERY).matches;
}

export function useDesktopLayout() {
  // Assume desktop on the server so the xl layout hydrates without a flash;
  // narrower viewports drop the tree on the first client check.
  return useSyncExternalStore(subscribeDesktopLayout, readDesktopLayout, () => true);
}
