import {
  DEFAULT_AREAS,
  DEFAULT_SETTINGS,
  DEFAULT_STATUSES,
  type AppSettings,
  type Area,
  type Attachment,
  type CompletionLog,
  type Item,
  type Project,
  type Status,
  type Subtask,
  type SyncChangeset,
} from '@daybook/core';

export type SyncTableName =
  | 'statuses'
  | 'areas'
  | 'projects'
  | 'items'
  | 'subtasks'
  | 'completionLogs'
  | 'attachments';

export interface LocalSnapshot {
  statuses: Status[];
  areas: Area[];
  projects: Project[];
  items: Item[];
  subtasks: Subtask[];
  completionLogs: CompletionLog[];
  attachments: Attachment[];
  settings: AppSettings;
  dirtyKeys: string[];
  seeded: boolean;
}

export interface WidgetTodayItem {
  id: string;
  title: string;
  tagColor: string;
  subtitle: string;
  urgencyLabel?: string;
  urgencyTone?: 'rose' | 'amber' | 'accent' | 'muted';
  isRecurring: boolean;
  isOverdue: boolean;
  occurrenceDate: string;
}

export interface WidgetPayload {
  dateStr: string;
  dateLabel: string;
  lunarLabel: string;
  totalPending?: number;
  items: WidgetTodayItem[];
}

export interface PendingWidgetCheck {
  itemId: string;
  occurrenceDate: string;
  checkedAt: string;
}

export interface PendingWidgetCapture {
  id: string;
  text: string;
  audioBase64?: string;
  audioMime?: string;
  audioFilename?: string;
  parsedJson?: string;
  createdAt: string;
}

export interface NativeSharedFile {
  filename: string;
  mimeType: string;
  base64: string;
}

export interface NativeSharedPayload {
  text?: string;
  subject?: string;
  files?: NativeSharedFile[];
}

export interface NativeLaunchAction {
  action?: 'open_item' | 'voice_capture' | 'quick_add';
  itemId?: string;
  occurrenceDate?: string;
}

export interface NativeVoiceRecordingResult {
  audioBase64: string;
  mimeType: string;
  filename: string;
  durationMs: number;
}

export interface StorageAdapter {
  readonly kind: 'electron' | 'capacitor' | 'indexeddb';
  init(): Promise<void>;
  loadSnapshot(): Promise<LocalSnapshot>;
  saveRecord<T extends { id: string }>(
    table: SyncTableName,
    record: T,
    markDirty?: boolean,
  ): Promise<void>;
  deleteRecordHard?(table: SyncTableName, id: string): Promise<void>;
  saveRemoteBatch(
    changes: Partial<SyncChangeset>,
    clearDirtyKeys?: string[],
    pushedUpdatedAt?: Record<string, string>,
  ): Promise<void>;
  replaceAllData(data: SyncChangeset, markAllDirty?: boolean): Promise<void>;
  saveSettings(settings: AppSettings): Promise<void>;
  markSeeded(): Promise<void>;
  putBlob(sha256: string, blob: Blob): Promise<void>;
  getBlob(sha256: string): Promise<Blob | null>;
  hasBlob(sha256: string): Promise<boolean>;
  syncNativeWidget?(payload: WidgetPayload): Promise<void>;
  consumeNativeWidgetChecks?(): Promise<PendingWidgetCheck[]>;
  syncNativeAiConfig?(config: Record<string, unknown>): Promise<void>;
  consumeNativeCaptures?(): Promise<PendingWidgetCapture[]>;
  consumeNativeSharedContent?(): Promise<NativeSharedPayload | null>;
  consumeNativeLaunchAction?(): Promise<NativeLaunchAction | null>;
}

export interface LanAddressCandidate {
  ip: string;
  iface: string;
  label: string;
  url: string;
  priority: number;
}

export interface DesktopLanSyncStatus {
  running: boolean;
  enabled: boolean;
  port: number;
  secret: string;
  addresses: LanAddressCandidate[];
  primaryUrl: string;
  deviceName: string;
  error?: string;
}

