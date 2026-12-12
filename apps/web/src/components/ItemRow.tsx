import React from 'react';
import {
  Calendar,
  CalendarArrowUp,
  CheckSquare,
  FolderKanban,
  Paperclip,
  Repeat,
  UserRoundCheck,
} from 'lucide-react';
import {
  diffDays,
  formatChineseDate,
  formatRecurrenceSummary,
  getCurrentCycleCompletionLog,
  isItemDone,
  type Item,
} from '@daybook/core';
import { StatusPicker } from './StatusPicker';
import { useDayBook } from '../store/DayBookContext';

interface ItemRowProps {
  item: Item;
  occurrenceDate?: string;
  compact?: boolean;
  showPostpone?: boolean;
}

const PRIORITY_BADGE: Record<string, { label: string; color: string; bg: string }> = {
  high: { label: '高优先', color: '#B64F4F', bg: 'var(--rose-soft)' },
  medium: { label: '中优先', color: '#A9742C', bg: 'var(--amber-soft)' },
  low: { label: '低优先', color: '#587863', bg: 'var(--sage-soft)' },
};

export const ItemRow: React.FC<ItemRowProps> = ({
  item,
  occurrenceDate,
  compact = false,
  showPostpone = false,
}) => {
  const {
    today,
    activeStatuses,
    activeProjects,
    subtasks,
    completionLogs,
    attachments,
    selectedItemId,
    openItemDrawer,
    setContextMenu,
    getEffectiveArea,
    getAreaCardSurface,
    postponeItemToTomorrow,
  } = useDayBook();

  const statusMap = new Map(activeStatuses.map((s) => [s.id, s]));
  const projectMap = new Map(activeProjects.map((p) => [p.id, p]));
  const area = getEffectiveArea(item);
  const surface = getAreaCardSurface(area);
  const project = item.projectId ? projectMap.get(item.projectId) : null;

  const doneLog = getCurrentCycleCompletionLog(item, completionLogs, today, occurrenceDate);
  const effectiveOcc =
    occurrenceDate ?? doneLog?.occurrenceDate ?? item.nextOccurrenceDate ?? today;
  const done = item.recurrence ? Boolean(doneLog) : isItemDone(item, statusMap);

  const itemSubtasks = subtasks.filter((s) => !s.deletedAt && s.itemId === item.id);
  const doneSubtasks = itemSubtasks.filter((s) => s.isDone).length;
  const itemAttachments = attachments.filter((a) => !a.deletedAt && a.itemId === item.id);

  const displayDate = item.recurrence
    ? occurrenceDate ?? doneLog?.occurrenceDate ?? item.nextOccurrenceDate
    : item.dueDate ?? item.startDate;
  const isOverdue = !done && Boolean(displayDate && displayDate < today);
  const overdueDays = isOverdue && displayDate ? diffDays(displayDate, today) : 0;

  const isSpan =
    !item.recurrence && Boolean(item.startDate && item.dueDate && item.startDate < item.dueDate);
  const prio = PRIORITY_BADGE[item.priority];
  const isSelected = selectedItemId === item.id;

  return (
    <div
      data-item-card={`${item.id}::${item.recurrence ? effectiveOcc : ''}`}
      onClick={() => openItemDrawer(item.id, item.recurrence ? effectiveOcc : null)}
      onContextMenu={(e) => {
        e.preventDefault();
        setContextMenu({
          item,
          occurrenceDate: item.recurrence ? effectiveOcc : undefined,
          x: e.clientX,
          y: e.clientY,
        });
      }}
      style={{
        backgroundColor: done ? undefined : surface.bg,
        borderTopColor: isSelected ? surface.accent : done ? undefined : surface.border,
        borderRightColor: isSelected ? surface.accent : done ? undefined : surface.border,
        borderBottomColor: isSelected ? surface.accent : done ? undefined : surface.border,
        borderLeftColor: !done && area ? surface.accent : isSelected ? surface.accent : done ? undefined : surface.border,
        borderLeftWidth: !done && area ? 3 : undefined,
      }}
      className={`group relative flex items-start gap-2.5 rounded-2xl border transition-all cursor-pointer ${
        compact ? 'px-3 py-2.5' : 'px-4 py-3.5'
      } ${
        done
          ? 'bg-[var(--bg-subtle)]/60 border-transparent opacity-65'
          : 'shadow-[0_1px_4px_rgba(64,48,32,0.04)] hover:shadow-[0_3px_12px_rgba(64,48,32,0.08)]'
      } ${isSelected ? 'ring-2' : ''}`}
    >
      {/* Direct Status Picker */}
      <StatusPicker
        item={item}
        occurrenceDate={item.recurrence ? effectiveOcc : undefined}
        size="sm"
        className="mt-0.5"
      />

      {/* Main content */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <p
            title={item.title || '未命名事项'}
            className={`min-w-0 flex-1 truncate text-[15px] leading-snug font-semibold ${
              done ? 'line-through text-[var(--ink-muted)]' : 'text-[var(--ink-primary)]'
            }`}
          >
            {item.title || '未命名事项'}
          </p>

          {showPostpone && !done && (
            <button
              type="button"
              title="顺延到明天"
              onClick={(e) => {
                e.stopPropagation();
                void postponeItemToTomorrow(item, item.recurrence ? effectiveOcc : undefined);
              }}
              className="opacity-100 md:opacity-0 md:group-hover:opacity-100 shrink-0 inline-flex items-center gap-1 rounded-lg bg-[var(--bg-card)]/80 px-2 py-1 text-xs text-[var(--ink-secondary)] hover:text-[var(--accent)] transition"
            >
              <CalendarArrowUp className="h-3.5 w-3.5" />
              <span>明天</span>
            </button>
          )}
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
          {/* Single Area pill */}
          {area && (
            <span
              className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-card)]/85 px-2 py-0.5 font-medium"
              style={{ color: area.color }}
            >
              {area.name}
            </span>
          )}

          {/* Optional Project pill */}
          {project && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-card)]/75 px-2 py-0.5 text-[var(--ink-secondary)]">
              <FolderKanban className="h-3 w-3" />
              {project.name}
            </span>
          )}

          {/* Delegated assignee */}
          {item.assignee && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)]">
              <UserRoundCheck className="h-3 w-3" />
              {item.assignee}
            </span>
          )}

          {/* Date */}
          {displayDate && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 tabular-nums ${
                isOverdue
                  ? 'bg-[var(--rose-soft)] text-[var(--rose)] font-medium'
                  : displayDate === today
                    ? 'bg-[var(--amber-soft)] text-[var(--amber)] font-medium'
                    : 'bg-[var(--bg-card)]/80 text-[var(--ink-secondary)]'
              }`}
            >
              <Calendar className="h-3 w-3" />
              {isSpan && item.startDate && item.dueDate
                ? `${item.startDate.slice(5)} ~ ${item.dueDate.slice(5)}`
                : displayDate === today
                  ? '今天'
                  : formatChineseDate(displayDate)}
              {isOverdue && ` · 逾期${overdueDays}天`}
            </span>
          )}

          {item.recurrence && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-card)]/80 px-2 py-0.5 text-[var(--ink-secondary)]">
              <Repeat className="h-3 w-3 text-[var(--sage)]" />
              {formatRecurrenceSummary(item.recurrence)}
            </span>
          )}

          {prio && !done && (
            <span
              className="rounded-full px-2 py-0.5 font-medium"
              style={{ backgroundColor: prio.bg, color: prio.color }}
            >
              {prio.label}
            </span>
          )}

          {itemSubtasks.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[var(--ink-muted)] tabular-nums ml-0.5">
              <CheckSquare className="h-3 w-3" />
              {doneSubtasks}/{itemSubtasks.length}
            </span>
          )}

          {itemAttachments.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[var(--ink-muted)] tabular-nums ml-0.5">
              <Paperclip className="h-3 w-3" />
              {itemAttachments.length}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
