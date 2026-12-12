import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Clock,
  FolderKanban,
  RotateCcw,
  Search,
  Trash2,
  UserRoundCheck,
} from 'lucide-react';
import { formatChineseDate } from '@daybook/core';
import { useDayBook } from '../store/DayBookContext';

function formatDeletedTime(iso: string | null | undefined): string {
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

export const TrashView: React.FC = () => {
  const {
    deletedItems,
    deletedProjects,
    activeStatuses,
    activeAreas,
    projects,
    getEffectiveArea,
    restoreItem,
    permanentlyDeleteItem,
    restoreProject,
    permanentlyDeleteProject,
    restoreAllTrash,
    emptyTrash,
  } = useDayBook();

  const [search, setSearch] = useState('');

  const statusMap = useMemo(() => new Map(activeStatuses.map((s) => [s.id, s])), [activeStatuses]);
  const allProjectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return deletedItems;
    return deletedItems.filter((it) =>
      `${it.title} ${it.notesMd} ${it.assignee ?? ''}`.toLowerCase().includes(q),
    );
  }, [deletedItems, search]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return deletedProjects;
    return deletedProjects.filter((p) => `${p.name} ${p.notesMd}`.toLowerCase().includes(q));
  }, [deletedProjects, search]);

  const totalCount = deletedItems.length + deletedProjects.length;

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-20 md:pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-[var(--ink-primary)]">
            <Trash2 className="h-5 w-5 text-[var(--rose)]" />
            近期删除（回收站）
          </h1>
          <p className="text-xs text-[var(--ink-muted)]">
            所有删除操作均先进入这里，可随时一键撤销恢复，直到你主动彻底清除
          </p>
        </div>

        {totalCount > 0 && (
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => void restoreAllTrash()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--sage-soft)] px-3 py-1.5 font-medium text-[var(--sage)] hover:bg-[var(--sage)] hover:text-white transition"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              全部恢复 ({totalCount})
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`确定要彻底清空回收站里的 ${totalCount} 条记录吗？清空后将无法恢复。`)) {
                  void emptyTrash();
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--rose-soft)] px-3 py-1.5 font-medium text-[var(--rose)] hover:bg-[var(--rose)] hover:text-white transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
              清空回收站
            </button>
          </div>
        )}
      </div>

      {totalCount > 0 && (
        <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-3.5 py-2">
          <Search className="h-4 w-4 text-[var(--ink-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索已删除的事项或项目..."
            className="w-full bg-transparent text-xs text-[var(--ink-primary)] focus:outline-none"
          />
        </div>
      )}

      {totalCount === 0 ? (
        <div className="journal-card rounded-3xl py-16 text-center space-y-2">
          <Trash2 className="mx-auto h-9 w-9 text-[var(--ink-muted)] opacity-45" />
          <p className="text-sm font-semibold text-[var(--ink-secondary)]">回收站空空如也</p>
          <p className="text-xs text-[var(--ink-muted)]">
            误删任何任务或项目时，都可以随时到这里一键撤销恢复。
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Deleted Projects */}
          {filteredProjects.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="flex items-center gap-1.5 px-1 text-xs font-semibold text-[var(--ink-secondary)]">
                <FolderKanban className="h-3.5 w-3.5 text-[var(--rose)]" />
                已删除项目 ({filteredProjects.length})
              </h2>
              <div className="space-y-2">
                {filteredProjects.map((proj) => {
                  const area = activeAreas.find((a) => a.id === proj.areaId);
                  return (
                    <div
                      key={proj.id}
                      className="journal-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[var(--ink-muted)]">
                            项目
                          </span>
                          {area && (
                            <span
                              className="rounded-full px-2 py-0.5 font-medium"
                              style={{ backgroundColor: area.cardBgLight, color: area.color }}
                            >
                              {area.name}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 text-[var(--ink-muted)] tabular-nums">
                            <Clock className="h-3 w-3" /> 删除于 {formatDeletedTime(proj.deletedAt)}
                          </span>
                        </div>
                        <p
                          title={proj.name}
                          className="truncate text-sm font-semibold text-[var(--ink-primary)] line-through opacity-80"
                        >
                          {proj.name}
                        </p>
                        {proj.notesMd.trim() && (
                          <p className="line-clamp-1 text-xs text-[var(--ink-muted)]">
                            {proj.notesMd}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => void restoreProject(proj.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-[var(--sage)] px-3 py-1.5 font-medium text-white hover:opacity-90 transition"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> 撤销删除
                        </button>
                        <button
                          type="button"
                          onClick={() => void permanentlyDeleteProject(proj.id)}
                          className="rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[var(--ink-muted)] hover:bg-[var(--rose-soft)] hover:text-[var(--rose)]"
                        >
                          彻底清除
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Deleted Items */}
          {filteredItems.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="px-1 text-xs font-semibold text-[var(--ink-secondary)]">
                已删除事项 ({filteredItems.length})
              </h2>
              <div className="space-y-2">
                {filteredItems.map((item) => {
                  const area = getEffectiveArea(item);
                  const status = statusMap.get(item.statusId);
                  const project = item.projectId ? allProjectMap.get(item.projectId) : null;
                  return (
                    <div
                      key={item.id}
                      className="journal-card flex flex-wrap items-start justify-between gap-3 rounded-2xl p-4"
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          {status && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium"
                              style={{ backgroundColor: `${status.color}1C`, color: status.color }}
                            >
                              {status.name}
                            </span>
                          )}
                          {area && (
                            <span
                              className="rounded-full px-2 py-0.5 font-medium"
                              style={{ backgroundColor: area.cardBgLight, color: area.color }}
                            >
                              {area.name}
                            </span>
                          )}
                          {project && (
                            <span className="inline-flex items-center gap-1 text-[var(--ink-muted)]">
                              <FolderKanban className="h-3 w-3" /> {project.name}
                            </span>
                          )}
                          {item.assignee && (
                            <span className="inline-flex items-center gap-1 text-[var(--accent)]">
                              <UserRoundCheck className="h-3 w-3" /> {item.assignee}
                            </span>
                          )}
                          {item.dueDate && (
                            <span className="inline-flex items-center gap-1 text-[var(--ink-muted)] tabular-nums">
                              <Calendar className="h-3 w-3" /> {formatChineseDate(item.dueDate, true)}
                            </span>
                          )}
                        </div>

                        <p
                          title={item.title || '未命名事项'}
                          className="truncate text-sm font-semibold text-[var(--ink-primary)] line-through opacity-80"
                        >
                          {item.title || '未命名事项'}
                        </p>

                        {item.notesMd.trim() && (
                          <p className="line-clamp-2 text-xs text-[var(--ink-secondary)]">
                            {item.notesMd}
                          </p>
                        )}

                        <p className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)] tabular-nums">
                          <Clock className="h-3 w-3" /> 删除于：{formatDeletedTime(item.deletedAt)}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => void restoreItem(item.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-[var(--sage)] px-3 py-1.5 font-medium text-white hover:opacity-90 transition"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> 撤销删除
                        </button>
                        <button
                          type="button"
                          onClick={() => void permanentlyDeleteItem(item.id)}
                          className="rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[var(--ink-muted)] hover:bg-[var(--rose-soft)] hover:text-[var(--rose)]"
                        >
                          彻底清除
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