export interface DesktopAutoBackupConfig {
  enabled: boolean;
  dirPath: string;
  intervalHours: number;
  keepCount: number;
  includeBlobs: boolean;
  lastBackupAt: string | null;
  lastBackupFile: string | null;
  lastBackupBytes: number;
  lastBlobCount: number;
  lastError: string | null;
}

export interface DesktopBackupWriteResult {
  ok: boolean;
  canceled?: boolean;
  filePath?: string;
  bytes?: number;
  blobCount?: number;
  missingBlobCount?: number;
  prunedCount?: number;
  backedUpAt?: string;
  error?: string;
}

export interface DesktopBackupImportResult {
  ok: boolean;
  canceled?: boolean;
  version?: number;
  itemCount?: number;
  projectCount?: number;
  areaCount?: number;
  blobCount?: number;
  error?: string;
}

export interface DesktopBridge {
  isDesktop: true;
  loadSnapshot: () => Promise<LocalSnapshot>;
  saveRecord: (table: SyncTableName, record: unknown, markDirty: boolean) => Promise<void>;
  deleteRecordHard?: (table: SyncTableName, id: string) => Promise<void>;
  saveRemoteBatch: (
    changes: Partial<SyncChangeset>,
    clearDirtyKeys: string[],
    pushedUpdatedAt?: Record<string, string>,
  ) => Promise<void>;
  replaceAllData: (data: SyncChangeset, markAllDirty: boolean) => Promise<void>;
  saveSettings: (settings: AppSettings) => Promise<void>;
  markSeeded: () => Promise<void>;
  putBlob: (sha256: string, bytes: Uint8Array) => Promise<void>;
  getBlob: (sha256: string) => Promise<Uint8Array | null>;
  hasBlob: (sha256: string) => Promise<boolean>;
  updateShortcut: (shortcut: string) => Promise<{ ok: boolean; error?: string }>;
  getLanSyncStatus?: () => Promise<DesktopLanSyncStatus>;
  configureLanSync?: (opts: {
    enabled: boolean;
    port?: number;
    regenerateSecret?: boolean;
  }) => Promise<DesktopLanSyncStatus>;
  getDataDir?: () => Promise<string>;
  openDataDir?: () => Promise<{ ok: boolean; error?: string }>;
  openFolder?: (dirPath: string) => Promise<{ ok: boolean; error?: string }>;
  pickBackupDir?: () => Promise<{ canceled: boolean; dirPath: string }>;
  getAutoBackupConfig?: () => Promise<DesktopAutoBackupConfig>;
  updateAutoBackupConfig?: (
    patch: Partial<DesktopAutoBackupConfig>,
  ) => Promise<DesktopAutoBackupConfig>;
  runAutoBackupNow?: () => Promise<{
    result: DesktopBackupWriteResult;
    config: DesktopAutoBackupConfig;
  }>;
  exportBackupDialog?: (includeBlobs?: boolean) => Promise<DesktopBackupWriteResult>;
  importBackupDialog?: () => Promise<DesktopBackupImportResult>;
  setQuickAddKeepOpen?: (keepOpen: boolean) => void;
  closeQuickAdd?: () => void;
  notifyQuickAddSaved?: () => void;
  onExternalChange?: (cb: () => void) => () => void;
}

export interface CapacitorPluginWidget {
  updateWidgetData(opts: { json: string }): Promise<void>;
  consumePendingChecks(): Promise<{ checks: PendingWidgetCheck[] }>;
  saveAiConfig?(opts: { json: string }): Promise<void>;
  consumePendingCaptures?(): Promise<{ captures: PendingWidgetCapture[] }>;
  consumeSharedContent?(): Promise<{ shared: NativeSharedPayload | null }>;
  consumeLaunchAction?(): Promise<NativeLaunchAction>;
  startVoiceRecording?(): Promise<{ ok: boolean }>;
  stopVoiceRecording?(): Promise<NativeVoiceRecordingResult>;
  cancelVoiceRecording?(): Promise<void>;
  shareBackupFile?(opts: { filename: string; content: string }): Promise<{ ok: boolean; path?: string }>;
}

