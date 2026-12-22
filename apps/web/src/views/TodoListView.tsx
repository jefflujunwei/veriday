import React, { useMemo, useState } from 'react';
import {
  Archive,
  Calendar,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  FolderKanban,
  Layers,
  List,
  Palette,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  AREA_COLOR_PRESETS,
  STATUS_IDS,
  addDays,
  diffDays,
  getCurrentCycleCompletionLog,
  isItemDone,
  type Area,
  type Item,
  type Priority,
  type Project,
  type ProjectStatus,
} from '@daybook/core';
import { AreaColorPalette } from '../components/AreaColorPalette';
import { ItemRow } from '../components/ItemRow';
import { MarkdownEditor } from '../components/MarkdownEditor';
import { QuickAddBar } from '../components/QuickAddBar';
import { useDayBook } from '../store/DayBookContext';

type ViewMode = 'timeline' | 'projects';

const PROJECT_STATUS_META: Record<ProjectStatus, { label: string; color: string }> = {
  planned: { label: '计划中', color: '#8C8275' },
  active: { label: '推进中', color: '#4B7296' },
  on_hold: { label: '暂搁置', color: '#B07B2F' },
  completed: { label: '已完成', color: '#0E8B67' },
};

interface TimeBucket {
  id: string;
  label: string;
  accentClass: string;
  items: Item[];
}

