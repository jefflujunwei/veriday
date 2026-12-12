import zlib from 'node:zlib';

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crc]);
}

const CHECK_V_POLY: ReadonlyArray<readonly [number, number]> = [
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

function pointInPoly(px: number, py: number, poly: ReadonlyArray<readonly [number, number]>): boolean {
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

function insideRoundedRect(
  x: number,
  y: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  r: number,
): boolean {
  const x1 = x0 + w;
  const y1 = y0 + h;
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const dx = x < x0 + r ? x0 + r - x : x > x1 - r ? x - (x1 - r) : 0;
  const dy = y < y0 + r ? y0 + r - y : y > y1 - r ? y - (y1 - r) : 0;
  return dx * dx + dy * dy <= r * r;
}

type Rgba = readonly [number, number, number, number];

const COLORS: Record<string, Rgba> = {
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

function sampleLogo(u: number, v: number, mode: 'emblem' | 'tile'): Rgba {
  let bx = u;
  let by = v;
  let bg = COLORS.transparent;

  if (mode === 'tile') {
    if (!insideRoundedRect(u, v, 4, 4, 112, 112, 24)) return COLORS.transparent;
    bg = COLORS.paper;
    bx = (u - 60) * 1.12 + 60;
    by = (v - 60) * 1.12 + 60;
  }

  if (!insideRoundedRect(bx, by, 12, 12, 96, 96, 14)) {
    return bg;
  }

  if (pointInPoly(bx, by, CHECK_V_POLY)) {
    return COLORS.white;
  }

  if (bx < 60 && by < 60) {
    return bx + by >= 72 ? COLORS.q1Dark : COLORS.q1Base;
  }
  if (bx >= 60 && by < 60) {
    return bx + by >= 120 ? COLORS.q2Dark : COLORS.q2Base;
  }
  if (bx < 60 && by >= 60) {
    const dx = bx - 12;
    const dy = by - 108;
    return dx * dx + dy * dy <= 48 * 48 ? COLORS.q3Leaf : bg;
  }
  const dx = bx - 84;
  const dy = by - 84;
  return dx * dx + dy * dy <= 24 * 24 ? COLORS.q4Mint : bg;
}

/**
 * Generates a crisp 4x supersampled Veriday Botanical Check-V PNG buffer in memory
 * so the Windows system tray and taskbar icon work out of the box.
 */
export function buildVeridayIconPng(size = 32, mode: 'emblem' | 'tile' = 'emblem'): Buffer {
  const ss = 4;
  const invTotal = 1 / (ss * ss);
  const raw = Buffer.alloc((size * 4 + 1) * size);

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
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
      const idx = rowStart + 1 + x * 4;
      if (outA > 0.0001) {
        raw[idx] = Math.round(rSum / aSum);
        raw[idx + 1] = Math.round(gSum / aSum);
        raw[idx + 2] = Math.round(bSum / aSum);
        raw[idx + 3] = Math.round(outA * 255);
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export const buildWarmJournalPng = buildVeridayIconPng;