declare global {
  interface Window {
    daybookDesktop?: DesktopBridge;
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
      Plugins?: {
        DayBookWidget?: CapacitorPluginWidget;
      };
    };
  }
}

const LEGACY_TAG_TO_AREA: Record<string, string> = {
  tag_work: 'area_work',
  tag_life: 'area_life',
  tag_study: 'area_study',
  tag_health: 'area_health',
  tag_finance: 'area_finance',
  tag_family: 'area_family',
};

function normalizeItem(raw: Item & { tagIds?: string[] }): Item {
  let areaId = raw.areaId ?? null;
  if (!areaId && Array.isArray(raw.tagIds) && raw.tagIds.length > 0) {
    areaId = LEGACY_TAG_TO_AREA[raw.tagIds[0]] ?? null;
  }
  return {
    id: raw.id,
    title: raw.title ?? '',
    notesMd: raw.notesMd ?? '',
    statusId: raw.statusId ?? 'status_todo',
    priority: raw.priority ?? 'none',
    assignee: raw.assignee ?? null,
    areaId,
    projectId: raw.projectId ?? null,
    startDate: raw.startDate ?? null,
    dueDate: raw.dueDate ?? null,
    recurrence: raw.recurrence ?? null,
    nextOccurrenceDate: raw.nextOccurrenceDate ?? null,
    completedAt: raw.completedAt ?? null,
    sortOrder:
      typeof raw.sortOrder === 'number' && Number.isFinite(raw.sortOrder)
        ? raw.sortOrder
        : null,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    archivedAt: raw.archivedAt ?? null,
    deletedAt: raw.deletedAt ?? null,
  };
}

function normalizeProject(raw: Project): Project {
  return {
    ...raw,
    archivedAt: raw.archivedAt ?? (raw.status === 'completed' ? raw.updatedAt : null),
    deletedAt: raw.deletedAt ?? null,
  };
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  const bytes = new Uint8Array(buffer);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t += 1) W[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t += 1) {
      const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
      const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H, (x) => x.toString(16).padStart(8, '0')).join('');
}

class ElectronStorageAdapter implements StorageAdapter {
  readonly kind = 'electron' as const;
  constructor(private readonly bridge: DesktopBridge) {}

  async init(): Promise<void> {}

  async loadSnapshot(): Promise<LocalSnapshot> {
    const snap = await this.bridge.loadSnapshot();
    return {
      ...snap,
      areas: snap.areas?.length ? snap.areas : [...DEFAULT_AREAS],
      projects: (snap.projects ?? []).map(normalizeProject),
      items: (snap.items ?? []).map((it) => normalizeItem(it as Item & { tagIds?: string[] })),
    };
  }

  async saveRecord<T extends { id: string }>(
    table: SyncTableName,
    record: T,
    markDirty = true,
  ): Promise<void> {
    await this.bridge.saveRecord(table, record, markDirty);
  }

  async deleteRecordHard(table: SyncTableName, id: string): Promise<void> {
    await this.bridge.deleteRecordHard?.(table, id);
  }

  async saveRemoteBatch(
    changes: Partial<SyncChangeset>,
    clearDirtyKeys: string[] = [],
    pushedUpdatedAt: Record<string, string> = {},
  ): Promise<void> {
    await this.bridge.saveRemoteBatch(changes, clearDirtyKeys, pushedUpdatedAt);
  }

  async replaceAllData(data: SyncChangeset, markAllDirty = true): Promise<void> {
    await this.bridge.replaceAllData(data, markAllDirty);
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    await this.bridge.saveSettings(settings);
  }

  async markSeeded(): Promise<void> {
    await this.bridge.markSeeded();
  }

  async putBlob(sha256: string, blob: Blob): Promise<void> {
    const ab = await blob.arrayBuffer();
    await this.bridge.putBlob(sha256, new Uint8Array(ab));
  }

  async getBlob(sha256: string): Promise<Blob | null> {
    const bytes = await this.bridge.getBlob(sha256);
    if (!bytes) return null;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return new Blob([copy]);
  }

  async hasBlob(sha256: string): Promise<boolean> {
    return this.bridge.hasBlob(sha256);
  }
}

