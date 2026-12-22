"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import type { VariantProps } from "class-variance-authority";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/api-client";

type DemoButtonProps = VariantProps<typeof buttonVariants> & {
  className?: string;
  label?: string;
  pendingLabel?: string;
  slowLabel?: string;
  /** The hero button carries the arrow; the quieter in-page links do not. */
  showArrow?: boolean;
};

/** How long to wait before the pending copy admits the seed is taking a while. */
const SLOW_AFTER_MS = 3_000;

/**
 * The one-click demo entry point.
 *
 * `/api/demo` has to seed a throwaway tenant before it can redirect, which
 * takes a noticeable moment on a cold database. Two things keep that wait
 * from feeling broken:
 *
 *  - Intent warm-up: hovering, focusing or pressing the button starts the
 *    seed (`/api/demo?warm=1`, which sets the session cookie without
 *    redirecting), so by the time the click lands the seeding is usually
 *    already done and the click is just a navigation to /dashboard.
 *  - Honest pending state: the button locks itself the instant it is
 *    clicked and swaps to a spinner; if the seed drags (cold database),
 *    the copy escalates instead of sitting on one label forever.
 *
 * Without a warm-up in flight the click keeps the plain-anchor behaviour
 * (full navigation to `/api/demo`), so no-JS and pre-hydration clicks work.
 */
export function DemoButton({
  className,
  label = "Try demo",
  pendingLabel = "Setting up demo…",
  slowLabel = "Still setting up your demo…",
  showArrow = true,
  variant,
  size,
}: DemoButtonProps) {
  const [pending, setPending] = useState(false);
  const [slow, setSlow] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stageTimers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  // Resolves true once the demo tenant is seeded (warm-up fetch), false if
  // that fetch failed — in which case the click falls back to the server
  // navigation so its error handling still applies.
  const warmRef = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    // A back/forward restore brings the page back with the pending flag still
    // set, and an aborted navigation never fires a fresh load.
    const unlock = () => {
      setPending(false);
      setSlow(false);
      for (const timer of stageTimers.current) clearTimeout(timer);
      stageTimers.current = [];
    };
    window.addEventListener("pageshow", unlock);
    return () => window.removeEventListener("pageshow", unlock);
  }, []);

  useEffect(() => {
    if (!pending) return;
    // Safety net so a cancelled navigation (Esc, dead network) cannot leave the
    // button stuck in its pending state for the life of the page.
    resetTimer.current = setTimeout(() => setPending(false), 20_000);
    return () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    };
  }, [pending]);

  const warm = () => {
    warmRef.current ??= apiFetch("/api/demo?warm=1", { headers: { Accept: "application/json" } })
      .then((res) => res.ok)
      .catch(() => false)
      .then((ok) => {
        if (!ok) warmRef.current = null;
        return ok;
      });
    return warmRef.current;
  };

  const startPending = () => {
    setSlow(false);
    setPending(true);
    for (const timer of stageTimers.current) clearTimeout(timer);
    stageTimers.current = [setTimeout(() => setSlow(true), SLOW_AFTER_MS)];
  };

  return (
    <a
      href="/api/demo"
      aria-busy={pending}
      aria-disabled={pending}
      onMouseEnter={warm}
      onFocus={warm}
      onPointerDown={warm}
      onClick={(event) => {
        if (pending) {
          event.preventDefault();
          return;
        }
        const warmed = warmRef.current;
        if (!warmed) {
          // No warm-up in flight: let the anchor navigate as before.
          startPending();
          return;
        }
        event.preventDefault();
        startPending();
        void warmed.then((ok) => {
          window.location.assign(ok ? "/dashboard" : "/api/demo");
        });
      }}
      className={cn(buttonVariants({ variant, size }), pending && "pointer-events-none", className)}
    >
      {pending ? (
        <>
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
          <span aria-live="polite">{slow ? slowLabel : pendingLabel}</span>
        </>
      ) : (
        <>
          {label}
          {showArrow && <ArrowRight className="w-4 h-4" />}
        </>
      )}
    </a>
  );
}
