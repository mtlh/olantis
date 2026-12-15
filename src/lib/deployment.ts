/**
 * Deployment identity shared by the server layout, `/api/version` and the
 * client update watcher. Pure and dependency-free so the poll endpoint, the
 * banner and the tests all agree on what "the version this page was built
 * from" means. On Vercel each deployment gets a unique `dpl_…` id; locally
 * (and on CLI deploys without git metadata) there is none, and the watcher
 * stays silent instead of guessing.
 */

/** Any env-shaped record; `process.env` itself satisfies this. */
export type DeploymentEnv = Record<string, string | undefined>;

export type DeploymentInfo = {
  /** Effective deployment identity compared between page and server. */
  deploymentId: string | null;
  commitSha: string | null;
  /** Changelog lines carried by this deployment itself (its commit subject). */
  notes: string[];
};

export const POLL_MS = 60_000;
export const FIRST_POLL_MS = 60_000;
/** Once an update is known there is nothing urgent left to poll, so the
 * watcher only re-checks occasionally in case an even newer build lands. */
export const UPDATE_POLL_MS = 300_000;
export const MAX_POLL_MS = 300_000;
/** Event-driven checks (tab refocus, reconnect, …) coalesce inside this. */
export const EVENT_THROTTLE_MS = 15_000;

export const DISMISSED_DEPLOYMENT_KEY = "olantis:update-dismissed";
export const CHUNK_RELOAD_KEY_PREFIX = "olantis:chunk-reload:";

export const REPO = "mtlh/olantis";

const SHA_PATTERN = /^[0-9a-f]{7,40}$/i;
const MAX_NOTES = 8;
const MAX_NOTE_LENGTH = 180;

function readId(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

export function readCommitSha(value: unknown): string | null {
  return typeof value === "string" && SHA_PATTERN.test(value.trim()) ? value.trim() : null;
}

function truncateNote(line: string): string {
  return line.length <= MAX_NOTE_LENGTH ? line : `${line.slice(0, MAX_NOTE_LENGTH - 1).trimEnd()}…`;
}

/**
 * One changelog line from a commit subject: whitespace collapsed, length
 * capped, and GitHub's merge boilerplate ("Merge pull request #12 from
 * owner/branch-name") rewritten as the pull-request line it really is.
 */
export function cleanCommitSubject(subject: string): string {
  const collapsed = subject.replace(/\s+/g, " ").trim();
  const merge = collapsed.match(/^Merge pull request #(\d+) from \S+?\/(.+)$/);
  if (merge) {
    const branch = merge[2].replace(/[-/]+/g, " ").replace(/\s+/g, " ").trim();
    return truncateNote(`Pull request #${merge[1]}: ${branch}`.trim());
  }
  return truncateNote(collapsed);
}

function dedupeNotes(lines: string[], cap: number): string[] {
  const seen = new Set<string>();
  const notes: string[] = [];
  for (const line of lines) {
    if (line.length === 0 || seen.has(line)) continue;
    seen.add(line);
    notes.push(line);
    if (notes.length >= cap) break;
  }
  return notes;
}

/** Changelog lines from a commit message (usually just its subject). */
export function parseCommitNotes(message: string | null | undefined): string[] {
  if (!message) return [];
  const lines = message
    .split("\n")
    .map((line) => cleanCommitSubject(line))
    .filter((line) => line.length > 0);
  return dedupeNotes(lines, MAX_NOTES);
}

/** The identity of the deployment serving this code, from its environment. */
export function deploymentInfo(env: DeploymentEnv): DeploymentInfo {
  const commitSha = readCommitSha(env.VERCEL_GIT_COMMIT_SHA);
  const deploymentId =
    readId(env.VERCEL_DEPLOYMENT_ID) ??
    readId(env.NEXT_PUBLIC_VERCEL_DEPLOYMENT_ID) ??
    commitSha;
  return {
    deploymentId,
    commitSha,
    notes: parseCommitNotes(env.VERCEL_GIT_COMMIT_MESSAGE),
  };
}

/** Validate whatever `/api/version` (or a future source) hands the watcher. */
export function parseVersionPayload(value: unknown): DeploymentInfo | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  const deploymentId = readId(raw.deploymentId);
  const commitSha = readCommitSha(raw.commitSha);
  if (deploymentId === null && commitSha === null) return null;
  const notes = Array.isArray(raw.notes)
    ? dedupeNotes(
        raw.notes
          .filter((note): note is string => typeof note === "string")
          .map((note) => truncateNote(note.replace(/\s+/g, " ").trim())),
        MAX_NOTES,
      )
    : [];
  return { deploymentId: deploymentId ?? commitSha, commitSha, notes };
}

export function isUpdateAvailable(currentId: string | null, latestId: string | null): boolean {
  return currentId !== null && latestId !== null && currentId !== latestId;
}

/**
 * Changelog lines between two commits, from a GitHub compare payload.
 * Ordinary commits carry the informative subjects; merge commits are only
 * the fallback when a range somehow consists of nothing else.
 */
export function parseCompareNotes(value: unknown): string[] {
  if (typeof value !== "object" || value === null) return [];
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.commits)) return [];
  const subjects: string[] = [];
  for (const entry of raw.commits) {
    if (typeof entry !== "object" || entry === null) continue;
    const commit = (entry as Record<string, unknown>).commit;
    if (typeof commit !== "object" || commit === null) continue;
    const message = (commit as Record<string, unknown>).message;
    if (typeof message !== "string") continue;
    const subject = message.split("\n")[0] ?? "";
    if (subject.trim().length > 0) subjects.push(subject);
  }
  const ordinary = subjects.filter((subject) => !subject.startsWith("Merge "));
  const source = ordinary.length > 0 ? ordinary : subjects;
  return dedupeNotes([...source].reverse().map(cleanCommitSubject), MAX_NOTES);
}

/** How long to wait before the next poll, given the last outcome. */
export function nextPollDelayMs(updateAvailable: boolean, failures: number): number {
  if (failures > 0) return Math.min(POLL_MS * 2 ** failures, MAX_POLL_MS);
  return updateAvailable ? UPDATE_POLL_MS : POLL_MS;
}

/** True for the module-load failures a redeploy causes in a stale tab. */
export function isChunkLoadFailure(error: { name?: unknown; message?: unknown }): boolean {
  const text = `${typeof error.name === "string" ? error.name : ""} ${typeof error.message === "string" ? error.message : ""}`;
  return /chunkloaderror|loading chunk|failed to fetch dynamically imported module|dynamic import[^"]*failed/i.test(text);
}

/** The compare URL for the changelog between the tab's build and the server's. */
export function compareUrl(fromSha: string, toSha: string): string {
  return `https://api.github.com/repos/${REPO}/compare/${fromSha}...${toSha}`;
}
