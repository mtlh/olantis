import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

import sharp from "sharp";

// The desktop/taskbar icon must be full-bleed (opaque to every corner) with
// the glyph filling most of the tile. The old asset had transparent rounded
// corners and a glyph occupying only ~63% of the canvas, so it rendered
// visibly smaller than neighbouring full-bleed app icons (Spotify, Discord).
const PNG_FILES = [
  ["public/brand/mark-512.png", 512],
  ["public/brand/mark-1024.png", 1024],
  ["src/app/icon.png", 512],
  ["src/app/apple-icon.png", 180],
];

async function glyphFill(file) {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  const channels = info.channels;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = -1;
  let maxY = -1;
  let transparent = 0;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const at = (y * info.width + x) * channels;
      const alpha = data[at + 3];
      if (alpha !== 255) transparent += 1;
      const white = data[at] > 200 && data[at + 1] > 200 && data[at + 2] > 200 && alpha > 200;
      const bead = data[at + 1] > 150 && data[at] < 80 && alpha > 200;
      if (white || bead) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  return {
    width: info.width,
    height: info.height,
    transparent,
    fill: (maxX - minX + 1) / info.width,
    fillY: (maxY - minY + 1) / info.height,
  };
}

test("brand PNGs are exact-size, fully opaque and glyph-led", async () => {
  for (const [file, size] of PNG_FILES) {
    const result = await glyphFill(file);
    assert.equal(result.width, size, `${file} width`);
    assert.equal(result.height, size, `${file} height`);
    assert.equal(result.transparent, 0, `${file} must be full-bleed (no transparent corners)`);
    assert.ok(
      result.fill >= 0.8,
      `${file} glyph fills ${result.fill.toFixed(2)} of the tile width`,
    );
    assert.ok(
      result.fillY >= 0.8,
      `${file} glyph fills ${result.fillY.toFixed(2)} of the tile height`,
    );
  }
});

function assertPngAt(buffer, offset, size) {
  assert.equal(buffer.readUInt32BE(offset), 0x89504e47, "PNG signature");
  assert.equal(buffer.readUInt32BE(offset + 16), size, "PNG width");
  assert.equal(buffer.readUInt32BE(offset + 20), size, "PNG height");
}

function assertIco(file, expectedSizes) {
  const icon = fs.readFileSync(file);
  assert.equal(icon.readUInt16LE(2), 1, `${file} type`);
  const count = icon.readUInt16LE(4);
  assert.deepEqual(
    Array.from({ length: count }, (_, index) => icon[6 + index * 16] || 256),
    expectedSizes,
    `${file} entry sizes`,
  );
  for (let index = 0; index < count; index += 1) {
    const at = 6 + index * 16;
    assert.equal(icon.readUInt16LE(at + 6), 32, `${file} entry ${index} bit depth`);
    assertPngAt(icon, icon.readUInt32LE(at + 12), icon[at] || 256);
  }
}

test("Windows and favicon ICOs carry a PNG entry at every taskbar size", () => {
  assertIco("public/brand/icon.ico", [16, 20, 24, 32, 40, 48, 64, 128, 256]);
  assertIco("src/app/favicon.ico", [16, 32, 48]);
});

test("macOS ICNS carries the full size ladder", () => {
  const icns = fs.readFileSync("public/brand/icon.icns");
  assert.equal(icns.subarray(0, 4).toString("ascii"), "icns");
  assert.equal(icns.readUInt32BE(4), icns.length);
  const expected = [
    ["icp4", 16],
    ["icp5", 32],
    ["icp6", 64],
    ["icp7", 128],
    ["ic08", 256],
    ["ic09", 512],
    ["ic10", 1024],
  ];
  let offset = 8;
  for (const [type, size] of expected) {
    assert.equal(icns.subarray(offset, offset + 4).toString("ascii"), type, `icns ${type}`);
    assertPngAt(icns, offset + 8, size);
    offset += icns.readUInt32BE(offset + 4);
  }
  assert.equal(offset, icns.length);
});
