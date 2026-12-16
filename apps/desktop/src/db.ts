import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface LanHostConfig {
  enabled: boolean;
  port: number;
  secret: string;
}

export interface LanPushResult {
  latestSeq: number;
  appliedCount: number;
  conflictItemIds: string[];
  serverTime: string;
}

export interface LanPullResult {
  latestSeq: number;
  changes: Record<string, Array<Record<string, unknown>>>;
  serverTime: string;
}

export interface AutoBackupConfig {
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

export interface BackupWriteResult {
  ok: boolean;
  filePath: string;
  bytes: number;
  blobCount: number;
  missingBlobCount: number;
  prunedCount: number;
  backedUpAt: string;
  error?: string;
}

export interface BackupRestoreResult {
  version: number;
  itemCount: number;
  projectCount: number;
  areaCount: number;
  blobCount: number;
}

interface StatementLike {
  get: (...params: unknown[]) => unknown;
  all: (...params: unknown[]) => unknown[];
  run: (...params: unknown[]) => unknown;
}

interface DatabaseSyncLike {
  exec: (sql: string) => void;
  prepare: (sql: string) => StatementLike;
  close: () => void;
}

const DEFAULT_STATUSES = [
  { id: 'status_todo', name: '待办', groupType: 'todo', color: '#C86D6D', sortOrder: 0, isSystem: true, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
  { id: 'status_doing', name: '进行中', groupType: 'active', color: '#4E7CA6', sortOrder: 1, isSystem: true, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
  { id: 'status_delegated', name: '交办中', groupType: 'active', color: '#C96A4B', sortOrder: 2, isSystem: true, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
  { id: 'status_done', name: '已完成', groupType: 'done', color: '#5C8A6D', sortOrder: 3, isSystem: true, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
  { id: 'status_cancelled', name: '已取消', groupType: 'done', color: '#9B9186', sortOrder: 4, isSystem: true, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
];

const DEFAULT_AREAS = [
  { id: 'area_work', name: '工作', color: '#1D4ED8', cardBgLight: '#DBEAFE', cardBgDark: '#172A4A', sortOrder: 0, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
  { id: 'area_life', name: '生活', color: '#047857', cardBgLight: '#D1FAE5', cardBgDark: '#123328', sortOrder: 1, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
  { id: 'area_study', name: '学习', color: '#B45309', cardBgLight: '#FDE68A', cardBgDark: '#3A2A10', sortOrder: 2, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
  { id: 'area_health', name: '健康', color: '#BE123C', cardBgLight: '#FECDD3', cardBgDark: '#3E1722', sortOrder: 3, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
  { id: 'area_finance', name: '财务', color: '#6D28D9', cardBgLight: '#E9D5FF', cardBgDark: '#2C1B47', sortOrder: 4, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
  { id: 'area_family', name: '家庭', color: '#C2410C', cardBgLight: '#FED7AA', cardBgDark: '#3D2012', sortOrder: 5, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
];

const DEFAULT_SETTINGS = {
  themeMode: 'system',
  syncServerUrl: '',
  syncAuthToken: '',
  deviceName: process.platform === 'darwin' ? 'macOS' : 'Windows PC',
  quickAddShortcut: 'Alt+Shift+Space',
  weekStartsOn: 7,
  lastServerSeq: 0,
  lastSyncedAt: null,
};

const TABLES = ['statuses', 'areas', 'projects', 'items', 'subtasks', 'completionLogs', 'attachments'] as const;

export class DesktopLocalStore {
  private readonly dataDir: string;
  private readonly blobsDir: string;
  private readonly jsonFallbackPath: string;
  private db: DatabaseSyncLike | null = null;
  private memFallback: {
    records: Record<string, Record<string, unknown>>;
    recordSeqs?: Record<string, number>;
    meta: Record<string, unknown>;
    dirtyKeys: string[];
  } | null = null;

  constructor(userDataDir: string) {
    this.dataDir = userDataDir;
    this.blobsDir = path.join(userDataDir, 'blobs');
    this.jsonFallbackPath = path.join(userDataDir, 'daybook-local.json');
    fs.mkdirSync(this.blobsDir, { recursive: true });

    try {
      // Built-in Node 22.5+ / Electron 35+ SQLite3 (zero native C++ compile required)
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const sqliteMod = require('node:sqlite') as { DatabaseSync: new (p: string) => DatabaseSyncLike };
      const dbPath = path.join(userDataDir, 'daybook.sqlite');
      this.db = new sqliteMod.DatabaseSync(dbPath);
      this.db.exec('PRAGMA journal_mode = WAL;');
      this.db.exec('PRAGMA synchronous = NORMAL;');
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS records (
          tbl TEXT NOT NULL,
          id TEXT NOT NULL,
          payload TEXT NOT NULL,
          PRIMARY KEY (tbl, id)
        );
        CREATE TABLE IF NOT EXISTS meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS dirty_keys (
          key TEXT PRIMARY KEY
        );
        CREATE TABLE IF NOT EXISTS record_seq (
          tbl TEXT NOT NULL,
          id TEXT NOT NULL,
          seq INTEGER NOT NULL,
          PRIMARY KEY (tbl, id)
        );
      `);
      this.seedDefaultsIfEmpty();
      this.ensureSeqBackfilled();
    } catch {
      // Graceful atomic-JSON disk fallback if an older Electron lacks node:sqlite
      this.initJsonFallback();
    }
  }

  private initJsonFallback(): void {
    if (fs.existsSync(this.jsonFallbackPath)) {
      try {
        this.memFallback = JSON.parse(fs.readFileSync(this.jsonFallbackPath, 'utf-8'));
      } catch {
        this.memFallback = null;
      }
    }
    if (!this.memFallback) {
      this.memFallback = {
        records: {
          statuses: Object.fromEntries(DEFAULT_STATUSES.map((s) => [s.id, s])),
          areas: Object.fromEntries(DEFAULT_AREAS.map((a) => [a.id, a])),
          projects: {},
          items: {},
          subtasks: {},
          completionLogs: {},
          attachments: {},
        },
        meta: { settings: DEFAULT_SETTINGS, seeded: false },
        dirtyKeys: [],
      };
      this.flushJsonFallback();
    }
  }

  private flushJsonFallback(): void {
    if (!this.memFallback) return;
    const tmp = `${this.jsonFallbackPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.memFallback, null, 2), 'utf-8');
    fs.renameSync(tmp, this.jsonFallbackPath);
  }

  private seedDefaultsIfEmpty(): void {
    if (!this.db) return;
    const statusRow = this.db
      .prepare("SELECT COUNT(*) as cnt FROM records WHERE tbl = 'statuses'")
      .get() as { cnt: number };
    const areaRow = this.db
      .prepare("SELECT COUNT(*) as cnt FROM records WHERE tbl = 'areas'")
      .get() as { cnt: number };
    const stmt = this.db.prepare(
      'INSERT OR REPLACE INTO records(tbl, id, payload) VALUES (?, ?, ?)',
    );
    if (statusRow.cnt === 0) {
      for (const s of DEFAULT_STATUSES) stmt.run('statuses', s.id, JSON.stringify(s));
    }
    if (areaRow.cnt === 0) {
      for (const a of DEFAULT_AREAS) stmt.run('areas', a.id, JSON.stringify(a));
    }
  }

  private getMetaValue<T>(key: string): T | null {
    if (this.db) {
      const r = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
        | { value: string }
        | undefined;
      return r ? (JSON.parse(r.value) as T) : null;
    }
    const v = this.memFallback?.meta[key];
    return v === undefined ? null : (v as T);
  }

  private setMetaValue(key: string, value: unknown): void {
    if (this.db) {
      this.db
        .prepare('INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)')
        .run(key, JSON.stringify(value));
      return;
    }
    this.memFallback!.meta[key] = value;
    this.flushJsonFallback();
  }

  private nextLocalSyncSeq(): number {
    const cur = this.getLanSyncSeq();
    const next = cur + 1;
    this.setMetaValue('local_sync_seq', next);
    return next;
  }

  private ensureSeqBackfilled(): void {
    if (!this.db) return;
    const missing = this.db
      .prepare(
        `SELECT r.tbl, r.id FROM records r
         LEFT JOIN record_seq s ON r.tbl = s.tbl AND r.id = s.id
         WHERE s.seq IS NULL`,
      )
      .all() as Array<{ tbl: string; id: string }>;
    if (missing.length === 0) return;
    const seq = this.nextLocalSyncSeq();
    const ins = this.db.prepare(
      'INSERT OR REPLACE INTO record_seq(tbl, id, seq) VALUES (?, ?, ?)',
    );
    for (const row of missing) {
      ins.run(row.tbl, row.id, seq);
    }
  }

  getLanSyncSeq(): number {
    const v = this.getMetaValue<number>('local_sync_seq');
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  }

  getLanHostConfig(): LanHostConfig {
    const existing = this.getMetaValue<Partial<LanHostConfig>>('lan_host_config');
    if (existing?.secret && typeof existing.port === 'number') {
      return {
        enabled: Boolean(existing.enabled),
        port: existing.port,
        secret: existing.secret,
      };
    }
    const created: LanHostConfig = {
      enabled: false,
      port: 8787,
      secret: crypto.randomBytes(12).toString('hex'),
    };
    this.setMetaValue('lan_host_config', created);
    return created;
  }

  saveLanHostConfig(patch: Partial<LanHostConfig>): LanHostConfig {
    const cur = this.getLanHostConfig();
    const next: LanHostConfig = {
      enabled: patch.enabled ?? cur.enabled,
      port:
        typeof patch.port === 'number' && patch.port >= 1024 && patch.port <= 65535
          ? Math.round(patch.port)
          : cur.port,
      secret: patch.secret?.trim() ? patch.secret.trim() : cur.secret,
    };
    this.setMetaValue('lan_host_config', next);
    return next;
  }

  loadSnapshot(): Record<string, unknown> {
    if (this.db) {
      const readTable = (tbl: string) =>
        (
          this.db!.prepare('SELECT payload FROM records WHERE tbl = ?').all(tbl) as Array<{
            payload: string;
          }>
        ).map((r) => JSON.parse(r.payload));

      const getMeta = (key: string) => {
        const r = this.db!.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
          | { value: string }
          | undefined;
        return r ? JSON.parse(r.value) : null;
      };

      const dirtyKeys = (
        this.db.prepare('SELECT key FROM dirty_keys').all() as Array<{ key: string }>
      ).map((r) => r.key);

      return {
        statuses: readTable('statuses'),
        areas: readTable('areas'),
        projects: readTable('projects'),
        items: readTable('items'),
        subtasks: readTable('subtasks'),
        completionLogs: readTable('completionLogs'),
        attachments: readTable('attachments'),
        settings: { ...DEFAULT_SETTINGS, ...(getMeta('settings') ?? {}) },
        dirtyKeys,
        seeded: Boolean(getMeta('seeded')),
      };
    }

    const fb = this.memFallback!;
    return {
      statuses: Object.values(fb.records.statuses ?? {}),
      areas: Object.values(fb.records.areas ?? {}),
      projects: Object.values(fb.records.projects ?? {}),
      items: Object.values(fb.records.items ?? {}),
      subtasks: Object.values(fb.records.subtasks ?? {}),
      completionLogs: Object.values(fb.records.completionLogs ?? {}),
      attachments: Object.values(fb.records.attachments ?? {}),
      settings: { ...DEFAULT_SETTINGS, ...((fb.meta.settings as object) ?? {}) },
      dirtyKeys: fb.dirtyKeys,
      seeded: Boolean(fb.meta.seeded),
    };
  }

  saveRecord(table: string, record: Record<string, unknown> & { id: string }, markDirty: boolean): void {
    const seq = this.nextLocalSyncSeq();
    if (this.db) {
      this.db
        .prepare('INSERT OR REPLACE INTO records(tbl, id, payload) VALUES (?, ?, ?)')
        .run(table, record.id, JSON.stringify(record));
      this.db
        .prepare('INSERT OR REPLACE INTO record_seq(tbl, id, seq) VALUES (?, ?, ?)')
        .run(table, record.id, seq);
      if (markDirty) {
        this.db.prepare('INSERT OR IGNORE INTO dirty_keys(key) VALUES (?)').run(`${table}:${record.id}`);
      }
      return;
    }

    const fb = this.memFallback!;
    fb.records[table] = fb.records[table] ?? {};
    fb.records[table][record.id] = record;
    fb.recordSeqs = fb.recordSeqs ?? {};
    fb.recordSeqs[`${table}:${record.id}`] = seq;
    if (markDirty) {
      const k = `${table}:${record.id}`;
      if (!fb.dirtyKeys.includes(k)) fb.dirtyKeys.push(k);
    }
    this.flushJsonFallback();
  }

  deleteRecordHard(table: string, id: string): void {
    const key = `${table}:${id}`;
    if (this.db) {
      this.db.prepare('DELETE FROM records WHERE tbl = ? AND id = ?').run(table, id);
      this.db.prepare('DELETE FROM record_seq WHERE tbl = ? AND id = ?').run(table, id);
      this.db.prepare('DELETE FROM dirty_keys WHERE key = ?').run(key);
      return;
    }
    const fb = this.memFallback!;
    if (fb.records[table]) delete fb.records[table][id];
    if (fb.recordSeqs) delete fb.recordSeqs[key];
    fb.dirtyKeys = fb.dirtyKeys.filter((k) => k !== key);
    this.flushJsonFallback();
  }

  saveRemoteBatch(
    changes: Record<string, Array<Record<string, unknown> & { id: string }>>,
    clearDirtyKeys: string[],
    pushedUpdatedAt: Record<string, string> = {},
  ): void {
    const seq = this.nextLocalSyncSeq();
    if (this.db) {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        const readExisting = this.db.prepare(
          'SELECT payload FROM records WHERE tbl = ? AND id = ?',
        );
        const upsert = this.db.prepare(
          'INSERT OR REPLACE INTO records(tbl, id, payload) VALUES (?, ?, ?)',
        );
        const upsertSeq = this.db.prepare(
          'INSERT OR REPLACE INTO record_seq(tbl, id, seq) VALUES (?, ?, ?)',
        );
        const delDirty = this.db.prepare('DELETE FROM dirty_keys WHERE key = ?');

        const getLocalUpdatedAt = (tbl: string, id: string): string | null => {
          const row = readExisting.get(tbl, id) as { payload: string } | undefined;
          if (!row) return null;
          try {
            const parsed = JSON.parse(row.payload) as { updatedAt?: string };
            return typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null;
          } catch {
            return null;
          }
        };

        // Only clear dirty keys that were NOT locally edited again after the pushed timestamp
        for (const key of clearDirtyKeys) {
          const sep = key.indexOf(':');
          const pushedAt = pushedUpdatedAt[key];
          if (sep > 0 && pushedAt) {
            const localUpdatedAt = getLocalUpdatedAt(key.slice(0, sep), key.slice(sep + 1));
            if (localUpdatedAt && localUpdatedAt > pushedAt) {
              continue;
            }
          }
          delDirty.run(key);
        }

        const stillDirtySet = new Set(
          (this.db.prepare('SELECT key FROM dirty_keys').all() as Array<{ key: string }>).map(
            (r) => r.key,
          ),
        );

        for (const tbl of TABLES) {
          for (const rec of changes[tbl] ?? []) {
            const key = `${tbl}:${rec.id}`;
            if (stillDirtySet.has(key)) continue;
            const localUpdatedAt = getLocalUpdatedAt(tbl, rec.id);
            const remoteUpdatedAt = typeof rec.updatedAt === 'string' ? rec.updatedAt : null;
            if (localUpdatedAt && remoteUpdatedAt && localUpdatedAt > remoteUpdatedAt) {
              continue;
            }
            upsert.run(tbl, rec.id, JSON.stringify(rec));
            upsertSeq.run(tbl, rec.id, seq);
          }
        }
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
      return;
    }

    const fb = this.memFallback!;
    fb.recordSeqs = fb.recordSeqs ?? {};
    const clearSet = new Set(clearDirtyKeys);
    const nextDirty: string[] = [];
    for (const key of fb.dirtyKeys) {
      if (!clearSet.has(key)) {
        nextDirty.push(key);
        continue;
      }
      const sep = key.indexOf(':');
      const pushedAt = pushedUpdatedAt[key];
      if (sep > 0 && pushedAt) {
        const local = fb.records[key.slice(0, sep)]?.[key.slice(sep + 1)] as
          | { updatedAt?: string }
          | undefined;
        if (local?.updatedAt && local.updatedAt > pushedAt) {
          nextDirty.push(key);
        }
      }
    }
    fb.dirtyKeys = nextDirty;
    const stillDirtySet = new Set(nextDirty);

    for (const tbl of TABLES) {
      fb.records[tbl] = fb.records[tbl] ?? {};
      for (const rec of changes[tbl] ?? []) {
        const key = `${tbl}:${rec.id}`;
        if (stillDirtySet.has(key)) continue;
        const local = fb.records[tbl]?.[rec.id] as { updatedAt?: string } | undefined;
        const remoteUpdatedAt = typeof rec.updatedAt === 'string' ? rec.updatedAt : null;
        if (local?.updatedAt && remoteUpdatedAt && local.updatedAt > remoteUpdatedAt) {
          continue;
        }
        fb.records[tbl][rec.id] = rec;
        fb.recordSeqs[key] = seq;
      }
    }
    this.flushJsonFallback();
  }

  replaceAllData(
    data: Record<string, Array<Record<string, unknown> & { id: string }>>,
    markAllDirty: boolean,
  ): void {
    const seq = this.nextLocalSyncSeq();
    if (this.db) {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.db.exec('DELETE FROM records; DELETE FROM record_seq; DELETE FROM dirty_keys;');
        const upsert = this.db.prepare(
          'INSERT OR REPLACE INTO records(tbl, id, payload) VALUES (?, ?, ?)',
        );
        const upsertSeq = this.db.prepare(
          'INSERT OR REPLACE INTO record_seq(tbl, id, seq) VALUES (?, ?, ?)',
        );
        const insDirty = this.db.prepare('INSERT OR IGNORE INTO dirty_keys(key) VALUES (?)');
        for (const tbl of TABLES) {
          for (const rec of data[tbl] ?? []) {
            upsert.run(tbl, rec.id, JSON.stringify(rec));
            upsertSeq.run(tbl, rec.id, seq);
            if (markAllDirty) insDirty.run(`${tbl}:${rec.id}`);
          }
        }
        this.db
          .prepare("INSERT OR REPLACE INTO meta(key, value) VALUES ('seeded', 'true')")
          .run();
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
      return;
    }

    const fb = this.memFallback!;
    fb.dirtyKeys = [];
    fb.recordSeqs = {};
    for (const tbl of TABLES) {
      fb.records[tbl] = {};
      for (const rec of data[tbl] ?? []) {
        fb.records[tbl][rec.id] = rec;
        fb.recordSeqs[`${tbl}:${rec.id}`] = seq;
        if (markAllDirty) fb.dirtyKeys.push(`${tbl}:${rec.id}`);
      }
    }
    fb.meta.seeded = true;
    this.flushJsonFallback();
  }

  private mergeRecordLww(
    tbl: string,
    existing: Record<string, unknown> | null,
    incoming: Record<string, unknown>,
  ): { merged: Record<string, unknown>; changed: boolean; hadNoteConflict: boolean } {
    if (!existing) {
      return { merged: incoming, changed: true, hadNoteConflict: false };
    }
    const exUp = String(existing.updatedAt ?? '');
    const inUp = String(incoming.updatedAt ?? '');
    if (exUp === inUp) {
      return { merged: existing, changed: false, hadNoteConflict: false };
    }
    const incomingWins = inUp > exUp;
    const winner = incomingWins ? incoming : existing;
    const loser = incomingWins ? existing : incoming;

    if (tbl === 'items') {
      const wNotes = typeof winner.notesMd === 'string' ? winner.notesMd : '';
      const lNotes = typeof loser.notesMd === 'string' ? loser.notesMd : '';
      if (
        !winner.deletedAt &&
        !loser.deletedAt &&
        wNotes.trim() &&
        lNotes.trim() &&
        wNotes.trim() !== lNotes.trim() &&
        !wNotes.includes(lNotes.trim()) &&
        !lNotes.includes(wNotes.trim()) &&
        Math.abs(Date.parse(String(winner.updatedAt ?? '')) - Date.parse(String(loser.updatedAt ?? ''))) <
          7 * 86_400_000
      ) {
        const stamp = String(loser.updatedAt ?? '').replace('T', ' ').slice(0, 16);
        const quoted = lNotes
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n');
        const mergedNotes = `${wNotes}\n\n> ⚠️ [冲突保留版本 · ${stamp}]\n${quoted}`;
        return {
          merged: { ...winner, notesMd: mergedNotes },
          changed: true,
          hadNoteConflict: true,
        };
      }
    }

    return { merged: winner, changed: incomingWins, hadNoteConflict: false };
  }

  /**
   * Apply an incoming LAN client push directly into this Windows Desktop's local SQLite store
   * with LWW + conflict-preserving Markdown note merging.
   */
  pushFromLanClient(
    changes: Partial<Record<string, Array<Record<string, unknown> & { id: string }>>>,
  ): LanPushResult {
    const serverTime = new Date().toISOString();
    const conflictItemIds: string[] = [];
    let appliedCount = 0;

    const getExisting = (tbl: string, id: string): Record<string, unknown> | null => {
      if (this.db) {
        const row = this.db
          .prepare('SELECT payload FROM records WHERE tbl = ? AND id = ?')
          .get(tbl, id) as { payload: string } | undefined;
        return row ? (JSON.parse(row.payload) as Record<string, unknown>) : null;
      }
      const rec = this.memFallback?.records[tbl]?.[id];
      return rec ? (rec as Record<string, unknown>) : null;
    };

    const writes: Array<{ tbl: string; id: string; record: Record<string, unknown> }> = [];

    for (const tbl of TABLES) {
      const list = changes[tbl];
      if (!Array.isArray(list)) continue;
      for (const incoming of list) {
        if (!incoming || typeof incoming.id !== 'string' || !incoming.id) continue;
        const existing = getExisting(tbl, incoming.id);
        const res = this.mergeRecordLww(tbl, existing, incoming);
        if (res.hadNoteConflict) conflictItemIds.push(incoming.id);
        if (res.changed) {
          writes.push({ tbl, id: incoming.id, record: res.merged });
          appliedCount += 1;
        }
      }
    }

    let latestSeq = this.getLanSyncSeq();
    if (writes.length > 0) {
      latestSeq = this.nextLocalSyncSeq();
      if (this.db) {
        this.db.exec('BEGIN IMMEDIATE');
        try {
          const upsert = this.db.prepare(
            'INSERT OR REPLACE INTO records(tbl, id, payload) VALUES (?, ?, ?)',
          );
          const upsertSeq = this.db.prepare(
            'INSERT OR REPLACE INTO record_seq(tbl, id, seq) VALUES (?, ?, ?)',
          );
          for (const w of writes) {
            upsert.run(w.tbl, w.id, JSON.stringify(w.record));
            upsertSeq.run(w.tbl, w.id, latestSeq);
          }
          this.db.exec('COMMIT');
        } catch (err) {
          this.db.exec('ROLLBACK');
          throw err;
        }
      } else {
        const fb = this.memFallback!;
        fb.recordSeqs = fb.recordSeqs ?? {};
        for (const w of writes) {
          fb.records[w.tbl] = fb.records[w.tbl] ?? {};
          fb.records[w.tbl][w.id] = w.record;
          fb.recordSeqs[`${w.tbl}:${w.id}`] = latestSeq;
        }
        this.flushJsonFallback();
      }
    }

    return { latestSeq, appliedCount, conflictItemIds, serverTime };
  }

  /**
   * Incremental pull for LAN clients (Android / another PC):
   * since === 0 returns full dataset; since > 0 returns records modified after that seq.
   */
  pullForLanClient(since: number): LanPullResult {
    this.ensureSeqBackfilled();
    const latestSeq = this.getLanSyncSeq();
    const changes: Record<string, Array<Record<string, unknown>>> = {};

    if (this.db) {
      for (const tbl of TABLES) {
        const rows =
          since <= 0
            ? (this.db
                .prepare('SELECT payload FROM records WHERE tbl = ?')
                .all(tbl) as Array<{ payload: string }>)
            : (this.db
                .prepare(
                  `SELECT r.payload FROM records r
                   JOIN record_seq s ON r.tbl = s.tbl AND r.id = s.id
                   WHERE r.tbl = ? AND s.seq > ?`,
                )
                .all(tbl, since) as Array<{ payload: string }>);
        changes[tbl] = rows.map((r) => JSON.parse(r.payload) as Record<string, unknown>);
      }
    } else {
      const fb = this.memFallback!;
      const seqs = fb.recordSeqs ?? {};
      for (const tbl of TABLES) {
        const map = fb.records[tbl] ?? {};
        changes[tbl] = Object.entries(map)
          .filter(([id]) => since <= 0 || (seqs[`${tbl}:${id}`] ?? 0) > since)
          .map(([, val]) => val as Record<string, unknown>);
      }
    }

    return {
      latestSeq,
      changes,
      serverTime: new Date().toISOString(),
    };
  }

  saveSettings(settings: Record<string, unknown>): void {
    if (this.db) {
      this.db
        .prepare("INSERT OR REPLACE INTO meta(key, value) VALUES ('settings', ?)")
        .run(JSON.stringify(settings));
      return;
    }
    this.memFallback!.meta.settings = settings;
    this.flushJsonFallback();
  }

  markSeeded(): void {
    if (this.db) {
      this.db
        .prepare("INSERT OR REPLACE INTO meta(key, value) VALUES ('seeded', 'true')")
        .run();
      return;
    }
    this.memFallback!.meta.seeded = true;
    this.flushJsonFallback();
  }

  getSettings(): Record<string, unknown> {
    const snap = this.loadSnapshot();
    return snap.settings as Record<string, unknown>;
  }

  private safeBlobPath(sha256: string): string {
    const clean = sha256.toLowerCase().replace(/[^a-f0-9]/g, '');
    if (clean.length !== 64) throw new Error('Invalid sha256');
    return path.join(this.blobsDir, clean);
  }

  putBlob(sha256: string, bytes: Uint8Array): void {
    const target = this.safeBlobPath(sha256);
    if (!fs.existsSync(target)) {
      const tmp = `${target}.tmp`;
      fs.writeFileSync(tmp, Buffer.from(bytes));
      fs.renameSync(tmp, target);
    }
  }

  getBlob(sha256: string): Uint8Array | null {
    const target = this.safeBlobPath(sha256);
    if (!fs.existsSync(target)) return null;
    const buf = fs.readFileSync(target);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  hasBlob(sha256: string): boolean {
    return fs.existsSync(this.safeBlobPath(sha256));
  }

  getDataDir(): string {
    return this.dataDir;
  }

  getAutoBackupConfig(): AutoBackupConfig {
    const raw = this.getMetaValue<Partial<AutoBackupConfig>>('auto_backup_config') ?? {};
    return {
      enabled: Boolean(raw.enabled),
      dirPath: typeof raw.dirPath === 'string' ? raw.dirPath : '',
      intervalHours:
        typeof raw.intervalHours === 'number' && raw.intervalHours >= 1 && raw.intervalHours <= 720
          ? Math.round(raw.intervalHours)
          : 24,
      keepCount:
        typeof raw.keepCount === 'number' && raw.keepCount >= 1 && raw.keepCount <= 100
          ? Math.round(raw.keepCount)
          : 7,
      includeBlobs: raw.includeBlobs !== false,
      lastBackupAt: typeof raw.lastBackupAt === 'string' ? raw.lastBackupAt : null,
      lastBackupFile: typeof raw.lastBackupFile === 'string' ? raw.lastBackupFile : null,
      lastBackupBytes: typeof raw.lastBackupBytes === 'number' ? raw.lastBackupBytes : 0,
      lastBlobCount: typeof raw.lastBlobCount === 'number' ? raw.lastBlobCount : 0,
      lastError: typeof raw.lastError === 'string' ? raw.lastError : null,
    };
  }

  saveAutoBackupConfig(patch: Partial<AutoBackupConfig>): AutoBackupConfig {
    const cur = this.getAutoBackupConfig();
    const next: AutoBackupConfig = {
      enabled: patch.enabled ?? cur.enabled,
      dirPath: typeof patch.dirPath === 'string' ? patch.dirPath.trim() : cur.dirPath,
      intervalHours:
        typeof patch.intervalHours === 'number' && patch.intervalHours >= 1 && patch.intervalHours <= 720
          ? Math.round(patch.intervalHours)
          : cur.intervalHours,
      keepCount:
        typeof patch.keepCount === 'number' && patch.keepCount >= 1 && patch.keepCount <= 100
          ? Math.round(patch.keepCount)
          : cur.keepCount,
      includeBlobs: patch.includeBlobs ?? cur.includeBlobs,
      lastBackupAt: patch.lastBackupAt !== undefined ? patch.lastBackupAt : cur.lastBackupAt,
      lastBackupFile: patch.lastBackupFile !== undefined ? patch.lastBackupFile : cur.lastBackupFile,
      lastBackupBytes: patch.lastBackupBytes !== undefined ? patch.lastBackupBytes : cur.lastBackupBytes,
      lastBlobCount: patch.lastBlobCount !== undefined ? patch.lastBlobCount : cur.lastBlobCount,
      lastError: patch.lastError !== undefined ? patch.lastError : cur.lastError,
    };
    this.setMetaValue('auto_backup_config', next);
    return next;
  }

  buildFullBackupBundle(
    includeBlobs = true,
    appVersion?: string,
  ): { json: string; bytes: number; blobCount: number; missingBlobCount: number } {
    const snap = this.loadSnapshot();
    const attachments = (snap.attachments as Array<Record<string, unknown>>) ?? [];
    const blobs: Record<string, { mimeType: string; size: number; base64: string }> = {};
    let blobCount = 0;
    let missingBlobCount = 0;

    if (includeBlobs) {
      const seen = new Set<string>();
      for (const att of attachments) {
        const sha = typeof att.sha256 === 'string' ? att.sha256.toLowerCase() : '';
        if (!/^[a-f0-9]{64}$/.test(sha) || seen.has(sha)) continue;
        seen.add(sha);
        try {
          const bytes = this.getBlob(sha);
          if (!bytes) {
            missingBlobCount += 1;
            continue;
          }
          blobs[sha] = {
            mimeType: typeof att.mimeType === 'string' && att.mimeType ? att.mimeType : 'application/octet-stream',
            size: bytes.byteLength,
            base64: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64'),
          };
          blobCount += 1;
        } catch {
          missingBlobCount += 1;
        }
      }
    }

    const bundle: Record<string, unknown> = {
      version: includeBlobs ? 3 : 2,
      exportedAt: new Date().toISOString(),
      ...(appVersion ? { appVersion } : {}),
      data: {
        statuses: snap.statuses ?? DEFAULT_STATUSES,
        areas: snap.areas ?? DEFAULT_AREAS,
        projects: snap.projects ?? [],
        items: snap.items ?? [],
        subtasks: snap.subtasks ?? [],
        completionLogs: snap.completionLogs ?? [],
        attachments,
      },
      ...(includeBlobs ? { blobs } : {}),
    };

    const json = JSON.stringify(bundle);
    return {
      json,
      bytes: Buffer.byteLength(json, 'utf8'),
      blobCount,
      missingBlobCount,
    };
  }

  exportBackupToFile(
    filePath: string,
    includeBlobs = true,
    appVersion?: string,
  ): BackupWriteResult {
    const backedUpAt = new Date().toISOString();
    try {
      const parent = path.dirname(filePath);
      fs.mkdirSync(parent, { recursive: true });
      const { json, bytes, blobCount, missingBlobCount } = this.buildFullBackupBundle(
        includeBlobs,
        appVersion,
      );
      const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, json, 'utf8');
      fs.renameSync(tmp, filePath);
      return {
        ok: true,
        filePath,
        bytes,
        blobCount,
        missingBlobCount,
        prunedCount: 0,
        backedUpAt,
      };
    } catch (err) {
      return {
        ok: false,
        filePath,
        bytes: 0,
        blobCount: 0,
        missingBlobCount: 0,
        prunedCount: 0,
        backedUpAt,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  runAutoBackup(appVersion?: string): BackupWriteResult {
    const cfg = this.getAutoBackupConfig();
    const now = new Date();
    const backedUpAt = now.toISOString();
    if (!cfg.dirPath.trim()) {
      const error = '尚未选择自动备份目录';
      this.saveAutoBackupConfig({ lastError: error });
      return {
        ok: false,
        filePath: '',
        bytes: 0,
        blobCount: 0,
        missingBlobCount: 0,
        prunedCount: 0,
        backedUpAt,
        error,
      };
    }

    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const suffix = cfg.includeBlobs ? 'full' : 'lite';
    const fileName = `veriday-backup-${stamp}-${suffix}.json`;
    const filePath = path.join(cfg.dirPath, fileName);

    const writeRes = this.exportBackupToFile(filePath, cfg.includeBlobs, appVersion);
    if (!writeRes.ok) {
      this.saveAutoBackupConfig({ lastError: writeRes.error ?? '备份写入失败' });
      return writeRes;
    }

    let prunedCount = 0;
    try {
      const files = fs
        .readdirSync(cfg.dirPath)
        .filter((name) => /^veriday-backup-\d{8}-\d{6}-(full|lite)\.json$/.test(name))
        .sort((a, b) => b.localeCompare(a));
      const excess = files.slice(Math.max(1, cfg.keepCount));
      for (const oldName of excess) {
        try {
          fs.unlinkSync(path.join(cfg.dirPath, oldName));
          prunedCount += 1;
        } catch {
          // ignore locked file
        }
      }
    } catch {
      // ignore pruning error
    }

    this.saveAutoBackupConfig({
      lastBackupAt: backedUpAt,
      lastBackupFile: filePath,
      lastBackupBytes: writeRes.bytes,
      lastBlobCount: writeRes.blobCount,
      lastError: null,
    });

    return {
      ...writeRes,
      prunedCount,
    };
  }

  importBackupFromFile(filePath: string): BackupRestoreResult {
    const rawText = fs.readFileSync(filePath, 'utf8');
    let parsed: {
      version?: number;
      data?: Record<string, unknown>;
      blobs?: Record<string, { base64?: string }>;
    };
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error('备份文件不是有效的 JSON 格式');
    }
    if (!parsed || !parsed.data || typeof parsed.data !== 'object') {
      throw new Error('备份文件缺少 data 字段，格式不正确');
    }

    let blobCount = 0;
    if (parsed.blobs && typeof parsed.blobs === 'object') {
      for (const [sha, entry] of Object.entries(parsed.blobs)) {
        const clean = sha.toLowerCase();
        if (!/^[a-f0-9]{64}$/.test(clean)) continue;
        if (!entry || typeof entry.base64 !== 'string' || !entry.base64) continue;
        const buf = Buffer.from(entry.base64, 'base64');
        this.putBlob(clean, new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
        blobCount += 1;
      }
    }

    const d = parsed.data as Record<string, Array<Record<string, unknown> & { id: string }>>;
    const changeset: Record<string, Array<Record<string, unknown> & { id: string }>> = {
      statuses:
        Array.isArray(d.statuses) && d.statuses.length > 0
          ? d.statuses
          : (DEFAULT_STATUSES as unknown as Array<Record<string, unknown> & { id: string }>),
      areas:
        Array.isArray(d.areas) && d.areas.length > 0
          ? d.areas
          : (DEFAULT_AREAS as unknown as Array<Record<string, unknown> & { id: string }>),
      projects: Array.isArray(d.projects) ? d.projects : [],
      items: Array.isArray(d.items) ? d.items : [],
      subtasks: Array.isArray(d.subtasks) ? d.subtasks : [],
      completionLogs: Array.isArray(d.completionLogs) ? d.completionLogs : [],
      attachments: Array.isArray(d.attachments) ? d.attachments : [],
    };

    this.replaceAllData(changeset, true);
    return {
      version: typeof parsed.version === 'number' ? parsed.version : 2,
      itemCount: changeset.items.filter((i) => !i.deletedAt).length,
      projectCount: changeset.projects.filter((p) => !p.deletedAt).length,
      areaCount: changeset.areas.filter((a) => !a.deletedAt).length,
      blobCount,
    };
  }

  close(): void {
    this.db?.close();
  }
}
