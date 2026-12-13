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
  ): void {
    const seq = this.nextLocalSyncSeq();
    if (this.db) {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        const upsert = this.db.prepare(
          'INSERT OR REPLACE INTO records(tbl, id, payload) VALUES (?, ?, ?)',
        );
        const upsertSeq = this.db.prepare(
          'INSERT OR REPLACE INTO record_seq(tbl, id, seq) VALUES (?, ?, ?)',
        );
        for (const tbl of TABLES) {
          for (const rec of changes[tbl] ?? []) {
            upsert.run(tbl, rec.id, JSON.stringify(rec));
            upsertSeq.run(tbl, rec.id, seq);
          }
        }
        const delDirty = this.db.prepare('DELETE FROM dirty_keys WHERE key = ?');
        for (const key of clearDirtyKeys) delDirty.run(key);
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
      return;
    }

    const fb = this.memFallback!;
    fb.recordSeqs = fb.recordSeqs ?? {};
    for (const tbl of TABLES) {
      fb.records[tbl] = fb.records[tbl] ?? {};
      for (const rec of changes[tbl] ?? []) {
        fb.records[tbl][rec.id] = rec;
        fb.recordSeqs[`${tbl}:${rec.id}`] = seq;
      }
    }
    const clearSet = new Set(clearDirtyKeys);
    fb.dirtyKeys = fb.dirtyKeys.filter((k) => !clearSet.has(k));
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

  close(): void {
    this.db?.close();
  }
}
