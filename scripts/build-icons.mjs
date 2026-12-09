// Packages the Figma icon exports in desktop/build/icon-src into the shipped
// desktop and web icon files. It never redraws or resizes anything: every pixel
// comes from a Figma export frame named after its file ("ico-32", "icns-512").
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const root = fileURLToPath(new URL("..", import.meta.url));
const source = path.join(root, "desktop", "build", "icon-src");
const build = path.join(root, "desktop", "build");

const icoSizes = [256, 96, 72, 64, 48, 40, 36, 32, 30, 24, 20, 16];
const icnsBases = [16, 32, 128, 256, 512];

function readExport(name, size) {
  const file = path.join(source, `${name}.png`);
  const data = readFileSync(file);
  if (data.readUInt32BE(16) !== size || data.readUInt32BE(20) !== size) {
    throw new Error(`${file} must be ${size}x${size}`);
  }
  return data;
}

// Decodes an 8-bit RGBA, non-interlaced PNG (what Figma exports) into rows.
function decodePng(data) {
  let offset = 8;
  const chunks = [];
  let width = 0;
  let height = 0;
  while (offset < data.length) {
    const length = data.readUInt32BE(offset);
    const type = data.toString("ascii", offset + 4, offset + 8);
    const body = data.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) throw new Error("Expected 8-bit RGBA, non-interlaced PNG");
    } else if (type === "IDAT") chunks.push(body);
    offset += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(chunks));
  const stride = width * 4;
  const rows = [];
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const row = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x += 1) {
      const left = x >= 4 ? row[x - 4] : 0;
      const up = previous[x];
      const upLeft = x >= 4 ? previous[x - 4] : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const dLeft = Math.abs(estimate - left);
        const dUp = Math.abs(estimate - up);
        const dUpLeft = Math.abs(estimate - upLeft);
        predicted = dLeft <= dUp && dLeft <= dUpLeft ? left : dUp <= dUpLeft ? up : upLeft;
      }
      row[x] = (row[x] + predicted) & 255;
    }
    rows.push(row);
    previous = row;
  }
  return { width, height, rows };
}

// A 32-bit BMP frame: bottom-up BGRA pixels followed by a 1-bit AND mask.
function bmpFrame(png) {
  const { width, height, rows } = decodePng(png);
  const maskStride = Math.ceil(width / 32) * 4;
  const pixels = Buffer.alloc(width * height * 4);
  const mask = Buffer.alloc(maskStride * height);
  for (let y = 0; y < height; y += 1) {
    const row = rows[height - 1 - y];
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      pixels[at] = row[x * 4 + 2];
      pixels[at + 1] = row[x * 4 + 1];
      pixels[at + 2] = row[x * 4];
      pixels[at + 3] = row[x * 4 + 3];
      if (row[x * 4 + 3] === 0) mask[y * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(width, 4);
  header.writeInt32LE(height * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(pixels.length + mask.length, 20);
  return Buffer.concat([header, pixels, mask]);
}

function buildIco() {
  const frames = icoSizes.map((size) => {
    const png = readExport(`ico-${size}`, size);
    // 256 px stays PNG (the ICO convention); smaller frames are BMP for old shells.
    return { size, data: size === 256 ? png : bmpFrame(png) };
  });
  const directory = Buffer.alloc(6 + 16 * frames.length);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(frames.length, 4);
  let offset = directory.length;
  frames.forEach(({ size, data }, index) => {
    const at = 6 + index * 16;
    directory[at] = size % 256;
    directory[at + 1] = size % 256;
    directory.writeUInt16LE(1, at + 4);
    directory.writeUInt16LE(32, at + 6);
    directory.writeUInt32LE(data.length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  writeFileSync(path.join(build, "icon.ico"), Buffer.concat([directory, ...frames.map((frame) => frame.data)]));
}

function buildIcns() {
  if (process.platform !== "darwin") {
    console.warn("Skipping icon.icns: iconutil is only available on macOS.");
    return;
  }
  const work = mkdtempSync(path.join(os.tmpdir(), "pixivbiu-icons-"));
  try {
    const iconset = path.join(work, "icon.iconset");
    mkdirSync(iconset);
    for (const base of icnsBases) {
      for (const scale of [1, 2]) {
        const size = base * scale;
        const name = `icon_${base}x${base}${scale === 2 ? "@2x" : ""}.png`;
        writeFileSync(path.join(iconset, name), readExport(`icns-${size}`, size));
      }
    }
    execFileSync("iconutil", ["-c", "icns", iconset, "-o", path.join(build, "icon.icns")]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// Outputs that are a Figma export as-is: [export name, size, destination].
const copies = [
  ["icon-512", 512, path.join(build, "icon.png")],
  ["web-favicon-64", 64, path.join(root, "frontend", "public", "favicon.png")],
  ["web-logo-120", 120, path.join(root, "frontend", "src", "assets", "logo.png")],
  // macOS menu bar template image; the name tells Electron to treat it as one.
  ["tray-template-18", 18, path.join(build, "trayTemplate.png")],
  ["tray-template-36", 36, path.join(build, "trayTemplate@2x.png")],
];

for (const [name, size, destination] of copies) writeFileSync(destination, readExport(name, size));
buildIco();
buildIcns();
console.log("Icons rebuilt from desktop/build/icon-src.");
