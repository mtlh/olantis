import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

// Regenerates every shipped brand icon from the vector master in
// public/brand/mark.svg. Each size is rasterized straight from the SVG at its
// exact pixel size (never downscaled from another raster), so the 16px
// favicon and the 256px Windows taskbar entry are each as crisp as the
// vector allows. The artwork is full-bleed: opaque to every edge, with the
// glyph scaled to fill ~85% of the tile. Operating systems apply their own
// corner mask (macOS squircle, iOS, Windows), so pre-rounding the corners or
// padding the glyph shrinks the mark next to other full-bleed app icons.
const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const brandDir = path.join(rootDir, "public", "brand");
const svg = fs.readFileSync(path.join(brandDir, "mark.svg"));

const renderPng = (size) =>
  sharp(svg).resize(size, size).png({ compressionLevel: 9, adaptiveFiltering: false }).toBuffer();

// ICO entries are PNG-compressed 32bpp images behind a small header; the
// 256px entry stores 0 for its width/height bytes per the format.
function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const directory = Buffer.alloc(entries.length * 16);
  entries.forEach((entry, index) => {
    const offset = 6 + entries.length * 16;
    const summed = entries.slice(0, index).reduce((total, prior) => total + prior.png.length, 0);
    const at = index * 16;
    directory[at] = entry.size >= 256 ? 0 : entry.size;
    directory[at + 1] = entry.size >= 256 ? 0 : entry.size;
    directory.writeUInt16LE(1, at + 4);
    directory.writeUInt16LE(32, at + 6);
    directory.writeUInt32LE(entry.png.length, at + 8);
    directory.writeUInt32LE(offset + summed, at + 12);
  });
  return Buffer.concat([header, directory, ...entries.map((entry) => entry.png)]);
}

// ICNS: "icns" magic, total length, then typed PNG blocks.
function buildIcns(entries) {
  const blocks = entries.map((entry) => {
    const block = Buffer.alloc(8);
    block.write(entry.type, 0, "ascii");
    block.writeUInt32BE(entry.png.length + 8, 4);
    return Buffer.concat([block, entry.png]);
  });
  const header = Buffer.alloc(8);
  header.write("icns", 0, "ascii");
  header.writeUInt32BE(8 + blocks.reduce((total, block) => total + block.length, 0), 4);
  return Buffer.concat([header, ...blocks]);
}

const writeOut = (relativePath, buffer) => {
  const target = path.join(rootDir, relativePath);
  fs.writeFileSync(target, buffer);
  process.stdout.write(`wrote ${relativePath} (${buffer.length} bytes)\n`);
};

const pngs = new Map();
for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 180, 256, 512, 1024]) {
  pngs.set(size, await renderPng(size));
}

writeOut("public/brand/mark-512.png", pngs.get(512));
writeOut("public/brand/mark-1024.png", pngs.get(1024));
writeOut(
  "public/brand/icon.ico",
  buildIco([16, 20, 24, 32, 40, 48, 64, 128, 256].map((size) => ({ size, png: pngs.get(size) }))),
);
writeOut(
  "public/brand/icon.icns",
  buildIcns(
    [
      ["icp4", 16],
      ["icp5", 32],
      ["icp6", 64],
      ["icp7", 128],
      ["ic08", 256],
      ["ic09", 512],
      ["ic10", 1024],
    ].map(([type, size]) => ({ type, png: pngs.get(size) })),
  ),
);
writeOut("src/app/icon.png", pngs.get(512));
writeOut("src/app/apple-icon.png", pngs.get(180));
writeOut(
  "src/app/favicon.ico",
  buildIco([16, 32, 48].map((size) => ({ size, png: pngs.get(size) }))),
);