const IDB_NAME = 'daybook_local_v1';
const IDB_VERSION = 2;

const ALL_TABLES: SyncTableName[] = [
  'statuses',
  'areas',
  'projects',
  'items',
  'subtasks',
  'completionLogs',
  'attachments',
];

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

class IndexedDBStorageAdapter implements StorageAdapter {
  readonly kind: 'indexeddb' | 'capacitor';
  private db: IDBDatabase | null = null;

  constructor(isCapacitor: boolean) {
    this.kind = isCapacitor ? 'capacitor' : 'indexeddb';
  }

  async init(): Promise<void> {
    if (this.db) return;
    this.db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(IDB_NAME, IDB_VERSION);
      open.onupgradeneeded = () => {
        const db = open.result;
        for (const s of ALL_TABLES) {
          if (!db.objectStoreNames.contains(s)) {
            db.createObjectStore(s, { keyPath: 'id' });
          }
        }
        if (!db.objectStoreNames.contains('blobs')) {
          db.createObjectStore('blobs', { keyPath: 'sha256' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    // Best-effort request for persistent browser storage to prevent eviction
    try {
      void navigator.storage?.persist?.();
    } catch {
      // ignore unsupported environments
    }
  }

  private getDb(): IDBDatabase {
    if (!this.db) throw new Error('IndexedDB not initialized');
    return this.db;
  }

  async loadSnapshot(): Promise<LocalSnapshot> {
    const db = this.getDb();
    const tx = db.transaction([...ALL_TABLES, 'meta'], 'readonly');
    const [
      statuses,
      areas,
      projects,
      rawItems,
      subtasks,
      completionLogs,
      attachments,
      settingsRow,
      dirtyRow,
      seededRow,
    ] = await Promise.all([
      reqToPromise<Status[]>(tx.objectStore('statuses').getAll()),
      reqToPromise<Area[]>(tx.objectStore('areas').getAll()),
      reqToPromise<Project[]>(tx.objectStore('projects').getAll()),
      reqToPromise<Array<Item & { tagIds?: string[] }>>(tx.objectStore('items').getAll()),
      reqToPromise<Subtask[]>(tx.objectStore('subtasks').getAll()),
      reqToPromise<CompletionLog[]>(tx.objectStore('completionLogs').getAll()),
      reqToPromise<Attachment[]>(tx.objectStore('attachments').getAll()),
      reqToPromise<{ key: string; value: AppSettings } | undefined>(tx.objectStore('meta').get('settings')),
      reqToPromise<{ key: string; value: string[] } | undefined>(tx.objectStore('meta').get('dirtyKeys')),
      reqToPromise<{ key: string; value: boolean } | undefined>(tx.objectStore('meta').get('seeded')),
    ]);

    const hasStatuses = statuses.length > 0;
    const hasAreas = areas.length > 0;

    if (!hasStatuses || !hasAreas) {
      const wtx = db.transaction(['statuses', 'areas'], 'readwrite');
      if (!hasStatuses) {
        for (const s of DEFAULT_STATUSES) wtx.objectStore('statuses').put(s);
      }
      if (!hasAreas) {
        for (const a of DEFAULT_AREAS) wtx.objectStore('areas').put(a);
      }
      await txDone(wtx);
    }

    return {
      statuses: hasStatuses ? statuses : [...DEFAULT_STATUSES],
      areas: hasAreas ? areas : [...DEFAULT_AREAS],
      projects: projects.map(normalizeProject),
      items: rawItems.map(normalizeItem),
      subtasks,
      completionLogs,
      attachments,
      settings: { ...DEFAULT_SETTINGS, ...(settingsRow?.value ?? {}) },
      dirtyKeys: dirtyRow?.value ?? [],
      seeded: Boolean(seededRow?.value),
    };
  }

  async saveRecord<T extends { id: string }>(
    table: SyncTableName,
    record: T,
    markDirty = true,
  ): Promise<void> {
    const db = this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([table, 'meta'], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));

      tx.objectStore(table).put(record);
      if (markDirty) {
        const metaStore = tx.objectStore('meta');
        const getReq = metaStore.get('dirtyKeys');
        getReq.onsuccess = () => {
          const dirtyRow = getReq.result as { key: string; value: string[] } | undefined;
          const set = new Set(dirtyRow?.value ?? []);
          set.add(`${table}:${record.id}`);
          metaStore.put({ key: 'dirtyKeys', value: Array.from(set) });
        };
      }
    });
  }

  async deleteRecordHard(table: SyncTableName, id: string): Promise<void> {
    const db = this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([table, 'meta'], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));

      tx.objectStore(table).delete(id);
      const metaStore = tx.objectStore('meta');
      const getReq = metaStore.get('dirtyKeys');
      getReq.onsuccess = () => {
        const dirtyRow = getReq.result as { key: string; value: string[] } | undefined;
        const targetKey = `${table}:${id}`;
        const remaining = (dirtyRow?.value ?? []).filter((k) => k !== targetKey);
        metaStore.put({ key: 'dirtyKeys', value: remaining });
      };
    });
  }

  async saveRemoteBatch(
    changes: Partial<SyncChangeset>,
    clearDirtyKeys: string[] = [],
    pushedUpdatedAt: Record<string, string> = {},
  ): Promise<void> {
    const db = this.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([...ALL_TABLES, 'meta'], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));

      const metaStore = tx.objectStore('meta');
      const getDirtyReq = metaStore.get('dirtyKeys');
      getDirtyReq.onsuccess = () => {
        const dirtyRow = getDirtyReq.result as { key: string; value: string[] } | undefined;
        const currentDirty = dirtyRow?.value ?? [];
        const clearSet = new Set(clearDirtyKeys);

        // Read existing local records for every key that is either being cleared or incoming from remote,
        // so we NEVER clear dirty or overwrite a record that was edited locally while sync was in flight.
        const keysToInspect = new Set<string>();
        for (const k of clearSet) keysToInspect.add(k);
        for (const table of ALL_TABLES) {
          const list = changes[table] as Array<{ id: string }> | undefined;
          if (!list) continue;
          for (const rec of list) {
            keysToInspect.add(`${table}:${rec.id}`);
          }
        }

        const localByKey = new Map<string, { id: string; updatedAt?: string } | undefined>();
        const inspectList = Array.from(keysToInspect);

        const applyAfterInspect = () => {
          const stillDirty = new Set<string>();
          for (const key of currentDirty) {
            if (!clearSet.has(key)) {
              stillDirty.add(key);
              continue;
            }
            const pushedAt = pushedUpdatedAt[key];
            const localRec = localByKey.get(key);
            // Keep dirty if local record was updated again AFTER the version we pushed
            if (pushedAt && localRec?.updatedAt && localRec.updatedAt > pushedAt) {
              stillDirty.add(key);
            }
          }

          if (clearDirtyKeys.length > 0) {
            metaStore.put({ key: 'dirtyKeys', value: Array.from(stillDirty) });
          }

          for (const table of ALL_TABLES) {
            const list = changes[table] as Array<{ id: string; updatedAt?: string }> | undefined;
            if (!list || list.length === 0) continue;
            const store = tx.objectStore(table);
            for (const rec of list) {
              const key = `${table}:${rec.id}`;
              if (stillDirty.has(key)) continue;
              const localRec = localByKey.get(key);
              // Never regress a newer local record with an older remote snapshot
              if (localRec?.updatedAt && rec.updatedAt && localRec.updatedAt > rec.updatedAt) {
                continue;
              }
              store.put(rec);
            }
          }
        };

        if (inspectList.length === 0) {
          applyAfterInspect();
          return;
        }

        let remainingReads = inspectList.length;
        for (const key of inspectList) {
          const sep = key.indexOf(':');
          const table = key.slice(0, sep) as SyncTableName;
          const id = key.slice(sep + 1);
          const readReq = tx.objectStore(table).get(id);
          readReq.onsuccess = () => {
            localByKey.set(key, readReq.result as { id: string; updatedAt?: string } | undefined);
            remainingReads -= 1;
            if (remainingReads === 0) {
              applyAfterInspect();
            }
          };
        }
      };
    });
  }

  async replaceAllData(data: SyncChangeset, markAllDirty = true): Promise<void> {
    const db = this.getDb();
    const tx = db.transaction([...ALL_TABLES, 'meta'], 'readwrite');
    const dirty: string[] = [];
    for (const table of ALL_TABLES) {
      const store = tx.objectStore(table);
      store.clear();
      const list = (data[table] ?? []) as Array<{ id: string }>;
      for (const rec of list) {
        store.put(rec);
        if (markAllDirty) dirty.push(`${table}:${rec.id}`);
      }
    }
    tx.objectStore('meta').put({ key: 'dirtyKeys', value: dirty });
    tx.objectStore('meta').put({ key: 'seeded', value: true });
    await txDone(tx);
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    const db = this.getDb();
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ key: 'settings', value: settings });
    await txDone(tx);
  }

  async markSeeded(): Promise<void> {
    const db = this.getDb();
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ key: 'seeded', value: true });
    await txDone(tx);
  }

  async putBlob(sha256: string, blob: Blob): Promise<void> {
    const db = this.getDb();
    const tx = db.transaction('blobs', 'readwrite');
    tx.objectStore('blobs').put({ sha256, blob });
    await txDone(tx);
  }

  async getBlob(sha256: string): Promise<Blob | null> {
    const db = this.getDb();
    const tx = db.transaction('blobs', 'readonly');
    const row = await reqToPromise<{ sha256: string; blob: Blob } | undefined>(
      tx.objectStore('blobs').get(sha256),
    );
    return row?.blob ?? null;
  }

  async hasBlob(sha256: string): Promise<boolean> {
    return (await this.getBlob(sha256)) !== null;
  }

  async syncNativeWidget(payload: WidgetPayload): Promise<void> {
    const plugin = window.Capacitor?.Plugins?.DayBookWidget;
    if (!plugin) return;
    try {
      await plugin.updateWidgetData({ json: JSON.stringify(payload) });
    } catch {
      // Ignore outside Android runtime
    }
  }

  async consumeNativeWidgetChecks(): Promise<PendingWidgetCheck[]> {
    const plugin = window.Capacitor?.Plugins?.DayBookWidget;
    if (!plugin) return [];
    try {
      const res = await plugin.consumePendingChecks();
      return res?.checks ?? [];
    } catch {
      return [];
    }
  }

  async syncNativeAiConfig(config: Record<string, unknown>): Promise<void> {
    const plugin = window.Capacitor?.Plugins?.DayBookWidget;
    if (!plugin?.saveAiConfig) return;
    try {
      await plugin.saveAiConfig({ json: JSON.stringify(config) });
    } catch {
      // Ignore outside Android runtime
    }
  }

  async consumeNativeCaptures(): Promise<PendingWidgetCapture[]> {
    const plugin = window.Capacitor?.Plugins?.DayBookWidget;
    if (!plugin?.consumePendingCaptures) return [];
    try {
      const res = await plugin.consumePendingCaptures();
      return res?.captures ?? [];
    } catch {
      return [];
    }
  }

  async consumeNativeSharedContent(): Promise<NativeSharedPayload | null> {
    const plugin = window.Capacitor?.Plugins?.DayBookWidget;
    if (!plugin?.consumeSharedContent) return null;
    try {
      const res = await plugin.consumeSharedContent();
      return res?.shared ?? null;
    } catch {
      return null;
    }
  }

  async consumeNativeLaunchAction(): Promise<NativeLaunchAction | null> {
    const plugin = window.Capacitor?.Plugins?.DayBookWidget;
    if (!plugin?.consumeLaunchAction) return null;
    try {
      const res = await plugin.consumeLaunchAction();
      return res?.action ? res : null;
    } catch {
      return null;
    }
  }
}

export function createStorageAdapter(): StorageAdapter {
  if (typeof window !== 'undefined' && window.daybookDesktop?.isDesktop) {
    return new ElectronStorageAdapter(window.daybookDesktop);
  }
  const isCapacitor = Boolean(typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.());
  return new IndexedDBStorageAdapter(isCapacitor);
}
