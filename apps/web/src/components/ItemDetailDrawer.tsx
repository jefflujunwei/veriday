import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Calendar,
  Check,
  CheckSquare,
  ChevronsRight,
  Download,
  FileAudio,
  FileText,
  Flag,
  FolderKanban,
  History,
  ImagePlus,
  Layers,
  MessageSquarePlus,
  Mic,
  Paperclip,
  Plus,
  Repeat,
  Square,
  Trash2,
  Upload,
  UserRoundCheck,
  X,
} from 'lucide-react';
import {
  STATUS_IDS,
  addDays,
  formatChineseDate,
  formatRecurrenceSummary,
  getCurrentCycleCompletionLog,
  isItemDone,
  type Attachment,
  type Priority,
} from '@daybook/core';
import { CrossPlatformVoiceRecorder } from '../ai/voiceCapture';
import { useDayBook } from '../store/DayBookContext';
import { MarkdownEditor } from './MarkdownEditor';
import { RecurrenceEditor } from './RecurrenceEditor';
import { StatusPicker } from './StatusPicker';

const PRIORITIES: Array<{ value: Priority; label: string; color: string }> = [
  { value: 'none', label: '无', color: '#8C8275' },
  { value: 'low', label: '低', color: '#537F65' },
  { value: 'medium', label: '中', color: '#B07B2F' },
  { value: 'high', label: '高', color: '#C85A5A' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ItemDetailDrawer: React.FC = () => {
  const {
    today,
    settings,
    syncState,
    saveStatus,
    selectedItemId,
    selectedOccurrenceDate,
    isDraftOpen,
    setTextEditingActive,
    closeItemDrawer,
    nonDeletedItems,
    activeStatuses,
    activeAreas,
    activeProjects,
    subtasks,
    completionLogs,
    attachments,
    assigneesHistory,
    getEffectiveArea,
    getAreaCardSurface,
    updateItem,
    archiveItem,
    unarchiveItem,
    deleteItem,
    changeItemStatus,
    moveRecurringOccurrence,
    skipRecurringOccurrence,
    addSubtask,
    toggleSubtask,
    deleteSubtask,
    addAttachment,
    deleteAttachment,
    getAttachmentBlobUrl,
    upsertProject,
  } = useDayBook();

  const item = nonDeletedItems.find((i) => i.id === selectedItemId) ?? null;

  const [showRecurrence, setShowRecurrence] = useState(false);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [creatingProject, setCreatingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({});
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [recordingMemo, setRecordingMemo] = useState(false);
  const [snippetOpen, setSnippetOpen] = useState(false);
  const [snippetText, setSnippetText] = useState('');
  const [titleDraft, setTitleDraft] = useState('');
  const [assigneeDraft, setAssigneeDraft] = useState('');
  const [hasPendingTextEdit, setHasPendingTextEdit] = useState(false);
  const [notesPending, setNotesPending] = useState(false);

  const drawerRef = useRef<HTMLElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const memoRecorderRef = useRef<CrossPlatformVoiceRecorder | null>(null);
  const activeItemIdRef = useRef<string | null>(null);
  const titleDraftRef = useRef<string>('');
  const assigneeDraftRef = useRef<string>('');
  const titleDirtyRef = useRef(false);
  const assigneeDirtyRef = useRef(false);
  const titleComposingRef = useRef(false);
  const assigneeComposingRef = useRef(false);
  const titleFocusedRef = useRef(false);
  const assigneeFocusedRef = useRef(false);
  const notesFocusedRef = useRef(false);
  const titleTimerRef = useRef<number | null>(null);
  const assigneeTimerRef = useRef<number | null>(null);
  const flushNotesRef = useRef<(() => string) | null>(null);
  const updateItemRef = useRef(updateItem);
  updateItemRef.current = updateItem;
  const setTextEditingActiveRef = useRef(setTextEditingActive);
  setTextEditingActiveRef.current = setTextEditingActive;

  const updateActiveEditingGuard = useCallback(() => {
    const anyFocused =
      titleFocusedRef.current || assigneeFocusedRef.current || notesFocusedRef.current;
    setTextEditingActiveRef.current(anyFocused);
  }, []);

  const syncPendingIndicator = useCallback(() => {
    setHasPendingTextEdit(titleDirtyRef.current || assigneeDirtyRef.current);
  }, []);

  const flushBufferedFields = useCallback(
    (targetItemId?: string | null) => {
      const id = targetItemId ?? activeItemIdRef.current;
      if (titleTimerRef.current !== null) {
        window.clearTimeout(titleTimerRef.current);
        titleTimerRef.current = null;
      }
      if (assigneeTimerRef.current !== null) {
        window.clearTimeout(assigneeTimerRef.current);
        assigneeTimerRef.current = null;
      }
      flushNotesRef.current?.();
      if (!id) {
        titleDirtyRef.current = false;
        assigneeDirtyRef.current = false;
        syncPendingIndicator();
        return;
      }
      const patch: { title?: string; assignee?: string | null } = {};
      let changed = false;
      if (titleDirtyRef.current) {
        patch.title = titleDraftRef.current;
        titleDirtyRef.current = false;
        changed = true;
      }
      if (assigneeDirtyRef.current) {
        patch.assignee = assigneeDraftRef.current || null;
        assigneeDirtyRef.current = false;
        changed = true;
      }
      syncPendingIndicator();
      if (changed) {
        void updateItemRef.current(id, patch);
      }
    },
    [syncPendingIndicator],
  );

  const scheduleTitleCommit = useCallback(
    (id: string, nextTitle: string) => {
      titleDraftRef.current = nextTitle;
      titleDirtyRef.current = true;
      syncPendingIndicator();
      if (titleTimerRef.current !== null) window.clearTimeout(titleTimerRef.current);
      titleTimerRef.current = window.setTimeout(() => {
        titleTimerRef.current = null;
        if (titleComposingRef.current || activeItemIdRef.current !== id) return;
        const val = titleDraftRef.current;
        titleDirtyRef.current = false;
        syncPendingIndicator();
        void updateItemRef.current(id, { title: val });
      }, 600);
    },
    [syncPendingIndicator],
  );

  const scheduleAssigneeCommit = useCallback(
    (id: string, nextAssignee: string) => {
      assigneeDraftRef.current = nextAssignee;
      assigneeDirtyRef.current = true;
      syncPendingIndicator();
      if (assigneeTimerRef.current !== null) window.clearTimeout(assigneeTimerRef.current);
      assigneeTimerRef.current = window.setTimeout(() => {
        assigneeTimerRef.current = null;
        if (assigneeComposingRef.current || activeItemIdRef.current !== id) return;
        const val = assigneeDraftRef.current;
        assigneeDirtyRef.current = false;
        syncPendingIndicator();
        void updateItemRef.current(id, { assignee: val || null });
      }, 600);
    },
    [syncPendingIndicator],
  );

  const handleCloseDrawer = useCallback(() => {
    titleFocusedRef.current = false;
    assigneeFocusedRef.current = false;
    notesFocusedRef.current = false;
    setTextEditingActiveRef.current(false);
    flushBufferedFields();
    void closeItemDrawer();
  }, [closeItemDrawer, flushBufferedFields]);

  // Reset local drafts when switching items (flushing the previous item first)
  useEffect(() => {
    const prevId = activeItemIdRef.current;
    const nextId = item?.id ?? null;
    if (prevId && prevId !== nextId) {
      flushBufferedFields(prevId);
    }
    activeItemIdRef.current = nextId;
    titleDirtyRef.current = false;
    assigneeDirtyRef.current = false;
    titleComposingRef.current = false;
    assigneeComposingRef.current = false;
    setHasPendingTextEdit(false);
    setNotesPending(false);

    if (!item) {
      titleFocusedRef.current = false;
      assigneeFocusedRef.current = false;
      notesFocusedRef.current = false;
      setTextEditingActiveRef.current(false);
      setTitleDraft('');
      setAssigneeDraft('');
      titleDraftRef.current = '';
      assigneeDraftRef.current = '';
      return;
    }

    setTitleDraft(item.title);
    setAssigneeDraft(item.assignee ?? '');
    titleDraftRef.current = item.title;
    assigneeDraftRef.current = item.assignee ?? '';
    setShowRecurrence(Boolean(item.recurrence));
    setCreatingProject(false);
    if (!item.title) {
      const focusTimer = window.setTimeout(() => {
        const el = titleInputRef.current;
        if (!el || activeItemIdRef.current !== item.id) return;
        // Only focus if the user hasn't already clicked into another input inside the drawer
        if (!drawerRef.current?.contains(document.activeElement)) {
          el.focus();
        }
      }, 40);
      return () => window.clearTimeout(focusTimer);
    }
  }, [item?.id, flushBufferedFields]);

  // Sync external updates (e.g. remote sync) into inputs ONLY when user is not editing them
  useEffect(() => {
    if (!item) return;
    if (!titleDirtyRef.current && !titleComposingRef.current && !titleFocusedRef.current) {
      if (item.title !== titleDraftRef.current) {
        titleDraftRef.current = item.title;
        setTitleDraft(item.title);
      }
    }
    const nextAssignee = item.assignee ?? '';
    if (!assigneeDirtyRef.current && !assigneeComposingRef.current && !assigneeFocusedRef.current) {
      if (nextAssignee !== assigneeDraftRef.current) {
        assigneeDraftRef.current = nextAssignee;
        setAssigneeDraft(nextAssignee);
      }
    }
  }, [item?.id, item?.title, item?.assignee]);

  // Flush buffered title/assignee/notes before hiding/closing tab or unmounting
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        flushBufferedFields();
      }
    };
    const onPageHide = () => flushBufferedFields();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      titleFocusedRef.current = false;
      assigneeFocusedRef.current = false;
      notesFocusedRef.current = false;
      setTextEditingActiveRef.current(false);
      flushBufferedFields();
    };
  }, [flushBufferedFields]);

  // Escape key or clicking back anywhere on the main workspace auto-saves and closes the drawer.
  // Use refs for item id / occurrence date / lightbox so background saves never tear down listeners.
  const lightboxUrlRef = useRef(lightboxUrl);
  lightboxUrlRef.current = lightboxUrl;
  const selectedOccRef = useRef(selectedOccurrenceDate);
  selectedOccRef.current = selectedOccurrenceDate;
  const handleCloseDrawerRef = useRef(handleCloseDrawer);
  handleCloseDrawerRef.current = handleCloseDrawer;

  useEffect(() => {
    if (!item?.id) return;
    const itemId = item.id;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !lightboxUrlRef.current) {
        handleCloseDrawerRef.current();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (lightboxUrlRef.current || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (drawerRef.current?.contains(target)) return;
      if (target.closest?.('[data-drawer-keep-open="true"]')) return;
      const cardEl = target.closest?.('[data-item-card]') as HTMLElement | null;
      const currentCardKey = `${itemId}::${selectedOccRef.current ?? ''}`;
      if (cardEl && cardEl.dataset.itemCard !== currentCardKey) return;
      handleCloseDrawerRef.current();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, [item?.id]);

  const itemAttachments = item
    ? attachments.filter((a) => !a.deletedAt && a.itemId === item.id)
    : [];

  useEffect(() => {
    let active = true;
    (async () => {
      for (const att of itemAttachments) {
        if (blobUrls[att.sha256]) continue;
        const url = await getAttachmentBlobUrl(att);
        if (active && url) {
          setBlobUrls((prev) => ({ ...prev, [att.sha256]: url }));
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [itemAttachments.map((a) => a.sha256).join(','), getAttachmentBlobUrl]);

  if (!item) return null;

  const statusMap = new Map(activeStatuses.map((s) => [s.id, s]));
  const doneLog = getCurrentCycleCompletionLog(
    item,
    completionLogs,
    today,
    selectedOccurrenceDate,
  );
  const effectiveOcc =
    selectedOccurrenceDate ?? doneLog?.occurrenceDate ?? item.nextOccurrenceDate ?? today;
  const done = item.recurrence ? Boolean(doneLog) : isItemDone(item, statusMap);
  const displayedStatusId = item.recurrence && done ? STATUS_IDS.DONE : item.statusId;
  const effectiveArea = getEffectiveArea(item);
  const areaSurface = getAreaCardSurface(effectiveArea);

  const itemSubtasks = subtasks
    .filter((s) => !s.deletedAt && s.itemId === item.id)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const itemLogs = completionLogs
    .filter((l) => !l.deletedAt && l.itemId === item.id)
    .sort((a, b) => b.occurrenceDate.localeCompare(a.occurrenceDate));

  const handleFiles = async (files: FileList | File[]) => {
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const att = await addAttachment(item.id, file);
        const url = await getAttachmentBlobUrl(att);
        if (url) setBlobUrls((prev) => ({ ...prev, [att.sha256]: url }));
      }
    } finally {
      setUploading(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    if (e.defaultPrevented) return;
    const pastedFiles = Array.from(e.clipboardData.files);
    if (pastedFiles.length > 0) {
      e.preventDefault();
      void handleFiles(pastedFiles);
    }
  };

  const handleToggleMemoRecording = async () => {
    if (recordingMemo) {
      setRecordingMemo(false);
      try {
        const rec = memoRecorderRef.current;
        if (!rec) return;
        const clip = await rec.stop();
        await handleFiles([clip.file]);
      } catch {
        // ignore cancel/error
      }
      return;
    }
    try {
      const rec = new CrossPlatformVoiceRecorder();
      memoRecorderRef.current = rec;
      await rec.start();
      setRecordingMemo(true);
    } catch {
      setRecordingMemo(false);
    }
  };

  const handleAppendSnippet = async () => {
    const clean = snippetText.trim();
    if (!clean) return;
    // Flush any in-flight local notes first so we append onto the latest user-typed text
    const latestNotes = flushNotesRef.current?.() ?? item.notesMd;
    const stamp = new Date().toLocaleString('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const quoted = clean
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n');
    const block = `**💬 关联笔记 / 问答（${stamp}）**\n${quoted}`;
    const nextNotes = latestNotes.trim() ? `${latestNotes.trim()}\n\n${block}` : block;
    await updateItem(item.id, { notesMd: nextNotes });
    setSnippetText('');
    setSnippetOpen(false);
  };

  const handleDownloadAttachment = async (att: Attachment) => {
    const url = blobUrls[att.sha256] ?? (await getAttachmentBlobUrl(att));
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = att.filename;
    a.click();
  };

  const handleCreateInlineProject = async () => {
    if (!newProjectName.trim()) return;
    const created = await upsertProject({
      name: newProjectName.trim(),
      areaId: item.areaId,
    });
    await updateItem(item.id, { projectId: created.id, areaId: created.areaId ?? item.areaId });
    setNewProjectName('');
    setCreatingProject(false);
  };

  const isDelegatedStatus = item.statusId === STATUS_IDS.DELEGATED;

  return (
    <>
      {/* Mobile-only dim backdrop; Desktop keeps calendar visible side-by-side (Notion Side-Peek) */}
      <div
        className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px] lg:hidden"
        onClick={handleCloseDrawer}
      />

      <aside
        ref={drawerRef}
        onPaste={handlePaste}
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[490px] flex-col border-l border-[var(--border-warm)] bg-[var(--bg-card)] shadow-2xl lg:relative lg:z-20 lg:w-[440px] xl:w-[490px] lg:shrink-0 lg:shadow-[-8px_0_24px_rgba(64,48,32,0.06)]"
      >
        {/* Top subtle Area color accent strip */}
        <div
          className="h-1.5 w-full shrink-0 transition-colors"
          style={{ backgroundColor: areaSurface.accent }}
        />

        {/* Top toolbar */}
        <div className="flex items-center justify-between border-b border-[var(--border-warm)] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCloseDrawer}
              className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)] transition"
              title="收起侧边抽屉 (Esc)"
            >
              <ChevronsRight className="h-4 w-4" />
            </button>
            <span
              className={`text-xs ${
                saveStatus === 'error'
                  ? 'font-medium text-[var(--rose)]'
                  : 'text-[var(--ink-muted)]'
              }`}
            >
              {saveStatus === 'error'
                ? '本地保存失败，请检查浏览器存储权限'
                : hasPendingTextEdit || notesPending
                  ? '编辑中（停顿自动保存）...'
                  : saveStatus === 'saving'
                    ? '正在保存...'
                    : syncState === 'syncing'
                      ? '已存本地 · 正在同步云端...'
                      : isDraftOpen && !titleDraft.trim()
                        ? '输入即自动保存 · 返回主界面自动丢弃空白'
                        : settings.syncServerUrl.trim() && syncState === 'synced'
                          ? '✓ 已自动保存并同步云端'
                          : '✓ 已自动保存至本机 · 离开输入后自动同步云端'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <StatusPicker
              item={item}
              occurrenceDate={item.recurrence ? effectiveOcc : undefined}
              size="md"
            />
            <button
              type="button"
              onClick={() => {
                if (item.archivedAt) {
                  void unarchiveItem(item.id);
                } else {
                  void archiveItem(item.id);
                }
              }}
              className="rounded-xl p-1.5 text-[var(--ink-muted)] hover:bg-[var(--sage-soft)] hover:text-[var(--sage)] transition"
              title={item.archivedAt ? '取消归档' : '归档此事项'}
            >
              {item.archivedAt ? (
                <ArchiveRestore className="h-4 w-4" />
              ) : (
                <Archive className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void deleteItem(item.id)}
              className="rounded-xl p-1.5 text-[var(--ink-muted)] hover:bg-[var(--rose-soft)] hover:text-[var(--rose)] transition"
              title="删除事项（底部可撤销）"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Notion-style Side-Peek body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Large bold Title (IME-safe local draft, debounced auto-save) */}
          <input
            ref={titleInputRef}
            type="text"
            value={titleDraft}
            onFocus={() => {
              titleFocusedRef.current = true;
              updateActiveEditingGuard();
            }}
            onCompositionStart={() => {
              titleComposingRef.current = true;
              if (titleTimerRef.current !== null) {
                window.clearTimeout(titleTimerRef.current);
                titleTimerRef.current = null;
              }
            }}
            onCompositionEnd={(e) => {
              titleComposingRef.current = false;
              const val = e.currentTarget.value;
              setTitleDraft(val);
              titleDraftRef.current = val;
              scheduleTitleCommit(item.id, val);
            }}
            onChange={(e) => {
              const val = e.target.value;
              setTitleDraft(val);
              titleDraftRef.current = val;
              if (titleComposingRef.current) {
                titleDirtyRef.current = true;
                syncPendingIndicator();
                return;
              }
              scheduleTitleCommit(item.id, val);
            }}
            onBlur={() => {
              titleFocusedRef.current = false;
              titleComposingRef.current = false;
              flushBufferedFields(item.id);
              updateActiveEditingGuard();
            }}
            onKeyDown={(e) => {
              // On Enter (outside IME composition), keep focus seamless or flush without blurring unexpectedly
              if (e.key === 'Enter' && !titleComposingRef.current && !e.nativeEvent.isComposing && titleDraft.trim()) {
                flushBufferedFields(item.id);
                (e.target as HTMLInputElement).blur();
              }
            }}
            placeholder="输入事项名称..."
            className={`w-full bg-transparent text-2xl font-bold tracking-tight placeholder:text-[var(--ink-muted)]/60 focus:outline-none ${
              done ? 'line-through text-[var(--ink-muted)]' : 'text-[var(--ink-primary)]'
            }`}
          />

          {/* Single-occurrence quick actions when opened from a specific recurring calendar date */}
          {item.recurrence && selectedOccurrenceDate && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-warm)] bg-[var(--bg-subtle)]/55 px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ink-primary)] tabular-nums">
                <Repeat className="h-3.5 w-3.5 text-[var(--sage)]" />
                本次日程：{formatChineseDate(selectedOccurrenceDate)}
              </span>
              <div className="flex items-center gap-1.5">
                <label className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-secondary)]">
                  <span>仅改本次：</span>
                  <input
                    type="date"
                    value={selectedOccurrenceDate}
                    onChange={(e) => {
                      if (e.target.value && e.target.value !== selectedOccurrenceDate) {
                        void moveRecurringOccurrence(
                          item.id,
                          selectedOccurrenceDate,
                          e.target.value,
                        );
                      }
                    }}
                    className="rounded-lg border border-[var(--border-warm)] bg-[var(--bg-card)] px-1.5 py-0.5 text-[11px] text-[var(--ink-primary)]"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void skipRecurringOccurrence(item.id, selectedOccurrenceDate)}
                  className="rounded-lg bg-[var(--rose-soft)]/80 px-2 py-1 text-[11px] font-medium text-[var(--rose)] hover:bg-[var(--rose-soft)] transition"
                >
                  仅删本次
                </button>
              </div>
            </div>
          )}

          {/* Compact Notion-style Property Table */}
          <div className="space-y-3 text-xs border-b border-[var(--border-warm)] pb-5">
            {/* Status */}
            <div className="grid grid-cols-[84px_1fr] items-start gap-2">
              <span className="pt-1 text-[var(--ink-muted)]">状态 Status</span>
              <div className="flex flex-wrap gap-1.5">
                {activeStatuses.map((st) => {
                  const selected = displayedStatusId === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() =>
                        void changeItemStatus(
                          item,
                          st.id,
                          item.recurrence ? effectiveOcc : undefined,
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium transition"
                      style={
                        selected
                          ? { backgroundColor: st.color, color: '#fff' }
                          : { backgroundColor: `${st.color}1A`, color: st.color }
                      }
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: selected ? '#fff' : st.color }}
                      />
                      {st.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Single Area (determines card pastel color) */}
            <div className="grid grid-cols-[84px_1fr] items-start gap-2">
              <span className="pt-1 inline-flex items-center gap-1 text-[var(--ink-muted)]">
                <Layers className="h-3.5 w-3.5" /> 领域 Area
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => void updateItem(item.id, { areaId: null })}
                  className={`rounded-full px-2.5 py-1 transition ${
                    !effectiveArea
                      ? 'bg-[var(--ink-primary)] text-[var(--bg-card)] font-medium'
                      : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
                  }`}
                >
                  无领域
                </button>
                {activeAreas.map((area) => {
                  const selected = effectiveArea?.id === area.id;
                  return (
                    <button
                      key={area.id}
                      type="button"
                      onClick={() => void updateItem(item.id, { areaId: area.id })}
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium transition"
                      style={
                        selected
                          ? { backgroundColor: area.color, color: '#fff' }
                          : {
                              backgroundColor: area.cardBgLight,
                              color: area.color,
                              border: `1px solid ${area.color}38`,
                            }
                      }
                    >
                      {area.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Project */}
            <div className="grid grid-cols-[84px_1fr] items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[var(--ink-muted)]">
                <FolderKanban className="h-3.5 w-3.5" /> 项目 Project
              </span>
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <select
                    value={item.projectId ?? ''}
                    onChange={(e) =>
                      void updateItem(item.id, { projectId: e.target.value || null })
                    }
                    className="flex-1 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-2.5 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="">空白（直接归属领域）</option>
                    {activeProjects.map((p) => {
                      const pArea = activeAreas.find((a) => a.id === p.areaId);
                      return (
                        <option key={p.id} value={p.id}>
                          {pArea ? `[${pArea.name}] ` : ''}
                          {p.name}
                        </option>
                      );
                    })}
                  </select>
                  <button
                    type="button"
                    onClick={() => setCreatingProject((v) => !v)}
                    className="rounded-xl bg-[var(--bg-subtle)] px-2 py-1.5 text-[var(--ink-secondary)] hover:text-[var(--accent)]"
                    title="快速新建项目"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
                {creatingProject && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleCreateInlineProject();
                      }}
                      placeholder="新项目名..."
                      className="flex-1 rounded-xl border border-[var(--accent)] bg-[var(--bg-card)] px-2.5 py-1 text-xs focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCreateInlineProject()}
                      className="rounded-xl bg-[var(--accent)] px-2.5 py-1 text-white font-medium"
                    >
                      创建
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* People / Delegated Assignee */}
            <div className="grid grid-cols-[84px_1fr] items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 ${
                  isDelegatedStatus ? 'font-semibold text-[var(--accent)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                <UserRoundCheck className="h-3.5 w-3.5" /> 交办人
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  list="drawer-assignee-list"
                  value={assigneeDraft}
                  onFocus={() => {
                    assigneeFocusedRef.current = true;
                    updateActiveEditingGuard();
                  }}
                  onCompositionStart={() => {
                    assigneeComposingRef.current = true;
                    if (assigneeTimerRef.current !== null) {
                      window.clearTimeout(assigneeTimerRef.current);
                      assigneeTimerRef.current = null;
                    }
                  }}
                  onCompositionEnd={(e) => {
                    assigneeComposingRef.current = false;
                    const val = e.currentTarget.value;
                    setAssigneeDraft(val);
                    assigneeDraftRef.current = val;
                    scheduleAssigneeCommit(item.id, val);
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAssigneeDraft(val);
                    assigneeDraftRef.current = val;
                    if (assigneeComposingRef.current) {
                      assigneeDirtyRef.current = true;
                      syncPendingIndicator();
                      return;
                    }
                    scheduleAssigneeCommit(item.id, val);
                  }}
                  onBlur={() => {
                    assigneeFocusedRef.current = false;
                    assigneeComposingRef.current = false;
                    flushBufferedFields(item.id);
                    updateActiveEditingGuard();
                  }}
                  placeholder="留空为本人，填写人名便于盯进度"
                  className={`flex-1 rounded-xl border px-2.5 py-1.5 text-xs focus:outline-none ${
                    isDelegatedStatus || assigneeDraft
                      ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)]/50 text-[var(--ink-primary)]'
                      : 'border-[var(--border-warm)] bg-[var(--bg-paper)] text-[var(--ink-primary)]'
                  }`}
                />
                <datalist id="drawer-assignee-list">
                  {assigneesHistory.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>
            </div>

            {/* Dates (Due & optional span Start) */}
            <div className="grid grid-cols-[84px_1fr] items-start gap-2">
              <span className="pt-1.5 inline-flex items-center gap-1 text-[var(--ink-muted)]">
                <Calendar className="h-3.5 w-3.5" /> 日期 Due
              </span>
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-[var(--ink-muted)]">开始（可选跨天）</span>
                    <input
                      type="date"
                      value={item.startDate ?? ''}
                      onChange={(e) => {
                        const val = e.target.value || null;
                        const patch: Partial<typeof item> = { startDate: val };
                        if (val && item.dueDate && val > item.dueDate) patch.dueDate = val;
                        void updateItem(item.id, patch);
                      }}
                      className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-2 py-1 text-xs text-[var(--ink-primary)]"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-[var(--ink-muted)]">截止日期</span>
                    <input
                      type="date"
                      value={item.dueDate ?? ''}
                      onChange={(e) => {
                        const val = e.target.value || null;
                        const patch: Partial<typeof item> = { dueDate: val };
                        if (val && (!item.startDate || item.startDate > val)) patch.startDate = val;
                        void updateItem(item.id, patch);
                      }}
                      className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-2 py-1 text-xs text-[var(--ink-primary)]"
                    />
                  </label>
                </div>
                <div className="flex gap-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => void updateItem(item.id, { startDate: today, dueDate: today })}
                    className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[var(--ink-secondary)] hover:text-[var(--accent)]"
                  >
                    今天
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const tmr = addDays(today, 1);
                      void updateItem(item.id, { startDate: tmr, dueDate: tmr });
                    }}
                    className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[var(--ink-secondary)] hover:text-[var(--accent)]"
                  >
                    明天
                  </button>
                  <button
                    type="button"
                    onClick={() => void updateItem(item.id, { startDate: null, dueDate: null })}
                    className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[var(--ink-muted)] hover:text-[var(--rose)]"
                  >
                    移入无日期
                  </button>
                </div>
              </div>
            </div>

            {/* Priority */}
            <div className="grid grid-cols-[84px_1fr] items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[var(--ink-muted)]">
                <Flag className="h-3.5 w-3.5" /> 优先级
              </span>
              <div className="flex gap-1.5">
                {PRIORITIES.map((p) => {
                  const selected = item.priority === p.value;
                  return (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => void updateItem(item.id, { priority: p.value })}
                      className="rounded-xl px-3 py-1 font-medium transition"
                      style={
                        selected
                          ? { backgroundColor: p.color, color: '#fff' }
                          : { backgroundColor: 'var(--bg-subtle)', color: p.color }
                      }
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Recurrence toggle row */}
            <div className="grid grid-cols-[84px_1fr] items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[var(--ink-muted)]">
                <Repeat className="h-3.5 w-3.5" /> 周期
              </span>
              <button
                type="button"
                onClick={() => setShowRecurrence((v) => !v)}
                className="w-fit rounded-xl bg-[var(--bg-subtle)] px-3 py-1 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition"
              >
                {item.recurrence ? formatRecurrenceSummary(item.recurrence) : '不重复 · 点击设置周期'}
              </button>
            </div>

            {showRecurrence && (
              <RecurrenceEditor
                value={item.recurrence}
                anchorDate={item.startDate ?? item.dueDate ?? today}
                onChange={(rule) => void updateItem(item.id, { recurrence: rule })}
              />
            )}
          </div>

          {/* Sub-Tasks */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
              <CheckSquare className="h-3.5 w-3.5 text-[var(--sage)]" />
              Sub-Tasks 子任务 ({itemSubtasks.filter((s) => s.isDone).length}/{itemSubtasks.length})
            </div>
            <div className="space-y-1.5">
              {itemSubtasks.map((sub) => (
                <div
                  key={sub.id}
                  className="group flex items-center gap-2 rounded-xl bg-[var(--bg-subtle)]/50 px-3 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() => void toggleSubtask(sub)}
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                      sub.isDone
                        ? 'border-[var(--sage)] bg-[var(--sage)] text-white'
                        : 'border-[var(--border-strong)] bg-[var(--bg-card)]'
                    }`}
                  >
                    {sub.isDone && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                  </button>
                  <span
                    className={`flex-1 text-sm ${
                      sub.isDone ? 'line-through text-[var(--ink-muted)]' : 'text-[var(--ink-primary)]'
                    }`}
                  >
                    {sub.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => void deleteSubtask(sub)}
                    className="opacity-60 hover:opacity-100 text-[var(--ink-muted)] hover:text-[var(--rose)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newSubtaskTitle.trim()) return;
                void addSubtask(item.id, newSubtaskTitle);
                setNewSubtaskTitle('');
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={newSubtaskTitle}
                onChange={(e) => setNewSubtaskTitle(e.target.value)}
                placeholder="+ 添加子任务，回车确认..."
                className="flex-1 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </form>
          </div>

          {/* WYSIWYG Markdown Notes (live auto-saved) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--ink-primary)]">
                任务描述与备注
              </span>
              <span className="text-[11px] text-[var(--ink-muted)]">
                粘贴 Markdown 自动所见即所得 · Ctrl+V 可贴图
              </span>
            </div>
            <MarkdownEditor
              key={item.id}
              value={item.notesMd}
              onChange={(md) => void updateItem(item.id, { notesMd: md })}
              onDirtyChange={setNotesPending}
              onFocusChange={(focused) => {
                notesFocusedRef.current = focused;
                updateActiveEditingGuard();
              }}
              flushRef={flushNotesRef}
              placeholder="直接写作或粘贴 Markdown（标题、加粗、清单、表格、代码块即刻所见即所得）..."
              minHeightClass="min-h-[160px]"
              onPasteFiles={(files) => void handleFiles(files)}
            />
          </div>

          {/* Quick Context Attachments: Voice Memo / Screenshot / Q&A Snippet / File */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
                <Paperclip className="h-3.5 w-3.5 text-[var(--accent)]" />
                关联内容与附件 ({itemAttachments.length})
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleToggleMemoRecording()}
                  className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium transition ${
                    recordingMemo
                      ? 'bg-[var(--rose)] text-white animate-pulse'
                      : 'bg-[var(--bg-subtle)] text-[var(--ink-primary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]'
                  }`}
                >
                  {recordingMemo ? <Square className="h-3 w-3 fill-current" /> : <Mic className="h-3.5 w-3.5" />}
                  {recordingMemo ? '停止并保存' : '录语音'}
                </button>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => imageInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  截图
                </button>
                <button
                  type="button"
                  onClick={() => setSnippetOpen((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium transition ${
                    snippetOpen
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  记问答
                </button>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {uploading ? '保存中...' : '文件'}
                </button>
              </div>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void handleFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void handleFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
            </div>

            {snippetOpen && (
              <div className="rounded-2xl border border-[var(--accent)]/40 bg-[var(--bg-paper)] p-3 space-y-2 text-xs">
                <textarea
                  rows={3}
                  value={snippetText}
                  onChange={(e) => setSnippetText(e.target.value)}
                  placeholder="粘贴工作笔记、AI 问答片段或聊天记录，自动带时间戳追加到本事项描述中..."
                  className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-2 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none resize-none"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSnippetOpen(false)}
                    className="rounded-lg px-2.5 py-1 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={!snippetText.trim()}
                    onClick={() => void handleAppendSnippet()}
                    className="rounded-lg bg-[var(--accent)] px-3 py-1 font-medium text-white disabled:opacity-40"
                  >
                    追加到事项
                  </button>
                </div>
              </div>
            )}

            {itemAttachments.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {itemAttachments.map((att) => {
                  const isImage = att.mimeType.startsWith('image/');
                  const isAudio = att.mimeType.startsWith('audio/') || /\.(m4a|mp3|wav|ogg|aac|webm)$/i.test(att.filename);
                  const url = blobUrls[att.sha256];
                  return (
                    <div
                      key={att.id}
                      className={`overflow-hidden rounded-2xl border border-[var(--border-warm)] bg-[var(--bg-paper)] ${
                        isAudio ? 'col-span-2' : ''
                      }`}
                    >
                      {isImage && url ? (
                        <img
                          src={url}
                          alt={att.filename}
                          onClick={() => setLightboxUrl(url)}
                          className="h-24 w-full cursor-zoom-in object-cover"
                        />
                      ) : isAudio && url ? (
                        <div className="flex items-center gap-2 bg-[var(--bg-subtle)]/45 px-2.5 py-2">
                          <FileAudio className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                          <audio controls src={url} className="h-8 flex-1 min-w-0" />
                        </div>
                      ) : (
                        <div className="flex h-16 items-center justify-center bg-[var(--bg-subtle)]/50 text-[var(--ink-muted)]">
                          <FileText className="h-6 w-6" />
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-[11px]">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-[var(--ink-primary)]">{att.filename}</p>
                          <p className="text-[var(--ink-muted)]">{formatBytes(att.sizeBytes)}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => void handleDownloadAttachment(att)}
                            className="rounded p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                          >
                            <Download className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteAttachment(att)}
                            className="rounded p-1 text-[var(--ink-muted)] hover:text-[var(--rose)]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recurring completion history */}
          {item.recurrence && itemLogs.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
                <History className="h-3.5 w-3.5 text-[var(--sage)]" />
                历史打卡 ({itemLogs.length} 次)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {itemLogs.slice(0, 12).map((log) => (
                  <span
                    key={log.id}
                    className="rounded-full bg-[var(--sage-soft)] px-2.5 py-0.5 text-xs text-[var(--sage)] tabular-nums"
                  >
                    ✓ {formatChineseDate(log.occurrenceDate, true)}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>

      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <img
            src={lightboxUrl}
            alt="附件预览"
            className="max-h-[90vh] max-w-[92vw] rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}
    </>
  );
};
