import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  FolderKanban,
  Paperclip,
  Pencil,
  Repeat,
  Search,
  Trash2,
  UserRoundCheck,
} from 'lucide-react';
import { formatChineseDate, formatRecurrenceSummary, isItemDone } from '@daybook/core';
import { MarkdownView } from '../components/MarkdownView';
import { useDayBook } from '../store/DayBookContext';

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  return d.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ArchiveView: React.FC = () => {
  const {
    archivedItems,
    archivedProjects,
    activeItems,
    activeStatuses,
    activeAreas,
    projects,
    subtasks,
    attachments,
    getEffectiveArea,
    getAreaCardSurface,
    openItemDrawer,
    unarchiveItem,
    deleteItem,
    unarchiveProject,
    deleteProject,
    archiveAllDoneItems,
  } = useDayBook();

  const [scope, setScope] = useState<'all' | 'items' | 'projects'>('all');
  const [search, setSearch] = useState('');
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);

  const statusMap = useMemo(() => new Map(activeStatuses.map((s) => [s.id, s])), [activeStatuses]);
  const allProjectMap = useMemo(
    () => new Map(projects.filter((p) => !p.deletedAt).map((p) => [p.id, p])),
    [projects],
  );

  const doneActiveCount = useMemo(
    () => activeItems.filter((it) => !it.recurrence && isItemDone(it, statusMap)).length,
    [activeItems, statusMap],
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return archivedItems.filter((it) => {
      if (selectedAreaId && getEffectiveArea(it)?.id !== selectedAreaId) return false;
      if (q) {
        const hay = `${it.title} ${it.notesMd} ${it.assignee ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [archivedItems, getEffectiveArea, search, selectedAreaId]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return archivedProjects.filter((p) => {
      if (selectedAreaId && p.areaId !== selectedAreaId) return false;
      if (q) {
        const hay = `${p.name} ${p.notesMd}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [archivedProjects, search, selectedAreaId]);

  const totalShown =
    (scope === 'projects' ? 0 : filteredItems.length) +
    (scope === 'items' ? 0 : filteredProjects.length);

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-20 md:pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-[var(--ink-primary)]">
            <Archive className="h-5 w-5 text-[var(--sage)]" />
            归档资料（PARA Archive）
          </h1>
          <p className="text-xs text-[var(--ink-muted)]">
            沉淀已完结的事项与项目，完整保留备注、子任务与交付细节，随时可查阅或取消归档
          </p>
        </div>

        {doneActiveCount > 0 && (
          <button
            type="button"
            onClick={() => void archiveAllDoneItems()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--sage)] px-3.5 py-2 text-xs font-medium text-white hover:opacity-90 transition"
          >
            <Archive className="h-3.5 w-3.5" />
            一键归档当前已完成事项 ({doneActiveCount})
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="journal-card rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex rounded-xl bg-[var(--bg-subtle)] p-0.5 text-xs font-medium">
            {[
              { id: 'all', label: `全部 (${archivedItems.length + archivedProjects.length})` },
              { id: 'items', label: `归档事项 (${archivedItems.length})` },
              { id: 'projects', label: `归档项目 (${archivedProjects.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setScope(t.id as 'all' | 'items' | 'projects')}
                className={`rounded-lg px-3 py-1 transition ${
                  scope === t.id
                    ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-xs'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-1 min-w-[200px] max-w-xs items-center gap-2 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索归档标题、备注或交办人..."
              className="w-full bg-transparent text-xs text-[var(--ink-primary)] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => setSelectedAreaId(null)}
            className={`rounded-full px-3 py-1 font-medium transition ${
              selectedAreaId === null
                ? 'bg-[var(--ink-primary)] text-[var(--bg-card)]'
                : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
            }`}
          >
            全部领域
          </button>
          {activeAreas.map((area) => {
            const active = selectedAreaId === area.id;
            return (
              <button
                key={area.id}
                type="button"
                onClick={() => setSelectedAreaId(active ? null : area.id)}
                className="rounded-full px-3 py-1 font-medium transition"
                style={
                  active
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

      {totalShown === 0 && (
        <div className="journal-card rounded-3xl py-16 text-center space-y-2">
          <Archive className="mx-auto h-9 w-9 text-[var(--ink-muted)] opacity-50" />
          <p className="text-sm font-semibold text-[var(--ink-secondary)]">暂无归档记录</p>
          <p className="text-xs text-[var(--ink-muted)]">
            右键任意事项卡片选择「归档」，或在项目完结后点击归档，即可在这里详细沉淀查看。
          </p>
        </div>
      )}

      {/* Archived Projects (Detailed) */}
      {scope !== 'items' && filteredProjects.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-1.5 px-1 text-xs font-semibold text-[var(--ink-secondary)]">
            <FolderKanban className="h-3.5 w-3.5 text-[var(--sage)]" />
            已归档项目 ({filteredProjects.length})
          </h2>

          <div className="space-y-3">
            {filteredProjects.map((proj) => {
              const area = activeAreas.find((a) => a.id === proj.areaId) ?? null;
              const surface = getAreaCardSurface(area);
              const linkedItems = [...archivedItems, ...activeItems].filter(
                (i) => i.projectId === proj.id,
              );
              const doneCnt = linkedItems.filter((i) => isItemDone(i, statusMap)).length;

              return (
                <article
                  key={proj.id}
                  style={{ backgroundColor: surface.bg, borderColor: surface.border }}
                  className="rounded-3xl border p-5 space-y-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        {area && (
                          <span
                            className="rounded-full bg-[var(--bg-card)]/90 px-2.5 py-0.5 font-semibold"
                            style={{ color: area.color }}
                          >
                            {area.name}
                          </span>
                        )}
                        <span className="rounded-full bg-[var(--sage-soft)] px-2.5 py-0.5 font-medium text-[var(--sage)]">
                          已归档项目
                        </span>
                        {proj.targetDate && (
                          <span className="inline-flex items-center gap-1 text-[var(--ink-secondary)] tabular-nums">
                            <Calendar className="h-3 w-3" /> 目标日：{proj.targetDate}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-[var(--ink-muted)] tabular-nums">
                          <Clock className="h-3 w-3" /> 归档于：{formatTimestamp(proj.archivedAt ?? proj.updatedAt)}
                        </span>
                      </div>
                      <h3 title={proj.name} className="truncate text-base font-bold text-[var(--ink-primary)]">
                        {proj.name}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => void unarchiveProject(proj)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-card)]/90 border border-[var(--border-warm)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition"
                      >
                        <ArchiveRestore className="h-3.5 w-3.5" /> 恢复推进
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteProject(proj)}
                        className="rounded-xl p-1.5 text-[var(--ink-muted)] hover:bg-[var(--rose-soft)] hover:text-[var(--rose)]"
                        title="移入回收站"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {proj.notesMd.trim() && (
                    <div className="rounded-2xl bg-[var(--bg-card)]/85 border border-[var(--border-warm)]/70 p-3.5">
                      <MarkdownView content={proj.notesMd} />
                    </div>
                  )}

                  {linkedItems.length > 0 && (
                    <div className="space-y-1.5 text-xs">
                      <div className="text-[11px] font-medium text-[var(--ink-muted)]">
                        关联事项 ({doneCnt}/{linkedItems.length} 已完成)
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {linkedItems.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => openItemDrawer(it.id)}
                            className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-card)]/85 px-2.5 py-1 text-[var(--ink-primary)] hover:text-[var(--accent)]"
                          >
                            <CheckCircle2 className="h-3 w-3 text-[var(--sage)]" />
                            <span>{it.title || '未命名事项'}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Archived Items (Full Detailed View) */}
      {scope !== 'projects' && filteredItems.length > 0 && (
        <section className="space-y-3">
          <h2 className="flex items-center gap-1.5 px-1 text-xs font-semibold text-[var(--ink-secondary)]">
            <Archive className="h-3.5 w-3.5 text-[var(--accent)]" />
            已归档事项明细 ({filteredItems.length})
          </h2>

          <div className="space-y-3.5">
            {filteredItems.map((item) => {
              const area = getEffectiveArea(item);
              const surface = getAreaCardSurface(area);
              const status = statusMap.get(item.statusId);
              const project = item.projectId ? allProjectMap.get(item.projectId) ?? null : null;
              const itemSubs = subtasks
                .filter((s) => !s.deletedAt && s.itemId === item.id)
                .sort((a, b) => a.sortOrder - b.sortOrder);
              const itemAtts = attachments.filter((a) => !a.deletedAt && a.itemId === item.id);

              return (
                <article
                  key={item.id}
                  style={{ backgroundColor: surface.bg, borderColor: surface.border }}
                  className="rounded-3xl border p-5 space-y-3.5 shadow-[0_1px_4px_rgba(64,48,32,0.04)]"
                >
                  {/* Card header */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        {status && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium"
                            style={{ backgroundColor: `${status.color}20`, color: status.color }}
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: status.color }}
                            />
                            {status.name}
                          </span>
                        )}
                        {area && (
                          <span
                            className="rounded-full bg-[var(--bg-card)]/90 px-2.5 py-0.5 font-semibold"
                            style={{ color: area.color }}
                          >
                            {area.name}
                          </span>
                        )}
                        {project && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-card)]/85 px-2.5 py-0.5 text-[var(--ink-secondary)]">
                            <FolderKanban className="h-3 w-3" /> {project.name}
                          </span>
                        )}
                        {item.assignee && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-medium text-[var(--accent)]">
                            <UserRoundCheck className="h-3 w-3" /> 交办：{item.assignee}
                          </span>
                        )}
                      </div>

                      <h3
                        title={item.title || '未命名事项'}
                        className="truncate text-base font-bold text-[var(--ink-primary)]"
                      >
                        {item.title || '未命名事项'}
                      </h3>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => openItemDrawer(item.id)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-card)]/85 border border-[var(--border-warm)] px-2.5 py-1.5 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      >
                        <Pencil className="h-3.5 w-3.5" /> 详情
                      </button>
                      <button
                        type="button"
                        onClick={() => void unarchiveItem(item.id)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-card)]/95 border border-[var(--border-warm)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition"
                      >
                        <ArchiveRestore className="h-3.5 w-3.5" /> 取消归档
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteItem(item.id)}
                        className="rounded-xl p-1.5 text-[var(--ink-muted)] hover:bg-[var(--rose-soft)] hover:text-[var(--rose)]"
                        title="移入回收站"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Detailed timeline metadata strip */}
                  <div className="flex flex-wrap gap-x-5 gap-y-1.5 rounded-2xl bg-[var(--bg-card)]/75 px-3.5 py-2 text-[11.5px] text-[var(--ink-secondary)] tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
                      原排期：
                      {item.startDate && item.dueDate && item.startDate !== item.dueDate
                        ? `${item.startDate} ~ ${item.dueDate}`
                        : item.dueDate
                          ? formatChineseDate(item.dueDate, true)
                          : item.startDate
                            ? formatChineseDate(item.startDate, true)
                            : '无日期'}
                    </span>
                    {item.recurrence && (
                      <span className="inline-flex items-center gap-1">
                        <Repeat className="h-3.5 w-3.5 text-[var(--sage)]" />
                        周期：{formatRecurrenceSummary(item.recurrence)}
                      </span>
                    )}
                    {item.completedAt && (
                      <span className="inline-flex items-center gap-1 text-[var(--sage)]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        完成于：{formatTimestamp(item.completedAt)}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 text-[var(--ink-muted)]">
                      <Clock className="h-3.5 w-3.5" />
                      归档于：{formatTimestamp(item.archivedAt)}
                    </span>
                  </div>

                  {/* Full Markdown notes */}
                  {item.notesMd.trim() && (
                    <div className="rounded-2xl bg-[var(--bg-card)]/90 border border-[var(--border-warm)]/80 p-3.5">
                      <MarkdownView content={item.notesMd} />
                    </div>
                  )}

                  {/* Full Subtask list */}
                  {itemSubs.length > 0 && (
                    <div className="space-y-1.5 rounded-2xl bg-[var(--bg-card)]/75 p-3">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink-secondary)]">
                        <CheckSquare className="h-3.5 w-3.5 text-[var(--sage)]" />
                        子任务明细 ({itemSubs.filter((s) => s.isDone).length}/{itemSubs.length})
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                        {itemSubs.map((sub) => (
                          <div
                            key={sub.id}
                            className={`flex items-center gap-1.5 ${
                              sub.isDone ? 'text-[var(--ink-muted)] line-through' : 'text-[var(--ink-primary)]'
                            }`}
                          >
                            <span>{sub.isDone ? '☑' : '☐'}</span>
                            <span className="truncate">{sub.title}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Attachments summary */}
                  {itemAtts.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
                      <Paperclip className="h-3.5 w-3.5 text-[var(--accent)]" />
                      {itemAtts.map((att) => (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() => openItemDrawer(item.id)}
                          className="rounded-full bg-[var(--bg-card)]/90 border border-[var(--border-warm)] px-2.5 py-0.5 text-[11px] hover:border-[var(--accent)]"
                        >
                          {att.filename}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
