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

/**
 * Generates a crisp warm-terracotta rounded journal icon PNG buffer in memory
 * so the Windows system tray and taskbar icon work out of the box.
 */
export function buildWarmJournalPng(size = 32): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const radius = size * 0.24;

  const insideRoundedRect = (x: number, y: number, pad: number, r: number) => {
    const min = pad;
    const max = size - 1 - pad;
    if (x < min || x > max || y < min || y > max) return false;
    const dx = x < min + r ? min + r - x : x > max - r ? x - (max - r) : 0;
    const dy = y < min + r ? min + r - y : y > max - r ? y - (max - r) : 0;
    return dx * dx + dy * dy <= r * r;
  };

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < size; x += 1) {
      const idx = rowStart + 1 + x * 4;
      if (!insideRoundedRect(x, y, 1, radius)) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Warm terracotta cover (#C96A4B) with cream journal page stripe (#FAF7F2)
      const isPage =
        x >= Math.floor(size * 0.28) &&
        x <= Math.floor(size * 0.78) &&
        y >= Math.floor(size * 0.22) &&
        y <= Math.floor(size * 0.78);
      const isLine =
        isPage &&
        x >= Math.floor(size * 0.36) &&
        x <= Math.floor(size * 0.70) &&
        (y === Math.floor(size * 0.38) ||
          y === Math.floor(size * 0.50) ||
          y === Math.floor(size * 0.62));

      if (isLine) {
        raw[idx] = 0xc9;
        raw[idx + 1] = 0x6a;
        raw[idx + 2] = 0x4b;
        raw[idx + 3] = 0xff;
      } else if (isPage) {
        raw[idx] = 0xfa;
        raw[idx + 1] = 0xf7;
        raw[idx + 2] = 0xf2;
        raw[idx + 3] = 0xff;
      } else {
        raw[idx] = 0xc9;
        raw[idx + 1] = 0x6a;
        raw[idx + 2] = 0x4b;
        raw[idx + 3] = 0xff;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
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
