import type {
  AppSettings,
  Attachment,
  SyncChangeset,
  SyncPullResponse,
  SyncPushResponse,
  WebhookSettings,
} from '@daybook/core';
import type { LocalSnapshot, StorageAdapter, SyncTableName } from '../storage/adapter';

export interface SyncResult {
  ok: boolean;
  pushedCount: number;
  pulledCount: number;
  uploadedBlobs: number;
  conflictItemIds: string[];
  latestSeq: number;
  serverTime?: string;
  error?: string;
}

function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function authHeaders(settings: AppSettings, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (settings.syncAuthToken.trim()) {
    headers.Authorization = `Bearer ${settings.syncAuthToken.trim()}`;
  }
  headers['X-Device-Id'] = encodeURIComponent(settings.deviceName || 'daybook-client');
  return headers;
}

export async function runFullSync(
  adapter: StorageAdapter,
  snapshot: LocalSnapshot,
): Promise<SyncResult> {
  const baseUrl = normalizeServerUrl(snapshot.settings.syncServerUrl);
  if (!baseUrl) {
    return {
      ok: false,
      pushedCount: 0,
      pulledCount: 0,
      uploadedBlobs: 0,
      conflictItemIds: [],
      latestSeq: snapshot.settings.lastServerSeq,
      error: '尚未配置同步服务端地址',
    };
  }

  try {
    // 1. Channel 2 (pre-push): upload any pending local attachment blobs (with HEAD dedup)
    let uploadedBlobs = 0;
    const syncedAttachmentUpdates: Attachment[] = [];
    for (const att of snapshot.attachments) {
      if (att.deletedAt || att.uploadState === 'synced') continue;
      const headRes = await fetch(`${baseUrl}/api/blobs/${att.sha256}`, {
        method: 'HEAD',
        headers: authHeaders(snapshot.settings),
      });
      if (headRes.status === 404) {
        const blob = await adapter.getBlob(att.sha256);
        if (!blob) continue;
        const putRes = await fetch(`${baseUrl}/api/blobs/${att.sha256}`, {
          method: 'PUT',
          headers: authHeaders(snapshot.settings, { 'Content-Type': 'application/octet-stream' }),
          body: blob,
        });
        if (!putRes.ok) {
          throw new Error(`附件上传失败 (${att.filename}: HTTP ${putRes.status})`);
        }
        uploadedBlobs += 1;
      } else if (!headRes.ok) {
        throw new Error(`附件校验失败 (HTTP ${headRes.status})`);
      }
      const updatedAtt: Attachment = { ...att, uploadState: 'synced' };
      await adapter.saveRecord('attachments', updatedAtt, true);
      syncedAttachmentUpdates.push(updatedAtt);
    }

    // 2. Channel 1: push dirty local records
    const dirtySet = new Set(snapshot.dirtyKeys);
    for (const att of syncedAttachmentUpdates) {
      dirtySet.add(`attachments:${att.id}`);
    }

    const pickDirty = <T extends { id: string }>(table: SyncTableName, list: T[]): T[] =>
      list.filter((item) => dirtySet.has(`${table}:${item.id}`));

    const attachmentMap = new Map(snapshot.attachments.map((a) => [a.id, a]));
    for (const a of syncedAttachmentUpdates) attachmentMap.set(a.id, a);

    const dirtyChanges: SyncChangeset = {
      statuses: pickDirty('statuses', snapshot.statuses),
      areas: pickDirty('areas', snapshot.areas),
      projects: pickDirty('projects', snapshot.projects),
      items: pickDirty('items', snapshot.items),
      subtasks: pickDirty('subtasks', snapshot.subtasks),
      completionLogs: pickDirty('completionLogs', snapshot.completionLogs),
      attachments: pickDirty('attachments', Array.from(attachmentMap.values())),
    };

    const dirtyCount =
      dirtyChanges.statuses.length +
      dirtyChanges.areas.length +
      dirtyChanges.projects.length +
      dirtyChanges.items.length +
      dirtyChanges.subtasks.length +
      dirtyChanges.completionLogs.length +
      dirtyChanges.attachments.length;

    let pushedCount = 0;
    let conflictItemIds: string[] = [];
    const pushedKeys = Array.from(dirtySet);

    if (dirtyCount > 0) {
      const pushRes = await fetch(`${baseUrl}/api/sync/push`, {
        method: 'POST',
        headers: authHeaders(snapshot.settings, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          deviceId: snapshot.settings.deviceName || 'daybook-client',
          changes: dirtyChanges,
        }),
      });
      if (!pushRes.ok) {
        const text = await pushRes.text().catch(() => '');
        throw new Error(`推送失败 (HTTP ${pushRes.status}): ${text}`);
      }
      const pushJson = (await pushRes.json()) as SyncPushResponse;
      pushedCount = pushJson.appliedCount;
      conflictItemIds = pushJson.conflictItemIds ?? [];
    }

    // 3. Pull remote changes since lastServerSeq
    const pullRes = await fetch(
      `${baseUrl}/api/sync/pull?since=${snapshot.settings.lastServerSeq}`,
      {
        method: 'GET',
        headers: authHeaders(snapshot.settings),
      },
    );
    if (!pullRes.ok) {
      const text = await pullRes.text().catch(() => '');
      throw new Error(`拉取失败 (HTTP ${pullRes.status}): ${text}`);
    }
    const pullJson = (await pullRes.json()) as SyncPullResponse;
    const pulledCount =
      pullJson.changes.statuses.length +
      (pullJson.changes.areas?.length ?? 0) +
      (pullJson.changes.projects?.length ?? 0) +
      pullJson.changes.items.length +
      pullJson.changes.subtasks.length +
      pullJson.changes.completionLogs.length +
      pullJson.changes.attachments.length;

    await adapter.saveRemoteBatch(pullJson.changes, pushedKeys);
    await adapter.saveSettings({
      ...snapshot.settings,
      lastServerSeq: pullJson.latestSeq,
      lastSyncedAt: pullJson.serverTime,
    });

    return {
      ok: true,
      pushedCount,
      pulledCount,
      uploadedBlobs,
      conflictItemIds,
      latestSeq: pullJson.latestSeq,
      serverTime: pullJson.serverTime,
    };
  } catch (err) {
    return {
      ok: false,
      pushedCount: 0,
      pulledCount: 0,
      uploadedBlobs: 0,
      conflictItemIds: [],
      latestSeq: snapshot.settings.lastServerSeq,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function downloadRemoteBlob(
  adapter: StorageAdapter,
  settings: AppSettings,
  sha256: string,
  mimeType: string,
): Promise<Blob | null> {
  const cached = await adapter.getBlob(sha256);
  if (cached) {
    return cached.type ? cached : new Blob([cached], { type: mimeType });
  }
  const baseUrl = normalizeServerUrl(settings.syncServerUrl);
  if (!baseUrl) return null;
  const res = await fetch(`${baseUrl}/api/blobs/${sha256}`, {
    method: 'GET',
    headers: authHeaders(settings),
  });
  if (!res.ok) return null;
  const raw = await res.blob();
  const typed = new Blob([raw], { type: mimeType });
  await adapter.putBlob(sha256, typed);
  return typed;
}

export async function fetchServerWebhookSettings(
  settings: AppSettings,
): Promise<WebhookSettings> {
  const baseUrl = normalizeServerUrl(settings.syncServerUrl);
  const res = await fetch(`${baseUrl}/api/settings/webhook`, {
    headers: authHeaders(settings),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as WebhookSettings;
}

export async function saveServerWebhookSettings(
  settings: AppSettings,
  webhook: WebhookSettings,
): Promise<WebhookSettings> {
  const baseUrl = normalizeServerUrl(settings.syncServerUrl);
  const res = await fetch(`${baseUrl}/api/settings/webhook`, {
    method: 'PUT',
    headers: authHeaders(settings, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(webhook),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { settings: WebhookSettings };
  return data.settings;
}

export async function triggerServerWebhookTest(
  settings: AppSettings,
): Promise<{ ok: boolean; results: Array<{ channelName: string; ok: boolean; error?: string }> }> {
  const baseUrl = normalizeServerUrl(settings.syncServerUrl);
  const res = await fetch(`${baseUrl}/api/webhooks/test`, {
    method: 'POST',
    headers: authHeaders(settings),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as {
    ok: boolean;
    results: Array<{ channelName: string; ok: boolean; error?: string }>;
  };
}
