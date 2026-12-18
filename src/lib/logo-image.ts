import sharp from "sharp";

/**
 * Brand marks arrive as favicons or logo-service tiles: some are transparent
 * PNGs, others are a flat coloured (often white) square. Painting them on a
 * dark UI means stripping that backdrop and lifting near-black marks so every
 * logo reads at sidebar size.
 */
const BACKGROUND_DISTANCE = 24;
const BACKGROUND_FADE = 56;
const MIN_CONTENT_SHARE = 0.02;

function borderBackground(
  data: Buffer,
  width: number,
  height: number,
): [number, number, number] | null {
  const cornerPoints: Array<[number, number]> = [
    [1, 1],
    [width - 2, 1],
    [1, height - 2],
    [width - 2, height - 2],
  ];
  const corners = cornerPoints.map(([x, y]) => {
    const i = (y * width + x) * 4;
    return { a: data[i + 3], r: data[i], g: data[i + 1], b: data[i + 2] };
  });

  // Flat app-icon/favicon backgrounds show up as four matching opaque corners.
  // This catches white backdrops even when the artwork touches most of the edge
  // (e.g. Microsoft's four coloured squares).
  if (corners.every((corner) => corner.a > 200)) {
    const [first] = corners;
    const same = corners.every(
      (corner) =>
        Math.max(
          Math.abs(corner.r - first.r),
          Math.abs(corner.g - first.g),
          Math.abs(corner.b - first.b),
        ) < 26,
    );
    if (same) {
      return [
        Math.round(corners.reduce((sum, corner) => sum + corner.r, 0) / corners.length),
        Math.round(corners.reduce((sum, corner) => sum + corner.g, 0) / corners.length),
        Math.round(corners.reduce((sum, corner) => sum + corner.b, 0) / corners.length),
      ];
    }
  }

  const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();
  let opaque = 0;

  const sample = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    if (data[i + 3] < 200) return;
    opaque += 1;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    // Quantise so anti-aliased edges still land in the same bucket.
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const entry = buckets.get(key);
    if (entry) {
      entry.count += 1;
      entry.r += r;
      entry.g += g;
      entry.b += b;
    } else {
      buckets.set(key, { count: 1, r, g, b });
    }
  };

  for (let x = 0; x < width; x += 1) {
    sample(x, 0);
    sample(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    sample(0, y);
    sample(width - 1, y);
  }

  if (opaque === 0) return null;
  let best: { count: number; r: number; g: number; b: number } | null = null;
  for (const entry of buckets.values()) {
    if (!best || entry.count > best.count) best = entry;
  }
  if (!best || best.count < opaque * 0.45) return null;
  return [
    Math.round(best.r / best.count),
    Math.round(best.g / best.count),
    Math.round(best.b / best.count),
  ];
}

function opaqueBounds(data: Buffer, width: number, height: number) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let count = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] < 24) continue;
      count += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return { minX, minY, maxX, maxY, count };
}

/**
 * Reject artwork that cannot read as a mark at tile size. Logo services happily
 * return wordmarks ("SPDR", "SAXO"), stacked stripe graphics (State Street) or
 * a lone letter fragment (iShares' "i"), and once their coloured tile is
 * stripped those become a few stray strokes on the dark surface. A real mark is
 * roughly square and a single block of ink, so anything stretched past 2:1 or
 * split into more than two horizontal bands is better served by the monogram.
 */
function isReadableMark(
  data: Buffer,
  width: number,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
): boolean {
  const markWidth = bounds.maxX - bounds.minX + 1;
  const markHeight = bounds.maxY - bounds.minY + 1;
  if (markWidth <= 0 || markHeight <= 0) return false;
  if (Math.max(markWidth, markHeight) / Math.min(markWidth, markHeight) > 2) return false;

  // A row counts as inked when it carries a meaningful share of the artwork;
  // anti-aliased fringes alone must not merge separate strokes into one band.
  const rowThreshold = Math.max(1, Math.round(markWidth * 0.06));
  let bands = 0;
  let inBand = false;
  for (let y = bounds.minY; y <= bounds.maxY; y += 1) {
    let rowInk = 0;
    for (let x = bounds.minX; x <= bounds.maxX; x += 1) {
      if (data[(y * width + x) * 4 + 3] >= 40) rowInk += 1;
    }
    const inked = rowInk >= rowThreshold;
    if (inked && !inBand) bands += 1;
    inBand = inked;
    if (bands > 2) return false;
  }
  return true;
}

