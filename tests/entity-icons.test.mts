import assert from "node:assert/strict";
import test from "node:test";
import {
  ENTITY_ICON_OPTIONS,
  isEntityIconId,
  normalizeEntityIcon,
} from "../src/lib/entity-icons.ts";

test("the icon catalogue has unique ids, labels, and self-recognised ids", () => {
  const ids = ENTITY_ICON_OPTIONS.map((option) => option.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const option of ENTITY_ICON_OPTIONS) {
    assert.ok(option.label.trim().length > 0, `empty label for ${option.id}`);
    assert.equal(isEntityIconId(option.id), true);
  }
});

test("isEntityIconId is exact and case-sensitive", () => {
  assert.equal(isEntityIconId("folder"), true);
  assert.equal(isEntityIconId("Folder"), false);
  assert.equal(isEntityIconId(""), false);
  assert.equal(isEntityIconId(null), false);
  assert.equal(isEntityIconId(undefined), false);
  assert.equal(isEntityIconId(42), false);
});

test("normalizeEntityIcon trims, lowercases, and rejects anything unknown", () => {
  assert.equal(normalizeEntityIcon(" Folder "), "folder");
  assert.equal(normalizeEntityIcon("WALLET"), "wallet");
  assert.equal(normalizeEntityIcon("🚀"), null);
  assert.equal(normalizeEntityIcon(""), null);
  assert.equal(normalizeEntityIcon(null), null);
  assert.equal(normalizeEntityIcon(undefined), null);
  assert.equal(normalizeEntityIcon(42), null);
});
