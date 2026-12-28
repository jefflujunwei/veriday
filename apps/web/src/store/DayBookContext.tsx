import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AREA_COLOR_PRESETS,
  DEFAULT_AREAS,
  DEFAULT_SETTINGS,
  DEFAULT_STATUSES,
  STATUS_IDS,
  addDays,
  applyMoveToRecurrence,
  applySkipToRecurrence,
  buildDailyDigest,
  buildUrgentWidgetItems,
  formatChineseDate,
  getCalendarDayMeta,
  getCurrentCycleCompletionLog,
  getNextOccurrenceDate,
  getNextPendingOccurrenceDate,
  getRecurrenceAnchor,
  isItemDone,
  newId,
  normalizeAiCaptureResponse,
  nowIso,
  parseCaptureTextLocally,
  resolveItemAreaId,
  todayStr,
  type AppSettings,
  type Area,
  type Attachment,
  type BackupBundle,
  type CompletionLog,
  type Item,
  type Priority,
  type Project,
  type RecurrenceRule,
  type Status,
  type Subtask,
} from '@daybook/core';
import {
  computeSha256Hex,
  createStorageAdapter,
  type LocalSnapshot,
  type NativeSharedPayload,
  type StorageAdapter,
  type SyncTableName,
  type WidgetPayload,
} from '../storage/adapter';
import { analyzeCapture, base64ToFile } from '../ai/voiceCapture';
import {
  downloadRemoteBlob,
  flushDirtyPushKeepalive,
  probeSameOriginSyncServer,
  runFullSync,
  type SameOriginHealthInfo,
  type SyncResult,
} from '../sync/syncEngine';
import {
  buildBackupBundleJson,
  restoreBackupBundleJson,
  type BackupExportResult,
  type BackupImportResult,
} from '../utils/backup';

export type SyncUiState = 'local' | 'syncing' | 'synced' | 'offline' | 'error';
export type SaveUiStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface CreateItemInput {
  title?: string;
  notesMd?: string;
  statusId?: string;
  priority?: Priority;
  assignee?: string | null;
  areaId?: string | null;
  projectId?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  recurrence?: RecurrenceRule | null;
}

export interface ContextMenuState {
  item: Item;
  occurrenceDate?: string;
  x: number;
  y: number;
}

export interface ToastNotice {
  id: number;
  message: string;
  undoLabel?: string;
  onUndo?: () => Promise<void> | void;
}

interface DayBookContextValue {
  ready: boolean;
  isDarkTheme: boolean;
  adapterKind: StorageAdapter['kind'];
  today: string;
  statuses: Status[];
  activeStatuses: Status[];
  areas: Area[];
  activeAreas: Area[];
  projects: Project[];
  activeProjects: Project[];
  archivedProjects: Project[];
  deletedProjects: Project[];
  items: Item[];
  /** Non-deleted AND non-archived items shown across active workspaces */
  activeItems: Item[];
  /** Non-deleted AND archived items shown in Archive view */
  archivedItems: Item[];
  /** Soft-deleted items shown in Trash view (recoverable) */
  deletedItems: Item[];
  /** All non-deleted items (active + archived), used for historical Review & Heatmap */
  nonDeletedItems: Item[];
  subtasks: Subtask[];
  completionLogs: CompletionLog[];
  attachments: Attachment[];
  settings: AppSettings;
  assigneesHistory: string[];
  syncState: SyncUiState;
  syncMessage: string;
  dirtyCount: number;
  saveStatus: SaveUiStatus;
  lastSavedAt: string | null;
  sameOriginServer: SameOriginHealthInfo | null;
  connectSameOriginSync: (authToken: string) => Promise<SyncResult>;
  selectedItemId: string | null;
  selectedOccurrenceDate: string | null;
  isDraftOpen: boolean;
  /** Notify store that the user is actively focused inside a text editor so background sync yields */
  setTextEditingActive: (active: boolean) => void;
  contextMenu: ContextMenuState | null;
  setContextMenu: (menu: ContextMenuState | null) => void;
  toast: ToastNotice | null;
  showToast: (message: string, opts?: { undoLabel?: string; onUndo?: () => Promise<void> | void }) => void;
  dismissToast: () => void;
  voiceCaptureOpen: boolean;
  voiceCaptureAutoStart: boolean;
  openVoiceCapture: (autoStart?: boolean) => void;
  closeVoiceCapture: () => void;
  pendingShared: NativeSharedPayload | null;
  setPendingShared: (payload: NativeSharedPayload | null) => void;
  openItemDrawer: (id: string, occurrenceDate?: string | null, force?: boolean) => void;
  openNewItemDrawer: (defaults?: CreateItemInput) => Promise<Item>;
  closeItemDrawer: () => Promise<void>;
  getEffectiveArea: (item: Pick<Item, 'areaId' | 'projectId'>) => Area | null;
  getAreaCardSurface: (area: Area | null) => { bg: string; border: string; accent: string };
  createItem: (input: CreateItemInput) => Promise<Item>;
  updateItem: (id: string, patch: Partial<Item>) => Promise<void>;
  reorderItems: (orderedItemIds: string[]) => Promise<void>;
  archiveItem: (id: string) => Promise<void>;
  unarchiveItem: (id: string) => Promise<void>;
  archiveAllDoneItems: () => Promise<void>;
  deleteItem: (id: string) => Promise<void>;
  restoreItem: (id: string) => Promise<void>;
  permanentlyDeleteItem: (id: string) => Promise<void>;
  toggleItemComplete: (item: Item, occurrenceDate?: string, note?: string | null) => Promise<void>;
  changeItemStatus: (item: Item, targetStatusId: string, occurrenceDate?: string) => Promise<void>;
  moveRecurringOccurrence: (id: string, fromDate: string, toDate: string) => Promise<void>;
  skipRecurringOccurrence: (id: string, occurrenceDate: string) => Promise<void>;
  postponeItemToTomorrow: (item: Item, occurrenceDate?: string) => Promise<void>;
  postponeItemsBatchToTomorrow: (itemsToMove: Item[]) => Promise<void>;
  addSubtask: (itemId: string, title: string) => Promise<void>;
  toggleSubtask: (subtask: Subtask) => Promise<void>;
  deleteSubtask: (subtask: Subtask) => Promise<void>;
  addAttachment: (itemId: string, file: File) => Promise<Attachment>;
  deleteAttachment: (att: Attachment) => Promise<void>;
  getAttachmentBlobUrl: (att: Attachment) => Promise<string | null>;
  upsertStatus: (status: Partial<Status> & { name: string }) => Promise<void>;
  deleteStatus: (status: Status) => Promise<void>;
  upsertArea: (area: Partial<Area> & { name: string }) => Promise<void>;
  deleteArea: (area: Area) => Promise<void>;
  upsertProject: (project: Partial<Project> & { name: string }) => Promise<Project>;
  archiveProject: (project: Project) => Promise<void>;
  unarchiveProject: (project: Project) => Promise<void>;
  deleteProject: (project: Project) => Promise<void>;
  restoreProject: (id: string) => Promise<void>;
  permanentlyDeleteProject: (id: string) => Promise<void>;
  emptyTrash: () => Promise<void>;
  restoreAllTrash: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  triggerSyncNow: (options?: { forceFullPush?: boolean }) => Promise<SyncResult>;
  triggerFullPushRescue: () => Promise<SyncResult>;
  exportBackupJson: () => string;
  importBackupJson: (jsonText: string) => Promise<void>;
  exportBackupBundle: (options?: { includeBlobs?: boolean }) => Promise<BackupExportResult>;
  importBackupBundle: (jsonText: string) => Promise<BackupImportResult>;
  reloadFromStorage: () => Promise<void>;
}

const DayBookContext = createContext<DayBookContextValue | null>(null);

function buildStarterData(today: string): { projects: Project[]; items: Item[] } {
  const now = nowIso();
  const projWorkId = newId('proj');
  const projLifeId = newId('proj');

  const projects: Project[] = [
    {
      id: projWorkId,
      name: '年底合同与交付',
      areaId: 'area_work',
      status: 'active',
      targetDate: addDays(today, 18),
      notesMd: '归集所有采购/运维合同审批与付款跟进。',
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      deletedAt: null,
    },
    {
      id: projLifeId,
      name: '年底生活与家庭筹备',
      areaId: 'area_life',
      status: 'active',
      targetDate: addDays(today, 30),
      notesMd: '',
      sortOrder: 1,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      deletedAt: null,
    },
  ];

  const items: Item[] = [
    {
      id: newId('item'),
      title: '服务器采购合同',
      notesMd: '单击卡片即可打开详情编辑，点击状态标签可直接切换状态，右键卡片可切换领域底色或设优先级。',
      statusId: STATUS_IDS.DELEGATED,
      priority: 'high',
      assignee: '张三',
      areaId: 'area_work',
      projectId: projWorkId,
      startDate: today,
      dueDate: today,
      recurrence: null,
      nextOccurrenceDate: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      deletedAt: null,
    },
    {
      id: newId('item'),
      title: '月薪核对与储蓄分配',
      notesMd: '示例财务领域卡片（紫色柔和底色）——每月固定日期自动出现在月历。',
      statusId: STATUS_IDS.TODO,
      priority: 'medium',
      assignee: null,
      areaId: 'area_finance',
      projectId: null,
      startDate: addDays(today, -2),
      dueDate: addDays(today, -2),
      recurrence: { mode: 'fixed_solar', freq: 'monthly', interval: 1, dayOfMonth: 10 },
      nextOccurrenceDate: getNextOccurrenceDate(
        { mode: 'fixed_solar', freq: 'monthly', interval: 1, dayOfMonth: 10 },
        today,
        today,
        true,
      ),
      completedAt: null,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      deletedAt: null,
    },
    {
      id: newId('item'),
      title: '每周一、三、五晚间运动',
      notesMd: '健康领域周期卡片，打卡记录将自动点亮复盘热力图。',
      statusId: STATUS_IDS.TODO,
      priority: 'low',
      assignee: null,
      areaId: 'area_health',
      projectId: null,
      startDate: today,
      dueDate: null,
      recurrence: { mode: 'fixed_solar', freq: 'weekly', interval: 1, byWeekday: [1, 3, 5] },
      nextOccurrenceDate: getNextOccurrenceDate(
        { mode: 'fixed_solar', freq: 'weekly', interval: 1, byWeekday: [1, 3, 5] },
        today,
        today,
        true,
      ),
      completedAt: null,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      deletedAt: null,
    },
    {
      id: newId('item'),
      title: '整理年底家庭体检预约名单',
      notesMd: '',
      statusId: STATUS_IDS.DOING,
      priority: 'none',
      assignee: null,
      areaId: 'area_life',
      projectId: projLifeId,
      startDate: addDays(today, 1),
      dueDate: addDays(today, 1),
      recurrence: null,
      nextOccurrenceDate: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      deletedAt: null,
    },
    {
      id: newId('item'),
      title: '挑一本年底要读的书（无日期收件箱示例）',
      notesMd: '点击日历顶部的「无日期」即可随时查看或拖入具体某一天。',
      statusId: STATUS_IDS.TODO,
      priority: 'none',
      assignee: null,
      areaId: 'area_study',
      projectId: null,
      startDate: null,
      dueDate: null,
      recurrence: null,
      nextOccurrenceDate: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      deletedAt: null,
    },
  ];

  return { projects, items };
}

