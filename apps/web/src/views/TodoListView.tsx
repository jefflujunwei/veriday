import React, { useMemo, useState } from 'react';
import { Archive, Search } from 'lucide-react';
import { STATUS_IDS, isItemDone, type Priority } from '@daybook/core';
import { ItemRow } from '../components/ItemRow';
import { QuickAddBar } from '../components/QuickAddBar';
import { useDayBook } from '../store/DayBookContext';

export const TodoListView: React.FC = () => {
  const {
    activeItems,
    activeStatuses,
    activeAreas,
    getEffectiveArea,
    archiveAllDoneItems,
  } = useDayBook();

  const [search, setSearch] = useState('');
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);
  const [selectedPriority, setSelectedPriority] = useState<Priority | 'all'>('all');
  const [showCompleted, setShowCompleted] = useState(false);

  const statusMap = useMemo(() => new Map(activeStatuses.map((s) => [s.id, s])), [activeStatuses]);

  const doneCount = useMemo(
    () => activeItems.filter((it) => !it.recurrence && isItemDone(it, statusMap)).length,
    [activeItems, statusMap],
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeItems
      .filter((item) => {
        if (!showCompleted && isItemDone(item, statusMap)) return false;
        if (selectedAreaId && getEffectiveArea(item)?.id !== selectedAreaId) return false;
        if (selectedPriority !== 'all' && item.priority !== selectedPriority) return false;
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
  }, [activeItems, getEffectiveArea, search, selectedAreaId, selectedPriority, showCompleted, statusMap]);

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-20 md:pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--ink-primary)]">待办清单</h1>
          <p className="text-xs text-[var(--ink-muted)]">
            按截止日期与领域聚焦清单 · 右键任意卡片可快捷改状态、归档或删除
          </p>
        </div>

        {doneCount > 0 && (
          <button
            type="button"
            onClick={() => void archiveAllDoneItems()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--sage-soft)] hover:text-[var(--sage)] transition"
          >
            <Archive className="h-3.5 w-3.5" />
            一键归档已完成 ({doneCount})
          </button>
        )}
      </div>

      {/* Filter bar */}
      <div className="journal-card rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex flex-1 min-w-[200px] items-center gap-2 rounded-xl bg-[var(--bg-paper)] border border-[var(--border-warm)] px-3 py-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索标题、备注或交办人..."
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

      <QuickAddBar
        defaultStatusId={STATUS_IDS.TODO}
        defaultAreaId={selectedAreaId}
        placeholder="快速新增一条待办事项..."
      />

      <div className="space-y-2">
        {filteredItems.length === 0 ? (
          <div className="journal-card rounded-3xl py-12 text-center text-xs text-[var(--ink-muted)]">
            当前筛选条件下暂无待办事项。
          </div>
        ) : (
          filteredItems.map((it) => <ItemRow key={it.id} item={it} showPostpone />)
        )}
      </div>
    </div>
  );
};
