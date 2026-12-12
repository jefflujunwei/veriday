import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DesktopLocalStore } from '../db';

const dirs: string[] = [];

afterEach(() => {
  while (dirs.length > 0) {
    fs.rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

describe('DesktopLocalStore (Windows native SQLite + blob cache)', () => {
  it('persists records, dirty keys, remote batch merge, and binary blobs across restarts', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daybook-desktop-test-'));
    dirs.push(dir);

    const store1 = new DesktopLocalStore(dir);
    const snap1 = store1.loadSnapshot() as {
      statuses: unknown[];
      areas: unknown[];
      items: Array<{ id: string; title: string }>;
      dirtyKeys: string[];
    };
    expect(snap1.statuses.length).toBeGreaterThanOrEqual(5);
    expect(snap1.areas.length).toBeGreaterThanOrEqual(6);

    store1.saveRecord('items', { id: 'it_1', title: '桌面快捷键速记' }, true);
    const bytes = new Uint8Array(Buffer.from('desktop-attachment-data'));
    const sha = crypto.createHash('sha256').update(bytes).digest('hex');
    store1.putBlob(sha, bytes);
    store1.close();

    // Reopen fresh instance from disk to verify persistence
    const store2 = new DesktopLocalStore(dir);
    const snap2 = store2.loadSnapshot() as {
      items: Array<{ id: string; title: string }>;
      dirtyKeys: string[];
    };
    expect(snap2.items).toEqual([{ id: 'it_1', title: '桌面快捷键速记' }]);
    expect(snap2.dirtyKeys).toContain('items:it_1');
    expect(store2.hasBlob(sha)).toBe(true);
    expect(Buffer.from(store2.getBlob(sha)!).toString('utf-8')).toBe('desktop-attachment-data');

    store2.saveRemoteBatch(
      { items: [{ id: 'it_2', title: '来自手机同步' } as { id: string }] },
      ['items:it_1'],
    );
    const snap3 = store2.loadSnapshot() as {
      items: Array<{ id: string }>;
      dirtyKeys: string[];
    };
    expect(snap3.items).toHaveLength(2);
    expect(snap3.dirtyKeys).toEqual([]);
    store2.close();
  });
});
