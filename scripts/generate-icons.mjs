import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const rootDir = path.resolve(import.meta.dirname, '..');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crc]);
}

function encodePng(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Point-in-polygon ray casting test for the exact Veriday Botanical Check-V polygon
 * in normalized 0..120 SVG coordinate space.
 */
const CHECK_V_POLY = [
  [29, 44],
  [42.5, 44],
  [57, 73],
  [82, 24],
  [96.5, 24],
  [61.5, 92],
  [61, 108],
  [54, 108],
  [53.5, 92],
];

function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function insideRoundedRect(x, y, x0, y0, w, h, r) {
  const x1 = x0 + w;
  const y1 = y0 + h;
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const dx = x < x0 + r ? x0 + r - x : x > x1 - r ? x - (x1 - r) : 0;
  const dy = y < y0 + r ? y0 + r - y : y > y1 - r ? y - (y1 - r) : 0;
  return dx * dx + dy * dy <= r * r;
}

const COLORS = {
  q1Base: [0x0f, 0x56, 0x42, 0xff],
  q1Dark: [0x08, 0x3b, 0x2d, 0xff],
  q2Base: [0x1c, 0xc0, 0x86, 0xff],
  q2Dark: [0x0e, 0x8b, 0x67, 0xff],
  q3Leaf: [0x23, 0xca, 0x88, 0xff],
  q4Mint: [0x64, 0xee, 0xb8, 0xff],
  white: [0xff, 0xff, 0xff, 0xff],
  paper: [0xfa, 0xf7, 0xf2, 0xff],
  transparent: [0, 0, 0, 0],
};

/**
 * Sample the Botanical Check-V emblem at (u, v) in 0..120 space.
 * mode: 'tile' (warm paper rounded tile), 'emblem' (transparent outside rounded emblem),
 * 'round' (circular warm paper icon), 'foreground' (Android adaptive icon safe-zone centered)
 */
function sampleLogo(u, v, mode) {
  let bx = u;
  let by = v;
  let bg = COLORS.transparent;

  if (mode === 'tile') {
    if (!insideRoundedRect(u, v, 4, 4, 112, 112, 24)) return COLORS.transparent;
    bg = COLORS.paper;
    bx = (u - 60) * 1.12 + 60;
    by = (v - 60) * 1.12 + 60;
  } else if (mode === 'round') {
    const d2 = (u - 60) * (u - 60) + (v - 60) * (v - 60);
    if (d2 > 56 * 56) return COLORS.transparent;
    bg = COLORS.paper;
    bx = (u - 60) * 1.24 + 60;
    by = (v - 60) * 1.24 + 60;
  } else if (mode === 'foreground') {
    // Adaptive icon safe zone (center 66% of 108dp canvas)
    bx = (u - 60) * 1.65 + 60;
    by = (v - 60) * 1.65 + 60;
    bg = COLORS.transparent;
  }

  if (!insideRoundedRect(bx, by, 12, 12, 96, 96, 14)) {
    return bg;
  }

  if (pointInPoly(bx, by, CHECK_V_POLY)) {
    return COLORS.white;
  }

  // Q1 Top-Left: [12..60, 12..60]
  if (bx < 60 && by < 60) {
    // Diagonal line from (12,60) to (60,12): bx + by >= 72 is lower-right dark triangle
    return bx + by >= 72 ? COLORS.q1Dark : COLORS.q1Base;
  }
  // Q2 Top-Right: [60..108, 12..60]
  if (bx >= 60 && by < 60) {
    // Diagonal line from (60,60) to (108,12): bx + by >= 120 is lower-right deeper emerald triangle
    return bx + by >= 120 ? COLORS.q2Dark : COLORS.q2Base;
  }
  // Q3 Bottom-Left: quarter circle centered at (12, 108) with radius 48
  if (bx < 60 && by >= 60) {
    const dx = bx - 12;
    const dy = by - 108;
    return dx * dx + dy * dy <= 48 * 48 ? COLORS.q3Leaf : bg;
  }
  // Q4 Bottom-Right: full circle centered at (84, 84) radius 24
  const dx = bx - 84;
  const dy = by - 84;
  return dx * dx + dy * dy <= 24 * 24 ? COLORS.q4Mint : bg;
}

function renderIconPng(size, mode = 'emblem', ss = 4) {
  const rgba = Buffer.alloc(size * size * 4);
  const invTotal = 1 / (ss * ss);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;
      for (let sy = 0; sy < ss; sy += 1) {
        for (let sx = 0; sx < ss; sx += 1) {
          const u = ((x + (sx + 0.5) / ss) / size) * 120;
          const v = ((y + (sy + 0.5) / ss) / size) * 120;
          const [r, g, b, a] = sampleLogo(u, v, mode);
          const alpha = a / 255;
          rSum += r * alpha;
          gSum += g * alpha;
          bSum += b * alpha;
          aSum += alpha;
        }
      }
      const outA = aSum * invTotal;
      const idx = (y * size + x) * 4;
      if (outA > 0.0001) {
        rgba[idx] = Math.round(rSum / aSum);
        rgba[idx + 1] = Math.round(gSum / aSum);
        rgba[idx + 2] = Math.round(bSum / aSum);
        rgba[idx + 3] = Math.round(outA * 255);
      }
    }
  }
  return encodePng(size, rgba);
}

