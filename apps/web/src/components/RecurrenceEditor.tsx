import React from 'react';
import { CalendarClock, Moon, Repeat } from 'lucide-react';
import {
  formatChineseDate,
  formatLunarDayCn,
  formatLunarMonthCn,
  formatRecurrenceSummary,
  getCalendarDayMeta,
  getUpcomingOccurrences,
  parseDateStr,
  type FixedLunarRecurrence,
  type FixedSolarRecurrence,
  type LunarLeapStrategy,
  type MonthlyRuleKind,
  type RecurrenceRule,
  type RestDayShift,
} from '@daybook/core';

interface RecurrenceEditorProps {
  value: RecurrenceRule | null;
  anchorDate: string;
  onChange: (rule: RecurrenceRule | null) => void;
}

const WEEKDAYS = [
  { val: 1, label: '一' },
  { val: 2, label: '二' },
  { val: 3, label: '三' },
  { val: 4, label: '四' },
  { val: 5, label: '五' },
  { val: 6, label: '六' },
  { val: 7, label: '日' },
];

export const RecurrenceEditor: React.FC<RecurrenceEditorProps> = ({
  value,
  anchorDate,
  onChange,
}) => {
  const anchorParsed = parseDateStr(anchorDate);
  const anchorLunar = getCalendarDayMeta(anchorDate);

  const selectMode = (mode: 'none' | 'fixed_solar' | 'after_completion' | 'fixed_lunar') => {
    if (mode === 'none') {
      onChange(null);
      return;
    }
    if (mode === 'fixed_solar') {
      onChange({
        mode: 'fixed_solar',
        freq: 'weekly',
        interval: 1,
        byWeekday: [anchorLunar.weekday],
      });
      return;
    }
    if (mode === 'after_completion') {
      onChange({
        mode: 'after_completion',
        unit: 'day',
        interval: 14,
      });
      return;
    }
    onChange({
      mode: 'fixed_lunar',
      freq: 'yearly',
      lunarMonth: anchorLunar.lunarMonth,
      lunarDay: anchorLunar.lunarDay,
      leapStrategy: 'regular_only',
    });
  };

  const mode = value?.mode ?? 'none';
  const upcoming = value ? getUpcomingOccurrences(value, anchorDate, 3, anchorDate) : [];

  return (
    <div className="rounded-2xl border border-[var(--border-warm)] bg-[var(--bg-subtle)]/45 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
          <Repeat className="h-3.5 w-3.5 text-[var(--sage)]" />
          周期规则
        </span>
        {value && (
          <span className="text-xs font-medium text-[var(--accent)]">
            {formatRecurrenceSummary(value)}
          </span>
        )}
      </div>

      {/* Mode tabs */}
      <div className="grid grid-cols-4 gap-1.5 text-xs">
        {[
          { id: 'none', label: '不重复' },
          { id: 'fixed_solar', label: '公历固定' },
          { id: 'after_completion', label: '完成后' },
          { id: 'fixed_lunar', label: '农历周期' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => selectMode(tab.id as 'none' | 'fixed_solar' | 'after_completion' | 'fixed_lunar')}
            className={`rounded-xl py-1.5 font-medium transition ${
              mode === tab.id
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'bg-[var(--bg-card)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Fixed Solar options */}
      {value?.mode === 'fixed_solar' && (
        <div className="space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={value.freq}
              onChange={(e) => {
                const freq = e.target.value as FixedSolarRecurrence['freq'];
                const next: FixedSolarRecurrence = {
                  mode: 'fixed_solar',
                  freq,
                  interval: value.interval || 1,
                };
                if (freq === 'weekly') next.byWeekday = [anchorLunar.weekday];
                if (freq === 'monthly') {
                  next.monthlyKind = 'day_of_month';
                  next.dayOfMonth = anchorParsed.day;
                  next.useChineseWorkdays = true;
                  next.shiftIfRestDay = 'none';
                }
                if (freq === 'yearly') {
                  next.monthOfYear = anchorParsed.month;
                  next.dayOfMonth = anchorParsed.day;
                }
                if (freq === 'workdays') next.useChineseWorkdays = true;
                onChange(next);
              }}
              className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[var(--ink-primary)]"
            >
              <option value="daily">按天重复</option>
              <option value="workdays">仅工作日</option>
              <option value="weekly">按周重复</option>
              <option value="monthly">按月重复</option>
              <option value="yearly">按年重复</option>
            </select>

            {value.freq !== 'workdays' && (
              <label className="inline-flex items-center gap-1.5 text-[var(--ink-secondary)]">
                <span>每隔</span>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={value.interval}
                  onChange={(e) =>
                    onChange({ ...value, interval: Math.max(1, Number(e.target.value) || 1) })
                  }
                  className="w-14 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-center text-[var(--ink-primary)] tabular-nums"
                />
                <span>
                  {value.freq === 'daily'
                    ? '天'
                    : value.freq === 'weekly'
                      ? '周'
                      : value.freq === 'monthly'
                        ? '个月'
                        : '年'}
                </span>
              </label>
            )}
          </div>

          {value.freq === 'workdays' && (
            <label className="flex items-center gap-2 text-[var(--ink-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(value.useChineseWorkdays)}
                onChange={(e) => onChange({ ...value, useChineseWorkdays: e.target.checked })}
                className="accent-[var(--accent)]"
              />
              <span>自动遵循中国法定节假日与调休上班</span>
            </label>
          )}

          {value.freq === 'weekly' && (
            <div className="flex items-center gap-1.5">
              {WEEKDAYS.map((wd) => {
                const selected = (value.byWeekday ?? []).includes(wd.val);
                return (
                  <button
                    key={wd.val}
                    type="button"
                    onClick={() => {
                      const cur = value.byWeekday ?? [];
                      const next = selected
                        ? cur.filter((d) => d !== wd.val)
                        : [...cur, wd.val].sort((a, b) => a - b);
                      onChange({ ...value, byWeekday: next.length ? next : [wd.val] });
                    }}
                    className={`h-7 w-7 rounded-full font-medium transition ${
                      selected
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--bg-card)] text-[var(--ink-secondary)] border border-[var(--border-warm)]'
                    }`}
                  >
                    {wd.label}
                  </button>
                );
              })}
            </div>
          )}

          {value.freq === 'monthly' && (() => {
            const monthlyKind: MonthlyRuleKind = value.monthlyKind ?? 'day_of_month';
            const useCn = value.useChineseWorkdays !== false;
            const shift: RestDayShift = value.shiftIfRestDay ?? 'none';
            const rawNth = value.monthlyNth ?? 1;
            const isReverse = rawNth < 0;
            const absNth = Math.max(1, Math.abs(rawNth));
            const monthlyWeekday = value.monthlyWeekday ?? anchorLunar.weekday;

            const switchMonthlyKind = (kind: MonthlyRuleKind) => {
              if (kind === 'day_of_month') {
                onChange({
                  ...value,
                  monthlyKind: 'day_of_month',
                  dayOfMonth: value.dayOfMonth ?? anchorParsed.day,
                  useChineseWorkdays: useCn,
                  shiftIfRestDay: shift,
                });
              } else if (kind === 'nth_workday') {
                onChange({
                  ...value,
                  monthlyKind: 'nth_workday',
                  monthlyNth: value.monthlyKind === 'nth_workday' ? rawNth : 1,
                  useChineseWorkdays: useCn,
                  shiftIfRestDay: 'none',
                });
              } else if (kind === 'nth_weekday') {
                onChange({
                  ...value,
                  monthlyKind: 'nth_weekday',
                  monthlyNth: value.monthlyKind === 'nth_weekday' ? rawNth : 1,
                  monthlyWeekday,
                  useChineseWorkdays: useCn,
                  shiftIfRestDay: shift,
                });
              } else {
                onChange({
                  ...value,
                  monthlyKind: 'nth_restday',
                  monthlyNth: value.monthlyKind === 'nth_restday' ? rawNth : 1,
                  useChineseWorkdays: useCn,
                  shiftIfRestDay: 'none',
                });
              }
            };

            return (
              <div className="space-y-2.5">
                {/* 4 monthly positioning modes */}
                <div className="grid grid-cols-4 gap-1">
                  {[
                    { id: 'day_of_month', label: '固定日期' },
                    { id: 'nth_workday', label: '按工作日' },
                    { id: 'nth_weekday', label: '按星期几' },
                    { id: 'nth_restday', label: '按休息日' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => switchMonthlyKind(opt.id as MonthlyRuleKind)}
                      className={`rounded-xl py-1 text-[11px] font-medium transition ${
                        monthlyKind === opt.id
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/35'
                          : 'bg-[var(--bg-card)] text-[var(--ink-secondary)] border border-transparent hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* Mode 1: Fixed day of month */}
                {monthlyKind === 'day_of_month' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onChange({ ...value, monthlyKind: 'day_of_month', dayOfMonth: anchorParsed.day })}
                        className={`rounded-xl px-2.5 py-1 ${
                          value.dayOfMonth !== 'last'
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                            : 'bg-[var(--bg-card)] text-[var(--ink-secondary)]'
                        }`}
                      >
                        指定几号
                      </button>
                      {value.dayOfMonth !== 'last' && (
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            max={31}
                            value={typeof value.dayOfMonth === 'number' ? value.dayOfMonth : anchorParsed.day}
                            onChange={(e) =>
                              onChange({
                                ...value,
                                monthlyKind: 'day_of_month',
                                dayOfMonth: Math.max(1, Math.min(31, Number(e.target.value) || 1)),
                              })
                            }
                            className="w-14 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-center tabular-nums"
                          />
                          <span className="text-[var(--ink-secondary)]">日</span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => onChange({ ...value, monthlyKind: 'day_of_month', dayOfMonth: 'last' })}
                        className={`rounded-xl px-2.5 py-1 ${
                          value.dayOfMonth === 'last'
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                            : 'bg-[var(--bg-card)] text-[var(--ink-secondary)]'
                        }`}
                      >
                        月末最后一天
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[var(--ink-muted)]">遇休息日：</span>
                      <select
                        value={shift}
                        onChange={(e) =>
                          onChange({
                            ...value,
                            shiftIfRestDay: e.target.value as RestDayShift,
                            useChineseWorkdays: useCn,
                          })
                        }
                        className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-[var(--ink-primary)]"
                      >
                        <option value="none">不调整</option>
                        <option value="next_workday">顺延至下一工作日</option>
                        <option value="prev_workday">提前至上一工作日</option>
                      </select>
                    </div>

                    {shift !== 'none' && (
                      <label className="flex items-center gap-2 text-[var(--ink-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useCn}
                          onChange={(e) => onChange({ ...value, useChineseWorkdays: e.target.checked })}
                          className="accent-[var(--accent)]"
                        />
                        <span>遵循中国法定节假日与调休上班</span>
                      </label>
                    )}
                  </div>
                )}

                {/* Mode 2: Nth / Last Workday */}
                {monthlyKind === 'nth_workday' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={isReverse ? 'last' : 'first'}
                        onChange={(e) => {
                          const rev = e.target.value === 'last';
                          onChange({ ...value, monthlyNth: rev ? -absNth : absNth });
                        }}
                        className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-[var(--ink-primary)]"
                      >
                        <option value="first">正数第</option>
                        <option value="last">倒数第</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={23}
                        value={absNth}
                        onChange={(e) => {
                          const n = Math.max(1, Math.min(23, Number(e.target.value) || 1));
                          onChange({ ...value, monthlyNth: isReverse ? -n : n });
                        }}
                        className="w-14 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-center text-[var(--ink-primary)] tabular-nums"
                      />
                      <span className="text-[var(--ink-secondary)]">个工作日</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 text-[11px]">
                      {[
                        { label: '第 1 个工作日', val: 1 },
                        { label: '第 3 个工作日', val: 3 },
                        { label: '最后 1 个工作日', val: -1 },
                        { label: '倒数第 2 个工作日', val: -2 },
                      ].map((preset) => (
                        <button
                          key={preset.val}
                          type="button"
                          onClick={() => onChange({ ...value, monthlyNth: preset.val })}
                          className={`rounded-full px-2 py-0.5 transition ${
                            rawNth === preset.val
                              ? 'bg-[var(--accent)] text-white font-medium'
                              : 'bg-[var(--bg-card)] text-[var(--ink-secondary)] border border-[var(--border-warm)] hover:border-[var(--accent)]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <label className="flex items-center gap-2 text-[var(--ink-secondary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useCn}
                        onChange={(e) => onChange({ ...value, useChineseWorkdays: e.target.checked })}
                        className="accent-[var(--accent)]"
                      />
                      <span>遵循中国法定节假日与调休上班</span>
                    </label>
                  </div>
                )}

                {/* Mode 3: Nth / Last Weekday */}
                {monthlyKind === 'nth_weekday' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={rawNth}
                        onChange={(e) => onChange({ ...value, monthlyNth: Number(e.target.value) })}
                        className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1 text-[var(--ink-primary)]"
                      >
                        <option value={1}>第 1 个</option>
                        <option value={2}>第 2 个</option>
                        <option value={3}>第 3 个</option>
                        <option value={4}>第 4 个</option>
                        <option value={-1}>最后一个</option>
                      </select>
                      <select
                        value={monthlyWeekday}
                        onChange={(e) => onChange({ ...value, monthlyWeekday: Number(e.target.value) })}
                        className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1 text-[var(--ink-primary)]"
                      >
                        {WEEKDAYS.map((wd) => (
                          <option key={wd.val} value={wd.val}>
                            周{wd.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[var(--ink-muted)]">遇法定假日：</span>
                      <select
                        value={shift}
                        onChange={(e) =>
                          onChange({
                            ...value,
                            shiftIfRestDay: e.target.value as RestDayShift,
                            useChineseWorkdays: useCn,
                          })
                        }
                        className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-[var(--ink-primary)]"
                      >
                        <option value="none">不调整</option>
                        <option value="next_workday">顺延至下一工作日</option>
                        <option value="prev_workday">提前至上一工作日</option>
                      </select>
                    </div>

                    {shift !== 'none' && (
                      <label className="flex items-center gap-2 text-[var(--ink-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useCn}
                          onChange={(e) => onChange({ ...value, useChineseWorkdays: e.target.checked })}
                          className="accent-[var(--accent)]"
                        />
                        <span>遵循中国法定节假日与调休上班</span>
                      </label>
                    )}
                  </div>
                )}

                {/* Mode 4: Nth / Last Rest Day */}
                {monthlyKind === 'nth_restday' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={isReverse ? 'last' : 'first'}
                        onChange={(e) => {
                          const rev = e.target.value === 'last';
                          onChange({ ...value, monthlyNth: rev ? -absNth : absNth });
                        }}
                        className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-[var(--ink-primary)]"
                      >
                        <option value="first">正数第</option>
                        <option value="last">倒数第</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={absNth}
                        onChange={(e) => {
                          const n = Math.max(1, Math.min(15, Number(e.target.value) || 1));
                          onChange({ ...value, monthlyNth: isReverse ? -n : n });
                        }}
                        className="w-14 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-center text-[var(--ink-primary)] tabular-nums"
                      />
                      <span className="text-[var(--ink-secondary)]">个休息日</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 text-[11px]">
                      {[
                        { label: '第 1 个休息日', val: 1 },
                        { label: '最后 1 个休息日', val: -1 },
                      ].map((preset) => (
                        <button
                          key={preset.val}
                          type="button"
                          onClick={() => onChange({ ...value, monthlyNth: preset.val })}
                          className={`rounded-full px-2 py-0.5 transition ${
                            rawNth === preset.val
                              ? 'bg-[var(--accent)] text-white font-medium'
                              : 'bg-[var(--bg-card)] text-[var(--ink-secondary)] border border-[var(--border-warm)] hover:border-[var(--accent)]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <label className="flex items-center gap-2 text-[var(--ink-secondary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useCn}
                        onChange={(e) => onChange({ ...value, useChineseWorkdays: e.target.checked })}
                        className="accent-[var(--accent)]"
                      />
                      <span>遵循中国法定节假日与调休（自动排除调休上班日）</span>
                    </label>
                  </div>
                )}
              </div>
            );
          })()}

          {value.freq === 'yearly' && (
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={12}
                value={value.monthOfYear ?? anchorParsed.month}
                onChange={(e) =>
                  onChange({
                    ...value,
                    monthOfYear: Math.max(1, Math.min(12, Number(e.target.value) || 1)),
                  })
                }
                className="w-14 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-center tabular-nums"
              />
              <span>月</span>
              <input
                type="number"
                min={1}
                max={31}
                value={typeof value.dayOfMonth === 'number' ? value.dayOfMonth : anchorParsed.day}
                onChange={(e) =>
                  onChange({
                    ...value,
                    dayOfMonth: Math.max(1, Math.min(31, Number(e.target.value) || 1)),
                  })
                }
                className="w-14 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-center tabular-nums"
              />
              <span>日</span>
            </div>
          )}
        </div>
      )}

      {/* After Completion options */}
      {value?.mode === 'after_completion' && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--ink-secondary)]">
          <span>每次勾选完成后，顺延</span>
          <input
            type="number"
            min={1}
            max={365}
            value={value.interval}
            onChange={(e) =>
              onChange({ ...value, interval: Math.max(1, Number(e.target.value) || 1) })
            }
            className="w-16 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-center text-[var(--ink-primary)] tabular-nums"
          />
          <select
            value={value.unit}
            onChange={(e) =>
              onChange({ ...value, unit: e.target.value as 'day' | 'week' | 'month' })
            }
            className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1 text-[var(--ink-primary)]"
          >
            <option value="day">天</option>
            <option value="week">周</option>
            <option value="month">个月</option>
          </select>
          <span>再次提醒（适合理发、换滤芯、定期体检）</span>
        </div>
      )}

      {/* Fixed Lunar options */}
      {value?.mode === 'fixed_lunar' && (
        <div className="space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Moon className="h-3.5 w-3.5 text-[var(--amber)]" />
            <select
              value={value.freq}
              onChange={(e) => {
                const freq = e.target.value as FixedLunarRecurrence['freq'];
                onChange({
                  ...value,
                  freq,
                  lunarMonth: freq === 'yearly' ? (value.lunarMonth ?? anchorLunar.lunarMonth) : undefined,
                  leapStrategy: freq === 'monthly' ? 'include_leap' : 'regular_only',
                });
              }}
              className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1 text-[var(--ink-primary)]"
            >
              <option value="yearly">每年农历</option>
              <option value="monthly">每月农历</option>
            </select>

            {value.freq === 'yearly' && (
              <select
                value={value.lunarMonth ?? 1}
                onChange={(e) => onChange({ ...value, lunarMonth: Number(e.target.value) })}
                className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1 text-[var(--ink-primary)]"
              >
                {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                  <option key={m} value={m}>
                    {formatLunarMonthCn(m)}
                  </option>
                ))}
              </select>
            )}

            <select
              value={value.lunarDay}
              onChange={(e) => onChange({ ...value, lunarDay: Number(e.target.value) })}
              className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1 text-[var(--ink-primary)]"
            >
              {Array.from({ length: 30 }, (_, idx) => idx + 1).map((d) => (
                <option key={d} value={d}>
                  {formatLunarDayCn(d)}
                </option>
              ))}
            </select>

            {value.freq === 'yearly' && (
              <select
                value={value.leapStrategy ?? 'regular_only'}
                onChange={(e) =>
                  onChange({ ...value, leapStrategy: e.target.value as LunarLeapStrategy })
                }
                className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-[var(--ink-secondary)]"
              >
                <option value="regular_only">遇闰月仅按正常月</option>
                <option value="include_leap">正常月与闰月都提醒</option>
                <option value="prefer_leap">遇闰月优先闰月</option>
              </select>
            )}
          </div>
          <p className="text-[11px] text-[var(--ink-muted)]">
            注：选“三十”遇到小月（29天）时自动贴合该月最后一天（廿九）。
          </p>
        </div>
      )}

      {/* Upcoming schedule preview */}
      {value && upcoming.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-warm)] pt-2 text-[11px] text-[var(--ink-secondary)]">
          <CalendarClock className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>未来排期预览：</span>
          {upcoming.map((d) => {
            const meta = getCalendarDayMeta(d);
            return (
              <span
                key={d}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-card)] border border-[var(--border-warm)] px-2 py-0.5 tabular-nums"
              >
                {formatChineseDate(d, true)} ({meta.lunarFullText.replace('农历', '')})
                {meta.isAdjustedWorkday && (
                  <span className="rounded bg-[var(--rose-soft)] px-1 text-[9.5px] font-semibold text-[var(--rose)]">
                    调休班
                  </span>
                )}
                {meta.isHolidayRest && (
                  <span className="rounded bg-[var(--sage-soft)] px-1 text-[9.5px] font-semibold text-[var(--sage)]">
                    休
                  </span>
                )}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
};
