"use client";

import { useEffect } from "react";

/**
 * Marks the browser has already been asked to fetch this session. Icon URLs are
 * stable for a given BRAND_ICON_VERSION, so one warm-up per session is enough.
 */
const warmed = new Set<string>();

const MAX_CONCURRENT = 4;
const queue: string[] = [];
let active = 0;

function pump() {
  while (active < MAX_CONCURRENT && queue.length) {
    const src = queue.shift();
    if (!src) return;
    if (warmed.has(src)) continue;

    warmed.add(src);
    active += 1;

    const image = new Image();
    image.decoding = "async";
    image.fetchPriority = "low";

    const done = () => {
      active -= 1;
      pump();
    };
    image.onload = done;
    image.onerror = done;
    image.src = src;
  }
}

/**
 * Warm the browser cache for marks that are not on screen yet: holdings inside
 * collapsed sidebar portfolios, other dashboard sections, and anything the user
 * can open from the current view. A low-priority queue keeps this from
 * competing with the marks the server already put in the HTML.
 */
export function warmBrandIcons(sources: Iterable<string>) {
  for (const src of sources) {
    if (src && !warmed.has(src)) queue.push(src);
  }
  pump();
}

type IconSubject = {
  provider?: string | null;
  symbol?: string | null;
  name?: string | null;
  exchange?: string | null;
  currency?: string | null;
};

type WarmupInput = {
  providers?: Array<{ id: string; name: string; icon?: string | null }>;
  portfolios?: Array<{ providerId?: string | null }>;
  holdings?: IconSubject[];
};

/**
 * Collects every mark the workspace can render and warms them once the page is
 * idle. Icons already in the HTML load eagerly on their own; this covers the
 * hidden ones, so expanding a portfolio or opening a view no longer starts the
 * remote lookup at that moment.
 */
function collectSources(
  { providers, portfolios, holdings }: WarmupInput,
  brandIconSrc: (subject: IconSubject) => string | null,
): string[] {
  const out = new Set<string>();
  const providerNames = new Map<string, string>();
  // A provider whose mark the user replaced never renders remote artwork, so
  // prefetching it would be a wasted request.
  const overridden = new Set<string>();

  for (const provider of providers ?? []) {
    if (provider.icon) {
      overridden.add(provider.id);
      continue;
    }
    providerNames.set(provider.id, provider.name);
    const src = brandIconSrc({ provider: provider.name });
    if (src) out.add(src);
  }
  for (const portfolio of portfolios ?? []) {
    const name =
      portfolio.providerId && !overridden.has(portfolio.providerId)
        ? providerNames.get(portfolio.providerId)
        : null;
    if (!name) continue;
    const src = brandIconSrc({ provider: name });
    if (src) out.add(src);
  }
  for (const holding of holdings ?? []) {
    const src = brandIconSrc(holding);
    if (src) out.add(src);
  }
  return [...out];
}

export function useBrandIconWarmup({ providers, portfolios, holdings }: WarmupInput) {
  useEffect(() => {
    let cancelled = false;
    // The brand table (~21KB of source data) only matters at idle, when the
    // warm-up runs. Importing it lazily keeps it out of the initial chunk that
    // first paint and hydration pay for; the marks still load on demand.
    const run = () => {
      if (cancelled) return;
      void import("@/lib/brands")
        .then(({ brandIconSrc }) => {
          if (!cancelled)
            warmBrandIcons(collectSources({ providers, portfolios, holdings }, brandIconSrc));
        })
        .catch(() => {});
    };

    const win = window as Omit<Window, "requestIdleCallback" | "cancelIdleCallback"> & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };

    const handle = win.requestIdleCallback?.(run, { timeout: 1500 });
    // Without an idle scheduler the fallback still stays out of the TTI quiet
    // window; the icons load on demand regardless, this only prefetches.
    const timer = handle === undefined ? window.setTimeout(run, 2000) : null;

    return () => {
      cancelled = true;
      if (handle !== undefined) win.cancelIdleCallback?.(handle);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [holdings, portfolios, providers]);
}
