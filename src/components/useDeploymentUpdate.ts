"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  CHUNK_RELOAD_KEY_PREFIX,
  DISMISSED_DEPLOYMENT_KEY,
  EVENT_THROTTLE_MS,
  FIRST_POLL_MS,
  POLL_MS,
  compareUrl,
  isChunkLoadFailure,
  isUpdateAvailable,
  nextPollDelayMs,
  parseCompareNotes,
  parseVersionPayload,
  readCommitSha,
  type DeploymentInfo,
} from "@/lib/deployment";
import { readDesktopChanges, type DesktopUpdate } from "@/components/useDesktopChanges";

export type DeploymentUpdateState = {
  target: DeploymentInfo;
  /** Changelog lines for the update: the deployment's own commit lines first,
   * replaced by the fuller between-commits list once that read lands. */
  notes: string[];
  /** A newer desktop shell build, when the Electron bridge offers one. */
  desktopUpdate: DesktopUpdate | null;
};

/**
 * The identity of the deployment that served this page, set by the banner
 * from the server-rendered props. Constant for the life of the page (a reload
 * is the only way it changes), which is what makes the module-level watcher
 * below safe without an effect syncing it.
 */
let currentDeployment: { deploymentId: string | null; commitSha: string | null } = {
  deploymentId: null,
  commitSha: null,
};

export function setCurrentDeployment(info: {
  deploymentId: string | null;
  commitSha: string | null;
}): void {
  currentDeployment = info;
}

let snapshot: DeploymentUpdateState | null = null;
const listeners = new Set<() => void>();

let timer: ReturnType<typeof setTimeout> | null = null;
let failures = 0;
let lastCheckedAt = 0;
let inFlight: Promise<void> | null = null;
let chunkReloading = false;
let enrichedFor: string | null = null;
const changelogCache = new Map<string, Promise<string[]>>();

function setSnapshot(next: DeploymentUpdateState | null): void {
  if (next === snapshot) return;
  snapshot = next;
  for (const listener of listeners) listener();
}

function readDismissedDeployment(): string | null {
  try {
    return window.sessionStorage.getItem(DISMISSED_DEPLOYMENT_KEY);
  } catch {
    return null;
  }
}

function schedule(delayMs: number): void {
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    // A hidden tab gains nothing from polling; the visibility handler runs
    // an immediate check when the user actually comes back.
    if (document.visibilityState === "hidden") {
      schedule(POLL_MS);
      return;
    }
    void runCheck("interval");
  }, delayMs);
}

