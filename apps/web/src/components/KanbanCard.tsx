import React from 'react';
import {
  Calendar,
  Check,
  CheckSquare,
  Flag,
  FolderKanban,
  GripVertical,
  Paperclip,
  Repeat,
  UserRoundCheck,
} from 'lucide-react';
import {
  STATUS_IDS,
  diffDays,
  formatChineseDate,
  formatRecurrenceSummary,
  getCurrentCycleCompletionLog,
  isItemDone,
  type Item,
} from '@daybook/core';
import { useDayBook } from '../store/DayBookContext';

interface KanbanCardProps {
  item: Item;
  showStatusPill?: boolean;
  showAssigneePill?: boolean;
  onDragStartItem: (item: Item, e: React.DragEvent) => void;
  onDragEndItem?: () => void;
}

const PRIORITY_META: Record<string, { label: string; color: string; bg: string }> = {
  high: { label: '高优先', color: '#B64F4F', bg: 'var(--rose-soft)' },
  medium: { label: '中优先', color: '#A9742C', bg: 'var(--amber-soft)' },
  low: { label: '低优先', color: '#537F65', bg: 'var(--sage-soft)' },
};

function summarizeMarkdown(md: string): string {
  return md
    .replace(/^#+\s+/gm, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '')
    .replace(/^>\s+/gm, '')
    .replace(/^\s*\|[\s:|-]+\|\s*$/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const KanbanCard: React.FC<KanbanCardProps> = ({
  item,
  showStatusPill = false,
  showAssigneePill = true,
  onDragStartItem,
  onDragEndItem,
}) => {
  const {
    today,
    activeStatuses,
    projects,
    subtasks,
    completionLogs,
    attachments,
    selectedItemId,
    openItemDrawer,
    setContextMenu,
    getEffectiveArea,
    getAreaCardSurface,
    toggleItemComplete,
  } = useDayBook();

  const statusMap = new Map(activeStatuses.map((s) => [s.id, s]));
  const doneLog = getCurrentCycleCompletionLog(item, completionLogs, today);
  const effectiveOcc = doneLog?.occurrenceDate ?? item.nextOccurrenceDate ?? today;
  const done = item.recurrence ? Boolean(doneLog) : isItemDone(item, statusMap);
  const rawStatus = statusMap.get(item.statusId);
  const status =
    item.recurrence && done ? (statusMap.get(STATUS_IDS.DONE) ?? rawStatus) : rawStatus;
  const area = getEffectiveArea(item);
  const surface = getAreaCardSurface(area);
  const project = item.projectId
    ? projects.find((p) => !p.deletedAt && p.id === item.projectId) ?? null
    : null;

  const itemSubtasks = subtasks.filter((s) => !s.deletedAt && s.itemId === item.id);
  const doneSubtasks = itemSubtasks.filter((s) => s.isDone).length;
  const subPct = itemSubtasks.length
    ? Math.round((doneSubtasks / itemSubtasks.length) * 100)
    : 0;

  const itemAttachments = attachments.filter((a) => !a.deletedAt && a.itemId === item.id);
  const notePreview = summarizeMarkdown(item.notesMd);

  const displayDate = item.recurrence
    ? doneLog?.occurrenceDate ?? item.nextOccurrenceDate
    : item.dueDate ?? item.startDate;
  const isOverdue = !done && Boolean(displayDate && displayDate < today);
  const overdueDays = isOverdue && displayDate ? diffDays(displayDate, today) : 0;
  const isSpan =
    !item.recurrence && Boolean(item.startDate && item.dueDate && item.startDate < item.dueDate);

  const prio = PRIORITY_META[item.priority];
  const isSelected = selectedItemId === item.id;

  return (
    <div
      draggable
      onDragStart={(e) => onDragStartItem(item, e)}
      onDragEnd={() => onDragEndItem?.()}
      onClick={() => {
        if (window.innerWidth < 768) {
          openItemDrawer(item.id, item.recurrence ? effectiveOcc : null);
        }
      }}
      onDoubleClick={() => openItemDrawer(item.id, item.recurrence ? effectiveOcc : null)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setContextMenu({
          item,
          occurrenceDate: item.recurrence ? effectiveOcc : undefined,
          x: e.clientX,
          y: e.clientY,
        });
      }}
      style={{
        backgroundColor: surface.bg,
        borderColor: isSelected ? surface.accent : surface.border,
      }}
      className={`group relative cursor-grab active:cursor-grabbing rounded-2xl border p-3.5 space-y-2.5 transition-all shadow-[0_1px_4px_rgba(64,48,32,0.05)] hover:shadow-[0_6px_18px_rgba(64,48,32,0.1)] ${
        isSelected ? 'ring-2' : ''
      } ${done ? 'opacity-65' : ''}`}
    >
      {/* Top row: Drag handle + Area & Priority + Quick Complete */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <GripVertical className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)] opacity-45 group-hover:opacity-90" />
          {area && (
            <span
              className="rounded-full bg-[var(--bg-card)]/85 px-2 py-0.5 text-[10.5px] font-semibold"
              style={{ color: area.color }}
            >
              {area.name}
            </span>
          )}
          {prio && !done && (
            <span
              className="inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10.5px] font-medium"
              style={{ backgroundColor: prio.bg, color: prio.color }}
            >
              <Flag className="h-2.5 w-2.5 fill-current" />
              {prio.label}
            </span>
          )}
        </div>

        <button
          type="button"
          title={done ? '取消完成' : '标记完成'}
          onClick={(e) => {
            e.stopPropagation();
            void toggleItemComplete(item, item.recurrence ? effectiveOcc : undefined);
          }}
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition ${
            done
              ? 'border-[var(--sage)] bg-[var(--sage)] text-white'
              : 'border-[var(--border-strong)] bg-[var(--bg-card)]/90 hover:border-[var(--sage)]'
          }`}
        >
          {done && <Check className="h-3 w-3 stroke-[3]" />}
        </button>
      </div>

      {/* Title */}
      <h4
        title={item.title || '未命名事项'}
        className={`truncate text-[14px] font-semibold leading-snug ${
          done ? 'line-through text-[var(--ink-muted)]' : 'text-[var(--ink-primary)]'
        }`}
      >
        {item.title || '未命名事项'}
      </h4>

      {/* Optional Note Preview */}
      {notePreview && (
        <p className="line-clamp-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
          {notePreview}
        </p>
      )}

      {/* Subtask progress bar */}
      {itemSubtasks.length > 0 && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[var(--ink-secondary)] tabular-nums">
            <span className="inline-flex items-center gap-1">
              <CheckSquare className="h-3 w-3 text-[var(--sage)]" />
              子任务 {doneSubtasks}/{itemSubtasks.length}
            </span>
            <span>{subPct}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-card)]/85">
            <div
              className="h-full rounded-full bg-[var(--sage)] transition-all"
              style={{ width: `${subPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Footer metadata pills */}
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
        {showStatusPill && status && (
          <span
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium"
            style={{ backgroundColor: `${status.color}20`, color: status.color }}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: status.color }} />
            {status.name}
          </span>
        )}

        {showAssigneePill && item.assignee && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)]">
            <UserRoundCheck className="h-3 w-3" />
            {item.assignee}
          </span>
        )}

        {project && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-card)]/80 px-2 py-0.5 text-[var(--ink-secondary)] max-w-[150px] truncate">
            <FolderKanban className="h-3 w-3 shrink-0" />
            <span className="truncate">{project.name}</span>
          </span>
        )}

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
              ? `${item.startDate.slice(5)}~${item.dueDate.slice(5)}`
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

        {itemAttachments.length > 0 && (
          <span className="inline-flex items-center gap-0.5 text-[var(--ink-muted)] tabular-nums ml-auto">
            <Paperclip className="h-3 w-3" />
            {itemAttachments.length}
          </span>
        )}
      </div>
    </div>
  );
};
