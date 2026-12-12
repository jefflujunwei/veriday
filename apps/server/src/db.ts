import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_AREAS,
  DEFAULT_STATUSES,
  DEFAULT_WEBHOOK_SETTINGS,
  mergeItemLww,
  nowIso,
  type Area,
  type Attachment,
  type CompletionLog,
  type Item,
  type Project,
  type Status,
  type Subtask,
  type SyncChangeset,
  type SyncPullResponse,
  type SyncPushResponse,
  type WebhookSettings,
} from '@daybook/core';

export class DayBookServerDb {
  readonly db: DatabaseSync;
  readonly dbPath: string;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.migrate();
    this.seedDefaultsIfEmpty();
  }

  close(): void {
    this.db.close();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS server_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS statuses (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        group_type TEXT NOT NULL,
        color TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_system INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_seq INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS areas (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        card_bg_light TEXT NOT NULL,
        card_bg_dark TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_seq INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        area_id TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        target_date TEXT,
        notes_md TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        archived_at TEXT,
        deleted_at TEXT,
        sync_seq INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS items (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        notes_md TEXT NOT NULL DEFAULT '',
        status_id TEXT NOT NULL,
        priority TEXT NOT NULL DEFAULT 'none',
        assignee TEXT,
        area_id TEXT,
        project_id TEXT,
        start_date TEXT,
        due_date TEXT,
        recurrence_json TEXT,
        next_occurrence_date TEXT,
        completed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        archived_at TEXT,
        deleted_at TEXT,
        sync_seq INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS subtasks (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL,
        title TEXT NOT NULL,
        is_done INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_seq INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS completion_logs (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL,
        occurrence_date TEXT NOT NULL,
        completed_at TEXT NOT NULL,
        note TEXT,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_seq INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY,
        item_id TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        width INTEGER,
        height INTEGER,
        upload_state TEXT NOT NULL DEFAULT 'synced',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        sync_seq INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_statuses_seq ON statuses(sync_seq);
      CREATE INDEX IF NOT EXISTS idx_areas_seq ON areas(sync_seq);
      CREATE INDEX IF NOT EXISTS idx_projects_seq ON projects(sync_seq);
      CREATE INDEX IF NOT EXISTS idx_items_seq ON items(sync_seq);
      CREATE INDEX IF NOT EXISTS idx_subtasks_seq ON subtasks(sync_seq);
      CREATE INDEX IF NOT EXISTS idx_logs_seq ON completion_logs(sync_seq);
      CREATE INDEX IF NOT EXISTS idx_attachments_seq ON attachments(sync_seq);
    `);

    // Upgrade older v1 items table smoothly if present
    const itemCols = (
      this.db.prepare('PRAGMA table_info(items)').all() as Array<{ name: string }>
    ).map((c) => c.name);
    if (!itemCols.includes('area_id')) {
      this.db.exec('ALTER TABLE items ADD COLUMN area_id TEXT');
    }
    if (!itemCols.includes('project_id')) {
      this.db.exec('ALTER TABLE items ADD COLUMN project_id TEXT');
    }
    if (!itemCols.includes('archived_at')) {
      this.db.exec('ALTER TABLE items ADD COLUMN archived_at TEXT');
    }
    const projCols = (
      this.db.prepare('PRAGMA table_info(projects)').all() as Array<{ name: string }>
    ).map((c) => c.name);
    if (!projCols.includes('archived_at')) {
      this.db.exec('ALTER TABLE projects ADD COLUMN archived_at TEXT');
    }
  }

  getMeta(key: string): string | null {
    const row = this.db
      .prepare('SELECT value FROM server_meta WHERE key = ?')
      .get(key) as { value: string } | undefined;
    return row ? row.value : null;
  }

  setMeta(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO server_meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(key, value);
  }

  getCurrentSeq(): number {
    const raw = this.getMeta('current_seq');
    return raw ? Number(raw) : 0;
  }

  private bumpSeq(): number {
    const next = this.getCurrentSeq() + 1;
    this.setMeta('current_seq', String(next));
    return next;
  }

  private seedDefaultsIfEmpty(): void {
    const statusCnt = (
      this.db.prepare('SELECT COUNT(*) as cnt FROM statuses').get() as { cnt: number }
    ).cnt;
    const areaCnt = (
      this.db.prepare('SELECT COUNT(*) as cnt FROM areas').get() as { cnt: number }
    ).cnt;
    if (statusCnt > 0 && areaCnt > 0) return;

    const seq = this.bumpSeq();
    if (statusCnt === 0) {
      const insertStatus = this.db.prepare(`
        INSERT INTO statuses(id, name, group_type, color, sort_order, is_system, updated_at, deleted_at, sync_seq)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const s of DEFAULT_STATUSES) {
        insertStatus.run(
          s.id,
          s.name,
          s.groupType,
          s.color,
          s.sortOrder,
          s.isSystem ? 1 : 0,
          s.updatedAt,
          s.deletedAt,
          seq,
        );
      }
    }

    if (areaCnt === 0) {
      const insertArea = this.db.prepare(`
        INSERT INTO areas(id, name, color, card_bg_light, card_bg_dark, sort_order, updated_at, deleted_at, sync_seq)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const a of DEFAULT_AREAS) {
        insertArea.run(
          a.id,
          a.name,
          a.color,
          a.cardBgLight,
          a.cardBgDark,
          a.sortOrder,
          a.updatedAt,
          a.deletedAt,
          seq,
        );
      }
    }
  }

  getWebhookSettings(): WebhookSettings {
    const raw = this.getMeta('webhook_settings');
    if (!raw) return { ...DEFAULT_WEBHOOK_SETTINGS, channels: [] };
    try {
      return { ...DEFAULT_WEBHOOK_SETTINGS, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_WEBHOOK_SETTINGS, channels: [] };
    }
  }

  saveWebhookSettings(settings: WebhookSettings): void {
    this.setMeta('webhook_settings', JSON.stringify(settings));
  }

  private rowToStatus(r: Record<string, unknown>): Status {
    return {
      id: String(r.id),
      name: String(r.name),
      groupType: String(r.group_type) as Status['groupType'],
      color: String(r.color),
      sortOrder: Number(r.sort_order),
      isSystem: Number(r.is_system) === 1,
      updatedAt: String(r.updated_at),
      deletedAt: r.deleted_at ? String(r.deleted_at) : null,
    };
  }

  private rowToArea(r: Record<string, unknown>): Area {
    return {
      id: String(r.id),
      name: String(r.name),
      color: String(r.color),
      cardBgLight: String(r.card_bg_light),
      cardBgDark: String(r.card_bg_dark),
      sortOrder: Number(r.sort_order),
      updatedAt: String(r.updated_at),
      deletedAt: r.deleted_at ? String(r.deleted_at) : null,
    };
  }

  private rowToProject(r: Record<string, unknown>): Project {
    return {
      id: String(r.id),
      name: String(r.name),
      areaId: r.area_id ? String(r.area_id) : null,
      status: String(r.status) as Project['status'],
      targetDate: r.target_date ? String(r.target_date) : null,
      notesMd: String(r.notes_md ?? ''),
      sortOrder: Number(r.sort_order),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      archivedAt: r.archived_at ? String(r.archived_at) : null,
      deletedAt: r.deleted_at ? String(r.deleted_at) : null,
    };
  }

  private rowToItem(r: Record<string, unknown>): Item {
    return {
      id: String(r.id),
      title: String(r.title),
      notesMd: String(r.notes_md ?? ''),
      statusId: String(r.status_id),
      priority: String(r.priority) as Item['priority'],
      assignee: r.assignee ? String(r.assignee) : null,
      areaId: r.area_id ? String(r.area_id) : null,
      projectId: r.project_id ? String(r.project_id) : null,
      startDate: r.start_date ? String(r.start_date) : null,
      dueDate: r.due_date ? String(r.due_date) : null,
      recurrence: r.recurrence_json ? JSON.parse(String(r.recurrence_json)) : null,
      nextOccurrenceDate: r.next_occurrence_date ? String(r.next_occurrence_date) : null,
      completedAt: r.completed_at ? String(r.completed_at) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      archivedAt: r.archived_at ? String(r.archived_at) : null,
      deletedAt: r.deleted_at ? String(r.deleted_at) : null,
    };
  }

  private rowToSubtask(r: Record<string, unknown>): Subtask {
    return {
      id: String(r.id),
      itemId: String(r.item_id),
      title: String(r.title),
      isDone: Number(r.is_done) === 1,
      sortOrder: Number(r.sort_order),
      updatedAt: String(r.updated_at),
      deletedAt: r.deleted_at ? String(r.deleted_at) : null,
    };
  }

  private rowToCompletionLog(r: Record<string, unknown>): CompletionLog {
    return {
      id: String(r.id),
      itemId: String(r.item_id),
      occurrenceDate: String(r.occurrence_date),
      completedAt: String(r.completed_at),
      note: r.note ? String(r.note) : null,
      updatedAt: String(r.updated_at),
      deletedAt: r.deleted_at ? String(r.deleted_at) : null,
    };
  }

  private rowToAttachment(r: Record<string, unknown>): Attachment {
    return {
      id: String(r.id),
      itemId: String(r.item_id),
      sha256: String(r.sha256),
      filename: String(r.filename),
      mimeType: String(r.mime_type),
      sizeBytes: Number(r.size_bytes),
      width: r.width !== null && r.width !== undefined ? Number(r.width) : null,
      height: r.height !== null && r.height !== undefined ? Number(r.height) : null,
      uploadState: (r.upload_state ? String(r.upload_state) : 'synced') as Attachment['uploadState'],
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      deletedAt: r.deleted_at ? String(r.deleted_at) : null,
    };
  }

  pushChanges(changes: Partial<SyncChangeset>): SyncPushResponse {
    const serverTime = nowIso();
    let appliedCount = 0;
    const conflictItemIds: string[] = [];

    this.db.exec('BEGIN IMMEDIATE');
    try {
      let nextSeq = this.getCurrentSeq();
      const allocSeq = () => {
        nextSeq += 1;
        return nextSeq;
      };

      // 1. Statuses
      const getStatus = this.db.prepare('SELECT updated_at FROM statuses WHERE id = ?');
      const upsertStatus = this.db.prepare(`
        INSERT INTO statuses(id, name, group_type, color, sort_order, is_system, updated_at, deleted_at, sync_seq)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          group_type = excluded.group_type,
          color = excluded.color,
          sort_order = excluded.sort_order,
          is_system = excluded.is_system,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at,
          sync_seq = excluded.sync_seq
      `);
      for (const s of changes.statuses ?? []) {
        const cur = getStatus.get(s.id) as { updated_at: string } | undefined;
        if (!cur || s.updatedAt > cur.updated_at) {
          upsertStatus.run(
            s.id,
            s.name,
            s.groupType,
            s.color,
            s.sortOrder,
            s.isSystem ? 1 : 0,
            s.updatedAt,
            s.deletedAt,
            allocSeq(),
          );
          appliedCount += 1;
        }
      }

      // 2. Areas
      const getArea = this.db.prepare('SELECT updated_at FROM areas WHERE id = ?');
      const upsertArea = this.db.prepare(`
        INSERT INTO areas(id, name, color, card_bg_light, card_bg_dark, sort_order, updated_at, deleted_at, sync_seq)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          color = excluded.color,
          card_bg_light = excluded.card_bg_light,
          card_bg_dark = excluded.card_bg_dark,
          sort_order = excluded.sort_order,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at,
          sync_seq = excluded.sync_seq
      `);
      for (const a of changes.areas ?? []) {
        const cur = getArea.get(a.id) as { updated_at: string } | undefined;
        if (!cur || a.updatedAt > cur.updated_at) {
          upsertArea.run(
            a.id,
            a.name,
            a.color,
            a.cardBgLight,
            a.cardBgDark,
            a.sortOrder,
            a.updatedAt,
            a.deletedAt,
            allocSeq(),
          );
          appliedCount += 1;
        }
      }

      // 3. Projects
      const getProj = this.db.prepare('SELECT updated_at FROM projects WHERE id = ?');
      const upsertProj = this.db.prepare(`
        INSERT INTO projects(id, name, area_id, status, target_date, notes_md, sort_order, created_at, updated_at, archived_at, deleted_at, sync_seq)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          area_id = excluded.area_id,
          status = excluded.status,
          target_date = excluded.target_date,
          notes_md = excluded.notes_md,
          sort_order = excluded.sort_order,
          updated_at = excluded.updated_at,
          archived_at = excluded.archived_at,
          deleted_at = excluded.deleted_at,
          sync_seq = excluded.sync_seq
      `);
      for (const p of changes.projects ?? []) {
        const cur = getProj.get(p.id) as { updated_at: string } | undefined;
        if (!cur || p.updatedAt > cur.updated_at) {
          upsertProj.run(
            p.id,
            p.name,
            p.areaId,
            p.status,
            p.targetDate,
            p.notesMd,
            p.sortOrder,
            p.createdAt,
            p.updatedAt,
            p.archivedAt ?? null,
            p.deletedAt,
            allocSeq(),
          );
          appliedCount += 1;
        }
      }

      // 4. Items (with note-conflict preservation)
      const getItem = this.db.prepare('SELECT * FROM items WHERE id = ?');
      const upsertItem = this.db.prepare(`
        INSERT INTO items(
          id, title, notes_md, status_id, priority, assignee, area_id, project_id,
          start_date, due_date, recurrence_json,
          next_occurrence_date, completed_at, created_at, updated_at, archived_at, deleted_at, sync_seq
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          notes_md = excluded.notes_md,
          status_id = excluded.status_id,
          priority = excluded.priority,
          assignee = excluded.assignee,
          area_id = excluded.area_id,
          project_id = excluded.project_id,
          start_date = excluded.start_date,
          due_date = excluded.due_date,
          recurrence_json = excluded.recurrence_json,
          next_occurrence_date = excluded.next_occurrence_date,
          completed_at = excluded.completed_at,
          updated_at = excluded.updated_at,
          archived_at = excluded.archived_at,
          deleted_at = excluded.deleted_at,
          sync_seq = excluded.sync_seq
      `);
      for (const incoming of changes.items ?? []) {
        const curRow = getItem.get(incoming.id) as Record<string, unknown> | undefined;
        const existing = curRow ? this.rowToItem(curRow) : null;
        const { merged, changed, hadNoteConflict } = mergeItemLww(existing, incoming);
        if (changed) {
          const finalUpdatedAt = hadNoteConflict ? serverTime : merged.updatedAt;
          upsertItem.run(
            merged.id,
            merged.title,
            merged.notesMd,
            merged.statusId,
            merged.priority,
            merged.assignee,
            merged.areaId,
            merged.projectId,
            merged.startDate,
            merged.dueDate,
            merged.recurrence ? JSON.stringify(merged.recurrence) : null,
            merged.nextOccurrenceDate,
            merged.completedAt,
            merged.createdAt,
            finalUpdatedAt,
            merged.archivedAt ?? null,
            merged.deletedAt,
            allocSeq(),
          );
          appliedCount += 1;
          if (hadNoteConflict) conflictItemIds.push(merged.id);
        }
      }

      // 5. Subtasks
      const getSub = this.db.prepare('SELECT updated_at FROM subtasks WHERE id = ?');
      const upsertSub = this.db.prepare(`
        INSERT INTO subtasks(id, item_id, title, is_done, sort_order, updated_at, deleted_at, sync_seq)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          item_id = excluded.item_id,
          title = excluded.title,
          is_done = excluded.is_done,
          sort_order = excluded.sort_order,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at,
          sync_seq = excluded.sync_seq
      `);
      for (const st of changes.subtasks ?? []) {
        const cur = getSub.get(st.id) as { updated_at: string } | undefined;
        if (!cur || st.updatedAt > cur.updated_at) {
          upsertSub.run(
            st.id,
            st.itemId,
            st.title,
            st.isDone ? 1 : 0,
            st.sortOrder,
            st.updatedAt,
            st.deletedAt,
            allocSeq(),
          );
          appliedCount += 1;
        }
      }

      // 6. Completion logs
      const getLog = this.db.prepare('SELECT updated_at FROM completion_logs WHERE id = ?');
      const upsertLog = this.db.prepare(`
        INSERT INTO completion_logs(id, item_id, occurrence_date, completed_at, note, updated_at, deleted_at, sync_seq)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          item_id = excluded.item_id,
          occurrence_date = excluded.occurrence_date,
          completed_at = excluded.completed_at,
          note = excluded.note,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at,
          sync_seq = excluded.sync_seq
      `);
      for (const log of changes.completionLogs ?? []) {
        const cur = getLog.get(log.id) as { updated_at: string } | undefined;
        if (!cur || log.updatedAt > cur.updated_at) {
          upsertLog.run(
            log.id,
            log.itemId,
            log.occurrenceDate,
            log.completedAt,
            log.note,
            log.updatedAt,
            log.deletedAt,
            allocSeq(),
          );
          appliedCount += 1;
        }
      }

      // 7. Attachments
      const getAtt = this.db.prepare('SELECT updated_at FROM attachments WHERE id = ?');
      const upsertAtt = this.db.prepare(`
        INSERT INTO attachments(
          id, item_id, sha256, filename, mime_type, size_bytes,
          width, height, upload_state, created_at, updated_at, deleted_at, sync_seq
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          item_id = excluded.item_id,
          sha256 = excluded.sha256,
          filename = excluded.filename,
          mime_type = excluded.mime_type,
          size_bytes = excluded.size_bytes,
          width = excluded.width,
          height = excluded.height,
          upload_state = 'synced',
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at,
          sync_seq = excluded.sync_seq
      `);
      for (const att of changes.attachments ?? []) {
        const cur = getAtt.get(att.id) as { updated_at: string } | undefined;
        if (!cur || att.updatedAt > cur.updated_at) {
          upsertAtt.run(
            att.id,
            att.itemId,
            att.sha256,
            att.filename,
            att.mimeType,
            att.sizeBytes,
            att.width,
            att.height,
            'synced',
            att.createdAt,
            att.updatedAt,
            att.deletedAt,
            allocSeq(),
          );
          appliedCount += 1;
        }
      }

      this.setMeta('current_seq', String(nextSeq));
      this.db.exec('COMMIT');

      return {
        latestSeq: nextSeq,
        appliedCount,
        conflictItemIds,
        serverTime,
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  pullChanges(sinceSeq: number): SyncPullResponse {
    const seq = Number.isFinite(sinceSeq) && sinceSeq > 0 ? Math.floor(sinceSeq) : 0;
    const statuses = (
      this.db.prepare('SELECT * FROM statuses WHERE sync_seq > ? ORDER BY sort_order ASC').all(seq) as Record<string, unknown>[]
    ).map((r) => this.rowToStatus(r));

    const areas = (
      this.db.prepare('SELECT * FROM areas WHERE sync_seq > ? ORDER BY sort_order ASC').all(seq) as Record<string, unknown>[]
    ).map((r) => this.rowToArea(r));

    const projects = (
      this.db.prepare('SELECT * FROM projects WHERE sync_seq > ? ORDER BY sort_order ASC').all(seq) as Record<string, unknown>[]
    ).map((r) => this.rowToProject(r));

    const items = (
      this.db.prepare('SELECT * FROM items WHERE sync_seq > ? ORDER BY updated_at ASC').all(seq) as Record<string, unknown>[]
    ).map((r) => this.rowToItem(r));

    const subtasks = (
      this.db.prepare('SELECT * FROM subtasks WHERE sync_seq > ? ORDER BY sort_order ASC').all(seq) as Record<string, unknown>[]
    ).map((r) => this.rowToSubtask(r));

    const completionLogs = (
      this.db.prepare('SELECT * FROM completion_logs WHERE sync_seq > ? ORDER BY completed_at ASC').all(seq) as Record<string, unknown>[]
    ).map((r) => this.rowToCompletionLog(r));

    const attachments = (
      this.db.prepare('SELECT * FROM attachments WHERE sync_seq > ? ORDER BY created_at ASC').all(seq) as Record<string, unknown>[]
    ).map((r) => this.rowToAttachment(r));

    return {
      latestSeq: this.getCurrentSeq(),
      changes: {
        statuses,
        areas,
        projects,
        items,
        subtasks,
        completionLogs,
        attachments,
      },
      serverTime: nowIso(),
    };
  }

  getAllData(): SyncChangeset {
    return this.pullChanges(0).changes;
  }

  runHotBackup(backupsDir: string, dateStr: string, keepDays = 14): string | null {
    if (this.dbPath === ':memory:') return null;
    fs.mkdirSync(backupsDir, { recursive: true });
    const targetPath = path.join(backupsDir, `daybook-${dateStr}.sqlite`);
    if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
    const escaped = targetPath.replace(/'/g, "''");
    this.db.exec(`VACUUM INTO '${escaped}'`);

    const files = fs
      .readdirSync(backupsDir)
      .filter((f) => f.startsWith('daybook-') && f.endsWith('.sqlite'))
      .sort()
      .reverse();
    for (const old of files.slice(keepDays)) {
      fs.unlinkSync(path.join(backupsDir, old));
    }
    this.setMeta('last_backup_date', dateStr);
    return targetPath;
  }
}
