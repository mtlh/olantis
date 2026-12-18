import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanCommitSubject,
  deploymentInfo,
  isChunkLoadFailure,
  isUpdateAvailable,
  nextPollDelayMs,
  parseCommitNotes,
  parseCompareNotes,
  parseVersionPayload,
} from "../src/lib/deployment.ts";

// The /api/version handler itself is a thin env->JSON wrapper around
// deploymentInfo above; it cannot be imported here because its `@/` alias
// does not resolve under node's test runner. It is exercised against the
// built server instead (see the PR checks).

test("deployment identity prefers the Vercel deployment id, then the sha", () => {
  assert.deepEqual(
    deploymentInfo({
      VERCEL_DEPLOYMENT_ID: "dpl_abc123",
      VERCEL_GIT_COMMIT_SHA: "0123456789abcdef0123456789abcdef01234567",
      VERCEL_GIT_COMMIT_MESSAGE: "feat: one\n\nbody line",
    }),
    {
      deploymentId: "dpl_abc123",
      commitSha: "0123456789abcdef0123456789abcdef01234567",
      notes: ["feat: one", "body line"],
    },
  );
  assert.equal(
    deploymentInfo({ VERCEL_GIT_COMMIT_SHA: "0123456789abcdef" }).deploymentId,
    "0123456789abcdef",
  );
  assert.equal(deploymentInfo({}).deploymentId, null, "no Vercel env locally means no identity");
  assert.equal(deploymentInfo({ VERCEL_GIT_COMMIT_SHA: "not-a-sha" }).commitSha, null);
});

test("merge subjects read as pull requests, long lines are capped", () => {
  assert.equal(
    cleanCommitSubject("Merge pull request #172 from mtlh/feat/hot-reload-on-deploy"),
    "Pull request #172: feat hot reload on deploy",
  );
  const long = cleanCommitSubject(`feat: ${"x".repeat(300)}`);
  assert.equal(long.length, 180);
  assert.ok(long.endsWith("…"));
});

test("commit notes are cleaned, de-duplicated and capped", () => {
  const notes = parseCommitNotes("feat: a\nfeat: a\n\nfix: b\n");
  assert.deepEqual(notes, ["feat: a", "fix: b"]);
  assert.deepEqual(parseCommitNotes(null), []);
  assert.deepEqual(parseCommitNotes(undefined), []);
});

test("an update exists only when both identities are known and differ", () => {
  assert.equal(isUpdateAvailable("dpl_a", "dpl_b"), true);
  assert.equal(isUpdateAvailable("dpl_a", "dpl_a"), false, "same deployment is not an update");
  assert.equal(isUpdateAvailable(null, "dpl_b"), false, "a page without an identity never prompts");
  assert.equal(
    isUpdateAvailable("dpl_a", null),
    false,
    "a server without an identity never prompts",
  );
});

test("version payloads are validated before the watcher trusts them", () => {
  assert.deepEqual(
    parseVersionPayload({
      deploymentId: "dpl_x",
      commitSha: "0123456789abcdef",
      notes: ["feat: a", 42, "feat: a"],
    }),
    { deploymentId: "dpl_x", commitSha: "0123456789abcdef", notes: ["feat: a"] },
  );
  assert.equal(parseVersionPayload(null), null);
  assert.equal(parseVersionPayload("dpl_x"), null);
  assert.equal(parseVersionPayload({ deploymentId: null, commitSha: "nope" }), null);
  assert.deepEqual(
    parseVersionPayload({ commitSha: "0123456789abcdef" })?.deploymentId,
    "0123456789abcdef",
  );
});

test("compare notes prefer ordinary commits, newest first", () => {
  const payload = {
    commits: [
      { commit: { message: "feat: first" } },
      { commit: { message: "Merge pull request #9 from mtlh/feat/first\n\nfeat: first" } },
      { commit: { message: "fix: second\n\nlonger body" } },
    ],
  };
  assert.deepEqual(parseCompareNotes(payload), ["fix: second", "feat: first"]);
  const mergesOnly = {
    commits: [{ commit: { message: "Merge pull request #9 from mtlh/feat/first" } }],
  };
  assert.deepEqual(parseCompareNotes(mergesOnly), ["Pull request #9: feat first"]);
  assert.deepEqual(parseCompareNotes({}), []);
  assert.deepEqual(parseCompareNotes(null), []);
});

test("poll delays stay timid and back off on failure", () => {
  assert.equal(nextPollDelayMs(false, 0), 60_000);
  assert.equal(
    nextPollDelayMs(true, 0),
    300_000,
    "once known, the update only needs a slow re-check",
  );
  assert.equal(nextPollDelayMs(false, 1), 120_000);
  assert.equal(nextPollDelayMs(false, 2), 240_000);
  assert.equal(nextPollDelayMs(false, 5), 300_000, "failures never poll faster than the cap");
});

test("chunk load failures are recognised, ordinary errors are not", () => {
  assert.equal(
    isChunkLoadFailure({ name: "ChunkLoadError", message: "Loading chunk 42 failed" }),
    true,
  );
  assert.equal(
    isChunkLoadFailure({ message: "Failed to fetch dynamically imported module: http://x/y.js" }),
    true,
  );
  assert.equal(
    isChunkLoadFailure({ name: "TypeError", message: "Cannot read properties of null" }),
    false,
  );
  assert.equal(isChunkLoadFailure({}), false);
});