function readImageDimensions(file: File): Promise<{ width: number; height: number } | null> {
  if (!file.type.startsWith('image/')) return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

export const DayBookProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const adapterRef = useRef<StorageAdapter | null>(null);
  if (!adapterRef.current) adapterRef.current = createStorageAdapter();
  const adapter = adapterRef.current;

  const [ready, setReady] = useState(false);
  const [isDarkTheme, setIsDarkTheme] = useState(false);
  const [today, setToday] = useState(() => todayStr());
  const [statuses, setStatuses] = useState<Status[]>(DEFAULT_STATUSES);
  const [areas, setAreas] = useState<Area[]>(DEFAULT_AREAS);
  const [projects, setProjects] = useState<Project[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [completionLogs, setCompletionLogs] = useState<CompletionLog[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [dirtyKeys, setDirtyKeys] = useState<string[]>([]);
  const [syncState, setSyncState] = useState<SyncUiState>('local');
  const [syncMessage, setSyncMessage] = useState('仅本地存储');
  const [saveStatus, setSaveStatus] = useState<SaveUiStatus>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [sameOriginServer, setSameOriginServer] = useState<SameOriginHealthInfo | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedOccurrenceDate, setSelectedOccurrenceDate] = useState<string | null>(null);
  const [draftItemId, setDraftItemId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [voiceCaptureOpen, setVoiceCaptureOpen] = useState(false);
  const [voiceCaptureAutoStart, setVoiceCaptureAutoStart] = useState(false);
  const [pendingShared, setPendingShared] = useState<NativeSharedPayload | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastClosedRef = useRef<{ id: string; at: number } | null>(null);

  const openVoiceCapture = useCallback((autoStart = false) => {
    setVoiceCaptureAutoStart(autoStart);
    setVoiceCaptureOpen(true);
  }, []);

  const closeVoiceCapture = useCallback(() => {
    setVoiceCaptureOpen(false);
    setVoiceCaptureAutoStart(false);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast(null);
  }, []);

  const showToast = useCallback(
    (message: string, opts?: { undoLabel?: string; onUndo?: () => Promise<void> | void }) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({
        id: Date.now(),
        message,
        undoLabel: opts?.undoLabel,
        onUndo: opts?.onUndo,
      });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 4500);
    },
    [],
  );

  const blobUrlCacheRef = useRef<Map<string, string>>(new Map());
  const syncTimerRef = useRef<number | null>(null);
  const syncingRef = useRef(false);
  const textEditingActiveRef = useRef(false);
  const pendingDeferredSyncRef = useRef(false);

  const snapshotRef = useRef<LocalSnapshot>({
    statuses,
    areas,
    projects,
    items,
    subtasks,
    completionLogs,
    attachments,
    settings,
    dirtyKeys,
    seeded: true,
  });
  snapshotRef.current = {
    statuses,
    areas,
    projects,
    items,
    subtasks,
    completionLogs,
    attachments,
    settings,
    dirtyKeys,
    seeded: true,
  };

  useEffect(() => {
    const iv = window.setInterval(() => {
      const next = todayStr();
      setToday((prev) => (prev === next ? prev : next));
    }, 60_000);
    return () => window.clearInterval(iv);
  }, []);

  useEffect(() => {
    const THEME_META_COLOR: Record<string, string> = {
      light: '#FAF7F2',
      terracotta: '#FBF6F0',
      mist: '#F4F7FA',
      dark: '#161A18',
      midnight: '#141820',
    };
    const apply = () => {
      const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
      const resolved =
        settings.themeMode === 'system'
          ? prefersDark
            ? 'dark'
            : 'light'
          : settings.themeMode;
      const dark = resolved === 'dark' || resolved === 'midnight';
      setIsDarkTheme(dark);
      document.documentElement.dataset.theme = resolved;
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute('content', THEME_META_COLOR[resolved] ?? '#FAF7F2');
    };
    apply();
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener?.('change', apply);
    return () => mq?.removeEventListener?.('change', apply);
  }, [settings.themeMode]);

  const applySnapshot = useCallback((snap: LocalSnapshot, options?: { quietIfUnchanged?: boolean }) => {
    const prev = snapshotRef.current;
    snapshotRef.current = snap;

    const nextStatuses = snap.statuses.length ? snap.statuses : DEFAULT_STATUSES;
    const nextAreas = snap.areas.length ? snap.areas : DEFAULT_AREAS;
    const nextProjects = snap.projects ?? [];
    const nextSettings = { ...DEFAULT_SETTINGS, ...snap.settings };

    if (!options?.quietIfUnchanged) {
      setStatuses(nextStatuses);
      setAreas(nextAreas);
      setProjects(nextProjects);
      setItems(snap.items);
      setSubtasks(snap.subtasks);
      setCompletionLogs(snap.completionLogs);
      setAttachments(snap.attachments);
      setSettings(nextSettings);
      setDirtyKeys(snap.dirtyKeys);
    } else {
      // Only update slices that actually changed so active inputs/editors experience zero unnecessary re-renders
      if (JSON.stringify(prev.statuses) !== JSON.stringify(nextStatuses)) setStatuses(nextStatuses);
      if (JSON.stringify(prev.areas) !== JSON.stringify(nextAreas)) setAreas(nextAreas);
      if (JSON.stringify(prev.projects) !== JSON.stringify(nextProjects)) setProjects(nextProjects);
      if (JSON.stringify(prev.items) !== JSON.stringify(snap.items)) setItems(snap.items);
      if (JSON.stringify(prev.subtasks) !== JSON.stringify(snap.subtasks)) setSubtasks(snap.subtasks);
      if (JSON.stringify(prev.completionLogs) !== JSON.stringify(snap.completionLogs)) {
        setCompletionLogs(snap.completionLogs);
      }
      if (JSON.stringify(prev.attachments) !== JSON.stringify(snap.attachments)) {
        setAttachments(snap.attachments);
      }
      if (JSON.stringify(prev.settings) !== JSON.stringify(nextSettings)) setSettings(nextSettings);
      if (JSON.stringify(prev.dirtyKeys) !== JSON.stringify(snap.dirtyKeys)) {
        setDirtyKeys(snap.dirtyKeys);
      }
    }

    if (!snap.settings.syncServerUrl?.trim()) {
      setSyncState('local');
      setSyncMessage('仅本地存储');
    } else if (snap.dirtyKeys.length > 0) {
      setSyncState('offline');
      setSyncMessage(`待同步 ${snap.dirtyKeys.length} 项`);
    } else {
      setSyncState('synced');
      setSyncMessage('已同步');
    }
  }, []);

  const reloadFromStorage = useCallback(async () => {
    const snap = await adapter.loadSnapshot();
    applySnapshot(snap);
  }, [adapter, applySnapshot]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await adapter.init();
      const snap = await adapter.loadSnapshot();
      if (cancelled) return;

      if (!snap.seeded && snap.items.length === 0) {
        const starter = buildStarterData(todayStr());
        // Starter demo items are local-only until edited so fresh devices never pollute a synced VPS
        for (const p of starter.projects) await adapter.saveRecord('projects', p, false);
        for (const it of starter.items) await adapter.saveRecord('items', it, false);
        await adapter.markSeeded();
        const fresh = await adapter.loadSnapshot();
        if (!cancelled) applySnapshot(fresh);
      } else {
        applySnapshot(snap);
      }
      if (!cancelled) setReady(true);
    })();

    const unsubDesktop = window.daybookDesktop?.onExternalChange?.(() => {
      void reloadFromStorage();
    });

    return () => {
      cancelled = true;
      unsubDesktop?.();
    };
  }, [adapter, applySnapshot, reloadFromStorage]);

  const triggerSyncNow = useCallback(
    async (options?: { forceFullPush?: boolean }): Promise<SyncResult> => {
      if (syncingRef.current) {
        return {
          ok: true,
          pushedCount: 0,
          pulledCount: 0,
          uploadedBlobs: 0,
          conflictItemIds: [],
          latestSeq: snapshotRef.current.settings.lastServerSeq,
        };
      }
      const currentSnap = await adapter.loadSnapshot();
      if (!currentSnap.settings.syncServerUrl.trim()) {
        setSyncState('local');
        setSyncMessage('未配置同步服务端');
        return {
          ok: false,
          pushedCount: 0,
          pulledCount: 0,
          uploadedBlobs: 0,
          conflictItemIds: [],
          latestSeq: currentSnap.settings.lastServerSeq,
          error: '未配置同步服务端',
        };
      }

      syncingRef.current = true;
      setSyncState('syncing');
      setSyncMessage(options?.forceFullPush ? '正在全量推送恢复到当前宿主...' : '正在同步...');
      try {
        const res = await runFullSync(adapter, currentSnap, options);
        const updatedSnap = await adapter.loadSnapshot();
        applySnapshot(updatedSnap, { quietIfUnchanged: true });
        if (res.ok) {
          if (updatedSnap.dirtyKeys.length > 0) {
            // Local edits happened while this sync round-trip was in flight; schedule another push
            setSyncState('offline');
            setSyncMessage(`待同步 ${updatedSnap.dirtyKeys.length} 项`);
            if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
            syncTimerRef.current = window.setTimeout(() => {
              if (textEditingActiveRef.current) {
                pendingDeferredSyncRef.current = true;
                return;
              }
              void triggerSyncNow();
            }, 2500);
          } else {
            setSyncState('synced');
            setSyncMessage(
              options?.forceFullPush
                ? `全量推送完成（${res.pushedCount} 条记录，${res.uploadedBlobs} 个附件）`
                : res.conflictItemIds.length > 0
                  ? `已同步（${res.conflictItemIds.length} 条备注冲突已自动保留双版本）`
                  : '双端已同步',
            );
          }
        } else {
          setSyncState(navigator.onLine ? 'error' : 'offline');
          setSyncMessage(res.error ?? '同步失败');
        }
        return res;
      } finally {
        syncingRef.current = false;
      }
    },
    [adapter, applySnapshot],
  );

  const triggerFullPushRescue = useCallback(
    () => triggerSyncNow({ forceFullPush: true }),
    [triggerSyncNow],
  );

  const scheduleDebouncedSync = useCallback(() => {
    if (!snapshotRef.current.settings.syncServerUrl.trim()) return;
    if (textEditingActiveRef.current) {
      // Defer network sync until the user finishes typing/leaves the input (IndexedDB already saved locally)
      pendingDeferredSyncRef.current = true;
      return;
    }
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      if (textEditingActiveRef.current) {
        pendingDeferredSyncRef.current = true;
        return;
      }
      void triggerSyncNow();
    }, 2500);
  }, [triggerSyncNow]);

  const setTextEditingActive = useCallback(
    (active: boolean) => {
      textEditingActiveRef.current = active;
      if (active) {
        if (syncTimerRef.current) {
          window.clearTimeout(syncTimerRef.current);
          syncTimerRef.current = null;
          pendingDeferredSyncRef.current = true;
        }
      } else if (pendingDeferredSyncRef.current || snapshotRef.current.dirtyKeys.length > 0) {
        pendingDeferredSyncRef.current = false;
        if (snapshotRef.current.settings.syncServerUrl.trim()) {
          if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
          syncTimerRef.current = window.setTimeout(() => {
            if (!textEditingActiveRef.current) {
              void triggerSyncNow();
            } else {
              pendingDeferredSyncRef.current = true;
            }
          }, 900);
        }
      }
    },
    [triggerSyncNow],
  );

  useEffect(() => {
    if (!ready || adapter.kind !== 'indexeddb') return;
    if (settings.syncServerUrl.trim()) {
      setSameOriginServer(null);
      return;
    }
    let active = true;
    void probeSameOriginSyncServer().then((info) => {
      if (active) setSameOriginServer(info);
    });
    return () => {
      active = false;
    };
  }, [ready, adapter.kind, settings.syncServerUrl]);

  useEffect(() => {
    if (!ready || !settings.syncServerUrl.trim()) return;
    void triggerSyncNow();
    const onFocus = () => {
      if (textEditingActiveRef.current) {
        pendingDeferredSyncRef.current = true;
        return;
      }
      void triggerSyncNow();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (syncTimerRef.current) {
          window.clearTimeout(syncTimerRef.current);
          syncTimerRef.current = null;
        }
        flushDirtyPushKeepalive(snapshotRef.current);
      } else if (document.visibilityState === 'visible') {
        if (textEditingActiveRef.current) {
          pendingDeferredSyncRef.current = true;
        } else {
          void triggerSyncNow();
        }
      }
    };
    const onPageHide = () => {
      if (syncTimerRef.current) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      flushDirtyPushKeepalive(snapshotRef.current);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    const iv = window.setInterval(() => {
      if (!navigator.onLine) return;
      if (textEditingActiveRef.current) {
        pendingDeferredSyncRef.current = true;
        return;
      }
      void triggerSyncNow();
    }, 5 * 60_000);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.clearInterval(iv);
    };
  }, [ready, settings.syncServerUrl, triggerSyncNow]);

  const persistRecord = useCallback(
    async <T extends { id: string }>(table: SyncTableName, record: T) => {
      setSaveStatus('saving');
      try {
        await adapter.saveRecord(table, record, true);
        const key = `${table}:${record.id}`;
        if (!snapshotRef.current.dirtyKeys.includes(key)) {
          snapshotRef.current = {
            ...snapshotRef.current,
            dirtyKeys: [...snapshotRef.current.dirtyKeys, key],
          };
        }
        setDirtyKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
        setSaveStatus('saved');
        setLastSavedAt(nowIso());
        scheduleDebouncedSync();
      } catch (err) {
        setSaveStatus('error');
        showToast(
          `本地保存失败（${err instanceof Error ? err.message : '请检查浏览器存储权限或隐私模式'}）`,
        );
        throw err;
      }
    },
    [adapter, scheduleDebouncedSync, showToast],
  );

  const createItem = useCallback(
    async (input: CreateItemInput): Promise<Item> => {
      const now = nowIso();
      const baseAnchor = input.startDate ?? input.dueDate ?? today;
      const nextOccurrenceDate = input.recurrence
        ? getNextOccurrenceDate(input.recurrence, baseAnchor, baseAnchor, true)
        : null;

      let resolvedAreaId = input.areaId ?? null;
      if (!resolvedAreaId && input.projectId) {
        resolvedAreaId =
          snapshotRef.current.projects.find((p) => p.id === input.projectId)?.areaId ?? null;
      }

      const item: Item = {
        id: newId('item'),
        title: (input.title ?? '').trim(),
        notesMd: input.notesMd ?? '',
        statusId: input.statusId ?? STATUS_IDS.TODO,
        priority: input.priority ?? 'none',
        assignee: input.assignee?.trim() ? input.assignee.trim() : null,
        areaId: resolvedAreaId,
        projectId: input.projectId ?? null,
        startDate: input.startDate ?? null,
        dueDate: input.dueDate ?? null,
        recurrence: input.recurrence ?? null,
        nextOccurrenceDate,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        deletedAt: null,
      };

      // Update snapshotRef synchronously so rapid same-tick edits never see stale state
      snapshotRef.current = {
        ...snapshotRef.current,
        items: [item, ...snapshotRef.current.items],
      };
      setItems((prev) => [item, ...prev]);
      await persistRecord('items', item);
      return item;
    },
    [persistRecord, today],
  );

  const discardEmptyDraftIfNeeded = useCallback(
    async (targetId: string | null) => {
      if (!targetId) return;
      const target = snapshotRef.current.items.find((i) => i.id === targetId);
      if (!target || target.deletedAt) return;
      const hasSubtasks = snapshotRef.current.subtasks.some(
        (s) => !s.deletedAt && s.itemId === targetId,
      );
      const hasAttachments = snapshotRef.current.attachments.some(
        (a) => !a.deletedAt && a.itemId === targetId,
      );
      if (!target.title.trim() && !target.notesMd.trim() && !hasSubtasks && !hasAttachments) {
        // Silently remove untouched blank draft so closing drawer leaves calendar pristine
        setItems((prev) => prev.filter((i) => i.id !== targetId));
        if (adapter.deleteRecordHard) {
          await adapter.deleteRecordHard('items', targetId);
        } else {
          const deleted: Item = { ...target, deletedAt: nowIso(), updatedAt: nowIso() };
          await adapter.saveRecord('items', deleted, false);
        }
      }
    },
    [adapter],
  );

  const openItemDrawer = useCallback(
    (id: string, occurrenceDate: string | null = null, force = false) => {
      if (
        !force &&
        lastClosedRef.current &&
        lastClosedRef.current.id === id &&
        Date.now() - lastClosedRef.current.at < 260
      ) {
        lastClosedRef.current = null;
        return;
      }
      lastClosedRef.current = null;
      if (draftItemId && draftItemId !== id) {
        void discardEmptyDraftIfNeeded(draftItemId);
        setDraftItemId(null);
      }
      setSelectedItemId(id);
      setSelectedOccurrenceDate(occurrenceDate);
    },
    [discardEmptyDraftIfNeeded, draftItemId],
  );

  const openNewItemDrawer = useCallback(
    async (defaults: CreateItemInput = {}): Promise<Item> => {
      if (draftItemId) {
        await discardEmptyDraftIfNeeded(draftItemId);
      }
      // Pause background sync right as the new task drawer opens so typing into the fresh title
      // can never be interrupted by an in-flight sync triggered by creating the blank draft record.
      textEditingActiveRef.current = true;
      const created = await createItem({
        title: '',
        statusId: STATUS_IDS.TODO,
        ...defaults,
      });
      setDraftItemId(created.id);
      setSelectedItemId(created.id);
      setSelectedOccurrenceDate(null);
      return created;
    },
    [createItem, discardEmptyDraftIfNeeded, draftItemId],
  );

  const closeItemDrawer = useCallback(async () => {
    const closingId = selectedItemId;
    if (closingId) {
      lastClosedRef.current = { id: closingId, at: Date.now() };
    }
    setSelectedItemId(null);
    setSelectedOccurrenceDate(null);
    setDraftItemId(null);
    if (closingId) {
      await discardEmptyDraftIfNeeded(closingId);
    }
    // Resume background sync cleanly once the drawer closes
    setTextEditingActive(false);
  }, [discardEmptyDraftIfNeeded, selectedItemId, setTextEditingActive]);

  const updateItem = useCallback(
    async (id: string, patch: Partial<Item>) => {
      const existing = snapshotRef.current.items.find((i) => i.id === id);
      if (!existing) return;

      const nextPatch = { ...patch };

      // Single-area Ultimate Brain invariant: picking a Project aligns the item's single Area
      if ('projectId' in patch && patch.projectId) {
        const proj = snapshotRef.current.projects.find((p) => p.id === patch.projectId);
        if (proj?.areaId && !('areaId' in patch)) {
          nextPatch.areaId = proj.areaId;
        }
      }
      // Changing Area explicitly clears Project if that Project belongs to a different Area
      if ('areaId' in patch && !('projectId' in patch) && existing.projectId) {
        const curProj = snapshotRef.current.projects.find((p) => p.id === existing.projectId);
        if (curProj?.areaId && curProj.areaId !== patch.areaId) {
          nextPatch.projectId = null;
        }
      }

      const merged: Item = {
        ...existing,
        ...nextPatch,
        updatedAt: nowIso(),
      };

      if ('recurrence' in nextPatch || 'startDate' in nextPatch || 'dueDate' in nextPatch) {
        if (merged.recurrence) {
          if (!merged.startDate && !merged.dueDate) {
            merged.startDate = getRecurrenceAnchor(merged);
          }
          const anchor = getRecurrenceAnchor(merged);
          if (nextPatch.nextOccurrenceDate !== undefined) {
            merged.nextOccurrenceDate = nextPatch.nextOccurrenceDate;
          } else if (merged.recurrence.mode === 'after_completion') {
            merged.nextOccurrenceDate = getNextOccurrenceDate(
              merged.recurrence,
              anchor,
              anchor,
              true,
            );
          } else {
            const completedDates = snapshotRef.current.completionLogs
              .filter((l) => !l.deletedAt && l.itemId === merged.id)
              .map((l) => l.occurrenceDate);
            merged.nextOccurrenceDate = getNextPendingOccurrenceDate(
              merged,
              completedDates,
              anchor,
            );
          }
        } else {
          merged.nextOccurrenceDate = null;
        }
      }

      if ('statusId' in nextPatch && !merged.recurrence) {
        const statusMap = new Map(snapshotRef.current.statuses.map((s) => [s.id, s]));
        if (isItemDone(merged, statusMap)) {
          merged.completedAt = merged.completedAt ?? nowIso();
        } else {
          merged.completedAt = null;
        }
      }

      // Update snapshotRef synchronously so back-to-back keystrokes/drags never clobber each other
      snapshotRef.current = {
        ...snapshotRef.current,
        items: snapshotRef.current.items.map((it) => (it.id === id ? merged : it)),
      };
      setItems((prev) => prev.map((it) => (it.id === id ? merged : it)));
      await persistRecord('items', merged);
    },
    [persistRecord, today],
  );

  const reorderItems = useCallback(
    async (orderedItemIds: string[]) => {
      if (orderedItemIds.length === 0) return;
      const now = nowIso();
      const orderMap = new Map<string, number>();
      orderedItemIds.forEach((id, idx) => {
        orderMap.set(id, (idx + 1) * 100);
      });
      const updatedRecords: Item[] = [];
      const nextItems = snapshotRef.current.items.map((it) => {
        const nextOrder = orderMap.get(it.id);
        if (nextOrder === undefined) return it;
        if (it.sortOrder === nextOrder) return it;
        const updated: Item = { ...it, sortOrder: nextOrder, updatedAt: now };
        updatedRecords.push(updated);
        return updated;
      });
      if (updatedRecords.length === 0) return;
      snapshotRef.current = {
        ...snapshotRef.current,
        items: nextItems,
      };
      setItems(nextItems);
      for (const rec of updatedRecords) {
        await persistRecord('items', rec);
      }
    },
    [persistRecord],
  );

  const unarchiveItem = useCallback(
    async (id: string) => {
      const existing = snapshotRef.current.items.find((i) => i.id === id);
      if (!existing) return;
      const restored: Item = { ...existing, archivedAt: null, updatedAt: nowIso() };
      setItems((prev) => prev.map((it) => (it.id === id ? restored : it)));
      await persistRecord('items', restored);
      showToast(`已将「${existing.title || '事项'}」移回活跃工作区`);
    },
    [persistRecord, showToast],
  );

  const archiveItem = useCallback(
    async (id: string) => {
      const existing = snapshotRef.current.items.find((i) => i.id === id);
      if (!existing) return;
      const now = nowIso();
      const archived: Item = { ...existing, archivedAt: now, updatedAt: now };
      setItems((prev) => prev.map((it) => (it.id === id ? archived : it)));
      if (selectedItemId === id) {
        setSelectedItemId(null);
        setDraftItemId(null);
      }
      await persistRecord('items', archived);
      showToast(`已归档「${existing.title || '事项'}」`, {
        undoLabel: '撤销',
        onUndo: () => unarchiveItem(id),
      });
    },
    [persistRecord, selectedItemId, showToast, unarchiveItem],
  );

  const archiveAllDoneItems = useCallback(async () => {
    const statusMap = new Map(snapshotRef.current.statuses.map((s) => [s.id, s]));
    const targets = snapshotRef.current.items.filter(
      (it) => !it.deletedAt && !it.archivedAt && !it.recurrence && isItemDone(it, statusMap),
    );
    if (targets.length === 0) {
      showToast('目前没有可归档的已完成事项');
      return;
    }
    const now = nowIso();
    const idSet = new Set(targets.map((t) => t.id));
    setItems((prev) =>
      prev.map((it) => (idSet.has(it.id) ? { ...it, archivedAt: now, updatedAt: now } : it)),
    );
    for (const t of targets) {
      await persistRecord('items', { ...t, archivedAt: now, updatedAt: now });
    }
    showToast(`已一键归档 ${targets.length} 项已完成事项`, {
      undoLabel: '撤销',
      onUndo: async () => {
        const undoNow = nowIso();
        setItems((prev) =>
          prev.map((it) =>
            idSet.has(it.id) ? { ...it, archivedAt: null, updatedAt: undoNow } : it,
          ),
        );
        for (const t of targets) {
          await persistRecord('items', { ...t, archivedAt: null, updatedAt: undoNow });
        }
      },
    });
  }, [persistRecord, showToast]);

  const restoreItem = useCallback(
    async (id: string) => {
      const existing = snapshotRef.current.items.find((i) => i.id === id);
      if (!existing) return;
      const restored: Item = { ...existing, deletedAt: null, updatedAt: nowIso() };
      setItems((prev) => prev.map((it) => (it.id === id ? restored : it)));
      await persistRecord('items', restored);
      showToast(`已恢复「${existing.title || '事项'}」`);
    },
    [persistRecord, showToast],
  );

  const permanentlyDeleteItem = useCallback(
    async (id: string) => {
      setItems((prev) => prev.filter((it) => it.id !== id));
      if (selectedItemId === id) {
        setSelectedItemId(null);
        setDraftItemId(null);
      }
      if (adapter.deleteRecordHard) {
        await adapter.deleteRecordHard('items', id);
      }
      showToast('已彻底清除该事项');
    },
    [adapter, selectedItemId, showToast],
  );

  const deleteItem = useCallback(
    async (id: string) => {
      const existing = snapshotRef.current.items.find((i) => i.id === id);
      if (!existing) return;
      const deleted: Item = { ...existing, deletedAt: nowIso(), updatedAt: nowIso() };
      setItems((prev) => prev.map((it) => (it.id === id ? deleted : it)));
      if (selectedItemId === id) {
        setSelectedItemId(null);
        setDraftItemId(null);
      }
      await persistRecord('items', deleted);
      showToast(`已移入回收站「${existing.title || '未命名事项'}」`, {
        undoLabel: '撤销删除',
        onUndo: () => restoreItem(id),
      });
    },
    [persistRecord, restoreItem, selectedItemId, showToast],
  );

  const toggleItemComplete = useCallback(
    async (item: Item, occurrenceDate?: string, note: string | null = null) => {
      const now = nowIso();
      if (item.recurrence) {
        const occ = occurrenceDate ?? item.nextOccurrenceDate ?? today;
        const existingLog = snapshotRef.current.completionLogs.find(
          (l) => !l.deletedAt && l.itemId === item.id && l.occurrenceDate === occ,
        );

        if (existingLog) {
          const removed: CompletionLog = { ...existingLog, deletedAt: now, updatedAt: now };
          setCompletionLogs((prev) => prev.map((l) => (l.id === removed.id ? removed : l)));
          await persistRecord('completionLogs', removed);
          const remainingCompleted = snapshotRef.current.completionLogs
            .filter((l) => !l.deletedAt && l.itemId === item.id && l.id !== existingLog.id)
            .map((l) => l.occurrenceDate);
          const restoredNext =
            item.recurrence.mode === 'after_completion'
              ? occ
              : (getNextPendingOccurrenceDate(item, remainingCompleted, occ) ?? occ);
          await updateItem(item.id, { nextOccurrenceDate: restoredNext });
          showToast(`已取消「${item.title}」本次打卡`);
        } else {
          const log: CompletionLog = {
            id: newId('log'),
            itemId: item.id,
            occurrenceDate: occ,
            completedAt: now,
            note,
            updatedAt: now,
            deletedAt: null,
          };
          setCompletionLogs((prev) => [log, ...prev]);
          await persistRecord('completionLogs', log);
          const anchor = getRecurrenceAnchor(item);
          const nextCompleted = [
            ...snapshotRef.current.completionLogs
              .filter((l) => !l.deletedAt && l.itemId === item.id)
              .map((l) => l.occurrenceDate),
            occ,
          ];
          const nextOcc =
            item.recurrence.mode === 'after_completion'
              ? getNextOccurrenceDate(
                  item.recurrence,
                  occ > today ? occ : today,
                  anchor,
                  false,
                )
              : getNextPendingOccurrenceDate(item, nextCompleted, addDays(occ, 1));
          const prevNext = item.nextOccurrenceDate;
          await updateItem(item.id, { nextOccurrenceDate: nextOcc });
          showToast(
            nextOcc
              ? `✓ 已打卡！下次自动排期至 ${formatChineseDate(nextOcc)}`
              : `✓ 已打卡「${item.title}」`,
            {
              undoLabel: '撤销',
              onUndo: async () => {
                const undoNow = nowIso();
                const undone: CompletionLog = { ...log, deletedAt: undoNow, updatedAt: undoNow };
                setCompletionLogs((prev) => prev.map((l) => (l.id === undone.id ? undone : l)));
                await persistRecord('completionLogs', undone);
                await updateItem(item.id, { nextOccurrenceDate: prevNext ?? occ });
              },
            },
          );
        }
        return;
      }

      const statusMap = new Map(snapshotRef.current.statuses.map((s) => [s.id, s]));
      const prevStatusId = item.statusId;
      const prevCompletedAt = item.completedAt;
      if (isItemDone(item, statusMap)) {
        await updateItem(item.id, { statusId: STATUS_IDS.TODO, completedAt: null });
      } else {
        await updateItem(item.id, { statusId: STATUS_IDS.DONE, completedAt: now });
        showToast(`✓ 已完成「${item.title || '事项'}」`, {
          undoLabel: '撤销',
          onUndo: () => updateItem(item.id, { statusId: prevStatusId, completedAt: prevCompletedAt }),
        });
      }
    },
    [persistRecord, showToast, today, updateItem],
  );

  const changeItemStatus = useCallback(
    async (item: Item, targetStatusId: string, occurrenceDate?: string) => {
      const statusMap = new Map(snapshotRef.current.statuses.map((s) => [s.id, s]));
      const targetStatus = statusMap.get(targetStatusId);
      if (!targetStatus) return;

      if (item.recurrence) {
        const doneLog = getCurrentCycleCompletionLog(
          item,
          snapshotRef.current.completionLogs,
          today,
          occurrenceDate,
        );
        const effectiveOcc =
          occurrenceDate ?? doneLog?.occurrenceDate ?? item.nextOccurrenceDate ?? today;

        if (targetStatus.groupType === 'done') {
          if (!doneLog) {
            await toggleItemComplete(item, effectiveOcc);
          }
          if (targetStatusId === STATUS_IDS.CANCELLED && item.statusId !== targetStatusId) {
            await updateItem(item.id, { statusId: targetStatusId });
          } else if (
            targetStatusId === STATUS_IDS.DONE &&
            item.statusId === STATUS_IDS.CANCELLED
          ) {
            await updateItem(item.id, { statusId: STATUS_IDS.TODO });
          }
          return;
        }

        if (doneLog) {
          await toggleItemComplete(item, doneLog.occurrenceDate);
        }
        if (item.statusId !== targetStatusId) {
          const prevStatusId = item.statusId;
          await updateItem(item.id, { statusId: targetStatusId });
          showToast(`已将「${item.title || '事项'}」切换为「${targetStatus.name}」`, {
            undoLabel: '撤销',
            onUndo: () => updateItem(item.id, { statusId: prevStatusId }),
          });
        }
        return;
      }

      if (item.statusId === targetStatusId) return;
      const prevStatusId = item.statusId;
      const prevCompletedAt = item.completedAt;
      await updateItem(item.id, { statusId: targetStatusId });
      const prefix = targetStatus.groupType === 'done' ? '✓ ' : '';
      showToast(`${prefix}已将「${item.title || '事项'}」设为「${targetStatus.name}」`, {
        undoLabel: '撤销',
        onUndo: () =>
          updateItem(item.id, { statusId: prevStatusId, completedAt: prevCompletedAt }),
      });
    },
    [showToast, today, toggleItemComplete, updateItem],
  );

  const moveRecurringOccurrence = useCallback(
    async (id: string, fromDate: string, toDate: string) => {
      if (fromDate === toDate) return;
      const existing = snapshotRef.current.items.find((i) => i.id === id);
      if (!existing || !existing.recurrence) return;

      const prevRecurrence = existing.recurrence;
      const prevNext = existing.nextOccurrenceDate;
      const movedLog = snapshotRef.current.completionLogs.find(
        (l) => !l.deletedAt && l.itemId === id && l.occurrenceDate === fromDate,
      );

      if (movedLog) {
        const updatedLog: CompletionLog = {
          ...movedLog,
          occurrenceDate: toDate,
          updatedAt: nowIso(),
        };
        setCompletionLogs((prev) => prev.map((l) => (l.id === updatedLog.id ? updatedLog : l)));
        await persistRecord('completionLogs', updatedLog);
      }

      if (existing.recurrence.mode === 'after_completion') {
        await updateItem(id, { nextOccurrenceDate: toDate });
      } else {
        const nextRule = applyMoveToRecurrence(existing.recurrence, fromDate, toDate);
        const completedDates = snapshotRef.current.completionLogs
          .filter((l) => !l.deletedAt && l.itemId === id)
          .map((l) => (l.id === movedLog?.id ? toDate : l.occurrenceDate));
        const minDate = toDate < today ? toDate : today;
        const nextPending = getNextPendingOccurrenceDate(
          { ...existing, recurrence: nextRule },
          completedDates,
          minDate,
        );
        await updateItem(id, { recurrence: nextRule, nextOccurrenceDate: nextPending });
      }

      if (selectedItemId === id && selectedOccurrenceDate === fromDate) {
        setSelectedOccurrenceDate(toDate);
      }

      showToast(
        `已仅将 ${formatChineseDate(fromDate)} 调整至 ${formatChineseDate(toDate)}（其余周期不变）`,
        {
          undoLabel: '撤销',
          onUndo: async () => {
            if (movedLog) {
              const revertedLog: CompletionLog = { ...movedLog, updatedAt: nowIso() };
              setCompletionLogs((prev) =>
                prev.map((l) => (l.id === revertedLog.id ? revertedLog : l)),
              );
              await persistRecord('completionLogs', revertedLog);
            }
            await updateItem(id, { recurrence: prevRecurrence, nextOccurrenceDate: prevNext });
            if (selectedItemId === id) {
              setSelectedOccurrenceDate(fromDate);
            }
          },
        },
      );
    },
    [persistRecord, selectedItemId, selectedOccurrenceDate, showToast, today, updateItem],
  );

  const skipRecurringOccurrence = useCallback(
    async (id: string, occurrenceDate: string) => {
      const existing = snapshotRef.current.items.find((i) => i.id === id);
      if (!existing || !existing.recurrence) return;

      const prevRecurrence = existing.recurrence;
      const prevNext = existing.nextOccurrenceDate;
      const existingLog = snapshotRef.current.completionLogs.find(
        (l) => !l.deletedAt && l.itemId === id && l.occurrenceDate === occurrenceDate,
      );

      if (existingLog) {
        const removedLog: CompletionLog = {
          ...existingLog,
          deletedAt: nowIso(),
          updatedAt: nowIso(),
        };
        setCompletionLogs((prev) => prev.map((l) => (l.id === removedLog.id ? removedLog : l)));
        await persistRecord('completionLogs', removedLog);
      }

      if (existing.recurrence.mode === 'after_completion') {
        const nextOcc = getNextOccurrenceDate(
          existing.recurrence,
          occurrenceDate,
          getRecurrenceAnchor(existing),
          false,
        );
        await updateItem(id, { nextOccurrenceDate: nextOcc });
      } else {
        const nextRule = applySkipToRecurrence(existing.recurrence, occurrenceDate);
        const remainingCompleted = snapshotRef.current.completionLogs
          .filter((l) => !l.deletedAt && l.itemId === id && l.id !== existingLog?.id)
          .map((l) => l.occurrenceDate);
        const nextPending = getNextPendingOccurrenceDate(
          { ...existing, recurrence: nextRule },
          remainingCompleted,
          today,
        );
        await updateItem(id, { recurrence: nextRule, nextOccurrenceDate: nextPending });
      }

      if (selectedItemId === id && selectedOccurrenceDate === occurrenceDate) {
        setSelectedItemId(null);
        setSelectedOccurrenceDate(null);
      }

      showToast(
        `已仅删除 ${formatChineseDate(occurrenceDate)} 这一次日程（其余周期不变）`,
        {
          undoLabel: '撤销',
          onUndo: async () => {
            if (existingLog) {
              const restoredLog: CompletionLog = {
                ...existingLog,
                deletedAt: null,
                updatedAt: nowIso(),
              };
              setCompletionLogs((prev) =>
                prev.map((l) => (l.id === restoredLog.id ? restoredLog : l)),
              );
              await persistRecord('completionLogs', restoredLog);
            }
            await updateItem(id, { recurrence: prevRecurrence, nextOccurrenceDate: prevNext });
          },
        },
      );
    },
    [persistRecord, selectedItemId, selectedOccurrenceDate, showToast, today, updateItem],
  );

  const postponeItemToTomorrow = useCallback(
    async (item: Item, occurrenceDate?: string) => {
      if (item.recurrence) {
        const from = occurrenceDate ?? item.nextOccurrenceDate ?? today;
        const target = from >= today ? addDays(from, 1) : addDays(today, 1);
        await moveRecurringOccurrence(item.id, from, target);
        return;
      }
      const tomorrow = addDays(today, 1);
      const prevStart = item.startDate;
      const prevDue = item.dueDate;
      const prevNext = item.nextOccurrenceDate;
      const nextStart =
        item.startDate && item.dueDate && item.startDate < item.dueDate ? item.startDate : tomorrow;
      await updateItem(item.id, { startDate: nextStart, dueDate: tomorrow });
      showToast(`已顺延「${item.title}」至明天`, {
        undoLabel: '撤销',
        onUndo: () =>
          updateItem(item.id, {
            startDate: prevStart,
            dueDate: prevDue,
            nextOccurrenceDate: prevNext,
          }),
      });
    },
    [moveRecurringOccurrence, showToast, today, updateItem],
  );

  const postponeItemsBatchToTomorrow = useCallback(
    async (itemsToMove: Item[]) => {
      if (itemsToMove.length === 0) return;
      const tomorrow = addDays(today, 1);
      const snapshots = itemsToMove.map((it) => ({
        id: it.id,
        startDate: it.startDate,
        dueDate: it.dueDate,
        recurrence: it.recurrence,
        nextOccurrenceDate: it.nextOccurrenceDate,
      }));
      for (const item of itemsToMove) {
        if (item.recurrence) {
          if (item.recurrence.mode === 'after_completion') {
            await updateItem(item.id, { nextOccurrenceDate: tomorrow });
          } else {
            const from = item.nextOccurrenceDate && item.nextOccurrenceDate <= today
              ? item.nextOccurrenceDate
              : today;
            const nextRule = applyMoveToRecurrence(item.recurrence, from, tomorrow);
            await updateItem(item.id, { recurrence: nextRule, nextOccurrenceDate: tomorrow });
          }
        } else {
          const nextStart =
            item.startDate && item.dueDate && item.startDate < item.dueDate
              ? item.startDate
              : tomorrow;
          await updateItem(item.id, { startDate: nextStart, dueDate: tomorrow });
        }
      }
      showToast(`已将 ${itemsToMove.length} 项未完成事项顺延至明天`, {
        undoLabel: '撤销',
        onUndo: async () => {
          for (const s of snapshots) {
            await updateItem(s.id, {
              startDate: s.startDate,
              dueDate: s.dueDate,
              recurrence: s.recurrence,
              nextOccurrenceDate: s.nextOccurrenceDate,
            });
          }
        },
      });
    },
    [showToast, today, updateItem],
  );

  // Android widget bi-directional sync
  useEffect(() => {
    if (!ready || !adapter.consumeNativeWidgetChecks) return;
    const drain = async () => {
      const checks = await adapter.consumeNativeWidgetChecks!();
      if (!checks.length) return;
      for (const c of checks) {
        const found = snapshotRef.current.items.find((it) => it.id === c.itemId && !it.deletedAt);
        if (found) await toggleItemComplete(found, c.occurrenceDate);
      }
    };
    void drain();
    window.addEventListener('focus', drain);
    return () => window.removeEventListener('focus', drain);
  }, [ready, adapter, toggleItemComplete]);

  useEffect(() => {
    if (!ready || !adapter.syncNativeWidget) return;
    const meta = getCalendarDayMeta(today);
    const urgentItems = buildUrgentWidgetItems({
      items,
      statuses,
      areas,
      projects,
      completionLogs,
      todayStr: today,
      limit: 12,
    });

    const widgetItems: WidgetPayload['items'] = urgentItems.map((u) => ({
      id: u.id,
      title: u.title,
      tagColor: u.tagColor,
      subtitle: u.subtitle,
      urgencyLabel: u.urgencyLabel,
      urgencyTone: u.urgencyTone,
      isRecurring: u.isRecurring,
      isOverdue: u.isOverdue,
      occurrenceDate: u.occurrenceDate,
    }));

    const digest = buildDailyDigest({
      items,
      statuses,
      areas,
      projects,
      completionLogs,
      todayStr: today,
    });
    const todayTotal =
      digest.overdue.length + digest.todayDue.length + digest.todayRecurring.length;

    void adapter.syncNativeWidget({
      dateStr: today,
      dateLabel: formatChineseDate(today),
      lunarLabel: meta.lunarFullText,
      totalPending: todayTotal,
      items: widgetItems,
    });
  }, [ready, adapter, items, statuses, areas, projects, completionLogs, today]);

  // Sync AI + Area/Project metadata to Android SharedPreferences so translucent desktop QuickCaptureActivity can parse immediately
  useEffect(() => {
    if (!ready || !adapter.syncNativeAiConfig) return;
    const activeAreaBriefs = areas
      .filter((a) => !a.deletedAt)
      .map((a) => ({ id: a.id, name: a.name, color: a.color }));
    const activeProjBriefs = projects
      .filter((p) => !p.deletedAt && !p.archivedAt)
      .slice(0, 20)
      .map((p) => ({ id: p.id, name: p.name }));
    void adapter.syncNativeAiConfig({
      syncServerUrl: settings.syncServerUrl ?? '',
      syncAuthToken: settings.syncAuthToken ?? '',
      aiMode: settings.aiMode ?? 'auto',
      aiProvider: settings.aiProvider ?? 'openai_compat',
      aiBaseUrl: settings.aiBaseUrl ?? '',
      aiApiKey: settings.aiApiKey ?? '',
      aiChatModel: settings.aiChatModel ?? '',
      aiAsrModel: settings.aiAsrModel ?? '',
      areas: activeAreaBriefs,
      projects: activeProjBriefs,
    });
  }, [ready, adapter, settings, areas, projects]);

  const addSubtask = useCallback(
    async (itemId: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const siblings = snapshotRef.current.subtasks.filter(
        (s) => s.itemId === itemId && !s.deletedAt,
      );
      const sub: Subtask = {
        id: newId('sub'),
        itemId,
        title: trimmed,
        isDone: false,
        sortOrder: siblings.length,
        updatedAt: nowIso(),
        deletedAt: null,
      };
      setSubtasks((prev) => [...prev, sub]);
      await persistRecord('subtasks', sub);
    },
    [persistRecord],
  );

  const toggleSubtask = useCallback(
    async (subtask: Subtask) => {
      const updated: Subtask = { ...subtask, isDone: !subtask.isDone, updatedAt: nowIso() };
      setSubtasks((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      await persistRecord('subtasks', updated);
    },
    [persistRecord],
  );

  const deleteSubtask = useCallback(
    async (subtask: Subtask) => {
      const now = nowIso();
      const removed: Subtask = { ...subtask, deletedAt: now, updatedAt: now };
      setSubtasks((prev) => prev.map((s) => (s.id === removed.id ? removed : s)));
      await persistRecord('subtasks', removed);
    },
    [persistRecord],
  );

  const addAttachment = useCallback(
    async (itemId: string, file: File): Promise<Attachment> => {
      const buf = await file.arrayBuffer();
      const sha256 = await computeSha256Hex(buf);
      const dims = await readImageDimensions(file);
      await adapter.putBlob(sha256, file);
      const now = nowIso();
      const att: Attachment = {
        id: newId('att'),
        itemId,
        sha256,
        filename: file.name || `附件-${now.slice(11, 19).replace(/:/g, '')}`,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        width: dims?.width ?? null,
        height: dims?.height ?? null,
        uploadState: 'local_only',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      setAttachments((prev) => [...prev, att]);
      await persistRecord('attachments', att);
      return att;
    },
    [adapter, persistRecord],
  );

  const deleteAttachment = useCallback(
    async (att: Attachment) => {
      const now = nowIso();
      const removed: Attachment = { ...att, deletedAt: now, updatedAt: now };
      setAttachments((prev) => prev.map((a) => (a.id === removed.id ? removed : a)));
      await persistRecord('attachments', removed);
    },
    [persistRecord],
  );

  const getAttachmentBlobUrl = useCallback(
    async (att: Attachment): Promise<string | null> => {
      const cached = blobUrlCacheRef.current.get(att.sha256);
      if (cached) return cached;
      const blob = await downloadRemoteBlob(
        adapter,
        snapshotRef.current.settings,
        att.sha256,
        att.mimeType,
      );
      if (!blob) return null;
      const url = URL.createObjectURL(blob);
      blobUrlCacheRef.current.set(att.sha256, url);
      return url;
    },
    [adapter],
  );

  // Drain pending captures, system share payloads, and widget launch actions from Android native layer
  useEffect(() => {
    if (!ready) return;
    let draining = false;
    const drainNativeQueues = async () => {
      if (draining) return;
      draining = true;
      try {
        if (adapter.consumeNativeCaptures) {
          const captures = await adapter.consumeNativeCaptures();
          for (const cap of captures) {
            const snap = snapshotRef.current;
            const liveAreas = snap.areas.filter((a) => !a.deletedAt);
            const liveProjects = snap.projects.filter((p) => !p.deletedAt && !p.archivedAt);
            const audioFile = cap.audioBase64
              ? base64ToFile(
                  cap.audioBase64,
                  cap.audioFilename || `voice-${Date.now()}.m4a`,
                  cap.audioMime || 'audio/mp4',
                )
              : null;

            let parsedTask;
            if (cap.parsedJson) {
              parsedTask = normalizeAiCaptureResponse(
                cap.parsedJson,
                cap.text || '语音速记事项',
                today,
                liveAreas,
                liveProjects,
              );
            } else {
              const res = await analyzeCapture({
                text: cap.text,
                audioFile,
                today,
                areas: liveAreas,
                projects: liveProjects,
                settings: snap.settings,
              });
              parsedTask = res.parsed;
            }

            if (!parsedTask) {
              parsedTask = parseCaptureTextLocally(
                cap.text || '语音速记事项',
                today,
                liveAreas,
                liveProjects,
              );
            }

            const created = await createItem({
              title: parsedTask.title || '语音速记事项',
              notesMd: parsedTask.notesMd,
              statusId: parsedTask.assignee ? STATUS_IDS.DELEGATED : parsedTask.statusId,
              priority: parsedTask.priority,
              assignee: parsedTask.assignee,
              areaId: parsedTask.areaId,
              projectId: parsedTask.projectId,
              startDate: parsedTask.startDate,
              dueDate: parsedTask.dueDate,
              recurrence: parsedTask.recurrence,
            });

            if (audioFile) {
              await addAttachment(created.id, audioFile);
            }
          }
          if (captures.length > 0) {
            showToast(`✓ 已同步桌面速记 ${captures.length} 条`);
          }
        }

        if (adapter.consumeNativeSharedContent) {
          const shared = await adapter.consumeNativeSharedContent();
          if (shared && (shared.text || shared.subject || (shared.files && shared.files.length > 0))) {
            setPendingShared(shared);
          }
        }

        if (adapter.consumeNativeLaunchAction) {
          const launch = await adapter.consumeNativeLaunchAction();
          if (launch?.action === 'open_item' && launch.itemId) {
            openItemDrawer(launch.itemId, launch.occurrenceDate ?? null, true);
          } else if (launch?.action === 'voice_capture') {
            openVoiceCapture(true);
          } else if (launch?.action === 'quick_add') {
            openVoiceCapture(false);
          }
        }
      } finally {
        draining = false;
      }
    };

    void drainNativeQueues();
    const onNativeEvent = () => void drainNativeQueues();
    window.addEventListener('focus', onNativeEvent);
    window.addEventListener('veridayShareReceived', onNativeEvent);
    window.addEventListener('veridayLaunchAction', onNativeEvent);
    return () => {
      window.removeEventListener('focus', onNativeEvent);
      window.removeEventListener('veridayShareReceived', onNativeEvent);
      window.removeEventListener('veridayLaunchAction', onNativeEvent);
    };
  }, [ready, adapter, today, createItem, addAttachment, openItemDrawer, openVoiceCapture, showToast]);

  const upsertStatus = useCallback(
    async (input: Partial<Status> & { name: string }) => {
      const existing = input.id
        ? snapshotRef.current.statuses.find((s) => s.id === input.id)
        : undefined;
      const next: Status = {
        id: existing?.id ?? newId('status'),
        name: input.name.trim(),
        groupType: input.groupType ?? existing?.groupType ?? 'active',
        color: input.color ?? existing?.color ?? '#8C8275',
        sortOrder: input.sortOrder ?? existing?.sortOrder ?? snapshotRef.current.statuses.length,
        isSystem: existing?.isSystem ?? false,
        updatedAt: nowIso(),
        deletedAt: null,
      };
      setStatuses((prev) =>
        existing ? prev.map((s) => (s.id === next.id ? next : s)) : [...prev, next],
      );
      await persistRecord('statuses', next);
    },
    [persistRecord],
  );

  const deleteStatus = useCallback(
    async (status: Status) => {
      if (status.isSystem) return;
      const now = nowIso();
      const removed: Status = { ...status, deletedAt: now, updatedAt: now };
      setStatuses((prev) => prev.map((s) => (s.id === removed.id ? removed : s)));
      await persistRecord('statuses', removed);
    },
    [persistRecord],
  );

  const upsertArea = useCallback(
    async (input: Partial<Area> & { name: string }) => {
      const existing = input.id
        ? snapshotRef.current.areas.find((a) => a.id === input.id)
        : undefined;
      const fallbackPreset =
        AREA_COLOR_PRESETS[snapshotRef.current.areas.length % AREA_COLOR_PRESETS.length];
      const next: Area = {
        id: existing?.id ?? newId('area'),
        name: input.name.trim(),
        color: input.color ?? existing?.color ?? fallbackPreset.color,
        cardBgLight: input.cardBgLight ?? existing?.cardBgLight ?? fallbackPreset.cardBgLight,
        cardBgDark: input.cardBgDark ?? existing?.cardBgDark ?? fallbackPreset.cardBgDark,
        sortOrder: input.sortOrder ?? existing?.sortOrder ?? snapshotRef.current.areas.length,
        updatedAt: nowIso(),
        deletedAt: null,
      };
      setAreas((prev) =>
        existing ? prev.map((a) => (a.id === next.id ? next : a)) : [...prev, next],
      );
      await persistRecord('areas', next);
    },
    [persistRecord],
  );

  const deleteArea = useCallback(
    async (area: Area) => {
      const now = nowIso();
      const removed: Area = { ...area, deletedAt: now, updatedAt: now };
      setAreas((prev) => prev.map((a) => (a.id === removed.id ? removed : a)));
      await persistRecord('areas', removed);
    },
    [persistRecord],
  );

  const upsertProject = useCallback(
    async (input: Partial<Project> & { name: string }): Promise<Project> => {
      const existing = input.id
        ? snapshotRef.current.projects.find((p) => p.id === input.id)
        : undefined;
      const now = nowIso();
      const nextStatus = input.status ?? existing?.status ?? 'active';
      const nextArchivedAt =
        input.archivedAt !== undefined
          ? input.archivedAt
          : nextStatus === 'completed'
            ? (existing?.archivedAt ?? now)
            : existing?.status === 'completed'
              ? null
              : (existing?.archivedAt ?? null);
      const next: Project = {
        id: existing?.id ?? newId('proj'),
        name: input.name.trim(),
        areaId: input.areaId !== undefined ? input.areaId : (existing?.areaId ?? null),
        status: nextStatus,
        targetDate: input.targetDate !== undefined ? input.targetDate : (existing?.targetDate ?? null),
        notesMd: input.notesMd ?? existing?.notesMd ?? '',
        sortOrder: input.sortOrder ?? existing?.sortOrder ?? snapshotRef.current.projects.length,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        archivedAt: nextArchivedAt,
        deletedAt: null,
      };
      // Update snapshotRef synchronously so rapid edits never overwrite each other
      snapshotRef.current = {
        ...snapshotRef.current,
        projects: existing
          ? snapshotRef.current.projects.map((p) => (p.id === next.id ? next : p))
          : [...snapshotRef.current.projects, next],
      };
      setProjects((prev) =>
        existing ? prev.map((p) => (p.id === next.id ? next : p)) : [...prev, next],
      );
      await persistRecord('projects', next);
      return next;
    },
    [persistRecord],
  );

  const unarchiveProject = useCallback(
    async (project: Project) => {
      const now = nowIso();
      const restored: Project = {
        ...project,
        status: project.status === 'completed' ? 'active' : project.status,
        archivedAt: null,
        updatedAt: now,
      };
      setProjects((prev) => prev.map((p) => (p.id === restored.id ? restored : p)));
      await persistRecord('projects', restored);
      showToast(`已取消归档项目「${project.name}」`);
    },
    [persistRecord, showToast],
  );

  const archiveProject = useCallback(
    async (project: Project) => {
      const now = nowIso();
      const archived: Project = {
        ...project,
        status: 'completed',
        archivedAt: now,
        updatedAt: now,
      };
      setProjects((prev) => prev.map((p) => (p.id === archived.id ? archived : p)));
      await persistRecord('projects', archived);
      showToast(`已归档项目「${project.name}」`, {
        undoLabel: '撤销',
        onUndo: () => unarchiveProject(archived),
      });
    },
    [persistRecord, showToast, unarchiveProject],
  );

  const restoreProject = useCallback(
    async (id: string) => {
      const existing = snapshotRef.current.projects.find((p) => p.id === id);
      if (!existing) return;
      const restored: Project = { ...existing, deletedAt: null, updatedAt: nowIso() };
      setProjects((prev) => prev.map((p) => (p.id === id ? restored : p)));
      await persistRecord('projects', restored);
      showToast(`已恢复项目「${existing.name}」`);
    },
    [persistRecord, showToast],
  );

  const permanentlyDeleteProject = useCallback(
    async (id: string) => {
      setProjects((prev) => prev.filter((p) => p.id !== id));
      if (adapter.deleteRecordHard) {
        await adapter.deleteRecordHard('projects', id);
      }
      showToast('已彻底清除该项目');
    },
    [adapter, showToast],
  );

  const deleteProject = useCallback(
    async (project: Project) => {
      const now = nowIso();
      const removed: Project = { ...project, deletedAt: now, updatedAt: now };
      setProjects((prev) => prev.map((p) => (p.id === removed.id ? removed : p)));
      await persistRecord('projects', removed);
      showToast(`已将项目「${project.name}」移入回收站`, {
        undoLabel: '撤销删除',
        onUndo: () => restoreProject(project.id),
      });
    },
    [persistRecord, restoreProject, showToast],
  );

  const restoreAllTrash = useCallback(async () => {
    const delItems = snapshotRef.current.items.filter((i) => Boolean(i.deletedAt));
    const delProjs = snapshotRef.current.projects.filter((p) => Boolean(p.deletedAt));
    if (delItems.length === 0 && delProjs.length === 0) return;
    const now = nowIso();
    setItems((prev) =>
      prev.map((it) => (it.deletedAt ? { ...it, deletedAt: null, updatedAt: now } : it)),
    );
    setProjects((prev) =>
      prev.map((p) => (p.deletedAt ? { ...p, deletedAt: null, updatedAt: now } : p)),
    );
    for (const it of delItems) {
      await persistRecord('items', { ...it, deletedAt: null, updatedAt: now });
    }
    for (const p of delProjs) {
      await persistRecord('projects', { ...p, deletedAt: null, updatedAt: now });
    }
    showToast(`已恢复全部 ${delItems.length + delProjs.length} 条已删除记录`);
  }, [persistRecord, showToast]);

  const emptyTrash = useCallback(async () => {
    const delItems = snapshotRef.current.items.filter((i) => Boolean(i.deletedAt));
    const delProjs = snapshotRef.current.projects.filter((p) => Boolean(p.deletedAt));
    if (delItems.length === 0 && delProjs.length === 0) return;
    setItems((prev) => prev.filter((i) => !i.deletedAt));
    setProjects((prev) => prev.filter((p) => !p.deletedAt));
    if (adapter.deleteRecordHard) {
      for (const it of delItems) await adapter.deleteRecordHard('items', it.id);
      for (const p of delProjs) await adapter.deleteRecordHard('projects', p.id);
    }
    showToast(`已清空回收站（共 ${delItems.length + delProjs.length} 条）`);
  }, [adapter, showToast]);

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const merged: AppSettings = { ...snapshotRef.current.settings, ...patch };
      setSettings(merged);
      await adapter.saveSettings(merged);
      if (patch.quickAddShortcut && window.daybookDesktop?.updateShortcut) {
        await window.daybookDesktop.updateShortcut(patch.quickAddShortcut);
      }
    },
    [adapter],
  );

  const connectSameOriginSync = useCallback(
    async (authToken: string): Promise<SyncResult> => {
      const origin = sameOriginServer?.origin ?? window.location.origin;
      const trimmedToken = authToken.trim();
      const prevSettings = snapshotRef.current.settings;
      const nextSettings: AppSettings = {
        ...prevSettings,
        syncServerUrl: origin,
        syncAuthToken: trimmedToken,
        lastServerSeq: 0,
      };
      await adapter.saveSettings(nextSettings);
      snapshotRef.current = { ...snapshotRef.current, settings: nextSettings };
      setSettings(nextSettings);

      // If VPS is still empty (latestSeq <= 1) and browser already has local tasks, push everything
      const serverIsEmpty = (sameOriginServer?.latestSeq ?? 0) <= 1;
      const res = await triggerSyncNow({ forceFullPush: serverIsEmpty });
      if (!res.ok) {
        // Revert broken credentials so the onboarding prompt stays clear instead of looping errors
        await adapter.saveSettings(prevSettings);
        snapshotRef.current = { ...snapshotRef.current, settings: prevSettings };
        setSettings(prevSettings);
        return res;
      }
      setSameOriginServer(null);
      showToast('✓ 已连接云端同步，后续所有编辑将实时自动保存到你的 VPS！');
      return res;
    },
    [adapter, sameOriginServer, showToast, triggerSyncNow],
  );

  const exportBackupJson = useCallback((): string => {
    const bundle: BackupBundle = {
      version: 2,
      exportedAt: nowIso(),
      data: {
        statuses: snapshotRef.current.statuses,
        areas: snapshotRef.current.areas,
        projects: snapshotRef.current.projects,
        items: snapshotRef.current.items,
        subtasks: snapshotRef.current.subtasks,
        completionLogs: snapshotRef.current.completionLogs,
        attachments: snapshotRef.current.attachments,
      },
    };
    return JSON.stringify(bundle, null, 2);
  }, []);

  const exportBackupBundle = useCallback(
    async (options?: { includeBlobs?: boolean }): Promise<BackupExportResult> => {
      const snap = await adapter.loadSnapshot();
      return buildBackupBundleJson(snap, (sha) => adapter.getBlob(sha), options);
    },
    [adapter],
  );

  const importBackupBundle = useCallback(
    async (jsonText: string): Promise<BackupImportResult> => {
      const summary = await restoreBackupBundleJson(jsonText, adapter);
      await reloadFromStorage();
      scheduleDebouncedSync();
      return summary;
    },
    [adapter, reloadFromStorage, scheduleDebouncedSync],
  );

  const importBackupJson = useCallback(
    async (jsonText: string) => {
      await importBackupBundle(jsonText);
    },
    [importBackupBundle],
  );

  const activeStatuses = useMemo(
    () => statuses.filter((s) => !s.deletedAt).sort((a, b) => a.sortOrder - b.sortOrder),
    [statuses],
  );
  const activeAreas = useMemo(
    () => areas.filter((a) => !a.deletedAt).sort((a, b) => a.sortOrder - b.sortOrder),
    [areas],
  );
  const activeProjects = useMemo(
    () =>
      projects
        .filter((p) => !p.deletedAt && !p.archivedAt && p.status !== 'completed')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [projects],
  );
  const archivedProjects = useMemo(
    () =>
      projects
        .filter((p) => !p.deletedAt && (Boolean(p.archivedAt) || p.status === 'completed'))
        .sort((a, b) => (b.archivedAt ?? b.updatedAt).localeCompare(a.archivedAt ?? a.updatedAt)),
    [projects],
  );
  const deletedProjects = useMemo(
    () =>
      projects
        .filter((p) => Boolean(p.deletedAt))
        .sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? '')),
    [projects],
  );
  const nonDeletedItems = useMemo(() => items.filter((i) => !i.deletedAt), [items]);
  const activeItems = useMemo(
    () => items.filter((i) => !i.deletedAt && !i.archivedAt),
    [items],
  );
  const archivedItems = useMemo(
    () =>
      items
        .filter((i) => !i.deletedAt && Boolean(i.archivedAt))
        .sort((a, b) => (b.archivedAt ?? b.updatedAt).localeCompare(a.archivedAt ?? a.updatedAt)),
    [items],
  );
  const deletedItems = useMemo(
    () =>
      items
        .filter((i) => Boolean(i.deletedAt))
        .sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? '')),
    [items],
  );

  const areaMap = useMemo(() => new Map(activeAreas.map((a) => [a.id, a])), [activeAreas]);
  const projectMap = useMemo(
    () => new Map(projects.filter((p) => !p.deletedAt).map((p) => [p.id, p])),
    [projects],
  );

  const getEffectiveArea = useCallback(
    (item: Pick<Item, 'areaId' | 'projectId'>): Area | null => {
      const id = resolveItemAreaId(item, projectMap);
      return id ? (areaMap.get(id) ?? null) : null;
    },
    [areaMap, projectMap],
  );

  const getAreaCardSurface = useCallback(
    (area: Area | null): { bg: string; border: string; accent: string } => {
      if (!area) {
        return {
          bg: 'var(--bg-card)',
          border: 'var(--border-warm)',
          accent: 'var(--accent)',
        };
      }
      return {
        bg: isDarkTheme ? area.cardBgDark : area.cardBgLight,
        border: `${area.color}66`,
        accent: area.color,
      };
    },
    [isDarkTheme],
  );

  const assigneesHistory = useMemo(() => {
    const set = new Set<string>();
    for (const it of activeItems) {
      if (it.assignee?.trim()) set.add(it.assignee.trim());
    }
    return Array.from(set).sort();
  }, [activeItems]);

  const value: DayBookContextValue = {
    ready,
    isDarkTheme,
    adapterKind: adapter.kind,
    today,
    statuses,
    activeStatuses,
    areas,
    activeAreas,
    projects,
    activeProjects,
    archivedProjects,
    deletedProjects,
    items,
    activeItems,
    archivedItems,
    deletedItems,
    nonDeletedItems,
    subtasks,
    completionLogs,
    attachments,
    settings,
    assigneesHistory,
    syncState,
    syncMessage,
    dirtyCount: dirtyKeys.length,
    saveStatus,
    lastSavedAt,
    sameOriginServer,
    connectSameOriginSync,
    selectedItemId,
    selectedOccurrenceDate,
    isDraftOpen: Boolean(draftItemId && selectedItemId === draftItemId),
    setTextEditingActive,
    contextMenu,
    setContextMenu,
    toast,
    showToast,
    dismissToast,
    voiceCaptureOpen,
    voiceCaptureAutoStart,
    openVoiceCapture,
    closeVoiceCapture,
    pendingShared,
    setPendingShared,
    openItemDrawer,
    openNewItemDrawer,
    closeItemDrawer,
    getEffectiveArea,
    getAreaCardSurface,
    createItem,
    updateItem,
    reorderItems,
    archiveItem,
    unarchiveItem,
    archiveAllDoneItems,
    deleteItem,
    restoreItem,
    permanentlyDeleteItem,
    toggleItemComplete,
    changeItemStatus,
    moveRecurringOccurrence,
    skipRecurringOccurrence,
    postponeItemToTomorrow,
    postponeItemsBatchToTomorrow,
    addSubtask,
    toggleSubtask,
    deleteSubtask,
    addAttachment,
    deleteAttachment,
    getAttachmentBlobUrl,
    upsertStatus,
    deleteStatus,
    upsertArea,
    deleteArea,
    upsertProject,
    archiveProject,
    unarchiveProject,
    deleteProject,
    restoreProject,
    permanentlyDeleteProject,
    emptyTrash,
    restoreAllTrash,
    updateSettings,
    triggerSyncNow,
    triggerFullPushRescue,
    exportBackupJson,
    importBackupJson,
    exportBackupBundle,
    importBackupBundle,
    reloadFromStorage,
  };

  return <DayBookContext.Provider value={value}>{children}</DayBookContext.Provider>;
};

export function useDayBook(): DayBookContextValue {
  const ctx = useContext(DayBookContext);
  if (!ctx) throw new Error('useDayBook must be used inside DayBookProvider');
  return ctx;
}
