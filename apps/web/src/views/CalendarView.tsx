import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  FolderKanban,
  Inbox,
  Milestone,
  Plus,
  Repeat,
  UserRoundCheck,
  X,
} from 'lucide-react';
import {
  addDays,
  expandOccurrencesInRange,
  formatChineseDate,
  getCalendarDayMeta,
  getMonthGridDays,
  getWeekday,
  isItemDone,
  parseDateStr,
  type Item,
  type Project,
} from '@daybook/core';
import { useDayBook } from '../store/DayBookContext';

const HEADERS_MON = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const HEADERS_SUN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

interface DayEntry {
  item: Item;
  isRecurringInstance: boolean;
  done: boolean;
}

const PRIORITY_COLORS: Record<string, string> = {
  high: '#C85A5A',
  medium: '#B07B2F',
  low: '#537F65',
};

export const CalendarView: React.FC = () => {
  const {
    today,
    settings,
    activeItems,
    activeStatuses,
    activeAreas,
    activeProjects,
    completionLogs,
    selectedItemId,
    openItemDrawer,
    openNewItemDrawer,
    closeItemDrawer,
    setContextMenu,
    showToast,
    getEffectiveArea,
    getAreaCardSurface,
    toggleItemComplete,
    updateItem,
  } = useDayBook();

  const initParsed = parseDateStr(today);
  const [calMode, setCalMode] = useState<'month' | 'week' | 'next7'>('month');
  const [viewYear, setViewYear] = useState(initParsed.year);
  const [viewMonth, setViewMonth] = useState(initParsed.month);
  const [weekAnchor, setWeekAnchor] = useState(today);
  const [filterAreaId, setFilterAreaId] = useState<string | null>(null);
  const [showInboxDock, setShowInboxDock] = useState(false);
  const [showProjectMilestones, setShowProjectMilestones] = useState(true);
  const [focusedCardKey, setFocusedCardKey] = useState<string | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);
  const [dragOverInbox, setDragOverInbox] = useState(false);

  const visibleDays = useMemo(() => {
    if (calMode === 'month') {
      return getMonthGridDays(viewYear, viewMonth, settings.weekStartsOn);
    }
    if (calMode === 'next7') {
      return Array.from({ length: 7 }, (_, i) => addDays(today, i));
    }
    const wd = getWeekday(weekAnchor);
    const offset = settings.weekStartsOn === 1 ? wd - 1 : wd % 7;
    const start = addDays(weekAnchor, -offset);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [calMode, viewYear, viewMonth, weekAnchor, today, settings.weekStartsOn]);

  const statusMap = useMemo(() => new Map(activeStatuses.map((s) => [s.id, s])), [activeStatuses]);
  const projectMap = useMemo(() => new Map(activeProjects.map((p) => [p.id, p])), [activeProjects]);
  const areaMap = useMemo(() => new Map(activeAreas.map((a) => [a.id, a])), [activeAreas]);

  const completedKeySet = useMemo(() => {
    const set = new Set<string>();
    for (const l of completionLogs) {
      if (!l.deletedAt) set.add(`${l.itemId}:${l.occurrenceDate}`);
    }
    return set;
  }, [completionLogs]);

  const undatedItems = useMemo(
    () =>
      activeItems.filter((it) => {
        if (it.recurrence || it.startDate || it.dueDate) return false;
        if (isItemDone(it, statusMap)) return false;
        if (filterAreaId && getEffectiveArea(it)?.id !== filterAreaId) return false;
        return true;
      }),
    [activeItems, filterAreaId, getEffectiveArea, statusMap],
  );

  const projectMilestonesByDate = useMemo(() => {
    const map = new Map<string, Project[]>();
    if (!showProjectMilestones) return map;
    for (const proj of activeProjects) {
      if (proj.status === 'completed' || !proj.targetDate) continue;
      if (filterAreaId && proj.areaId !== filterAreaId) continue;
      const list = map.get(proj.targetDate) ?? [];
      list.push(proj);
      map.set(proj.targetDate, list);
    }
    return map;
  }, [activeProjects, filterAreaId, showProjectMilestones]);

  const entriesByDate = useMemo(() => {
    const map = new Map<string, DayEntry[]>();
    if (visibleDays.length === 0) return map;
    const rangeStart = visibleDays[0];
    const rangeEnd = visibleDays[visibleDays.length - 1];

    const push = (dateStr: string, entry: DayEntry) => {
      const list = map.get(dateStr) ?? [];
      list.push(entry);
      map.set(dateStr, list);
    };

    for (const item of activeItems) {
      if (filterAreaId && getEffectiveArea(item)?.id !== filterAreaId) continue;

      if (item.recurrence) {
        const occs = expandOccurrencesInRange(item, rangeStart, rangeEnd);
        for (const d of occs) {
          push(d, {
            item,
            isRecurringInstance: true,
            done: completedKeySet.has(`${item.id}:${d}`),
          });
        }
      } else {
        const s = item.startDate ?? item.dueDate;
        const e = item.dueDate ?? item.startDate;
        if (!s || !e) continue;
        if (e < rangeStart || s > rangeEnd) continue;
        const done = isItemDone(item, statusMap);
        for (const d of visibleDays) {
          if (d >= s && d <= e) {
            push(d, { item, isRecurringInstance: false, done });
          }
        }
      }
    }

    for (const [, list] of map) {
      list.sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        return a.item.createdAt.localeCompare(b.item.createdAt);
      });
    }
    return map;
  }, [activeItems, completedKeySet, filterAreaId, getEffectiveArea, statusMap, visibleDays]);

  const shiftPeriod = (delta: number) => {
    if (calMode === 'next7') {
      setCalMode('week');
      const next = addDays(today, delta * 7);
      setWeekAnchor(next);
      const p = parseDateStr(next);
      setViewYear(p.year);
      setViewMonth(p.month);
      return;
    }
    if (calMode === 'week') {
      const next = addDays(weekAnchor, delta * 7);
      setWeekAnchor(next);
      const p = parseDateStr(next);
      setViewYear(p.year);
      setViewMonth(p.month);
      return;
    }
    const total = viewYear * 12 + (viewMonth - 1) + delta;
    setViewYear(Math.floor(total / 12));
    setViewMonth(((total % 12) + 12) % 12 + 1);
  };

  const jumpToday = () => {
    const p = parseDateStr(today);
    setViewYear(p.year);
    setViewMonth(p.month);
    setWeekAnchor(today);
  };

  const handleDropOnDay = (dateStr: string, e: React.DragEvent) => {
    e.preventDefault();
    setDragOverDate(null);
    const draggedId = e.dataTransfer.getData('text/daybook-item-id');
    if (!draggedId) return;
    const item = activeItems.find((i) => i.id === draggedId);
    if (!item) return;
    const prevStart = item.startDate;
    const prevDue = item.dueDate;
    const prevNext = item.nextOccurrenceDate;

    if (item.recurrence) {
      void updateItem(item.id, { nextOccurrenceDate: dateStr });
    } else {
      void updateItem(item.id, { startDate: dateStr, dueDate: dateStr });
    }
    showToast(`已将「${item.title || '事项'}」排期至 ${formatChineseDate(dateStr)}`, {
      undoLabel: '撤销',
      onUndo: () =>
        updateItem(item.id, {
          startDate: prevStart,
          dueDate: prevDue,
          nextOccurrenceDate: prevNext,
        }),
    });
  };

  const handleDropOnInbox = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOverInbox(false);
    const draggedId = e.dataTransfer.getData('text/daybook-item-id');
    if (!draggedId) return;
    const item = activeItems.find((i) => i.id === draggedId);
    if (!item || item.recurrence) return;
    const prevStart = item.startDate;
    const prevDue = item.dueDate;
    void updateItem(item.id, { startDate: null, dueDate: null });
    showToast(`已将「${item.title || '事项'}」移回无日期收件箱`, {
      undoLabel: '撤销',
      onUndo: () => updateItem(item.id, { startDate: prevStart, dueDate: prevDue }),
    });
  };

  const weekdayHeaders =
    calMode === 'next7'
      ? visibleDays.map((d) => formatChineseDate(d))
      : settings.weekStartsOn === 1
        ? HEADERS_MON
        : HEADERS_SUN;

  return (
    <div
      className="flex h-full flex-col gap-3"
      onClick={() => {
        if (selectedItemId) void closeItemDrawer();
      }}
    >
      {/* Top Command Toolbar (Notion Ultimate Brain style) */}
      <div
        className="flex flex-wrap items-center justify-between gap-2.5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold tracking-tight text-[var(--ink-primary)] tabular-nums">
            {calMode === 'next7' ? '未来 7 天排期' : `${viewYear}年${viewMonth}月`}
          </h1>

          {/* Month / Week / Next 7 Days tabs */}
          <div className="inline-flex rounded-xl bg-[var(--bg-subtle)] p-0.5 text-xs font-medium">
            {[
              { id: 'month', label: '月历' },
              { id: 'week', label: '周历' },
              { id: 'next7', label: '近 7 天' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCalMode(tab.id as 'month' | 'week' | 'next7')}
                className={`rounded-lg px-2.5 py-1 transition ${
                  calMode === tab.id
                    ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-xs'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {calMode !== 'next7' && (
            <div className="flex items-center gap-0.5 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-1 py-0.5">
              <button
                type="button"
                onClick={() => shiftPeriod(-1)}
                className="rounded-lg p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                title="上一周期"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={jumpToday}
                className="rounded-lg px-2 py-0.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                今天
              </button>
              <button
                type="button"
                onClick={() => shiftPeriod(1)}
                className="rounded-lg p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                title="下一周期"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* Right: Single-Area color filter pills + Project milestone toggle + Dockable Inbox + New */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setFilterAreaId(null)}
              className={`rounded-full px-2.5 py-1 font-medium transition ${
                filterAreaId === null
                  ? 'bg-[var(--ink-primary)] text-[var(--bg-card)]'
                  : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              全部领域
            </button>
            {activeAreas.map((area) => {
              const active = filterAreaId === area.id;
              return (
                <button
                  key={area.id}
                  type="button"
                  onClick={() => setFilterAreaId(active ? null : area.id)}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium transition"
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
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: active ? '#fff' : area.color }}
                  />
                  {area.name}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowProjectMilestones((v) => !v)}
            title="在日历中叠加显示各项目的目标截止日"
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-medium transition ${
              showProjectMilestones
                ? 'border-[var(--amber)]/50 bg-[var(--amber-soft)] text-[var(--amber)]'
                : 'border-[var(--border-warm)] bg-[var(--bg-card)] text-[var(--ink-muted)]'
            }`}
          >
            <Milestone className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">项目节点</span>
          </button>

          <button
            type="button"
            onClick={() => setShowInboxDock((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-medium transition ${
              showInboxDock
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-warm)] bg-[var(--bg-card)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
            }`}
          >
            <Inbox className="h-3.5 w-3.5" />
            无日期 ({undatedItems.length})
          </button>

          <button
            type="button"
            onClick={() =>
              void openNewItemDrawer({
                startDate: today,
                dueDate: today,
                areaId: filterAreaId,
              })
            }
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 font-medium text-white shadow-xs hover:bg-[var(--accent-hover)] transition"
          >
            <Plus className="h-3.5 w-3.5" /> 新建
          </button>
        </div>
      </div>

      {/* Main Split Workspace: Optional Dockable Inbox (left) + Full-Width Calendar Grid */}
      <div className="flex min-h-0 flex-1 gap-3 overflow-hidden">
        {/* Non-blocking Dockable Inbox Panel (drag cards straight into ANY calendar day!) */}
        {showInboxDock && (
          <aside
            onClick={(e) => e.stopPropagation()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverInbox(true);
            }}
            onDragLeave={() => setDragOverInbox(false)}
            onDrop={handleDropOnInbox}
            className={`journal-card flex w-64 shrink-0 flex-col rounded-2xl p-3 transition ${
              dragOverInbox ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50' : ''
            }`}
          >
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Inbox className="h-4 w-4 text-[var(--accent)]" />
                <span className="text-xs font-bold text-[var(--ink-primary)]">
                  收件箱 Inbox ({undatedItems.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowInboxDock(false)}
                className="rounded-lg p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <p className="mb-2.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
              直接把卡片拖进右侧任意一天完成排期，或把日历卡片拖回这里取消日期。
            </p>

            <div className="flex-1 space-y-2 overflow-y-auto pr-0.5">
              {undatedItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-warm)] py-10 text-center text-xs text-[var(--ink-muted)]">
                  收件箱已清空 ✨
                </div>
              ) : (
                undatedItems.map((it) => {
                  const area = getEffectiveArea(it);
                  const surface = getAreaCardSurface(area);
                  const st = statusMap.get(it.statusId);
                  return (
                    <div
                      key={it.id}
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData('text/daybook-item-id', it.id)}
                      onDoubleClick={() => openItemDrawer(it.id)}
                      onClick={() => {
                        if (window.innerWidth < 768) openItemDrawer(it.id);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextMenu({ item: it, x: e.clientX, y: e.clientY });
                      }}
                      style={{ backgroundColor: surface.bg, borderColor: surface.border }}
                      className="cursor-grab rounded-xl border p-2.5 shadow-2xs transition hover:shadow-xs"
                    >
                      <p className="text-xs font-semibold text-[var(--ink-primary)] leading-snug">
                        {it.title || '未命名事项'}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between gap-1">
                        {st ? (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                            style={{ backgroundColor: `${st.color}20`, color: st.color }}
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: st.color }}
                            />
                            {st.name}
                          </span>
                        ) : (
                          <span />
                        )}
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void updateItem(it.id, { startDate: today, dueDate: today });
                            }}
                            className="rounded-md bg-[var(--bg-card)]/90 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:underline"
                          >
                            今天
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const tmr = addDays(today, 1);
                              void updateItem(it.id, { startDate: tmr, dueDate: tmr });
                            }}
                            className="rounded-md bg-[var(--bg-card)]/90 px-1.5 py-0.5 text-[10px] text-[var(--ink-secondary)] hover:underline"
                          >
                            明天
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                void openNewItemDrawer({
                  startDate: null,
                  dueDate: null,
                  areaId: filterAreaId,
                })
              }
              className="mt-2.5 flex w-full items-center justify-center gap-1 rounded-xl bg-[var(--bg-subtle)] py-2 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
            >
              <Plus className="h-3.5 w-3.5" /> 速记一条到收件箱
            </button>
          </aside>
        )}

        {/* Full-Width Calendar Grid */}
        <div className="journal-card flex-1 overflow-hidden rounded-2xl flex flex-col min-h-[540px]">
          <div className="grid grid-cols-7 border-b border-[var(--border-warm)] bg-[var(--bg-sidebar)]/70 text-center text-xs font-medium text-[var(--ink-muted)]">
            {weekdayHeaders.map((h) => (
              <div key={h} className="py-2 truncate px-1">
                {h}
              </div>
            ))}
          </div>

          <div
            className={`grid flex-1 grid-cols-7 overflow-y-auto divide-x divide-y divide-[var(--border-warm)]/75 ${
              calMode !== 'month' ? 'auto-rows-fr' : ''
            }`}
          >
            {visibleDays.map((d) => {
              const meta = getCalendarDayMeta(d);
              const inCurrentMonth = calMode !== 'month' || meta.month === viewMonth;
              const isToday = d === today;
              const isDragTarget = dragOverDate === d;
              const entries = entriesByDate.get(d) ?? [];
              const milestones = projectMilestonesByDate.get(d) ?? [];

              return (
                <div
                  key={d}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    void openNewItemDrawer({
                      startDate: d,
                      dueDate: d,
                      areaId: filterAreaId,
                    });
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverDate !== d) setDragOverDate(d);
                  }}
                  onDragLeave={() => {
                    if (dragOverDate === d) setDragOverDate(null);
                  }}
                  onDrop={(e) => handleDropOnDay(d, e)}
                  className={`group/cell flex flex-col p-1.5 sm:p-2 transition-colors ${
                    calMode !== 'month' ? 'min-h-[420px]' : 'min-h-[144px]'
                  } ${
                    isDragTarget
                      ? 'bg-[var(--accent-soft)]/70'
                      : inCurrentMonth
                        ? 'bg-[var(--bg-card)]'
                        : 'bg-[var(--bg-paper)]/65 opacity-60'
                  }`}
                >
                  {/* Day Header */}
                  <div className="mb-1.5 flex items-center justify-between gap-1 select-none">
                    <div className="flex items-center gap-1 min-w-0">
                      <button
                        type="button"
                        title={`双击或点此在 ${d} 新建事项`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void openNewItemDrawer({
                            startDate: d,
                            dueDate: d,
                            areaId: filterAreaId,
                          });
                        }}
                        className="opacity-0 group-hover/cell:opacity-100 focus:opacity-100 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[var(--border-warm)] bg-[var(--bg-card)] text-[var(--ink-secondary)] shadow-2xs hover:border-[var(--accent)] hover:text-[var(--accent)] transition"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <span
                        className={`truncate text-[10px] ${
                          meta.festival || meta.solarTerm
                            ? 'font-medium text-[var(--accent)]'
                            : 'text-[var(--ink-muted)]'
                        }`}
                      >
                        {meta.lunarLabel}
                      </span>
                      {meta.isHolidayRest && (
                        <span className="shrink-0 rounded bg-[var(--sage-soft)] px-1 text-[9px] font-semibold text-[var(--sage)]">
                          休
                        </span>
                      )}
                      {meta.isAdjustedWorkday && (
                        <span className="shrink-0 rounded bg-[var(--rose-soft)] px-1 text-[9px] font-semibold text-[var(--rose)]">
                          班
                        </span>
                      )}
                    </div>

                    <span
                      className={`inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1 text-xs font-semibold tabular-nums ${
                        isToday
                          ? 'bg-[#DC5B4B] text-white shadow-xs'
                          : meta.day === 1
                            ? 'text-[var(--ink-primary)]'
                            : 'text-[var(--ink-secondary)]'
                      }`}
                    >
                      {meta.day === 1 && calMode === 'month' ? `${meta.month}月1日` : meta.day}
                    </span>
                  </div>

                  {/* Optional Project Target Milestone ribbons */}
                  {milestones.length > 0 && (
                    <div className="mb-1.5 space-y-1">
                      {milestones.map((proj) => {
                        const pArea = proj.areaId ? areaMap.get(proj.areaId) : null;
                        return (
                          <div
                            key={`ms_${proj.id}`}
                            title={`项目目标截止日：${proj.name}`}
                            className="flex items-center gap-1 truncate rounded-lg border border-dashed px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{
                              borderColor: `${pArea?.color ?? '#B07B2F'}80`,
                              color: pArea?.color ?? '#B07B2F',
                              backgroundColor: `${pArea?.color ?? '#B07B2F'}10`,
                            }}
                          >
                            <Milestone className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">目标 · {proj.name}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Stacked Notion-style Area-tinted Task Cards */}
                  <div className="flex-1 space-y-1.5">
                    {entries.map((entry) => {
                      const { item, isRecurringInstance, done } = entry;
                      const status = statusMap.get(item.statusId);
                      const area = getEffectiveArea(item);
                      const surface = getAreaCardSurface(area);
                      const project = item.projectId ? projectMap.get(item.projectId) : null;
                      const cardKey = `${d}_${item.id}`;
                      const isSelected = selectedItemId === item.id || focusedCardKey === cardKey;
                      const prioColor = PRIORITY_COLORS[item.priority];

                      return (
                        <div
                          key={cardKey}
                          draggable
                          onDragStart={(e) => {
                            e.stopPropagation();
                            e.dataTransfer.setData('text/daybook-item-id', item.id);
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setFocusedCardKey(cardKey);
                            if (window.innerWidth < 768) openItemDrawer(item.id);
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setFocusedCardKey(cardKey);
                            openItemDrawer(item.id);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setFocusedCardKey(cardKey);
                            setContextMenu({
                              item,
                              occurrenceDate: isRecurringInstance ? d : undefined,
                              x: e.clientX,
                              y: e.clientY,
                            });
                          }}
                          style={{
                            backgroundColor: surface.bg,
                            borderColor: isSelected ? surface.accent : surface.border,
                          }}
                          className={`group/card relative cursor-pointer rounded-xl border p-2 transition-all shadow-[0_1px_2px_rgba(64,48,32,0.05)] hover:shadow-[0_3px_10px_rgba(64,48,32,0.1)] ${
                            isSelected ? 'ring-2 ring-offset-0' : ''
                          } ${done ? 'opacity-55' : ''}`}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <div
                              className={`text-[12.5px] font-semibold leading-snug break-words line-clamp-2 ${
                                done
                                  ? 'line-through text-[var(--ink-muted)]'
                                  : item.title
                                    ? 'text-[var(--ink-primary)]'
                                    : 'italic text-[var(--ink-muted)]'
                              }`}
                            >
                              {item.title || '未命名事项...'}
                            </div>

                            <button
                              type="button"
                              title={done ? '取消完成' : '一键完成'}
                              onClick={(e) => {
                                e.stopPropagation();
                                void toggleItemComplete(
                                  item,
                                  isRecurringInstance ? d : undefined,
                                );
                              }}
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition ${
                                done
                                  ? 'border-[var(--sage)] bg-[var(--sage)] text-white opacity-100'
                                  : 'border-[var(--border-strong)] bg-[var(--bg-card)]/90 opacity-0 group-hover/card:opacity-100 hover:border-[var(--sage)]'
                              }`}
                            >
                              {done && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                            </button>
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center gap-1">
                            {status && (
                              <span
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium leading-none"
                                style={{
                                  backgroundColor: `${status.color}20`,
                                  color: status.color,
                                }}
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: status.color }}
                                />
                                {status.name}
                              </span>
                            )}

                            {item.assignee && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-card)]/80 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                                <UserRoundCheck className="h-2.5 w-2.5" />
                                {item.assignee}
                              </span>
                            )}

                            {prioColor && !done && (
                              <span
                                title={`优先级：${item.priority}`}
                                className="inline-flex items-center"
                                style={{ color: prioColor }}
                              >
                                <Flag className="h-2.5 w-2.5 fill-current" />
                              </span>
                            )}

                            {isRecurringInstance && (
                              <Repeat className="h-2.5 w-2.5 text-[var(--sage)]" />
                            )}
                          </div>

                          {project && (
                            <div className="mt-1 flex items-center gap-1 truncate text-[10px] text-[var(--ink-muted)]">
                              <FolderKanban className="h-2.5 w-2.5 shrink-0" />
                              <span className="truncate">{project.name}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