/**
 * Packs PNG frames into a standard Windows multi-resolution .ico file.
 */
function buildIcoFromPngs(frames) {
  const count = frames.length;
  const header = Buffer.alloc(6 + count * 16);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: ICO
  header.writeUInt16LE(count, 4);

  let offset = header.length;
  for (let i = 0; i < count; i += 1) {
    const { size, png } = frames[i];
    const entryOffset = 6 + i * 16;
    header[entryOffset] = size >= 256 ? 0 : size;
    header[entryOffset + 1] = size >= 256 ? 0 : size;
    header[entryOffset + 2] = 0;
    header[entryOffset + 3] = 0;
    header.writeUInt16LE(1, entryOffset + 4);
    header.writeUInt16LE(32, entryOffset + 6);
    header.writeUInt32LE(png.length, entryOffset + 8);
    header.writeUInt32LE(offset, entryOffset + 12);
    offset += png.length;
  }
  return Buffer.concat([header, ...frames.map((f) => f.png)]);
}

function writeOut(relPath, buf) {
  const full = path.join(rootDir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, buf);
  console.log(`Generated ${relPath} (${buf.length} bytes)`);
}

// 1. Brand master PNG + Web PWA icons
const icon512 = renderIconPng(512, 'tile', 4);
const emblem512 = renderIconPng(512, 'emblem', 4);
writeOut('brand/logo/veriday-emblem-512.png', emblem512);
writeOut('brand/logo/veriday-app-icon-512.png', icon512);
writeOut('apps/web/public/icon-192.png', renderIconPng(192, 'tile', 4));
writeOut('apps/web/public/icon-512.png', icon512);

// 2. Windows Desktop Electron icon (.ico multi-res + 512px PNG)
const winSizes = [16, 24, 32, 48, 64, 128, 256];
const winFrames = winSizes.map((s) => ({
  size: s,
  png: renderIconPng(s, s <= 32 ? 'emblem' : 'tile', 4),
}));
writeOut('apps/desktop/assets/icon.ico', buildIcoFromPngs(winFrames));
writeOut('apps/desktop/assets/icon.png', icon512);

// 3. Android Launcher mipmaps (mdpi..xxxhdpi: standard, round, and adaptive foreground)
const androidDensities = [
  { name: 'mdpi', launcher: 48, fg: 108 },
  { name: 'hdpi', launcher: 72, fg: 162 },
  { name: 'xhdpi', launcher: 96, fg: 216 },
  { name: 'xxhdpi', launcher: 144, fg: 324 },
  { name: 'xxxhdpi', launcher: 192, fg: 432 },
];

for (const d of androidDensities) {
  const base = `apps/mobile/android/app/src/main/res/mipmap-${d.name}`;
  writeOut(`${base}/ic_launcher.png`, renderIconPng(d.launcher, 'tile', 4));
  writeOut(`${base}/ic_launcher_round.png`, renderIconPng(d.launcher, 'round', 4));
  writeOut(`${base}/ic_launcher_foreground.png`, renderIconPng(d.fg, 'foreground', 3));
}
