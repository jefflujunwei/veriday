import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_AREAS, DEFAULT_SETTINGS, DEFAULT_STATUSES, type Attachment, type Item } from '@daybook/core';
import type { LocalSnapshot, StorageAdapter } from '../storage/adapter';
import { flushDirtyPushKeepalive, runFullSync } from '../sync/syncEngine';
import {
  base64ToUint8,
  buildBackupBundleJson,
  restoreBackupBundleJson,
  uint8ToBase64,
} from '../utils/backup';

function makeMockItem(id: string, title: string): Item {
  return {
    id,
    title,
    notesMd: 'Markdown 笔记',
    statusId: 'status_todo',
    priority: 'medium',
    assignee: null,
    areaId: 'area_work',
    projectId: null,
    startDate: null,
    dueDate: '2026-12-20',
    recurrence: null,
    nextOccurrenceDate: null,
    completedAt: null,
    createdAt: '2026-12-13T01:00:00.000Z',
    updatedAt: '2026-12-13T01:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
  };
}

describe('v3 full backup bundle & forceFullPush disaster rescue', () => {
  it('roundtrips v3 backup bundle with binary blobs and stays compatible with v2 JSON', async () => {
    const rawBytes = new Uint8Array(70_000);
    for (let i = 0; i < rawBytes.length; i += 1) rawBytes[i] = i % 251;
    expect(Array.from(base64ToUint8(uint8ToBase64(rawBytes)).slice(0, 32))).toEqual(
      Array.from(rawBytes.slice(0, 32)),
    );

    const sha = crypto.createHash('sha256').update(rawBytes).digest('hex');
    const srcBlobs = new Map<string, Blob>([[sha, new Blob([rawBytes], { type: 'image/png' })]]);
    const att: Attachment = {
      id: 'att_1',
      itemId: 'item_1',
      filename: 'screenshot.png',
      mimeType: 'image/png',
      sizeBytes: rawBytes.byteLength,
      width: 100,
      height: 100,
      sha256: sha,
      uploadState: 'synced',
      createdAt: '2026-12-13T01:00:00.000Z',
      updatedAt: '2026-12-13T01:00:00.000Z',
      deletedAt: null,
    };
    const snapshot: LocalSnapshot = {
      statuses: DEFAULT_STATUSES,
      areas: DEFAULT_AREAS,
      projects: [],
      items: [makeMockItem('item_1', '带截图的任务')],
      subtasks: [],
      completionLogs: [],
      attachments: [att],
      settings: { ...DEFAULT_SETTINGS },
      dirtyKeys: [],
      seeded: true,
    };

    const exported = await buildBackupBundleJson(
      snapshot,
      async (key) => srcBlobs.get(key) ?? null,
      { includeBlobs: true, appVersion: '0.5.2' },
    );
    expect(exported.blobCount).toBe(1);
    expect(exported.missingBlobCount).toBe(0);
    expect(exported.filename).toContain('-full.json');

    const restoredBlobs = new Map<string, Blob>();
    let restoredItemCount = 0;
    const dstAdapter = {
      putBlob: async (k: string, b: Blob) => {
        restoredBlobs.set(k, b);
      },
      replaceAllData: async (data: { items: Item[] }) => {
        restoredItemCount = data.items.length;
      },
    };

    const res = await restoreBackupBundleJson(exported.json, dstAdapter);
    expect(res.version).toBe(3);
    expect(res.itemCount).toBe(1);
    expect(res.blobCount).toBe(1);
    expect(restoredItemCount).toBe(1);

    const recoveredBlob = restoredBlobs.get(sha);
    expect(recoveredBlob).toBeDefined();
    const recoveredBytes = new Uint8Array(await recoveredBlob!.arrayBuffer());
    expect(recoveredBytes.byteLength).toBe(rawBytes.byteLength);
    expect(recoveredBytes[69_999]).toBe(rawBytes[69_999]);

    // Legacy v2 JSON without blobs still restores cleanly
    const v2 = await buildBackupBundleJson(snapshot, async () => null, { includeBlobs: false });
    const v2Res = await restoreBackupBundleJson(v2.json, dstAdapter);
    expect(v2Res.version).toBe(2);
    expect(v2Res.itemCount).toBe(1);
    expect(v2Res.blobCount).toBe(0);
  });

  it('forceFullPush uploads clean synced items and blobs to a fresh host and pulls from since=0', async () => {
    const audioBytes = new Uint8Array([10, 20, 30, 40, 50]);
    const sha = crypto.createHash('sha256').update(audioBytes).digest('hex');
    const att: Attachment = {
      id: 'att_old',
      itemId: 'item_old',
      filename: 'old-voice.m4a',
      mimeType: 'audio/mp4',
      sizeBytes: audioBytes.byteLength,
      width: null,
      height: null,
      sha256: sha,
      uploadState: 'synced', // Already synced to dead old PC!
      createdAt: '2026-12-10T01:00:00.000Z',
      updatedAt: '2026-12-10T01:00:00.000Z',
      deletedAt: null,
    };

    const snapshot: LocalSnapshot = {
      statuses: DEFAULT_STATUSES,
      areas: DEFAULT_AREAS,
      projects: [],
      items: [makeMockItem('item_old', '旧电脑里已同步过的历史任务')],
      subtasks: [],
      completionLogs: [],
      attachments: [att],
      settings: {
        ...DEFAULT_SETTINGS,
        syncServerUrl: 'http://192.168.1.99:8787',
        syncAuthToken: 'new-pc-secret',
        lastServerSeq: 999, // High cursor from dead old PC
      },
      dirtyKeys: [], // Nothing dirty!
      seeded: true,
    };

    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ method, url, body: init?.body });
      if (method === 'HEAD' && url.includes(`/api/blobs/${sha}`)) {
        return new Response(null, { status: 404 });
      }
      if (method === 'PUT' && url.includes(`/api/blobs/${sha}`)) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (method === 'POST' && url.endsWith('/api/sync/push')) {
        const payload = JSON.parse(String(init?.body)) as { changes: { items: Item[] } };
        return new Response(
          JSON.stringify({
            latestSeq: 1,
            appliedCount: payload.changes.items.length,
            conflictItemIds: [],
            serverTime: '2026-12-13T04:00:00.000Z',
          }),
          { status: 200 },
        );
      }
      if (method === 'GET' && url.includes('/api/sync/pull')) {
        return new Response(
          JSON.stringify({
            latestSeq: 1,
            serverTime: '2026-12-13T04:00:00.000Z',
            changes: {
              statuses: [],
              areas: [],
              projects: [],
              items: [],
              subtasks: [],
              completionLogs: [],
              attachments: [],
            },
          }),
          { status: 200 },
        );
      }
      return new Response('unexpected', { status: 500 });
    });

    vi.stubGlobal('fetch', fetchMock);
    try {
      const adapter: Partial<StorageAdapter> = {
        getBlob: async (k) => (k === sha ? new Blob([audioBytes], { type: 'audio/mp4' }) : null),
        saveRecord: async () => {},
        saveRemoteBatch: async () => {},
        saveSettings: async () => {},
      };

      const res = await runFullSync(adapter as StorageAdapter, snapshot, { forceFullPush: true });
      expect(res.ok).toBe(true);
      expect(res.uploadedBlobs).toBe(1);
      expect(res.pushedCount).toBe(1);
      expect(res.latestSeq).toBe(1);
      expect(calls.some((c) => c.method === 'PUT' && c.url.includes(sha))).toBe(true);
      expect(calls.some((c) => c.method === 'GET' && c.url.endsWith('/api/sync/pull?since=0'))).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('flushDirtyPushKeepalive dispatches a keepalive push when unsynced local changes exist', () => {
    const item = makeMockItem('item_dirty_1', '关页前刚刚调整好的任务');
    const snapshot: LocalSnapshot = {
      statuses: DEFAULT_STATUSES,
      areas: DEFAULT_AREAS,
      projects: [],
      items: [item],
      subtasks: [],
      completionLogs: [],
      attachments: [],
      settings: {
        ...DEFAULT_SETTINGS,
        syncServerUrl: 'https://veriday.daoyaotu.cn',
        syncAuthToken: 'my-vps-secret',
      },
      dirtyKeys: ['items:item_dirty_1'],
      seeded: true,
    };

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const sent = flushDirtyPushKeepalive(snapshot);
      expect(sent).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe('https://veriday.daoyaotu.cn/api/sync/push');
      expect(init.keepalive).toBe(true);
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer my-vps-secret');
      const parsed = JSON.parse(String(init.body)) as { changes: { items: Item[] } };
      expect(parsed.changes.items.map((i) => i.id)).toEqual(['item_dirty_1']);

      // No-op when nothing is dirty
      expect(flushDirtyPushKeepalive({ ...snapshot, dirtyKeys: [] })).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('runFullSync passes pushedUpdatedAt so in-flight typing edits are never rolled back by echoed pull', async () => {
    const pushedItem: Item = {
      ...makeMockItem('item_typing', '写了一半的标题'),
      updatedAt: '2026-12-16T10:00:00.000Z',
    };
    const snapshot: LocalSnapshot = {
      statuses: DEFAULT_STATUSES,
      areas: DEFAULT_AREAS,
      projects: [],
      items: [pushedItem],
      subtasks: [],
      completionLogs: [],
      attachments: [],
      settings: {
        ...DEFAULT_SETTINGS,
        syncServerUrl: 'https://veriday.daoyaotu.cn',
        syncAuthToken: 'secret',
        lastServerSeq: 10,
      },
      dirtyKeys: ['items:item_typing'],
      seeded: true,
    };

    let capturedClearKeys: string[] = [];
    let capturedPushedAt: Record<string, string> | undefined;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'POST' && url.endsWith('/api/sync/push')) {
        return new Response(
          JSON.stringify({
            latestSeq: 11,
            appliedCount: 1,
            conflictItemIds: [],
            serverTime: '2026-12-16T10:00:00.500Z',
          }),
          { status: 200 },
        );
      }
      if (method === 'GET' && url.includes('/api/sync/pull')) {
        // Server echoes back the older pushedItem because seq increased from 10 to 11
        return new Response(
          JSON.stringify({
            latestSeq: 11,
            serverTime: '2026-12-16T10:00:00.500Z',
            changes: {
              statuses: [],
              areas: [],
              projects: [],
              items: [pushedItem],
              subtasks: [],
              completionLogs: [],
              attachments: [],
            },
          }),
          { status: 200 },
        );
      }
      return new Response('unexpected', { status: 500 });
    });

    vi.stubGlobal('fetch', fetchMock);
    try {
      const adapter: Partial<StorageAdapter> = {
        getBlob: async () => null,
        saveRecord: async () => {},
        saveRemoteBatch: async (_changes, clearDirtyKeys = [], pushedUpdatedAt) => {
          capturedClearKeys = clearDirtyKeys;
          capturedPushedAt = pushedUpdatedAt;
        },
        saveSettings: async () => {},
      };

      const res = await runFullSync(adapter as StorageAdapter, snapshot);
      expect(res.ok).toBe(true);
      expect(capturedClearKeys).toEqual(['items:item_typing']);
      expect(capturedPushedAt).toEqual({
        'items:item_typing': '2026-12-16T10:00:00.000Z',
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