/** Drop specks such as Vanguard's tiny ™ so the mark reads cleanly at 22px. */
function removeSpecks(data: Buffer, width: number, height: number, minimumShare: number) {
  const visited = new Uint8Array(width * height);
  const islands: number[][] = [];
  let largest = 0;

  for (let start = 0; start < width * height; start += 1) {
    if (visited[start] || data[start * 4 + 3] < 40) continue;
    const island: number[] = [];
    const stack = [start];
    visited[start] = 1;
    while (stack.length) {
      const index = stack.pop();
      if (index === undefined) continue;
      island.push(index);
      const x = index % width;
      const y = (index - x) / width;
      const neighbours = [
        x > 0 ? index - 1 : -1,
        x < width - 1 ? index + 1 : -1,
        y > 0 ? index - width : -1,
        y < height - 1 ? index + width : -1,
      ];
      for (const next of neighbours) {
        if (next < 0 || visited[next] || data[next * 4 + 3] < 40) continue;
        visited[next] = 1;
        stack.push(next);
      }
    }
    islands.push(island);
    if (island.length > largest) largest = island.length;
  }

  const minimum = Math.max(6, Math.round(largest * minimumShare));
  for (const island of islands) {
    if (island.length >= minimum) continue;
    for (const index of island) data[index * 4 + 3] = 0;
  }
}

function parseHex(value: string | undefined): [number, number, number] | null {
  if (!value) return null;
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const numeric = Number.parseInt(match[1], 16);
  return [(numeric >> 16) & 255, (numeric >> 8) & 255, numeric & 255];
}

/**
 * Remove the pale halo anti-aliased edges leave on a stripped backdrop.
 *
 * A blended edge pixel (e.g. pink between Vanguard's red V and its white
 * favicon tile) sits far from the background colour in RGB, so the distance
 * fade above keeps it fully opaque — and on the dark UI it reads as a white
 * outline. For each fringe pixel, project its colour onto the line from the
 * background to the nearest solid foreground pixel: the projection is the
 * true coverage, so the pixel becomes that foreground colour at partial
 * alpha (clean anti-aliasing) instead of a wash of the backdrop. Pixels that
 * do not lie near that line (a different colour meeting the edge, photographic
 * detail) are left alone, as are thin strokes with no solid core to anchor to.
 */
function decontaminateFringe(
  data: Buffer,
  width: number,
  height: number,
  background: [number, number, number],
) {
  const [br, bg, bb] = background;

  // Two passes: the first fixes the outermost ring, the second the ring that
  // sat behind it (JPEG favicons often blur two pixels wide).
  for (let pass = 0; pass < 2; pass += 1) {
    const snapshot = Buffer.from(data);
    const snapshotAlpha = (x: number, y: number): number =>
      x < 0 || y < 0 || x >= width || y >= height ? 0 : snapshot[(y * width + x) * 4 + 3];
    const core = new Uint8Array(width * height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (snapshot[(y * width + x) * 4 + 3] < 250) continue;
        if (snapshotAlpha(x - 1, y) < 200 || snapshotAlpha(x + 1, y) < 200) continue;
        if (snapshotAlpha(x, y - 1) < 200 || snapshotAlpha(x, y + 1) < 200) continue;
        core[y * width + x] = 1;
      }
    }

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const at = (y * width + x) * 4;
        const alpha = snapshot[at + 3];
        if (alpha === 0) continue;
        const edge =
          snapshotAlpha(x - 1, y) < 200 ||
          snapshotAlpha(x + 1, y) < 200 ||
          snapshotAlpha(x, y - 1) < 200 ||
          snapshotAlpha(x, y + 1) < 200;
        if (!edge) continue;

        let nearest = -1;
        let nearestDist = Number.POSITIVE_INFINITY;
        for (let dy = -3; dy <= 3; dy += 1) {
          for (let dx = -3; dx <= 3; dx += 1) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            if (!core[ny * width + nx]) continue;
            const dist = dx * dx + dy * dy;
            if (dist < nearestDist) {
              nearestDist = dist;
              nearest = ny * width + nx;
            }
          }
        }
        if (nearest < 0) continue;

        const fr = snapshot[nearest * 4];
        const fg = snapshot[nearest * 4 + 1];
        const fb = snapshot[nearest * 4 + 2];
        const vr = fr - br;
        const vg = fg - bg;
        const vb = fb - bb;
        const denom = vr * vr + vg * vg + vb * vb;
        // Foreground too close to the backdrop to judge blends against it.
        if (denom < 2500) continue;

        const coverage =
          ((snapshot[at] - br) * vr + (snapshot[at + 1] - bg) * vg + (snapshot[at + 2] - bb) * vb) /
          denom;
        const clamped = Math.min(1, Math.max(0, coverage));
        const residual = Math.hypot(
          snapshot[at] - (br + clamped * vr),
          snapshot[at + 1] - (bg + clamped * vg),
          snapshot[at + 2] - (bb + clamped * vb),
        );
        // Not a backdrop blend of this foreground — leave the pixel as authored.
        if (residual > 48) continue;

        data[at] = fr;
        data[at + 1] = fg;
        data[at + 2] = fb;
        data[at + 3] = clamped < 0.04 ? 0 : Math.min(alpha, Math.round(255 * clamped));
      }
    }
  }
}

/** Recolour a flat white/black mark (e.g. Vanguard's V) to its brand colour. */
function tintMonochrome(data: Buffer, tint: [number, number, number]) {
  let opaque = 0;
  let monochrome = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 40) continue;
    opaque += 1;
    const spread =
      Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
    if (spread <= 10) monochrome += 1;
  }
  if (!opaque || monochrome / opaque < 0.85) return;
  const [r, g, b] = tint;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 10) continue;
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
}

