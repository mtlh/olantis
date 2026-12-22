import assert from "node:assert/strict";
import test from "node:test";
import {
  clampSidebarWidth,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
} from "../src/lib/sidebar-layout.ts";

test("clampSidebarWidth clamps to the resizable bounds", () => {
  assert.equal(clampSidebarWidth(SIDEBAR_MIN_WIDTH - 1), SIDEBAR_MIN_WIDTH);
  assert.equal(clampSidebarWidth(SIDEBAR_MIN_WIDTH), SIDEBAR_MIN_WIDTH);
  assert.equal(clampSidebarWidth(SIDEBAR_MAX_WIDTH), SIDEBAR_MAX_WIDTH);
  assert.equal(clampSidebarWidth(SIDEBAR_MAX_WIDTH + 1), SIDEBAR_MAX_WIDTH);
  assert.equal(clampSidebarWidth(SIDEBAR_DEFAULT_WIDTH), SIDEBAR_DEFAULT_WIDTH);
  assert.equal(clampSidebarWidth(0), SIDEBAR_MIN_WIDTH);
  assert.equal(clampSidebarWidth(-200), SIDEBAR_MIN_WIDTH);
  assert.equal(clampSidebarWidth(Number.POSITIVE_INFINITY), SIDEBAR_MAX_WIDTH);
  assert.equal(clampSidebarWidth(Number.NEGATIVE_INFINITY), SIDEBAR_MIN_WIDTH);
});

test("clampSidebarWidth rounds to whole pixels before clamping", () => {
  assert.equal(clampSidebarWidth(SIDEBAR_MIN_WIDTH - 0.4), SIDEBAR_MIN_WIDTH);
  assert.equal(clampSidebarWidth(400.4), 400);
  assert.equal(clampSidebarWidth(400.5), 401);
  assert.equal(clampSidebarWidth(SIDEBAR_MAX_WIDTH - 0.4), SIDEBAR_MAX_WIDTH);
  assert.equal(clampSidebarWidth(SIDEBAR_MAX_WIDTH - 0.6), SIDEBAR_MAX_WIDTH - 1);
});
