import type {
  AppSettings,
  Attachment,
  GoogleCalendarPublicStatus,
  GoogleCalendarRemoteItem,
  GoogleCalendarSettings,
  GoogleCalendarSyncReport,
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

export interface SyncOptions {
  /** Push all local records and verify/upload all local blobs to current host (for new-PC disaster rescue) */
  forceFullPush?: boolean;
}

export interface SameOriginHealthInfo {
  origin: string;
  version?: string;
  latestSeq?: number;
  aiAvailable?: boolean;
}

/**
 * Probes whether the current HTTP(S) web origin also serves the DayBook sync API at /api/health.
 * Allows self-hosted VPS web deployments (e.g. https://veriday.daoyaotu.cn) to guide users
 * into 1-click cloud sync instead of accidentally staying in browser-only local storage.
 */
export async function probeSameOriginSyncServer(): Promise<SameOriginHealthInfo | null> {
  if (typeof window === 'undefined') return null;
  const proto = window.location?.protocol;
  if (proto !== 'http:' && proto !== 'https:') return null;
  const origin = window.location.origin;
  if (!origin || origin === 'null') return null;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), 3000) : null;
  try {
    const res = await fetch(`${origin}/api/health`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      ok?: boolean;
      service?: string;
      version?: string;
      latestSeq?: number;
      aiAvailable?: boolean;
    };
    if (!json || json.ok !== true || json.service !== 'daybook-server') return null;
    return {
      origin,
      version: json.version,
      latestSeq: typeof json.latestSeq === 'number' ? json.latestSeq : undefined,
      aiAvailable: Boolean(json.aiAvailable),
    };
  } catch {
    return null;
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

/**
 * Best-effort keepalive push when the browser tab is hidden or closed before the
 * 1.5s debounced sync timer fires, ensuring recent edits reach the VPS immediately.
 */
export function flushDirtyPushKeepalive(snapshot: LocalSnapshot): boolean {
  const baseUrl = normalizeServerUrl(snapshot.settings.syncServerUrl);
  if (!baseUrl || snapshot.dirtyKeys.length === 0) return false;

  const dirtySet = new Set(snapshot.dirtyKeys);
  const pickDirty = <T extends { id: string }>(table: SyncTableName, list: T[]): T[] =>
    list.filter((item) => dirtySet.has(`${table}:${item.id}`));

  const changes: SyncChangeset = {
    statuses: pickDirty('statuses', snapshot.statuses),
    areas: pickDirty('areas', snapshot.areas),
    projects: pickDirty('projects', snapshot.projects),
    items: pickDirty('items', snapshot.items),
    subtasks: pickDirty('subtasks', snapshot.subtasks),
    completionLogs: pickDirty('completionLogs', snapshot.completionLogs),
    attachments: pickDirty('attachments', snapshot.attachments),
  };

  const dirtyCount =
    changes.statuses.length +
    changes.areas.length +
    changes.projects.length +
    changes.items.length +
    changes.subtasks.length +
    changes.completionLogs.length +
    changes.attachments.length;
  if (dirtyCount === 0) return false;

  const body = JSON.stringify({
    deviceId: snapshot.settings.deviceName || 'daybook-client',
    changes,
  });
  // Browser fetch keepalive has a ~64 KB body limit
  if (new TextEncoder().encode(body).byteLength > 60_000) return false;

  try {
    void fetch(`${baseUrl}/api/sync/push`, {
      method: 'POST',
      headers: authHeaders(snapshot.settings, { 'Content-Type': 'application/json' }),
      body,
      keepalive: true,
    });
    return true;
  } catch {
    return false;
  }
}

export async function runFullSync(
  adapter: StorageAdapter,
  snapshot: LocalSnapshot,
  options?: SyncOptions,
): Promise<SyncResult> {
  const forceFullPush = Boolean(options?.forceFullPush);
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
    // 1. Channel 2 (pre-push): upload pending local attachment blobs (or ALL blobs in forceFullPush rescue mode)
    let uploadedBlobs = 0;
    const syncedAttachmentUpdates: Attachment[] = [];
    const checkedSha = new Set<string>();
    for (const att of snapshot.attachments) {
      if (att.deletedAt) continue;
      if (!forceFullPush && att.uploadState === 'synced') continue;
      const sha = (att.sha256 || '').toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(sha)) continue;

      if (!checkedSha.has(sha)) {
        checkedSha.add(sha);
        const headRes = await fetch(`${baseUrl}/api/blobs/${sha}`, {
          method: 'HEAD',
          headers: authHeaders(snapshot.settings),
        });
        if (headRes.status === 404) {
          const blob = await adapter.getBlob(sha);
          if (!blob) continue;
          const putRes = await fetch(`${baseUrl}/api/blobs/${sha}`, {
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
      }

      if (att.uploadState !== 'synced') {
        const updatedAtt: Attachment = { ...att, uploadState: 'synced' };
        await adapter.saveRecord('attachments', updatedAtt, true);
        syncedAttachmentUpdates.push(updatedAtt);
      }
    }

    // 2. Channel 1: push dirty local records (or ALL records in forceFullPush rescue mode)
    const dirtySet = new Set(snapshot.dirtyKeys);
    for (const att of syncedAttachmentUpdates) {
      dirtySet.add(`attachments:${att.id}`);
    }

    const pickRecords = <T extends { id: string }>(table: SyncTableName, list: T[]): T[] =>
      forceFullPush ? list : list.filter((item) => dirtySet.has(`${table}:${item.id}`));

    const attachmentMap = new Map(snapshot.attachments.map((a) => [a.id, a]));
    for (const a of syncedAttachmentUpdates) attachmentMap.set(a.id, a);

    const dirtyChanges: SyncChangeset = {
      statuses: pickRecords('statuses', snapshot.statuses),
      areas: pickRecords('areas', snapshot.areas),
      projects: pickRecords('projects', snapshot.projects),
      items: pickRecords('items', snapshot.items),
      subtasks: pickRecords('subtasks', snapshot.subtasks),
      completionLogs: pickRecords('completionLogs', snapshot.completionLogs),
      attachments: pickRecords('attachments', Array.from(attachmentMap.values())),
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
    const pushedUpdatedAt: Record<string, string> = {};
    const recordPushedTimestamps = <T extends { id: string; updatedAt?: string }>(
      table: SyncTableName,
      list: T[],
    ) => {
      for (const rec of list) {
        if (rec.updatedAt) {
          pushedUpdatedAt[`${table}:${rec.id}`] = rec.updatedAt;
        }
      }
    };
    recordPushedTimestamps('statuses', dirtyChanges.statuses);
    recordPushedTimestamps('areas', dirtyChanges.areas);
    recordPushedTimestamps('projects', dirtyChanges.projects);
    recordPushedTimestamps('items', dirtyChanges.items);
    recordPushedTimestamps('subtasks', dirtyChanges.subtasks);
    recordPushedTimestamps('completionLogs', dirtyChanges.completionLogs);
    recordPushedTimestamps('attachments', dirtyChanges.attachments);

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

    // 3. Pull remote changes since lastServerSeq (reset to 0 when forceFullPush realigns with new host)
    const pullSince = forceFullPush ? 0 : snapshot.settings.lastServerSeq;
    const pullRes = await fetch(
      `${baseUrl}/api/sync/pull?since=${pullSince}`,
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

    await adapter.saveRemoteBatch(pullJson.changes, pushedKeys, pushedUpdatedAt);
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

export async function fetchGoogleCalendarStatus(
  settings: AppSettings,
): Promise<GoogleCalendarPublicStatus> {
  const baseUrl = normalizeServerUrl(settings.syncServerUrl);
  const res = await fetch(`${baseUrl}/api/gcal/config`, {
    headers: authHeaders(settings),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as GoogleCalendarPublicStatus;
}

export async function saveGoogleCalendarSettings(
  settings: AppSettings,
  patch: Partial<GoogleCalendarSettings>,
): Promise<GoogleCalendarPublicStatus> {
  const baseUrl = normalizeServerUrl(settings.syncServerUrl);
  const res = await fetch(`${baseUrl}/api/gcal/config`, {
    method: 'PUT',
    headers: authHeaders(settings, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { status: GoogleCalendarPublicStatus };
  return data.status;
}

export async function startGoogleCalendarOAuth(
  settings: AppSettings,
): Promise<{ ok: boolean; authUrl?: string; redirectUri?: string; error?: string }> {
  const baseUrl = normalizeServerUrl(settings.syncServerUrl);
  const res = await fetch(`${baseUrl}/api/gcal/oauth/start`, {
    method: 'POST',
    headers: authHeaders(settings),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    authUrl?: string;
    redirectUri?: string;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? `HTTP ${res.status}`);
  }
  return { ok: true, authUrl: data.authUrl, redirectUri: data.redirectUri };
}

export async function listGoogleCalendars(
  settings: AppSettings,
): Promise<GoogleCalendarRemoteItem[]> {
  const baseUrl = normalizeServerUrl(settings.syncServerUrl);
  const res = await fetch(`${baseUrl}/api/gcal/calendars`, {
    headers: authHeaders(settings),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    calendars?: GoogleCalendarRemoteItem[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error ?? `HTTP ${res.status}`);
  }
  return data.calendars ?? [];
}

export async function triggerGoogleCalendarSyncNow(
  settings: AppSettings,
): Promise<GoogleCalendarSyncReport> {
  const baseUrl = normalizeServerUrl(settings.syncServerUrl);
  const res = await fetch(`${baseUrl}/api/gcal/sync`, {
    method: 'POST',
    headers: authHeaders(settings),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as GoogleCalendarSyncReport;
}

export async function disconnectGoogleCalendar(
  settings: AppSettings,
  clearLinks = false,
): Promise<GoogleCalendarPublicStatus> {
  const baseUrl = normalizeServerUrl(settings.syncServerUrl);
  const res = await fetch(`${baseUrl}/api/gcal/disconnect`, {
    method: 'POST',
    headers: authHeaders(settings, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ clearLinks }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { status: GoogleCalendarPublicStatus };
  return data.status;
}
