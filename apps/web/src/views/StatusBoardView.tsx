import React, { useMemo, useState } from 'react';
import { Archive, Plus, Search } from 'lucide-react';
import {
  STATUS_IDS,
  getCurrentCycleCompletionLog,
  isItemDone,
  type Item,
} from '@daybook/core';
import { KanbanCard } from '../components/KanbanCard';
import { useDayBook } from '../store/DayBookContext';

export const StatusBoardView: React.FC = () => {
  const {
    today,
    activeItems,
    activeStatuses,
    activeAreas,
    completionLogs,
    getEffectiveArea,
    getAreaCardSurface,
    openNewItemDrawer,
    updateItem,
    toggleItemComplete,
    archiveAllDoneItems,
    showToast,
  } = useDayBook();

  const [search, setSearch] = useState('');
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);
  const [showCancelledCol, setShowCancelledCol] = useState(false);
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [dragOverStatusId, setDragOverStatusId] = useState<string | null>(null);

  const statusMap = useMemo(() => new Map(activeStatuses.map((s) => [s.id, s])), [activeStatuses]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeItems
      .filter((item) => {
        if (selectedAreaId && getEffectiveArea(item)?.id !== selectedAreaId) return false;
        if (q) {
          const hay = `${item.title} ${item.notesMd} ${item.assignee ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const da = a.dueDate ?? a.nextOccurrenceDate ?? '9999-12-31';
        const db = b.dueDate ?? b.nextOccurrenceDate ?? '9999-12-31';
        if (da !== db) return da.localeCompare(db);
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [activeItems, getEffectiveArea, search, selectedAreaId]);

  const getEffectiveStatusId = (it: Item): string => {
    if (it.recurrence && getCurrentCycleCompletionLog(it, completionLogs, today)) {
      return STATUS_IDS.DONE;
    }
    return it.statusId;
  };

  const visibleStatuses = useMemo(
    () =>
      activeStatuses.filter((st) => {
        if (st.id === STATUS_IDS.CANCELLED && !showCancelledCol) {
          return filteredItems.some((it) => getEffectiveStatusId(it) === st.id);
        }
        return true;
      }),
    [activeStatuses, completionLogs, filteredItems, showCancelledCol, today],
  );

  const doneCount = useMemo(
    () => activeItems.filter((it) => !it.recurrence && isItemDone(it, statusMap)).length,
    [activeItems, statusMap],
  );

  const handleDragStart = (item: Item, e: React.DragEvent) => {
    setDraggingItemId(item.id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/daybook-board-item', item.id);
  };

  const handleDropOnStatus = (targetStatusId: string, e: React.DragEvent) => {
    e.preventDefault();
    setDragOverStatusId(null);
    const itemId = e.dataTransfer.getData('text/daybook-board-item') || draggingItemId;
    setDraggingItemId(null);
    if (!itemId) return;

    const item = activeItems.find((i) => i.id === itemId);
    if (!item) return;

    const targetStatus = statusMap.get(targetStatusId);
    if (item.recurrence) {
      const doneLog = getCurrentCycleCompletionLog(item, completionLogs, today);
      if (targetStatus?.groupType === 'done') {
        if (!doneLog) {
          void toggleItemComplete(item, item.nextOccurrenceDate ?? today);
        }
        return;
      }
      if (doneLog) {
        void toggleItemComplete(item, doneLog.occurrenceDate);
      }
      if (item.statusId !== targetStatusId) {
        const prevStatusId = item.statusId;
        void updateItem(item.id, { statusId: targetStatusId });
        showToast(`已将「${item.title || '事项'}」移至「${targetStatus?.name ?? '新状态'}」`, {
          undoLabel: '撤销',
          onUndo: () => updateItem(item.id, { statusId: prevStatusId }),
        });
      }
      return;
    }

    if (item.statusId === targetStatusId) return;

    const prevStatusId = item.statusId;
    void updateItem(item.id, { statusId: targetStatusId });
    showToast(`已将「${item.title || '事项'}」移至「${targetStatus?.name ?? '新状态'}」`, {
      undoLabel: '撤销',
      onUndo: () => updateItem(item.id, { statusId: prevStatusId }),
    });
  };

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--ink-primary)]">状态看板</h1>
          <p className="text-xs text-[var(--ink-muted)]">
            按状态分列 · 鼠标直接拖拽卡片跨列流转 · 单击编辑 · 点击状态标签秒切状态
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 text-[var(--ink-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={showCancelledCol}
              onChange={(e) => setShowCancelledCol(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            常显「已取消」列
          </label>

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

      {/* Filter toolbar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex w-64 items-center gap-2 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-3 py-1.5">
          <Search className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="筛选卡片..."
            className="w-full bg-transparent text-xs text-[var(--ink-primary)] focus:outline-none"
          />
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
      </div>

      {/* Horizontal Draggable Kanban Columns */}
      <div className="flex flex-1 gap-4 overflow-x-auto pb-4 items-start">
        {visibleStatuses.map((status) => {
          const colItems = filteredItems.filter((it) => getEffectiveStatusId(it) === status.id);
          const isOver = dragOverStatusId === status.id;

          return (
            <section
              key={status.id}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dragOverStatusId !== status.id) setDragOverStatusId(status.id);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDragOverStatusId(null);
                }
              }}
              onDrop={(e) => handleDropOnStatus(status.id, e)}
              className={`flex max-h-full w-[315px] shrink-0 flex-col rounded-3xl border p-3 transition-all ${
                isOver
                  ? 'border-dashed border-[var(--accent)] bg-[var(--accent-soft)]/45 ring-2 ring-[var(--accent)]/35'
                  : 'border-[var(--border-warm)] bg-[var(--bg-sidebar)]/85'
              }`}
            >
              {/* Column header */}
              <div className="mb-3 flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 rounded-full shadow-2xs"
                    style={{ backgroundColor: status.color }}
                  />
                  <h2 className="text-sm font-bold text-[var(--ink-primary)]">{status.name}</h2>
                  <span className="rounded-full bg-[var(--bg-card)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink-muted)] tabular-nums">
                    {colItems.length}
                  </span>
                </div>

                <button
                  type="button"
                  title={`在「${status.name}」新建卡片`}
                  onClick={() =>
                    void openNewItemDrawer({
                      statusId: status.id,
                      areaId: selectedAreaId,
                      startDate: today,
                      dueDate: today,
                    })
                  }
                  className="rounded-xl p-1.5 text-[var(--ink-secondary)] hover:bg-[var(--bg-card)] hover:text-[var(--accent)] transition"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              {/* Cards stack */}
              <div className="flex-1 space-y-2.5 overflow-y-auto pr-0.5 min-h-[120px]">
                {colItems.map((item) => (
                  <KanbanCard
                    key={item.id}
                    item={item}
                    showStatusPill={false}
                    showAssigneePill
                    onDragStartItem={handleDragStart}
                    onDragEndItem={() => {
                      setDraggingItemId(null);
                      setDragOverStatusId(null);
                    }}
                  />
                ))}

                {colItems.length === 0 && (
                  <div className="rounded-2xl border border-dashed border-[var(--border-warm)] py-10 text-center text-xs text-[var(--ink-muted)]">
                    {isOver ? '松手移入此状态' : '拖拽卡片到这里'}
                  </div>
                )}
              </div>

              {/* Column quick add footer */}
              <button
                type="button"
                onClick={() =>
                  void openNewItemDrawer({
                    statusId: status.id,
                    areaId: selectedAreaId,
                    startDate: today,
                    dueDate: today,
                  })
                }
                className="mt-2.5 flex w-full items-center justify-center gap-1 rounded-2xl py-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-card)] hover:text-[var(--accent)] transition"
              >
                <Plus className="h-3.5 w-3.5" /> 新增{status.name}
              </button>
            </section>
          );
        })}
      </div>
    </div>
  );
};