/** The between-commits changelog, fetched once per deployment pair per tab. */
function fetchChangelog(fromSha: string, toSha: string): Promise<string[]> {
  const key = `${fromSha}...${toSha}`;
  const cached = changelogCache.get(key);
  if (cached) return cached;
  const pending = (async () => {
    try {
      const response = await fetch(compareUrl(fromSha, toSha), {
        headers: { Accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) return [];
      return parseCompareNotes((await response.json()) as unknown);
    } catch {
      return [];
    }
  })();
  changelogCache.set(key, pending);
  return pending;
}

/**
 * The one-off enrichments for a newly spotted deployment: the fuller
 * changelog, and — inside the desktop shell only — whether the shell itself
 * changed enough to offer its installer. Runs at most once per target
 * deployment, so neither GitHub nor the bridge feels the poll cadence.
 */
function enrich(target: DeploymentInfo): void {
  const targetId = target.deploymentId;
  if (targetId === null || enrichedFor === targetId) return;
  enrichedFor = targetId;
  const fromSha = readCommitSha(currentDeployment.commitSha);
  const toSha = readCommitSha(target.commitSha);
  void (async () => {
    const jobs: Array<Promise<void>> = [];
    if (fromSha !== null && toSha !== null && fromSha !== toSha) {
      jobs.push(
        fetchChangelog(fromSha, toSha).then((notes) => {
          if (notes.length === 0) return;
          const showing = snapshot;
          if (showing?.target.deploymentId === targetId) {
            setSnapshot({ ...showing, notes });
          }
        }),
      );
    }
    jobs.push(
      readDesktopChanges().then((payload) => {
        const update = payload?.update ?? null;
        if (update === null) return;
        const showing = snapshot;
        if (showing?.target.deploymentId === targetId) {
          setSnapshot({ ...showing, desktopUpdate: update });
        }
      }),
    );
    await Promise.allSettled(jobs);
  })();
}

type CheckReason = "interval" | "event";

async function fetchLatestDeployment(): Promise<DeploymentInfo> {
  const response = await fetch("/api/version", {
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`version check failed: ${response.status}`);
  const payload = parseVersionPayload((await response.json()) as unknown);
  if (payload === null) throw new Error("version check returned no deployment");
  return payload;
}

function applyLatest(latest: DeploymentInfo): void {
  const targetId = latest.deploymentId;
  if (!isUpdateAvailable(currentDeployment.deploymentId, targetId)) {
    // The server rolled back to (or forward past) this tab's deployment:
    // a banner for a deployment nobody serves any more would be a lie.
    setSnapshot(null);
    return;
  }
  if (targetId === null) return;
  if (snapshot?.target.deploymentId === targetId) return;
  if (readDismissedDeployment() === targetId) {
    setSnapshot(null);
    return;
  }
  setSnapshot({ target: latest, notes: latest.notes, desktopUpdate: null });
  enrich(latest);
}

function runCheck(reason: CheckReason): Promise<void> {
  if (inFlight) return inFlight;
  if (currentDeployment.deploymentId === null) return Promise.resolve();
  if (reason === "event" && Date.now() - lastCheckedAt < EVENT_THROTTLE_MS) {
    return Promise.resolve();
  }
  inFlight = (async () => {
    try {
      const latest = await fetchLatestDeployment();
      failures = 0;
      lastCheckedAt = Date.now();
      applyLatest(latest);
    } catch {
      failures += 1;
      lastCheckedAt = Date.now();
    } finally {
      inFlight = null;
      if (listeners.size > 0) {
        schedule(nextPollDelayMs(snapshot !== null, failures));
      }
    }
  })();
  return inFlight;
}

/**
 * A stale tab that just failed to load a chunk is already broken; the only
 * question is whether a reload fixes it. One guarded reload per deployment
 * per tab, confirmed against `/api/version` when that read answers.
 */
async function recoverFromChunkFailure(): Promise<void> {
  if (chunkReloading || currentDeployment.deploymentId === null) return;
  const guardKey = `${CHUNK_RELOAD_KEY_PREFIX}${currentDeployment.deploymentId}`;
  try {
    if (window.sessionStorage.getItem(guardKey) !== null) return;
  } catch {
    // Storage unavailable (private mode): fall through, the reload below is
    // still this tab's only recovery and the page changes identity after it.
  }
  chunkReloading = true;
  let mismatch = true;
  try {
    const latest = await fetchLatestDeployment();
    mismatch = isUpdateAvailable(currentDeployment.deploymentId, latest.deploymentId);
  } catch {
    mismatch = true;
  }
  if (!mismatch) {
    chunkReloading = false;
    return;
  }
  try {
    window.sessionStorage.setItem(guardKey, "1");
  } catch {
    /* the new page's identity differs, so the guard is belt-and-braces */
  }
  window.location.reload();
}

function onVisibilityChange(): void {
  if (document.visibilityState === "visible") void runCheck("event");
}

function onEventCheck(): void {
  void runCheck("event");
}

function onChunkError(event: ErrorEvent): void {
  if (isChunkLoadFailure({ message: event.message })) void recoverFromChunkFailure();
}

function onUnhandledRejection(event: PromiseRejectionEvent): void {
  const reason: unknown = event.reason;
  if (reason instanceof Error) {
    if (isChunkLoadFailure({ name: reason.name, message: reason.message })) {
      void recoverFromChunkFailure();
    }
    return;
  }
  if (isChunkLoadFailure({ message: typeof reason === "string" ? reason : "" })) {
    void recoverFromChunkFailure();
  }
}

function startWatching(): void {
  if (currentDeployment.deploymentId === null) return;
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("focus", onEventCheck);
  window.addEventListener("online", onEventCheck);
  window.addEventListener("pageshow", onEventCheck);
  window.addEventListener("error", onChunkError);
  window.addEventListener("unhandledrejection", onUnhandledRejection);
  schedule(FIRST_POLL_MS);
}

function stopWatching(): void {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  document.removeEventListener("visibilitychange", onVisibilityChange);
  window.removeEventListener("focus", onEventCheck);
  window.removeEventListener("online", onEventCheck);
  window.removeEventListener("pageshow", onEventCheck);
  window.removeEventListener("error", onChunkError);
  window.removeEventListener("unhandledrejection", onUnhandledRejection);
}

function subscribe(onStoreChange: () => void): () => void {
  const first = listeners.size === 0;
  listeners.add(onStoreChange);
  if (first) startWatching();
  return () => {
    listeners.delete(onStoreChange);
    if (listeners.size === 0) stopWatching();
  };
}

const getSnapshot = (): DeploymentUpdateState | null => snapshot;
const getServerSnapshot = (): DeploymentUpdateState | null => null;

/**
 * Whether a sidebar refresh control is on the page claiming the update
 * announcement. The sidebar footer is where the request belongs — above its
 * refresh icon, like the Recent changes panel — so the root-layout banner
 * stands down while a claim is held and only announces on routes with no
 * sidebar (landing, not-found, the closed mobile menu). Claiming piggybacks
 * on the anchor hook's own subscription, so no effect owns the count.
 */
let anchorCount = 0;
const anchorListeners = new Set<() => void>();

function notifyAnchorListeners(): void {
  for (const listener of [...anchorListeners]) listener();
}

function subscribeAnchorClaim(onStoreChange: () => void): () => void {
  // Notify the listeners that were already waiting before joining, so the
  // banner hears about the claim without this subscriber echoing to itself.
  const wasAnchored = anchorCount > 0;
  anchorCount += 1;
  if (!wasAnchored) notifyAnchorListeners();
  anchorListeners.add(onStoreChange);
  return () => {
    anchorListeners.delete(onStoreChange);
    anchorCount = Math.max(0, anchorCount - 1);
    if (anchorCount === 0) notifyAnchorListeners();
  };
}

/** Observing a claim never counts as holding one (the banner observes). */
function subscribeAnchorObserver(onStoreChange: () => void): () => void {
  anchorListeners.add(onStoreChange);
  return () => {
    anchorListeners.delete(onStoreChange);
  };
}

const getAnchorSnapshot = (): boolean => anchorCount > 0;
const getAnchorServerSnapshot = (): boolean => false;

/** True while a sidebar refresh control claims the update announcement. */
export function useHasDeploymentUpdateAnchor(): boolean {
  return useSyncExternalStore(subscribeAnchorObserver, getAnchorSnapshot, getAnchorServerSnapshot);
}

function useClaimDeploymentUpdateAnchor(): void {
  useSyncExternalStore(subscribeAnchorClaim, getAnchorSnapshot, getAnchorServerSnapshot);
}

/**
 * Watches `/api/version` for a deployment newer than the one that served
 * this page. Polling is deliberately timid — one request a minute while the
 * tab is visible, slower once an update is known, silent while hidden — and
 * the endpoint itself is env-only, so a tab left open costs almost nothing.
 */
export function useDeploymentUpdate() {
  const update = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const dismiss = useCallback(() => {
    const targetId = snapshot?.target.deploymentId ?? null;
    if (targetId !== null) {
      try {
        window.sessionStorage.setItem(DISMISSED_DEPLOYMENT_KEY, targetId);
      } catch {
        /* dismissal lasts this mount only */
      }
    }
    setSnapshot(null);
    // Not gone, just not now: resume the normal cadence so a still-newer
    // deployment can re-announce itself instead of waiting out the slow poll.
    if (listeners.size > 0) schedule(POLL_MS);
  }, []);
  const reload = useCallback(() => {
    window.location.reload();
  }, []);
  return { update, dismiss, reload };
}

/**
 * The same watcher for a caller that will show the update itself (the
 * sidebar refresh control): subscribing claims the announcement, so the
 * root-layout banner stays silent on that page instead of doubling it.
 */
export function useDeploymentUpdateAnchor() {
  useClaimDeploymentUpdateAnchor();
  return useDeploymentUpdate();
}
