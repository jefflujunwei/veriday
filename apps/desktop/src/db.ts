import fs from 'node:fs';
import path from 'node:path';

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
  { id: 'area_work', name: '工作', color: '#4B7296', cardBgLight: '#EEF4FA', cardBgDark: '#1F2A35', sortOrder: 0, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
  { id: 'area_life', name: '生活', color: '#537F65', cardBgLight: '#EDF5F0', cardBgDark: '#1E2D24', sortOrder: 1, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
  { id: 'area_study', name: '学习', color: '#B07B2F', cardBgLight: '#FBF4E4', cardBgDark: '#332919', sortOrder: 2, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
  { id: 'area_health', name: '健康', color: '#BA5C5C', cardBgLight: '#FBEFEF', cardBgDark: '#352222', sortOrder: 3, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
  { id: 'area_finance', name: '财务', color: '#786094', cardBgLight: '#F3EFF8', cardBgDark: '#2A2333', sortOrder: 4, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
  { id: 'area_family', name: '家庭', color: '#C46D45', cardBgLight: '#FCF1E9', cardBgDark: '#36251D', sortOrder: 5, updatedAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
];

const DEFAULT_SETTINGS = {
  themeMode: 'system',
  syncServerUrl: '',
  syncAuthToken: '',
  deviceName: 'Windows PC',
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
      `);
      this.seedDefaultsIfEmpty();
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
    if (this.db) {
      this.db
        .prepare('INSERT OR REPLACE INTO records(tbl, id, payload) VALUES (?, ?, ?)')
        .run(table, record.id, JSON.stringify(record));
      if (markDirty) {
        this.db.prepare('INSERT OR IGNORE INTO dirty_keys(key) VALUES (?)').run(`${table}:${record.id}`);
      }
      return;
    }

    const fb = this.memFallback!;
    fb.records[table] = fb.records[table] ?? {};
    fb.records[table][record.id] = record;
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
      this.db.prepare('DELETE FROM dirty_keys WHERE key = ?').run(key);
      return;
    }
    const fb = this.memFallback!;
    if (fb.records[table]) delete fb.records[table][id];
    fb.dirtyKeys = fb.dirtyKeys.filter((k) => k !== key);
    this.flushJsonFallback();
  }

  saveRemoteBatch(
    changes: Record<string, Array<Record<string, unknown> & { id: string }>>,
    clearDirtyKeys: string[],
  ): void {
    if (this.db) {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        const upsert = this.db.prepare(
          'INSERT OR REPLACE INTO records(tbl, id, payload) VALUES (?, ?, ?)',
        );
        for (const tbl of TABLES) {
          for (const rec of changes[tbl] ?? []) {
            upsert.run(tbl, rec.id, JSON.stringify(rec));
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
    for (const tbl of TABLES) {
      fb.records[tbl] = fb.records[tbl] ?? {};
      for (const rec of changes[tbl] ?? []) {
        fb.records[tbl][rec.id] = rec;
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
    if (this.db) {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        this.db.exec('DELETE FROM records; DELETE FROM dirty_keys;');
        const upsert = this.db.prepare(
          'INSERT OR REPLACE INTO records(tbl, id, payload) VALUES (?, ?, ?)',
        );
        const insDirty = this.db.prepare('INSERT OR IGNORE INTO dirty_keys(key) VALUES (?)');
        for (const tbl of TABLES) {
          for (const rec of data[tbl] ?? []) {
            upsert.run(tbl, rec.id, JSON.stringify(rec));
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
    for (const tbl of TABLES) {
      fb.records[tbl] = {};
      for (const rec of data[tbl] ?? []) {
        fb.records[tbl][rec.id] = rec;
        if (markAllDirty) fb.dirtyKeys.push(`${tbl}:${rec.id}`);
      }
    }
    fb.meta.seeded = true;
    this.flushJsonFallback();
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
