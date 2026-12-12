import React, { useMemo, useState } from 'react';
import { Plus, Search, UserPlus, UserRoundCheck } from 'lucide-react';
import {
  STATUS_IDS,
  getCurrentCycleCompletionLog,
  isItemDone,
  type Item,
} from '@daybook/core';
import { KanbanCard } from '../components/KanbanCard';
import { useDayBook } from '../store/DayBookContext';

const UNASSIGNED_KEY = '__unassigned__';

export const DelegatedBoardView: React.FC = () => {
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
    showToast,
  } = useDayBook();

  const [search, setSearch] = useState('');
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [extraPeople, setExtraPeople] = useState<string[]>([]);
  const [newPersonInput, setNewPersonInput] = useState('');
  const [addingPerson, setAddingPerson] = useState(false);
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [dragOverPerson, setDragOverPerson] = useState<string | null>(null);

  const statusMap = useMemo(() => new Map(activeStatuses.map((s) => [s.id, s])), [activeStatuses]);

  // All items that are delegated (either status === DELEGATED or have an assignee filled)
  const delegatedItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeItems
      .filter((item) => {
        const isDel =
          item.statusId === STATUS_IDS.DELEGATED ||
          Boolean(item.assignee && item.assignee.trim().length > 0);
        if (!isDel) return false;
        const effDone = item.recurrence
          ? Boolean(getCurrentCycleCompletionLog(item, completionLogs, today))
          : isItemDone(item, statusMap);
        if (!showDone && effDone) return false;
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
        return da.localeCompare(db);
      });
  }, [activeItems, completionLogs, getEffectiveArea, search, selectedAreaId, showDone, statusMap, today]);

  // Build ordered columns per person
  const columns = useMemo(() => {
    const map = new Map<string, Item[]>();

    for (const p of extraPeople) {
      map.set(p, []);
    }

    for (const item of delegatedItems) {
      const key = item.assignee?.trim() || UNASSIGNED_KEY;
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }

    const entries = Array.from(map.entries()).sort((a, b) => {
      if (a[0] === UNASSIGNED_KEY) return 1;
      if (b[0] === UNASSIGNED_KEY) return -1;
      return b[1].length - a[1].length || a[0].localeCompare(b[0]);
    });

    return entries;
  }, [delegatedItems, extraPeople]);

  const handleDragStart = (item: Item, e: React.DragEvent) => {
    setDraggingItemId(item.id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/daybook-del-item', item.id);
  };

  const handleDropOnPerson = (targetKey: string, e: React.DragEvent) => {
    e.preventDefault();
    setDragOverPerson(null);
    const itemId = e.dataTransfer.getData('text/daybook-del-item') || draggingItemId;
    setDraggingItemId(null);
    if (!itemId) return;

    const item = activeItems.find((i) => i.id === itemId);
    if (!item) return;

    const nextAssignee = targetKey === UNASSIGNED_KEY ? null : targetKey;
    if ((item.assignee ?? null) === nextAssignee) return;

    const prevAssignee = item.assignee;
    void updateItem(item.id, {
      assignee: nextAssignee,
      statusId: isItemDone(item, statusMap) ? item.statusId : STATUS_IDS.DELEGATED,
    });
    showToast(
      nextAssignee
        ? `已将「${item.title || '事项'}」转交给 ${nextAssignee}`
        : `已取消「${item.title || '事项'}」的交办人`,
      {
        undoLabel: '撤销',
        onUndo: () => updateItem(item.id, { assignee: prevAssignee }),
      },
    );
  };

  const handleAddPersonColumn = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPersonInput.trim();
    if (!name) return;
    setExtraPeople((prev) => (prev.includes(name) ? prev : [...prev, name]));
    setNewPersonInput('');
    setAddingPerson(false);
  };

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--ink-primary)]">交办看板</h1>
          <p className="text-xs text-[var(--ink-muted)]">
            按跟进对象分列展示每人名下的任务与逾期状态 · 鼠标拖拽卡片可直接跨人转交
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 text-[var(--ink-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={showDone}
              onChange={(e) => setShowDone(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            显示已完成交付
          </label>

          <button
            type="button"
            onClick={() => setAddingPerson((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
          >
            <UserPlus className="h-3.5 w-3.5" /> 新增交办人列
          </button>

          <button
            type="button"
            onClick={() =>
              void openNewItemDrawer({
                statusId: STATUS_IDS.DELEGATED,
                areaId: selectedAreaId,
                startDate: today,
                dueDate: today,
              })
            }
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5" /> 新建交办
          </button>
        </div>
      </div>

      {/* Inline Add Person Column form */}
      {addingPerson && (
        <form
          onSubmit={handleAddPersonColumn}
          className="journal-card flex items-center gap-2 rounded-2xl p-3 max-w-md text-xs"
        >
          <input
            type="text"
            value={newPersonInput}
            onChange={(e) => setNewPersonInput(e.target.value)}
            placeholder="输入跟进人姓名（如：李四、财务小王）"
            className="flex-1 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-1.5 text-sm focus:border-[var(--accent)] focus:outline-none"
            autoFocus
          />
          <button
            type="submit"
            className="rounded-xl bg-[var(--accent)] px-3.5 py-1.5 font-medium text-white"
          >
            添加列
          </button>
        </form>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex w-64 items-center gap-2 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-3 py-1.5">
          <Search className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索交办人或任务内容..."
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

      {/* Person-Grouped Kanban Columns */}
      {columns.length === 0 ? (
        <div className="journal-card flex flex-1 flex-col items-center justify-center rounded-3xl py-16 text-center space-y-3">
          <UserRoundCheck className="h-10 w-10 text-[var(--ink-muted)] opacity-55" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[var(--ink-primary)]">目前还没有交办看板数据</p>
            <p className="text-xs text-[var(--ink-muted)]">
              点右上角「新增交办人列」或「新建交办」，把交出去的任务按人归列，随时一眼盯结果。
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 gap-4 overflow-x-auto pb-4 items-start">
          {columns.map(([personKey, colItems]) => {
            const isUnassigned = personKey === UNASSIGNED_KEY;
            const displayName = isUnassigned ? '待指派交办人' : personKey;
            const overdueCount = colItems.filter((it) => {
              const effDone = it.recurrence
                ? Boolean(getCurrentCycleCompletionLog(it, completionLogs, today))
                : isItemDone(it, statusMap);
              if (effDone) return false;
              const d = it.dueDate ?? it.nextOccurrenceDate;
              return Boolean(d && d < today);
            }).length;
            const isOver = dragOverPerson === personKey;

            return (
              <section
                key={personKey}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverPerson !== personKey) setDragOverPerson(personKey);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setDragOverPerson(null);
                  }
                }}
                onDrop={(e) => handleDropOnPerson(personKey, e)}
                className={`flex max-h-full w-[320px] shrink-0 flex-col rounded-3xl border p-3 transition-all ${
                  isOver
                    ? 'border-dashed border-[var(--accent)] bg-[var(--accent-soft)]/45 ring-2 ring-[var(--accent)]/35'
                    : 'border-[var(--border-warm)] bg-[var(--bg-sidebar)]/85'
                }`}
              >
                {/* Person Column Header */}
                <div className="mb-3 flex items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                        isUnassigned
                          ? 'bg-[var(--bg-card)] text-[var(--ink-muted)] border border-[var(--border-warm)]'
                          : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      }`}
                    >
                      {isUnassigned ? '?' : displayName.slice(0, 1)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h2 className="truncate text-sm font-bold text-[var(--ink-primary)]">
                          {displayName}
                        </h2>
                        <span className="rounded-full bg-[var(--bg-card)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink-muted)] tabular-nums">
                          {colItems.length}
                        </span>
                      </div>
                      {overdueCount > 0 && (
                        <span className="text-[11px] font-medium text-[var(--rose)]">
                          ⚠ {overdueCount} 项已逾期未回
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    title={`给 ${displayName} 新建交办任务`}
                    onClick={() =>
                      void openNewItemDrawer({
                        statusId: STATUS_IDS.DELEGATED,
                        assignee: isUnassigned ? null : personKey,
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
                      showStatusPill
                      showAssigneePill={false}
                      onDragStartItem={handleDragStart}
                      onDragEndItem={() => {
                        setDraggingItemId(null);
                        setDragOverPerson(null);
                      }}
                    />
                  ))}

                  {colItems.length === 0 && (
                    <div className="rounded-2xl border border-dashed border-[var(--border-warm)] py-10 text-center text-xs text-[var(--ink-muted)]">
                      {isOver ? `松手转交给 ${displayName}` : '拖拽卡片到此人名下'}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    void openNewItemDrawer({
                      statusId: STATUS_IDS.DELEGATED,
                      assignee: isUnassigned ? null : personKey,
                      areaId: selectedAreaId,
                      startDate: today,
                      dueDate: today,
                    })
                  }
                  className="mt-2.5 flex w-full items-center justify-center gap-1 rounded-2xl py-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-card)] hover:text-[var(--accent)] transition"
                >
                  <Plus className="h-3.5 w-3.5" /> 交给{isUnassigned ? '他人' : displayName}新任务
                </button>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