/**
 * Returns a transparent, tightly-cropped PNG, or null when the image has no
 * usable mark left after background removal.
 */
export async function normalizeLogo(
  input: Buffer,
  options: {
    size?: number;
    tint?: string;
    aggressiveSpecks?: boolean;
    minSourceSize?: number;
    allowWideMark?: boolean;
  } = {},
): Promise<Buffer | null> {
  const size = options.size ?? 64;
  const { data, info } = await sharp(input)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  // A 16px favicon blown up to 128px is a blurry smear on the dashboard. When
  // the caller can fall back to a monogram, skip sources this small entirely.
  if (options.minSourceSize && Math.max(width, height) < options.minSourceSize) return null;
  const pixels = Buffer.from(data);
  const background = borderBackground(pixels, width, height);

  const transparent = Buffer.from(pixels);
  if (background) {
    const [br, bg, bb] = background;
    for (let i = 0; i < transparent.length; i += 4) {
      const alpha = transparent[i + 3];
      if (alpha === 0) continue;
      const distance = Math.hypot(
        transparent[i] - br,
        transparent[i + 1] - bg,
        transparent[i + 2] - bb,
      );
      if (distance < BACKGROUND_DISTANCE) transparent[i + 3] = 0;
      else if (distance < BACKGROUND_FADE) {
        transparent[i + 3] = Math.round(
          alpha * ((distance - BACKGROUND_DISTANCE) / (BACKGROUND_FADE - BACKGROUND_DISTANCE)),
        );
      }
    }
    decontaminateFringe(transparent, width, height, background);
  }

  const before = opaqueBounds(pixels, width, height).count;
  const after = opaqueBounds(transparent, width, height).count;
  const cleaned =
    background && after / Math.max(1, width * height) < MIN_CONTENT_SHARE
      ? pixels // The "background" was the mark itself; keep the original.
      : transparent;

  // Lift near-black marks (Apple, iShares, dark wordmarks) so they read on the
  // dark surface. Saturated blues/reds keep their colour.
  const maxChannels: number[] = [];
  for (let i = 0; i < cleaned.length; i += 4) {
    if (cleaned[i + 3] < 40) continue;
    maxChannels.push(Math.max(cleaned[i], cleaned[i + 1], cleaned[i + 2]));
  }
  maxChannels.sort((a, b) => a - b);
  const p70 = maxChannels.length ? maxChannels[Math.floor((maxChannels.length - 1) * 0.7)] : 255;
  if (p70 < 105) {
    for (let i = 0; i < cleaned.length; i += 4) {
      if (cleaned[i + 3] === 0) continue;
      cleaned[i] = 245;
      cleaned[i + 1] = 245;
      cleaned[i + 2] = 245;
    }
  }

  removeSpecks(cleaned, width, height, options.aggressiveSpecks ? 0.03 : 0.01);
  const tint = parseHex(options.tint);
  if (tint) tintMonochrome(cleaned, tint);

  const bounds = opaqueBounds(cleaned, width, height);
  if (bounds.count < 8 || bounds.maxX < bounds.minX) return null;
  // Authored issuer marks (iShares, J.P. Morgan, State Street) are wordmarks and
  // stripe lockups, which the generic readability guard would reject. Keep them
  // when the source explicitly opts in.
  if (!options.allowWideMark && !isReadableMark(cleaned, width, bounds)) return null;

  const markWidth = bounds.maxX - bounds.minX + 1;
  const markHeight = bounds.maxY - bounds.minY + 1;
  // Always render at the requested size, upsampling small favicon sources.
  // The default 64px master covers the largest painted size (36px tiles,
  // retina included) with a clean lanczos downscale, at a quarter of the
  // bytes of the old 128px master — a 128px PNG cost ~19KB on the wire for a
  // 22px tile, which added up across every row on a slow connection.
  const outputSize = Math.max(8, size);
  const padding = Math.round(outputSize * 0.04);
  const inner = Math.max(8, outputSize - padding * 2);
  // Fully transparent pixels still carry their source RGB (the stripped
  // backdrop). Zero it so the resize below cannot bleed that colour into
  // the mark's edge as a pale halo.
  for (let i = 0; i < cleaned.length; i += 4) {
    if (cleaned[i + 3] !== 0) continue;
    cleaned[i] = 0;
    cleaned[i + 1] = 0;
    cleaned[i + 2] = 0;
  }
  const output = await sharp(cleaned, { raw: { width, height, channels: 4 } })
    .extract({ left: bounds.minX, top: bounds.minY, width: markWidth, height: markHeight })
    .resize(inner, inner, {
      fit: "contain",
      kernel: "lanczos3",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .extend({
      top: padding,
      bottom: padding,
      left: padding,
      right: padding,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    // Marks are flat colours: a 256-colour palette keeps the alpha edges
    // anti-aliased while cutting the PNG to a fraction of the truecolor size.
    .png({ compressionLevel: 9, palette: true })
    .toBuffer();

  // Guard against a source so small that the crop was a single pixel, and
  // against an almost entirely empty result.
  return before > 0 && output.byteLength > 80 ? output : null;
}
