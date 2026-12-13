import {
  APP_VERSION,
  DEFAULT_AREAS,
  DEFAULT_STATUSES,
  type Area,
  type Attachment,
  type BackupBlobEntry,
  type BackupBundle,
  type CompletionLog,
  type Item,
  type Project,
  type Status,
  type Subtask,
  type SyncChangeset,
} from '@daybook/core';
import type { LocalSnapshot, StorageAdapter } from '../storage/adapter';

export interface BackupExportResult {
  json: string;
  filename: string;
  blobCount: number;
  missingBlobCount: number;
  totalBytes: number;
  includeBlobs: boolean;
}

export interface BackupImportResult {
  version: number;
  itemCount: number;
  projectCount: number;
  areaCount: number;
  blobCount: number;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let chunkStr = '';
    for (let j = 0; j < slice.length; j += 1) {
      chunkStr += String.fromCharCode(slice[j]);
    }
    binary += chunkStr;
  }
  return btoa(binary);
}

export function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function buildBackupBundleJson(
  snapshot: Pick<
    LocalSnapshot,
    'statuses' | 'areas' | 'projects' | 'items' | 'subtasks' | 'completionLogs' | 'attachments'
  >,
  getBlob: (sha256: string) => Promise<Blob | null>,
  options?: { includeBlobs?: boolean; appVersion?: string },
): Promise<BackupExportResult> {
  const includeBlobs = options?.includeBlobs ?? true;
  const blobs: Record<string, BackupBlobEntry> = {};
  let blobCount = 0;
  let missingBlobCount = 0;

  if (includeBlobs) {
    const seen = new Set<string>();
    for (const att of snapshot.attachments) {
      const sha = (att.sha256 || '').toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(sha) || seen.has(sha)) continue;
      seen.add(sha);
      try {
        const blob = await getBlob(sha);
        if (!blob) {
          missingBlobCount += 1;
          continue;
        }
        const buf = await blob.arrayBuffer();
        const bytes = new Uint8Array(buf);
        blobs[sha] = {
          mimeType: blob.type || att.mimeType || 'application/octet-stream',
          size: bytes.byteLength,
          base64: uint8ToBase64(bytes),
        };
        blobCount += 1;
      } catch {
        missingBlobCount += 1;
      }
    }
  }

  const bundle: BackupBundle = {
    version: includeBlobs ? 3 : 2,
    exportedAt: new Date().toISOString(),
    appVersion: options?.appVersion ?? APP_VERSION,
    data: {
      statuses: snapshot.statuses,
      areas: snapshot.areas,
      projects: snapshot.projects,
      items: snapshot.items,
      subtasks: snapshot.subtasks,
      completionLogs: snapshot.completionLogs,
      attachments: snapshot.attachments,
    },
    ...(includeBlobs ? { blobs } : {}),
  };

  const json = JSON.stringify(bundle);
  const stamp = new Date().toISOString().slice(0, 10);
  const suffix = includeBlobs ? 'full' : 'lite';
  return {
    json,
    filename: `veriday-backup-${stamp}-${suffix}.json`,
    blobCount,
    missingBlobCount,
    totalBytes: new TextEncoder().encode(json).byteLength,
    includeBlobs,
  };
}

export async function restoreBackupBundleJson(
  jsonText: string,
  adapter: Pick<StorageAdapter, 'putBlob' | 'replaceAllData'>,
): Promise<BackupImportResult> {
  let parsed: {
    version?: number;
    data?: Record<string, unknown>;
    blobs?: Record<string, Partial<BackupBlobEntry>>;
  };
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('备份文件不是有效的 JSON 格式');
  }
  if (!parsed || !parsed.data || typeof parsed.data !== 'object') {
    throw new Error('备份文件缺少 data 字段，格式不正确');
  }

  let blobCount = 0;
  if (parsed.blobs && typeof parsed.blobs === 'object') {
    for (const [sha, entry] of Object.entries(parsed.blobs)) {
      const cleanSha = sha.toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(cleanSha)) continue;
      if (!entry || typeof entry.base64 !== 'string' || !entry.base64) continue;
      const bytes = base64ToUint8(entry.base64);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy.buffer], {
        type: entry.mimeType || 'application/octet-stream',
      });
      await adapter.putBlob(cleanSha, blob);
      blobCount += 1;
    }
  }

  const d = parsed.data as Record<string, unknown[]>;
  const changeset: SyncChangeset = {
    statuses: Array.isArray(d.statuses) && d.statuses.length > 0 ? (d.statuses as Status[]) : DEFAULT_STATUSES,
    areas: Array.isArray(d.areas) && d.areas.length > 0 ? (d.areas as Area[]) : DEFAULT_AREAS,
    projects: Array.isArray(d.projects) ? (d.projects as Project[]) : [],
    items: Array.isArray(d.items) ? (d.items as Item[]) : [],
    subtasks: Array.isArray(d.subtasks) ? (d.subtasks as Subtask[]) : [],
    completionLogs: Array.isArray(d.completionLogs) ? (d.completionLogs as CompletionLog[]) : [],
    attachments: Array.isArray(d.attachments) ? (d.attachments as Attachment[]) : [],
  };

  await adapter.replaceAllData(changeset, true);
  return {
    version: typeof parsed.version === 'number' ? parsed.version : 2,
    itemCount: changeset.items.filter((i) => !i.deletedAt).length,
    projectCount: changeset.projects.filter((p) => !p.deletedAt).length,
    areaCount: changeset.areas.filter((a) => !a.deletedAt).length,
    blobCount,
  };
}