export const TodoListView: React.FC = () => {
  const {
    today,
    activeItems,
    activeStatuses,
    activeAreas,
    activeProjects,
    archivedProjects,
    completionLogs,
    getEffectiveArea,
    getAreaCardSurface,
    openNewItemDrawer,
    upsertArea,
    upsertProject,
    archiveProject,
    unarchiveProject,
    deleteProject,
    archiveAllDoneItems,
    setTextEditingActive,
    showToast,
  } = useDayBook();

  const [viewMode, setViewMode] = useState<ViewMode>('timeline');
  const [groupByTime, setGroupByTime] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);
  const [selectedPriority, setSelectedPriority] = useState<Priority | 'all'>('all');
  const [showCompleted, setShowCompleted] = useState(true);

  // Project hierarchy state (merged from AreasProjectsView)
  const [projectTab, setProjectTab] = useState<'active' | 'archived'>('active');
  const [expandedProjectIds, setExpandedProjectIds] = useState<Record<string, boolean>>({});
  const [standaloneExpanded, setStandaloneExpanded] = useState(true);
  const [collapsedBuckets, setCollapsedBuckets] = useState<Record<string, boolean>>({});

  // Inline create / edit Area & Project forms
  const [addingArea, setAddingArea] = useState(false);
  const [newAreaName, setNewAreaName] = useState('');
  const [newAreaPalette, setNewAreaPalette] = useState(() => ({
    color: AREA_COLOR_PRESETS[0].color,
    cardBgLight: AREA_COLOR_PRESETS[0].cardBgLight,
    cardBgDark: AREA_COLOR_PRESETS[0].cardBgDark,
  }));
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);
  const [editingAreaName, setEditingAreaName] = useState('');

  const [addingProject, setAddingProject] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjAreaId, setNewProjAreaId] = useState<string>('');
  const [newProjTarget, setNewProjTarget] = useState('');

  const statusMap = useMemo(() => new Map(activeStatuses.map((s) => [s.id, s])), [activeStatuses]);

  const isEffDone = (item: Item): boolean =>
    item.recurrence
      ? Boolean(getCurrentCycleCompletionLog(item, completionLogs, today))
      : isItemDone(item, statusMap);

  const getItemSortDate = (item: Item): string | null =>
    item.recurrence ? item.nextOccurrenceDate : item.dueDate ?? item.startDate;

  const doneCount = useMemo(
    () => activeItems.filter((it) => !it.recurrence && isItemDone(it, statusMap)).length,
    [activeItems, statusMap],
  );

  // Shared filtered & chronologically sorted items
  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeItems
      .filter((item) => {
        if (!showCompleted && isEffDone(item)) return false;
        if (selectedAreaId && getEffectiveArea(item)?.id !== selectedAreaId) return false;
        if (selectedPriority !== 'all' && item.priority !== selectedPriority) return false;
        if (q) {
          const hay = `${item.title} ${item.notesMd} ${item.assignee ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const doneA = isEffDone(a) ? 1 : 0;
        const doneB = isEffDone(b) ? 1 : 0;
        if (doneA !== doneB) return doneA - doneB;
        const da = getItemSortDate(a) ?? '9999-12-31';
        const db = getItemSortDate(b) ?? '9999-12-31';
        if (da !== db) return da.localeCompare(db);
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [activeItems, completionLogs, getEffectiveArea, search, selectedAreaId, selectedPriority, showCompleted, statusMap, today]);

  // Mode 1: Chronological time buckets
  const timeBuckets = useMemo<TimeBucket[]>(() => {
    const tomorrow = addDays(today, 1);
    const weekEnd = addDays(today, 7);

    const overdue: Item[] = [];
    const todayList: Item[] = [];
    const tomorrowList: Item[] = [];
    const thisWeek: Item[] = [];
    const later: Item[] = [];
    const undated: Item[] = [];
    const doneList: Item[] = [];

    for (const item of filteredItems) {
      if (isEffDone(item)) {
        doneList.push(item);
        continue;
      }
      const d = getItemSortDate(item);
      if (!d) {
        undated.push(item);
      } else if (d < today) {
        overdue.push(item);
      } else if (d === today) {
        todayList.push(item);
      } else if (d === tomorrow) {
        tomorrowList.push(item);
      } else if (d <= weekEnd) {
        thisWeek.push(item);
      } else {
        later.push(item);
      }
    }

    const buckets: TimeBucket[] = [
      { id: 'overdue', label: '已逾期', accentClass: 'text-[var(--rose)]', items: overdue },
      { id: 'today', label: '今天', accentClass: 'text-[var(--accent)]', items: todayList },
      { id: 'tomorrow', label: '明天', accentClass: 'text-[var(--amber)]', items: tomorrowList },
      { id: 'week', label: '未来 7 天', accentClass: 'text-[var(--ink-primary)]', items: thisWeek },
      { id: 'later', label: '更晚排期', accentClass: 'text-[var(--ink-secondary)]', items: later },
      { id: 'undated', label: '无日期收件箱', accentClass: 'text-[var(--ink-muted)]', items: undated },
      { id: 'done', label: '已完成', accentClass: 'text-[var(--sage)]', items: doneList },
    ];
    return buckets.filter((b) => b.items.length > 0);
  }, [filteredItems, today, completionLogs, statusMap]);

  // Mode 2: Projects filtered by active/archived tab, Area, and search
  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    const source = projectTab === 'archived' ? archivedProjects : activeProjects;
    return source.filter((p) => {
      if (selectedAreaId && p.areaId !== selectedAreaId) return false;
      if (q) {
        const projMatches = `${p.name} ${p.notesMd}`.toLowerCase().includes(q);
        const hasMatchingChild = filteredItems.some((it) => it.projectId === p.id);
        if (!projMatches && !hasMatchingChild) return false;
      }
      return true;
    });
  }, [activeProjects, archivedProjects, filteredItems, projectTab, search, selectedAreaId]);

  const itemsByProjectId = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const it of filteredItems) {
      if (!it.projectId) continue;
      const list = map.get(it.projectId) ?? [];
      list.push(it);
      map.set(it.projectId, list);
    }
    return map;
  }, [filteredItems]);

  const standaloneItems = useMemo(
    () => filteredItems.filter((it) => !it.projectId),
    [filteredItems],
  );

  const isProjectExpanded = (projId: string): boolean => {
    if (projId in expandedProjectIds) return expandedProjectIds[projId];
    return projectTab === 'active';
  };

  const toggleProjectExpand = (projId: string) => {
    const cur = isProjectExpanded(projId);
    setExpandedProjectIds((prev) => ({ ...prev, [projId]: !cur }));
  };

  const expandOrCollapseAllProjects = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    for (const p of filteredProjects) {
      next[p.id] = expand;
    }
    setExpandedProjectIds(next);
    setStandaloneExpanded(expand);
  };

  const handleCreateArea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAreaName.trim()) return;
    await upsertArea({
      name: newAreaName.trim(),
      color: newAreaPalette.color,
      cardBgLight: newAreaPalette.cardBgLight,
      cardBgDark: newAreaPalette.cardBgDark,
    });
    showToast(`已新建领域「${newAreaName.trim()}」`);
    setNewAreaName('');
    setAddingArea(false);
  };

  const openAreaColorEditor = (area: Area) => {
    if (editingAreaId === area.id) {
      setEditingAreaId(null);
      return;
    }
    setEditingAreaId(area.id);
    setEditingAreaName(area.name);
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim()) return;
    const created = await upsertProject({
      name: newProjName.trim(),
      areaId: newProjAreaId || selectedAreaId || null,
      targetDate: newProjTarget || null,
      status: 'active',
    });
    setNewProjName('');
    setNewProjTarget('');
    setAddingProject(false);
    setExpandedProjectIds((prev) => ({ ...prev, [created.id]: true }));
  };

  const renderProjectCard = (proj: Project) => {
    const area = activeAreas.find((a) => a.id === proj.areaId) ?? null;
    const surface = getAreaCardSurface(area);
    const allProjItems = activeItems.filter((it) => it.projectId === proj.id);
    const visibleProjItems = itemsByProjectId.get(proj.id) ?? [];
    const doneCnt = allProjItems.filter((it) => isEffDone(it)).length;
    const pct = allProjItems.length ? Math.round((doneCnt / allProjItems.length) * 100) : 0;
    const expanded = isProjectExpanded(proj.id);
    const meta = PROJECT_STATUS_META[proj.status];
    const daysLeft = proj.targetDate ? diffDays(today, proj.targetDate) : null;

    return (
      <article
        key={proj.id}
        style={{ backgroundColor: surface.bg, borderColor: surface.border }}
        className="rounded-2xl border transition-shadow hover:shadow-xs overflow-hidden"
      >
        {/* Project Header Row (click to expand / collapse) */}
        <div
          onClick={() => toggleProjectExpand(proj.id)}
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 cursor-pointer select-none"
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-card)]/85 text-[var(--ink-secondary)]">
              {expanded ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </span>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3
                  title={proj.name}
                  className="truncate max-w-full text-[15px] font-bold text-[var(--ink-primary)]"
                >
                  {proj.name}
                </h3>
                {area && (
                  <span
                    className="shrink-0 rounded-full bg-[var(--bg-card)]/90 px-2 py-0.5 text-[10.5px] font-semibold"
                    style={{ color: area.color }}
                  >
                    {area.name}
                  </span>
                )}
                <select
                  value={proj.status}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) =>
                    void upsertProject({
                      ...proj,
                      status: e.target.value as ProjectStatus,
                    })
                  }
                  className="shrink-0 rounded-full bg-[var(--bg-card)]/85 px-2 py-0.5 text-[10.5px] font-medium focus:outline-none"
                  style={{ color: meta.color }}
                >
                  <option value="planned">计划中</option>
                  <option value="active">推进中</option>
                  <option value="on_hold">暂搁置</option>
                  <option value="completed">已完成</option>
                </select>
                {proj.targetDate && (
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium tabular-nums ${
                      daysLeft !== null && daysLeft < 0 && proj.status !== 'completed'
                        ? 'bg-[var(--rose-soft)] text-[var(--rose)]'
                        : 'bg-[var(--bg-card)]/80 text-[var(--ink-secondary)]'
                    }`}
                  >
                    <Calendar className="h-3 w-3" />
                    {proj.targetDate}
                    {daysLeft !== null && proj.status !== 'completed'
                      ? daysLeft < 0
                        ? ` · 超${-daysLeft}天`
                        : daysLeft === 0
                          ? ' · 今日'
                          : ` · 剩${daysLeft}天`
                      : ''}
                  </span>
                )}
              </div>

              {/* Compact progress bar */}
              <div className="flex items-center gap-2.5 max-w-xs">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-card)]/85">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${pct}%`, backgroundColor: surface.accent }}
                  />
                </div>
                <span className="text-[11px] font-medium text-[var(--ink-secondary)] tabular-nums shrink-0">
                  {doneCnt}/{allProjItems.length} ({pct}%)
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1 text-xs">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpandedProjectIds((prev) => ({ ...prev, [proj.id]: true }));
                void openNewItemDrawer({
                  startDate: today,
                  dueDate: today,
                  areaId: proj.areaId ?? selectedAreaId,
                  projectId: proj.id,
                });
              }}
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-card)]/90 px-2.5 py-1.5 font-medium text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition"
              title="在此项目下新建任务"
            >
              <Plus className="h-3.5 w-3.5" /> 新任务
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (projectTab === 'archived') {
                  void unarchiveProject(proj);
                } else {
                  void archiveProject(proj);
                }
              }}
              className="rounded-xl p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-card)]/80 hover:text-[var(--sage)] transition"
              title={projectTab === 'archived' ? '取消归档' : '归档项目'}
            >
              <Archive className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void deleteProject(proj);
              }}
              className="rounded-xl p-1.5 text-[var(--ink-muted)] hover:bg-[var(--rose-soft)] hover:text-[var(--rose)] transition"
              title="移入回收站（可撤销）"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Expanded Project Workspace: WYSIWYG Markdown description + meta + child tasks */}
        {expanded && (
          <div className="border-t border-[var(--border-warm)]/65 bg-[var(--bg-card)]/55 px-4 py-3 space-y-3">
            {/* Compact Project Meta & WYSIWYG Markdown Description */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[11px] font-semibold text-[var(--ink-secondary)]">
                  项目描述（支持 Markdown 粘贴所见即所得）
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={proj.areaId ?? ''}
                    onChange={(e) => void upsertProject({ ...proj, areaId: e.target.value || null })}
                    title="调整所属领域"
                    className="rounded-xl border border-[var(--border-warm)]/80 bg-[var(--bg-card)]/90 px-2.5 py-1 text-xs text-[var(--ink-secondary)]"
                  >
                    <option value="">无领域</option>
                    {activeAreas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={proj.targetDate ?? ''}
                    onChange={(e) =>
                      void upsertProject({ ...proj, targetDate: e.target.value || null })
                    }
                    title="项目目标日（同步显示在日历节点上）"
                    className="rounded-xl border border-[var(--border-warm)]/80 bg-[var(--bg-card)]/90 px-2 py-1 text-xs text-[var(--ink-secondary)]"
                  />
                </div>
              </div>

              <MarkdownEditor
                key={proj.id}
                compact
                value={proj.notesMd}
                onChange={(md) => void upsertProject({ ...proj, notesMd: md })}
                onFocusChange={setTextEditingActive}
                placeholder="输入或粘贴项目背景、目标拆解、里程碑清单或表格（Markdown 自动所见即所得）..."
                minHeightClass="min-h-[82px]"
              />
            </div>

            {/* Child Tasks list */}
            {visibleProjItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-warm)] py-4 text-center text-xs text-[var(--ink-muted)]">
                {allProjItems.length === 0
                  ? '该项目下还没有任务，点右上角「+ 新任务」即可添加。'
                  : '当前筛选条件下暂无显示的任务。'}
              </div>
            ) : (
              <div className="space-y-2">
                {visibleProjItems.map((it) => (
                  <ItemRow key={it.id} item={it} showPostpone compact />
                ))}
              </div>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-20 md:pb-8">
      {/* Header + 2-Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h1 className="text-xl font-bold text-[var(--ink-primary)]">待办项目</h1>
            <p className="text-xs text-[var(--ink-muted)]">
              {viewMode === 'timeline'
                ? '按时间线顺序聚焦所有任务 · 右键卡片可快捷改状态、归档或删除'
                : '按领域与项目层级展开管理 · 点击项目行即可收起或查看具体任务'}
            </p>
          </div>

          {/* Unified Mode Switcher: Timeline vs Project Hierarchy */}
          <div className="inline-flex rounded-2xl bg-[var(--bg-subtle)] p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => setViewMode('timeline')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 transition ${
                viewMode === 'timeline'
                  ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              按时间清单
            </button>
            <button
              type="button"
              onClick={() => setViewMode('projects')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 transition ${
                viewMode === 'projects'
                  ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <FolderKanban className="h-3.5 w-3.5" />
              按项目层级
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {viewMode === 'projects' && (
            <>
              <button
                type="button"
                onClick={() => setAddingArea((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition"
              >
                <Plus className="h-3.5 w-3.5" /> 新领域
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewProjAreaId(selectedAreaId ?? activeAreas[0]?.id ?? '');
                  setAddingProject((v) => !v);
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent)] px-3 py-1.5 font-medium text-white hover:bg-[var(--accent-hover)] transition"
              >
                <Plus className="h-3.5 w-3.5" /> 新建项目
              </button>
            </>
          )}

          {doneCount > 0 && (
            <button
              type="button"
              onClick={() => void archiveAllDoneItems()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:bg-[var(--sage-soft)] hover:text-[var(--sage)] transition"
            >
              <Archive className="h-3.5 w-3.5" />
              归档已完成 ({doneCount})
            </button>
          )}
        </div>
      </div>

      {/* Inline New Area form */}
      {addingArea && (
        <form
          onSubmit={handleCreateArea}
          className="journal-card rounded-2xl p-4 space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={newAreaName}
              onChange={(e) => setNewAreaName(e.target.value)}
              placeholder="新领域名称（如：副业、旅行）"
              className="flex-1 min-w-[180px] rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-1.5 text-sm focus:border-[var(--accent)] focus:outline-none"
              autoFocus
            />
            <button
              type="submit"
              className="rounded-xl bg-[var(--accent)] px-3.5 py-1.5 font-medium text-white hover:bg-[var(--accent-hover)] transition"
            >
              保存领域
            </button>
          </div>
          <AreaColorPalette selectedColor={newAreaPalette.color} onSelect={setNewAreaPalette} />
        </form>
      )}

      {/* Inline New Project form */}
      {addingProject && (
        <form
          onSubmit={handleCreateProject}
          className="journal-card rounded-2xl p-4 flex flex-wrap items-center gap-2.5 text-xs"
        >
          <input
            type="text"
            value={newProjName}
            onChange={(e) => setNewProjName(e.target.value)}
            placeholder="项目名称（如：Q4 合同归档、家庭年度体检）"
            className="flex-1 min-w-[200px] rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-1.5 text-sm focus:border-[var(--accent)] focus:outline-none"
            autoFocus
          />
          <select
            value={newProjAreaId}
            onChange={(e) => setNewProjAreaId(e.target.value)}
            className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-1.5"
          >
            <option value="">选择所属领域</option>
            {activeAreas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={newProjTarget}
            onChange={(e) => setNewProjTarget(e.target.value)}
            className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-2.5 py-1.5"
            title="目标完成日期"
          />
          <button
            type="submit"
            className="rounded-xl bg-[var(--accent)] px-4 py-1.5 font-medium text-white"
          >
            创建项目
          </button>
        </form>
      )}

      {/* Shared Filter Bar */}
      <div className="journal-card rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex flex-1 min-w-[200px] items-center gap-2 rounded-xl bg-[var(--bg-paper)] border border-[var(--border-warm)] px-3 py-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索任务标题、项目、备注或交办人..."
              className="w-full bg-transparent text-xs text-[var(--ink-primary)] focus:outline-none"
            />
          </div>

          <select
            value={selectedPriority}
            onChange={(e) => setSelectedPriority(e.target.value as Priority | 'all')}
            className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-2.5 py-1.5 text-xs text-[var(--ink-primary)]"
          >
            <option value="all">全部优先级</option>
            <option value="high">高优先</option>
            <option value="medium">中优先</option>
            <option value="low">低优先</option>
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showCompleted}
              onChange={(e) => setShowCompleted(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            显示已完成
          </label>

          {viewMode === 'timeline' && (
            <button
              type="button"
              onClick={() => setGroupByTime((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                groupByTime
                  ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-warm)] bg-[var(--bg-paper)] text-[var(--ink-secondary)]'
              }`}
              title="切换时间段分组或纯时间平铺列表"
            >
              <List className="h-3.5 w-3.5" />
              {groupByTime ? '按时段分组' : '纯时间列表'}
            </button>
          )}
        </div>

        {/* Area Filter Pills (Mode 1) or Area Pastel Cards (Mode 2) */}
        {viewMode === 'timeline' ? (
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
                          backgroundColor: getAreaCardSurface(area).bg,
                          color: area.color,
                          border: `1px solid ${area.color}55`,
                        }
                  }
                >
                  {area.name}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
              <span className="inline-flex items-center gap-1 font-medium">
                <Layers className="h-3 w-3 text-[var(--accent)]" />
                领域 Areas（点击筛选，点调色盘图标调整已有领域颜色）
              </span>
              <div className="flex items-center gap-2">
                {selectedAreaId &&
                  (() => {
                    const sel = activeAreas.find((a) => a.id === selectedAreaId);
                    if (!sel) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => openAreaColorEditor(sel)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-subtle)] px-2 py-0.5 font-medium text-[var(--ink-primary)] hover:text-[var(--accent)] transition"
                      >
                        <Palette className="h-3 w-3" />
                        调整「{sel.name}」颜色
                      </button>
                    );
                  })()}
                {selectedAreaId && (
                  <button
                    type="button"
                    onClick={() => setSelectedAreaId(null)}
                    className="text-[var(--accent)] hover:underline"
                  >
                    查看全部领域
                  </button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {activeAreas.map((area) => {
                const surface = getAreaCardSurface(area);
                const selected = selectedAreaId === area.id;
                const isEditing = editingAreaId === area.id;
                const projCnt = activeProjects.filter((p) => p.areaId === area.id).length;
                const openTaskCnt = activeItems.filter(
                  (it) => getEffectiveArea(it)?.id === area.id && !isEffDone(it),
                ).length;

                return (
                  <div
                    key={area.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedAreaId(selected ? null : area.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedAreaId(selected ? null : area.id);
                      }
                    }}
                    style={{
                      backgroundColor: surface.bg,
                      borderTopColor: selected || isEditing ? area.color : surface.border,
                      borderRightColor: selected || isEditing ? area.color : surface.border,
                      borderBottomColor: selected || isEditing ? area.color : surface.border,
                      borderLeftColor: area.color,
                      borderLeftWidth: 3,
                    }}
                    className={`group/area relative cursor-pointer rounded-2xl border px-3 py-2.5 text-left transition hover:shadow-xs ${
                      selected || isEditing ? 'ring-2' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: area.color }}
                        />
                        <span className="truncate text-xs font-bold" style={{ color: area.color }}>
                          {area.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        title={`调整「${area.name}」颜色与名称`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openAreaColorEditor(area);
                        }}
                        className={`rounded-lg p-1 transition ${
                          isEditing
                            ? 'bg-[var(--bg-card)] text-[var(--accent)] opacity-100 shadow-2xs'
                            : 'text-[var(--ink-secondary)] opacity-60 hover:bg-[var(--bg-card)]/85 hover:text-[var(--ink-primary)] hover:opacity-100'
                        }`}
                      >
                        <Palette className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[10.5px] text-[var(--ink-secondary)] tabular-nums">
                      <span>{projCnt} 项目</span>
                      <span>·</span>
                      <span>{openTaskCnt} 待办</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Inline existing Area color & name editor */}
            {(() => {
              const editingArea = activeAreas.find((a) => a.id === editingAreaId) ?? null;
              if (!editingArea) return null;
              const previewSurface = getAreaCardSurface(editingArea);
              return (
                <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-paper)] p-3 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--ink-primary)]">
                        调整已有领域：
                      </span>
                      <input
                        type="text"
                        value={editingAreaName}
                        onChange={(e) => setEditingAreaName(e.target.value)}
                        onBlur={() => {
                          const trimmed = editingAreaName.trim();
                          if (trimmed && trimmed !== editingArea.name) {
                            void upsertArea({ id: editingArea.id, name: trimmed });
                            showToast(`已重命名领域为「${trimmed}」`);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            const trimmed = editingAreaName.trim();
                            if (trimmed && trimmed !== editingArea.name) {
                              void upsertArea({ id: editingArea.id, name: trimmed });
                              showToast(`已重命名领域为「${trimmed}」`);
                            }
                          }
                        }}
                        className="w-36 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <span
                        className="inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor: previewSurface.bg,
                          borderTopColor: previewSurface.border,
                          borderRightColor: previewSurface.border,
                          borderBottomColor: previewSurface.border,
                          borderLeftColor: previewSurface.accent,
                          borderLeftWidth: 3,
                          color: previewSurface.accent,
                        }}
                      >
                        卡片效果预览
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingAreaId(null)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                    >
                      <X className="h-3 w-3" /> 完成
                    </button>
                  </div>

                  <AreaColorPalette
                    selectedColor={editingArea.color}
                    onSelect={(palette) => {
                      void upsertArea({
                        id: editingArea.id,
                        name: editingAreaName.trim() || editingArea.name,
                        color: palette.color,
                        cardBgLight: palette.cardBgLight,
                        cardBgDark: palette.cardBgDark,
                      });
                      showToast(`已更新「${editingAreaName.trim() || editingArea.name}」的配色`);
                    }}
                  />
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Mode 1: Chronological Task List */}
      {viewMode === 'timeline' && (
        <div className="space-y-4">
          <QuickAddBar
            defaultStatusId={STATUS_IDS.TODO}
            defaultAreaId={selectedAreaId}
            placeholder="快速新增一条待办事项..."
          />

          {filteredItems.length === 0 ? (
            <div className="journal-card rounded-3xl py-12 text-center text-xs text-[var(--ink-muted)]">
              当前筛选条件下暂无待办事项。
            </div>
          ) : !groupByTime ? (
            <div className="space-y-2">
              {filteredItems.map((it) => (
                <ItemRow key={it.id} item={it} showPostpone />
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              {timeBuckets.map((bucket) => {
                const collapsed = Boolean(collapsedBuckets[bucket.id]);
                return (
                  <section key={bucket.id} className="space-y-2">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedBuckets((prev) => ({
                          ...prev,
                          [bucket.id]: !collapsed,
                        }))
                      }
                      className={`flex items-center gap-1.5 px-1 text-xs font-bold transition hover:opacity-80 ${bucket.accentClass}`}
                    >
                      {collapsed ? (
                        <ChevronRight className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                      <span>{bucket.label}</span>
                      <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--ink-muted)] tabular-nums">
                        {bucket.items.length}
                      </span>
                    </button>
                    {!collapsed && (
                      <div className="space-y-2">
                        {bucket.items.map((it) => (
                          <ItemRow key={it.id} item={it} showPostpone />
                        ))}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Mode 2: Expandable Project Hierarchy (integrated with Areas & Projects) */}
      {viewMode === 'projects' && (
        <div className="space-y-4">
          {/* Project toolbar: Active/Archived switch + Expand/Collapse all */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="inline-flex rounded-xl bg-[var(--bg-subtle)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setProjectTab('active')}
                className={`rounded-lg px-3 py-1 font-medium transition ${
                  projectTab === 'active'
                    ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-xs'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                推进中 ({activeProjects.filter((p) => !selectedAreaId || p.areaId === selectedAreaId).length})
              </button>
              <button
                type="button"
                onClick={() => setProjectTab('archived')}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 font-medium transition ${
                  projectTab === 'archived'
                    ? 'bg-[var(--bg-card)] text-[var(--sage)] shadow-xs'
                    : 'text-[var(--ink-secondary)]'
                }`}
              >
                <Archive className="h-3 w-3" />
                已归档 ({archivedProjects.filter((p) => !selectedAreaId || p.areaId === selectedAreaId).length})
              </button>
            </div>

            <div className="flex items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => expandOrCollapseAllProjects(true)}
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition"
              >
                <ChevronsUpDown className="h-3.5 w-3.5" /> 全部展开
              </button>
              <button
                type="button"
                onClick={() => expandOrCollapseAllProjects(false)}
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition"
              >
                <ChevronsDownUp className="h-3.5 w-3.5" /> 全部收起
              </button>
            </div>
          </div>

          {/* Expandable Project list */}
          {filteredProjects.length === 0 ? (
            <div className="journal-card rounded-2xl py-8 text-center text-xs text-[var(--ink-muted)]">
              当前条件下暂无项目，点击右上角「+ 新建项目」即可建立阶段性目标。
            </div>
          ) : (
            <div className="space-y-3">{filteredProjects.map(renderProjectCard)}</div>
          )}

          {/* Standalone tasks (without a Project) */}
          {projectTab === 'active' && (
            <article className="journal-card rounded-2xl overflow-hidden">
              <div
                onClick={() => setStandaloneExpanded((v) => !v)}
                className="flex items-center justify-between gap-2 px-4 py-3 cursor-pointer select-none"
              >
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
                    {standaloneExpanded ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </span>
                  <h3 className="text-sm font-bold text-[var(--ink-primary)]">
                    独立事项（未归属项目）
                  </h3>
                  <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink-muted)] tabular-nums">
                    {standaloneItems.length}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setStandaloneExpanded(true);
                    void openNewItemDrawer({
                      startDate: today,
                      dueDate: today,
                      areaId: selectedAreaId,
                      projectId: null,
                    });
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition"
                >
                  <Plus className="h-3.5 w-3.5" /> 新建独立任务
                </button>
              </div>

              {standaloneExpanded && (
                <div className="border-t border-[var(--border-warm)]/75 px-4 py-3">
                  {standaloneItems.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--border-warm)] py-4 text-center text-xs text-[var(--ink-muted)]">
                      暂无未归属项目的任务。
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {standaloneItems.map((it) => (
                        <ItemRow key={it.id} item={it} showPostpone compact />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </article>
          )}
        </div>
      )}
    </div>
  );
};
