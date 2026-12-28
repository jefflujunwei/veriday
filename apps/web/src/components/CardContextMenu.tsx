import React, { useEffect, useRef } from 'react';
import {
  Archive,
  ArchiveRestore,
  CalendarArrowUp,
  CheckCircle2,
  FolderKanban,
  Pencil,
  Trash2,
} from 'lucide-react';
import {
  STATUS_IDS,
  addDays,
  formatChineseDate,
  formatDateParts,
  getCurrentCycleCompletionLog,
  getWeekday,
  isItemDone,
  parseDateStr,
  type Priority,
} from '@daybook/core';
import { useDayBook } from '../store/DayBookContext';

const PRIORITY_OPTIONS: Array<{ val: Priority; label: string; color: string }> = [
  { val: 'high', label: '高', color: '#C85A5A' },
  { val: 'medium', label: '中', color: '#B07B2F' },
  { val: 'low', label: '低', color: '#537F65' },
  { val: 'none', label: '无', color: '#8C8275' },
];

export const CardContextMenu: React.FC = () => {
  const {
    today,
    contextMenu,
    setContextMenu,
    activeStatuses,
    activeAreas,
    activeProjects,
    completionLogs,
    openItemDrawer,
    updateItem,
    getAreaCardSurface,
    toggleItemComplete,
    changeItemStatus,
    moveRecurringOccurrence,
    skipRecurringOccurrence,
    postponeItemToTomorrow,
    showToast,
    archiveItem,
    unarchiveItem,
    deleteItem,
  } = useDayBook();

  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClick);
    };
  }, [contextMenu, setContextMenu]);

  if (!contextMenu) return null;

  const { item, occurrenceDate, x, y } = contextMenu;
  const statusMap = new Map(activeStatuses.map((s) => [s.id, s]));
  const doneLog = getCurrentCycleCompletionLog(item, completionLogs, today, occurrenceDate);
  const effectiveOcc =
    occurrenceDate ?? doneLog?.occurrenceDate ?? item.nextOccurrenceDate ?? today;
  const done = item.recurrence ? Boolean(doneLog) : isItemDone(item, statusMap);
  const displayedStatusId = item.recurrence && done ? STATUS_IDS.DONE : item.statusId;

  // Clamp coordinates so menu stays fully within viewport
  const menuW = 286;
  const menuH = 420;
  const left = Math.max(10, Math.min(x, window.innerWidth - menuW - 10));
  const top = Math.max(10, Math.min(y, window.innerHeight - menuH - 10));

  const close = () => setContextMenu(null);

  const baseDate = (() => {
    const d = item.recurrence ? effectiveOcc : (item.dueDate ?? item.startDate ?? today);
    return d >= today ? d : today;
  })();
  const baseParsed = parseDateStr(baseDate);
  const nextMonthY = baseParsed.month === 12 ? baseParsed.year + 1 : baseParsed.year;
  const nextMonthM = baseParsed.month === 12 ? 1 : baseParsed.month + 1;
  const daysToNextMon = 8 - getWeekday(baseDate); // 1=Mon -> +7, 7=Sun -> +1
  const quickDates = [
    { label: '延后1天', target: addDays(baseDate, 1) },
    { label: '下周一', target: addDays(baseDate, daysToNextMon) },
    { label: '+1周', target: addDays(baseDate, 7) },
    { label: '下月1日', target: formatDateParts(nextMonthY, nextMonthM, 1) },
  ];

  const rescheduleTo = (targetDate: string, label: string) => {
    close();
    if (item.recurrence) {
      void moveRecurringOccurrence(item.id, effectiveOcc, targetDate);
      return;
    }
    const prevStart = item.startDate;
    const prevDue = item.dueDate;
    void updateItem(item.id, { startDate: targetDate, dueDate: targetDate });
    showToast(`已将「${item.title || '事项'}」${label}至 ${formatChineseDate(targetDate)}`, {
      undoLabel: '撤销',
      onUndo: () => updateItem(item.id, { startDate: prevStart, dueDate: prevDue }),
    });
  };

  return (
    <div
      ref={menuRef}
      data-drawer-keep-open="true"
      style={{ left, top, width: menuW }}
      className="fixed z-[70] journal-float rounded-2xl p-2.5 text-xs space-y-2.5 select-none"
    >
      {/* Quick top actions */}
      <div className="grid grid-cols-3 gap-1">
        <button
          type="button"
          onClick={() => {
            close();
            openItemDrawer(item.id, item.recurrence ? effectiveOcc : null, true);
          }}
          className="flex flex-col items-center gap-1 rounded-xl py-2 text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] transition"
        >
          <Pencil className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>编辑详情</span>
        </button>
        <button
          type="button"
          onClick={() => {
            void toggleItemComplete(item, item.recurrence ? effectiveOcc : undefined);
            close();
          }}
          className="flex flex-col items-center gap-1 rounded-xl py-2 text-[var(--ink-primary)] hover:bg-[var(--sage-soft)] transition"
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--sage)]" />
          <span>{done ? '恢复待办' : '标记完成'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            void postponeItemToTomorrow(item, item.recurrence ? effectiveOcc : undefined);
            close();
          }}
          className="flex flex-col items-center gap-1 rounded-xl py-2 text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] transition"
        >
          <CalendarArrowUp className="h-3.5 w-3.5 text-[var(--amber)]" />
          <span>顺延明天</span>
        </button>
      </div>

      {/* Quick reschedule pills (instant cross-week / cross-month move) */}
      <div className="space-y-1 px-1">
        <div className="text-[11px] font-medium text-[var(--ink-muted)]">快捷改期</div>
        <div className="grid grid-cols-4 gap-1">
          {quickDates.map((q) => (
            <button
              key={q.label}
              type="button"
              title={`改期至 ${formatChineseDate(q.target, true)}`}
              onClick={() => rescheduleTo(q.target, q.label)}
              className="rounded-lg bg-[var(--bg-subtle)] py-1 text-[11px] font-medium text-[var(--ink-primary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] transition cursor-pointer"
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>

      <hr className="border-[var(--border-warm)]" />

      {/* Status quick switch */}
      <div className="space-y-1.5 px-1">
        <div className="text-[11px] font-medium text-[var(--ink-muted)]">修改状态</div>
        <div className="flex flex-wrap gap-1">
          {activeStatuses.map((st) => {
            const active = displayedStatusId === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  void changeItemStatus(item, st.id, item.recurrence ? effectiveOcc : undefined);
                  close();
                }}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium transition"
                style={
                  active
                    ? { backgroundColor: st.color, color: '#fff' }
                    : { backgroundColor: `${st.color}1C`, color: st.color }
                }
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: active ? '#fff' : st.color }}
                />
                {st.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Single Area switch (changes card background immediately!) */}
      <div className="space-y-1.5 px-1">
        <div className="text-[11px] font-medium text-[var(--ink-muted)]">所属领域（决定卡片底色）</div>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => {
              void updateItem(item.id, { areaId: null });
              close();
            }}
            className={`rounded-full px-2.5 py-0.5 transition ${
              !item.areaId
                ? 'bg-[var(--ink-primary)] text-[var(--bg-card)]'
                : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
            }`}
          >
            无领域
          </button>
          {activeAreas.map((area) => {
            const active = item.areaId === area.id;
            return (
              <button
                key={area.id}
                type="button"
                onClick={() => {
                  void updateItem(item.id, { areaId: area.id });
                  close();
                }}
                className="rounded-full px-2.5 py-0.5 font-medium transition"
                style={
                  active
                    ? { backgroundColor: area.color, color: '#fff' }
                    : { backgroundColor: getAreaCardSurface(area).bg, color: area.color, border: `1px solid ${area.color}55` }
                }
              >
                {area.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Priority */}
      <div className="space-y-1.5 px-1">
        <div className="text-[11px] font-medium text-[var(--ink-muted)]">优先级</div>
        <div className="grid grid-cols-4 gap-1">
          {PRIORITY_OPTIONS.map((p) => {
            const active = item.priority === p.val;
            return (
              <button
                key={p.val}
                type="button"
                onClick={() => {
                  void updateItem(item.id, { priority: p.val });
                  close();
                }}
                className="rounded-lg py-1 font-medium transition"
                style={
                  active
                    ? { backgroundColor: p.color, color: '#fff' }
                    : { backgroundColor: 'var(--bg-subtle)', color: p.color }
                }
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Optional Project */}
      {activeProjects.length > 0 && (
        <div className="space-y-1 px-1">
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)]">
            <FolderKanban className="h-3 w-3" /> 所属项目
          </div>
          <select
            value={item.projectId ?? ''}
            onChange={(e) => {
              void updateItem(item.id, { projectId: e.target.value || null });
              close();
            }}
            className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-2.5 py-1.5 text-xs text-[var(--ink-primary)]"
          >
            <option value="">不归属项目</option>
            {activeProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <hr className="border-[var(--border-warm)]" />

      {/* Archive & Delete (both instantly undoable via Toast!) */}
      {item.recurrence && occurrenceDate ? (
        <div className="space-y-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                close();
                void skipRecurringOccurrence(item.id, effectiveOcc);
              }}
              className="flex items-center justify-center gap-1 rounded-xl bg-[var(--amber-soft)] py-2 font-medium text-[var(--amber)] hover:opacity-90 transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
              仅删本次
            </button>
            <button
              type="button"
              onClick={() => {
                close();
                void deleteItem(item.id);
              }}
              className="flex items-center justify-center gap-1 rounded-xl bg-[var(--rose-soft)]/60 py-2 font-medium text-[var(--rose)] hover:bg-[var(--rose-soft)] transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除全周期
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              close();
              if (item.archivedAt) {
                void unarchiveItem(item.id);
              } else {
                void archiveItem(item.id);
              }
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-subtle)]/75 py-1.5 font-medium text-[var(--ink-primary)] hover:bg-[var(--sage-soft)] hover:text-[var(--sage)] transition"
          >
            {item.archivedAt ? (
              <>
                <ArchiveRestore className="h-3.5 w-3.5" /> 取消归档
              </>
            ) : (
              <>
                <Archive className="h-3.5 w-3.5" /> 归档整条周期
              </>
            )}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              close();
              if (item.archivedAt) {
                void unarchiveItem(item.id);
              } else {
                void archiveItem(item.id);
              }
            }}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-subtle)]/75 py-2 font-medium text-[var(--ink-primary)] hover:bg-[var(--sage-soft)] hover:text-[var(--sage)] transition"
          >
            {item.archivedAt ? (
              <>
                <ArchiveRestore className="h-3.5 w-3.5" /> 取消归档
              </>
            ) : (
              <>
                <Archive className="h-3.5 w-3.5" /> 归档
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              close();
              void deleteItem(item.id);
            }}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--rose-soft)]/60 py-2 font-medium text-[var(--rose)] hover:bg-[var(--rose-soft)] transition"
          >
            <Trash2 className="h-3.5 w-3.5" />
            删除
          </button>
        </div>
      )}
    </div>
  );
};
