import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DesktopLocalStore } from '../db';
import { DesktopLanSyncHost } from '../lanSyncHost';

const dirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daybook-desktop-test-'));
  dirs.push(dir);
  return dir;
}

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

  it('serves LAN sync push/pull, conflict note merge, and audio blob dedup directly from DesktopLocalStore', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daybook-lan-host-test-'));
    dirs.push(dir);

    const store = new DesktopLocalStore(dir);
    let remoteNotified = 0;
    const host = new DesktopLanSyncHost(store, () => {
      remoteNotified += 1;
    });

    const cfg = store.getLanHostConfig();
    const status = await host.start(0, cfg.secret);
    expect(status.running).toBe(true);
    const baseUrl = `http://127.0.0.1:${status.port}`;

    try {
      // Seed an existing desktop item before Android connects
      store.saveRecord(
        'items',
        {
          id: 'item_pc_1',
          title: 'PC端任务',
          notesMd: '桌面备注',
          updatedAt: '2026-12-13T01:00:00.000Z',
          deletedAt: null,
        },
        false,
      );

      // Health is public
      const health = await fetch(`${baseUrl}/api/health`);
      expect(health.status).toBe(200);
      const healthJson = (await health.json()) as { ok: boolean; service: string };
      expect(healthJson.ok).toBe(true);
      expect(healthJson.service).toBe('veriday-desktop-lan');

      // Unauthorized pull fails with 401
      const unauth = await fetch(`${baseUrl}/api/sync/pull?since=0`);
      expect(unauth.status).toBe(401);

      const authHeaders = {
        Authorization: `Bearer ${cfg.secret}`,
        'Content-Type': 'application/json',
      };

      // Initial Android pull gets PC's seeded item
      const pull1 = await fetch(`${baseUrl}/api/sync/pull?since=0`, { headers: authHeaders });
      expect(pull1.status).toBe(200);
      const pull1Json = (await pull1.json()) as {
        latestSeq: number;
        changes: { items: Array<{ id: string }> };
      };
      expect(pull1Json.changes.items.some((i) => i.id === 'item_pc_1')).toBe(true);

      // Android pushes a conflicting edit + a brand-new voice task
      const pushRes = await fetch(`${baseUrl}/api/sync/push`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          deviceId: 'android',
          changes: {
            items: [
              {
                id: 'item_pc_1',
                title: 'PC端任务',
                notesMd: '手机补充备注',
                updatedAt: '2026-12-13T01:05:00.000Z',
                deletedAt: null,
              },
              {
                id: 'item_android_voice',
                title: '手机语音速记',
                notesMd: '> 🎙 原话',
                updatedAt: '2026-12-13T01:06:00.000Z',
                deletedAt: null,
              },
            ],
          },
        }),
      });
      expect(pushRes.status).toBe(200);
      const pushJson = (await pushRes.json()) as {
        appliedCount: number;
        conflictItemIds: string[];
      };
      expect(pushJson.appliedCount).toBe(2);
      expect(pushJson.conflictItemIds).toEqual(['item_pc_1']);
      expect(remoteNotified).toBe(1);

      // Verify both notes preserved in PC store
      const snap = store.loadSnapshot() as { items: Array<{ id: string; notesMd: string }> };
      const mergedPc = snap.items.find((i) => i.id === 'item_pc_1');
      expect(mergedPc?.notesMd).toContain('手机补充备注');
      expect(mergedPc?.notesMd).toContain('桌面备注');

      // Audio blob upload + HEAD + GET
      const audioBytes = Buffer.from('android-m4a-recording-data');
      const sha = crypto.createHash('sha256').update(audioBytes).digest('hex');
      const headMissing = await fetch(`${baseUrl}/api/blobs/${sha}`, {
        method: 'HEAD',
        headers: { Authorization: `Bearer ${cfg.secret}` },
      });
      expect(headMissing.status).toBe(404);

      const putBlob = await fetch(`${baseUrl}/api/blobs/${sha}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${cfg.secret}`,
          'Content-Type': 'application/octet-stream',
        },
        body: audioBytes,
      });
      expect(putBlob.status).toBe(200);

      const getBlob = await fetch(`${baseUrl}/api/blobs/${sha}`, {
        headers: { Authorization: `Bearer ${cfg.secret}` },
      });
      expect(getBlob.status).toBe(200);
      expect(Buffer.from(await getBlob.arrayBuffer()).toString('utf-8')).toBe(
        'android-m4a-recording-data',
      );
    } finally {
      await host.stop();
      store.close();
    }
  });

  it('runs v3 full backup with blobs, prunes old auto-backups, and restores into a fresh desktop store', () => {
    const srcDir = makeTempDir();
    const backupDir = makeTempDir();
    const dstDir = makeTempDir();
    const src = new DesktopLocalStore(srcDir);
    const dst = new DesktopLocalStore(dstDir);
    try {
      const voiceBytes = new Uint8Array([0, 1, 2, 3, 250, 251, 252, 253]);
      const sha = crypto.createHash('sha256').update(voiceBytes).digest('hex');
      src.putBlob(sha, voiceBytes);
      src.saveRecord(
        'items',
        {
          id: 'item_backup_1',
          title: '含语音与截图的重要事项',
          notesMd: '测试完整备份恢复',
          statusId: 'status_todo',
          priority: 'high',
          assignee: null,
          areaId: 'area_work',
          projectId: null,
          startDate: null,
          dueDate: '2026-12-20',
          recurrence: null,
          nextOccurrenceDate: null,
          completedAt: null,
          createdAt: '2026-12-13T03:00:00.000Z',
          updatedAt: '2026-12-13T03:00:00.000Z',
          archivedAt: null,
          deletedAt: null,
        },
        true,
      );
      src.saveRecord(
        'attachments',
        {
          id: 'att_backup_1',
          itemId: 'item_backup_1',
          filename: 'voice-note.m4a',
          mimeType: 'audio/mp4',
          size: voiceBytes.byteLength,
          sha256: sha,
          uploadState: 'synced',
          createdAt: '2026-12-13T03:00:00.000Z',
          updatedAt: '2026-12-13T03:00:00.000Z',
          deletedAt: null,
        },
        true,
      );

      // Seed 3 older auto-backup files so pruning with keepCount=2 keeps only newest 2
      fs.writeFileSync(path.join(backupDir, 'veriday-backup-20260101-010000-full.json'), '{}');
      fs.writeFileSync(path.join(backupDir, 'veriday-backup-20260102-010000-full.json'), '{}');
      fs.writeFileSync(path.join(backupDir, 'veriday-backup-20260103-010000-full.json'), '{}');

      src.saveAutoBackupConfig({
        enabled: true,
        dirPath: backupDir,
        intervalHours: 24,
        keepCount: 2,
        includeBlobs: true,
      });

      const res = src.runAutoBackup('0.5.2');
      expect(res.ok).toBe(true);
      expect(res.blobCount).toBe(1);
      expect(res.prunedCount).toBe(2);

      const remaining = fs
        .readdirSync(backupDir)
        .filter((f) => f.startsWith('veriday-backup-'));
      expect(remaining.length).toBe(2);

      // Restore that single backup file into a brand-new desktop store
      const restored = dst.importBackupFromFile(res.filePath);
      expect(restored.version).toBe(3);
      expect(restored.itemCount).toBe(1);
      expect(restored.blobCount).toBe(1);

      const dstSnap = dst.loadSnapshot() as { items: Array<{ id: string; title: string }> };
      expect(dstSnap.items.find((i) => i.id === 'item_backup_1')?.title).toBe('含语音与截图的重要事项');
      const restoredBlob = dst.getBlob(sha);
      expect(restoredBlob).not.toBeNull();
      expect(Array.from(restoredBlob!)).toEqual(Array.from(voiceBytes));
    } finally {
      src.close();
      dst.close();
    }
  });

  it('saveRemoteBatch protects newer local edits from being rolled back by stale echoed sync pull', () => {
    const dir = makeTempDir();
    const store = new DesktopLocalStore(dir);
    try {
      // User was typing and edited the item locally at T2 while a sync carrying T1 was in flight
      store.saveRecord(
        'items',
        {
          id: 'item_live',
          title: '删掉错别字后的最新标题',
          notesMd: '最新正文内容',
          updatedAt: '2026-12-16T10:00:02.000Z',
        },
        true,
      );

      // Sync completes and tries to clear dirtyKeys for T1 and apply echoed T1 item from server
      store.saveRemoteBatch(
        {
          items: [
            {
              id: 'item_live',
              title: '旧的带错别字的标题',
              notesMd: '旧正文',
              updatedAt: '2026-12-16T10:00:01.000Z',
            },
          ],
        },
        ['items:item_live'],
        { 'items:item_live': '2026-12-16T10:00:01.000Z' },
      );

      const snap = store.loadSnapshot() as {
        items: Array<{ id: string; title: string; notesMd: string }>;
        dirtyKeys: string[];
      };
      const item = snap.items.find((i) => i.id === 'item_live');
      expect(item?.title).toBe('删掉错别字后的最新标题');
      expect(item?.notesMd).toBe('最新正文内容');
      // Key MUST remain dirty so the newer T2 edit gets pushed on the next sync
      expect(snap.dirtyKeys).toContain('items:item_live');

      // Once T2 itself is pushed, dirtyKeys clears cleanly
      store.saveRemoteBatch(
        {
          items: [
            {
              id: 'item_live',
              title: '删掉错别字后的最新标题',
              notesMd: '最新正文内容',
              updatedAt: '2026-12-16T10:00:02.000Z',
            },
          ],
        },
        ['items:item_live'],
        { 'items:item_live': '2026-12-16T10:00:02.000Z' },
      );
      const snapAfter = store.loadSnapshot() as { dirtyKeys: string[] };
      expect(snapAfter.dirtyKeys).not.toContain('items:item_live');
    } finally {
      store.close();
    }
  });
});
