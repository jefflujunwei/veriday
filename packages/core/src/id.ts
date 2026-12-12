let lastTimestamp = 0;
let seqCounter = 0;

/**
 * Generates a collision-resistant, lexicographically time-sortable ID
 * without relying on platform-specific crypto APIs.
 */
export function newId(prefix = ''): string {
  const now = Date.now();
  if (now === lastTimestamp) {
    seqCounter += 1;
  } else {
    lastTimestamp = now;
    seqCounter = 0;
  }

  const tsHex = now.toString(36).padStart(9, '0');
  const seqHex = seqCounter.toString(36).padStart(2, '0');

  let rand = '';
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(6);
    globalThis.crypto.getRandomValues(bytes);
    rand = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  } else {
    rand = Math.random().toString(16).slice(2, 14).padEnd(12, '0');
  }

  return prefix ? `${prefix}_${tsHex}${seqHex}${rand}` : `${tsHex}${seqHex}${rand}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}
