import React, { useMemo, useState } from 'react';
import {
  FileAudio,
  FileImage,
  FileText,
  Link2,
  Loader2,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { STATUS_IDS, isItemDone } from '@daybook/core';
import { analyzeCapture, base64ToFile } from '../ai/voiceCapture';
import type { NativeSharedPayload } from '../storage/adapter';
import { useDayBook } from '../store/DayBookContext';

interface ShareAttachSheetProps {
  shared: NativeSharedPayload | null;
  onClose: () => void;
}

export const ShareAttachSheet: React.FC<ShareAttachSheetProps> = ({ shared, onClose }) => {
  const {
    today,
    settings,
    activeItems,
    activeStatuses,
    activeAreas,
    activeProjects,
    updateItem,
    createItem,
    addAttachment,
    openItemDrawer,
    showToast,
  } = useDayBook();

  const [mode, setMode] = useState<'attach' | 'create'>('attach');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  const statusMap = useMemo(() => new Map(activeStatuses.map((s) => [s.id, s])), [activeStatuses]);

  const candidateItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeItems
      .filter((it) => !isItemDone(it, statusMap))
      .filter((it) => {
        if (!q) return true;
        return `${it.title} ${it.notesMd} ${it.assignee ?? ''}`.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const da = a.dueDate ?? a.nextOccurrenceDate ?? '9999-12-31';
        const db = b.dueDate ?? b.nextOccurrenceDate ?? '9999-12-31';
        if (da !== db) return da.localeCompare(db);
        return b.updatedAt.localeCompare(a.updatedAt);
      })
      .slice(0, 12);
  }, [activeItems, search, statusMap]);

  if (!shared) return null;

  const sharedFiles = shared.files ?? [];
  const sharedText = [shared.subject, shared.text].filter(Boolean).join('\n').trim();

  const formatNoteAppend = (existing: string, snippet: string): string => {
    const stamp = new Date().toLocaleString('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const quoted = snippet
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n');
    const block = `**📎 关联片段（${stamp}）**\n${quoted}`;
    return existing.trim() ? `${existing.trim()}\n\n${block}` : block;
  };

  const attachFilesToItem = async (itemId: string) => {
    for (const f of sharedFiles) {
      const file = base64ToFile(f.base64, f.filename || `shared-${Date.now()}`, f.mimeType);
      await addAttachment(itemId, file);
    }
  };

  const handleAttachToExisting = async (itemId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const target = activeItems.find((i) => i.id === itemId);
      if (!target) return;
      if (sharedText) {
        await updateItem(itemId, {
          notesMd: formatNoteAppend(target.notesMd, sharedText),
        });
      }
      await attachFilesToItem(itemId);
      showToast(`✓ 已关联内容到「${target.title || '事项'}」`, {
        undoLabel: '查看',
        onUndo: () => openItemDrawer(itemId, null, true),
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleCreateNewWithShared = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await analyzeCapture({
        text: sharedText || sharedFiles[0]?.filename || '分享关联内容',
        today,
        areas: activeAreas,
        projects: activeProjects,
        settings,
      });
      const notesMd = sharedText
        ? formatNoteAppend('', sharedText)
        : res.parsed.notesMd;
      const created = await createItem({
        title: res.parsed.title,
        notesMd,
        statusId: res.parsed.assignee ? STATUS_IDS.DELEGATED : res.parsed.statusId,
        priority: res.parsed.priority,
        assignee: res.parsed.assignee,
        areaId: res.parsed.areaId,
        projectId: res.parsed.projectId,
        startDate: res.parsed.startDate,
        dueDate: res.parsed.dueDate,
        recurrence: res.parsed.recurrence,
      });
      await attachFilesToItem(created.id);
      showToast(`✓ 已新建待办「${created.title}」并关联分享内容`, {
        undoLabel: '查看',
        onUndo: () => openItemDrawer(created.id, null, true),
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border border-[var(--border-warm)] bg-[var(--bg-card)] shadow-2xl p-5 safe-bottom space-y-4 max-h-[88vh] flex flex-col"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Link2 className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[var(--ink-primary)]">快捷关联到派序待办</h2>
              <p className="text-[11px] text-[var(--ink-muted)]">
                将笔记、问答、截图或录音一键挂到已有事项，或直接新建
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Shared Content Preview */}
        <div className="rounded-2xl border border-[var(--border-warm)] bg-[var(--bg-paper)] p-3 space-y-2 text-xs max-h-36 overflow-y-auto">
          {sharedText && (
            <p className="whitespace-pre-wrap text-[var(--ink-primary)] line-clamp-4">
              {sharedText}
            </p>
          )}
          {sharedFiles.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {sharedFiles.map((f, idx) => {
                const Icon = f.mimeType.startsWith('image/')
                  ? FileImage
                  : f.mimeType.startsWith('audio/')
                    ? FileAudio
                    : FileText;
                return (
                  <span
                    key={`${f.filename}-${idx}`}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-primary)]"
                  >
                    <Icon className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span className="max-w-[180px] truncate">{f.filename}</span>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* Mode switcher */}
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[var(--bg-subtle)] p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setMode('attach')}
            className={`rounded-xl py-1.5 transition ${
              mode === 'attach'
                ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-2xs'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            追加到已有待办
          </button>
          <button
            type="button"
            onClick={() => setMode('create')}
            className={`rounded-xl py-1.5 transition ${
              mode === 'create'
                ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-2xs'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            新建一条待办
          </button>
        </div>

        {mode === 'attach' ? (
          <div className="flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden">
            <div className="flex items-center gap-2 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-1.5">
              <Search className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索要关联的待办事项..."
                className="w-full bg-transparent text-xs text-[var(--ink-primary)] focus:outline-none"
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5 max-h-64">
              {candidateItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border-warm)] py-8 text-center text-xs text-[var(--ink-muted)]">
                  没有匹配的活跃待办，可切换到「新建一条待办」
                </div>
              ) : (
                candidateItems.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAttachToExisting(it.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-2xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3.5 py-2.5 text-left hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/30 transition"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[var(--ink-primary)]">
                        {it.title || '未命名事项'}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                        {it.dueDate ?? it.nextOccurrenceDate ?? '收件箱（无日期）'}
                        {it.assignee ? ` · 交办 ${it.assignee}` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-lg bg-[var(--accent-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--accent)]">
                      挂入
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3 text-center py-3">
            <p className="text-xs text-[var(--ink-secondary)]">
              将自动识别文本中的日期或周期（无日期则自动放入收件箱），并附带全部截图/录音附件。
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreateNewWithShared()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <Plus className="h-3.5 w-3.5" />
              立即智能新建并关联
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
