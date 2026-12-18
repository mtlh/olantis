import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import sharp from "sharp";

import { normalizeLogo } from "../src/lib/logo-image.ts";

/** A red diamond on a white tile, with anti-aliased (blended) edge pixels. */
async function redDiamondOnWhite(): Promise<Buffer> {
  const size = 48;
  const centre = (size - 1) / 2;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      // Signed distance to the diamond edge: coverage falls off over ~2px.
      const distance = Math.abs(x - centre) + Math.abs(y - centre) - 14;
      const coverage = Math.min(1, Math.max(0, 0.5 - distance / 2));
      const at = (y * size + x) * 4;
      pixels[at] = Math.round(coverage * 205 + (1 - coverage) * 255);
      pixels[at + 1] = Math.round(coverage * 0 + (1 - coverage) * 255);
      pixels[at + 2] = Math.round(coverage * 20 + (1 - coverage) * 255);
      pixels[at + 3] = 255;
    }
  }
  return sharp(pixels, { raw: { width: size, height: size, channels: 4 } })
    .png()
    .toBuffer();
}

test("strips the backdrop without leaving a pale halo on the mark", async () => {
  const normalized = await normalizeLogo(await redDiamondOnWhite());
  assert.ok(normalized, "expected a usable mark");

  const { data } = await sharp(normalized)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let solidRed = 0;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3];
    if (alpha < 40) continue;
    // A pale pink/white fringe pixel reads as a white outline on the dark
    // UI. Edge pixels must be the mark's red at partial alpha instead.
    assert.ok(
      data[i + 1] < 90 || data[i] < 150,
      `pale fringe pixel ${data[i]},${data[i + 1]},${data[i + 2]} alpha ${alpha}`,
    );
    if (alpha > 200 && data[i] > 150 && data[i + 1] < 90) solidRed += 1;
  }
  assert.ok(solidRed > 100, `expected the solid mark to survive, got ${solidRed} solid pixels`);
});

test("renders at the requested size even from a small favicon source", async () => {
  // A 48px source must come back as a 64px master (the default size: 2x the
  // largest 36px tile), so browsers downscale cleanly at tile size instead of
  // upscaling a sprite — without paying for a 128px master nobody paints.
  const normalized = await normalizeLogo(await redDiamondOnWhite());
  assert.ok(normalized, "expected a usable mark");
  const meta = await sharp(normalized).metadata();
  assert.equal(meta.width, 64);
  assert.equal(meta.height, 64);
});

test("the cross-deployment icon cache key carries the renderer version", () => {
  // unstable_cache is shared across deployments: without the version in the
  // key parts, a renderer fix (like the fringe decontamination above) never
  // reaches production — the stale PNG is served until the TTL expires.
  const route = readFileSync(
    new URL("../src/app/api/brand-icon/route.ts", import.meta.url),
    "utf8",
  );
  const cacheCall = route.slice(
    route.indexOf("unstable_cache("),
    route.indexOf("RESOLVED_ICON_TTL_SECONDS", route.indexOf("unstable_cache(")),
  );
  assert.ok(
    cacheCall.includes("BRAND_ICON_VERSION"),
    "unstable_cache key parts must include BRAND_ICON_VERSION",
  );
});
