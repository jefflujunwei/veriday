import React, { useMemo, useState } from 'react';
import { CalendarClock, Check, Moon, Plus, Repeat } from 'lucide-react';
import {
  formatChineseDate,
  formatRecurrenceSummary,
  getCalendarDayMeta,
  getCurrentCycleCompletionLog,
  type RecurrenceRule,
} from '@daybook/core';
import { useDayBook } from '../store/DayBookContext';

type RecurFilter = 'all' | 'fixed_solar' | 'after_completion' | 'fixed_lunar';

export const RecurringView: React.FC = () => {
  const {
    today,
    activeItems,
    completionLogs,
    openItemDrawer,
    openNewItemDrawer,
    setContextMenu,
    getEffectiveArea,
    getAreaCardSurface,
    toggleItemComplete,
  } = useDayBook();

  const [filter, setFilter] = useState<RecurFilter>('all');

  const recurringItems = useMemo(
    () =>
      activeItems
        .filter((it) => it.recurrence && (filter === 'all' || it.recurrence.mode === filter))
        .sort((a, b) => {
          const da = a.nextOccurrenceDate ?? '9999-12-31';
          const db = b.nextOccurrenceDate ?? '9999-12-31';
          return da.localeCompare(db);
        }),
    [activeItems, filter],
  );

  const createPresetRecurring = async (mode: RecurrenceRule['mode']) => {
    const todayMeta = getCalendarDayMeta(today);
    const rule: RecurrenceRule =
      mode === 'fixed_lunar'
        ? {
            mode: 'fixed_lunar',
            freq: 'yearly',
            lunarMonth: todayMeta.lunarMonth,
            lunarDay: todayMeta.lunarDay,
            leapStrategy: 'regular_only',
          }
        : mode === 'after_completion'
          ? { mode: 'after_completion', unit: 'day', interval: 30 }
          : { mode: 'fixed_solar', freq: 'weekly', interval: 1, byWeekday: [1, 3, 5] };

    await openNewItemDrawer({
      title: '',
      startDate: today,
      recurrence: rule,
      areaId: mode === 'fixed_lunar' ? 'area_family' : 'area_life',
    });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-20 md:pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--ink-primary)]">周期管理</h1>
          <p className="text-xs text-[var(--ink-muted)]">
            规则与打卡记录分离，支持公历固定、完成后顺延、以及农历生日/节日
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => void createPresetRecurring('fixed_solar')}
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent)] px-3 py-1.5 font-medium text-white hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-3.5 w-3.5" /> 公历周期
          </button>
          <button
            type="button"
            onClick={() => void createPresetRecurring('after_completion')}
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
          >
            <Plus className="h-3.5 w-3.5" /> 完成后 N 天
          </button>
          <button
            type="button"
            onClick={() => void createPresetRecurring('fixed_lunar')}
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--amber-soft)] px-3 py-1.5 font-medium text-[var(--amber)] hover:opacity-90"
          >
            <Moon className="h-3.5 w-3.5" /> 农历周期
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs">
        {[
          { id: 'all', label: '全部规则' },
          { id: 'fixed_solar', label: '公历固定' },
          { id: 'after_completion', label: '完成后弹性' },
          { id: 'fixed_lunar', label: '农历周期' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id as RecurFilter)}
            className={`rounded-full px-3.5 py-1 font-medium transition ${
              filter === tab.id
                ? 'bg-[var(--ink-primary)] text-[var(--bg-card)]'
                : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {recurringItems.length === 0 ? (
        <div className="journal-card rounded-3xl py-14 text-center space-y-2">
          <Repeat className="mx-auto h-8 w-8 text-[var(--ink-muted)] opacity-50" />
          <p className="text-sm font-medium text-[var(--ink-secondary)]">暂无此类周期规则</p>
          <p className="text-xs text-[var(--ink-muted)]">点击右上角按钮即可快速创建。</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {recurringItems.map((item) => {
            const logs = completionLogs.filter((l) => !l.deletedAt && l.itemId === item.id);
            const doneLog = getCurrentCycleCompletionLog(item, completionLogs, today);
            const checkedCurrent = Boolean(doneLog);
            const effectiveOcc = doneLog?.occurrenceDate ?? item.nextOccurrenceDate ?? today;
            const nextDate = item.nextOccurrenceDate;
            const nextMeta = nextDate ? getCalendarDayMeta(nextDate) : null;
            const area = getEffectiveArea(item);
            const surface = getAreaCardSurface(area);

            return (
              <div
                key={item.id}
                onClick={() => openItemDrawer(item.id, effectiveOcc)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({ item, occurrenceDate: effectiveOcc, x: e.clientX, y: e.clientY });
                }}
                style={{ backgroundColor: surface.bg, borderColor: surface.border }}
                className={`rounded-3xl border p-4 space-y-3 cursor-pointer hover:shadow-sm transition ${
                  checkedCurrent ? 'opacity-70' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-card)]/85 px-2.5 py-0.5 text-[11px] font-medium"
                        style={{ color: surface.accent }}
                      >
                        {item.recurrence?.mode === 'fixed_lunar' ? (
                          <Moon className="h-3 w-3" />
                        ) : (
                          <Repeat className="h-3 w-3" />
                        )}
                        {formatRecurrenceSummary(item.recurrence)}
                      </span>
                      {area && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                          style={{ backgroundColor: `${area.color}20`, color: area.color }}
                        >
                          {area.name}
                        </span>
                      )}
                    </div>
                    <h3
                      title={item.title || '未命名周期'}
                      className={`mt-2 truncate text-sm font-semibold leading-snug ${
                        checkedCurrent
                          ? 'line-through text-[var(--ink-muted)]'
                          : 'text-[var(--ink-primary)]'
                      }`}
                    >
                      {item.title || '未命名周期'}
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void toggleItemComplete(item, effectiveOcc);
                    }}
                    className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                      checkedCurrent
                        ? 'bg-[var(--sage)] text-white'
                        : 'bg-[var(--bg-card)]/90 text-[var(--ink-primary)] hover:bg-[var(--accent)] hover:text-white'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {checkedCurrent ? '本期已完' : '打卡'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-warm)]/60 pt-2.5 text-xs text-[var(--ink-secondary)]">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <CalendarClock className="h-3.5 w-3.5 text-[var(--accent)]" />
                    下次：{nextDate ? formatChineseDate(nextDate, true) : '待定'}
                    {nextMeta ? ` (${nextMeta.lunarFullText.replace('农历', '')})` : ''}
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                    累计完成 {logs.length} 次
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
