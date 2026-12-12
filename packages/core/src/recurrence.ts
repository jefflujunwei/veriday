import {
  formatLunarDayCn,
  formatLunarMonthCn,
  getCalendarDayMeta,
  getLunarLeapMonthForYear,
  isChineseWorkday,
  isLastDayOfLunarMonth,
} from './calendar.js';
import {
  addDays,
  addMonths,
  diffDays,
  formatDateParts,
  getDaysInMonth,
  getWeekday,
  isoToLocalDateStr,
  parseDateStr,
} from './date.js';
import type {
  AfterCompletionRecurrence,
  CompletionLog,
  FixedLunarRecurrence,
  FixedSolarRecurrence,
  Item,
  RecurrenceRule,
} from './types.js';

const MAX_SCAN_DAYS = 1500; // > 4 years safety cap

function getMondayWeekIndex(dateStr: string): number {
  const wd = getWeekday(dateStr); // 1..7
  const mondayStr = addDays(dateStr, -(wd - 1));
  return Math.floor(diffDays('2000-01-03', mondayStr) / 7);
}

function isEffectiveWorkday(dateStr: string, useChineseWorkdays = true): boolean {
  if (useChineseWorkdays) {
    return isChineseWorkday(dateStr);
  }
  const wd = getWeekday(dateStr);
  return wd >= 1 && wd <= 5;
}

function shiftDateForRestDay(
  dateStr: string,
  shift: FixedSolarRecurrence['shiftIfRestDay'],
  useChineseWorkdays: boolean,
): string {
  if (!shift || shift === 'none') return dateStr;
  const step = shift === 'next_workday' ? 1 : -1;
  let cursor = dateStr;
  for (let i = 0; i < 31; i += 1) {
    if (isEffectiveWorkday(cursor, useChineseWorkdays)) {
      return cursor;
    }
    cursor = addDays(cursor, step);
  }
  return dateStr;
}

/**
 * Resolves the concrete YYYY-MM-DD occurrence date for a monthly fixed_solar rule in (year, month).
 * Supports fixed day-of-month, Nth/last workday, Nth/last restday, Nth/last weekday,
 * plus optional rest-day shifting (which may cross into the previous or next month).
 */
export function resolveMonthlyTargetDate(
  rule: FixedSolarRecurrence,
  year: number,
  month: number,
  anchorDay: number,
): string | null {
  const maxDay = getDaysInMonth(year, month);
  const kind = rule.monthlyKind ?? 'day_of_month';
  const useCn = rule.useChineseWorkdays !== false;

  if (kind === 'nth_workday' || kind === 'nth_restday') {
    const wantWorkday = kind === 'nth_workday';
    const matching: string[] = [];
    for (let d = 1; d <= maxDay; d += 1) {
      const ds = formatDateParts(year, month, d);
      if (isEffectiveWorkday(ds, useCn) === wantWorkday) {
        matching.push(ds);
      }
    }
    if (matching.length === 0) return null;
    const rawNth = rule.monthlyNth ?? 1;
    const nth = rawNth === 0 ? 1 : Math.trunc(rawNth);
    const idx =
      nth > 0
        ? Math.min(nth - 1, matching.length - 1)
        : Math.max(0, matching.length + nth);
    return matching[idx];
  }

  if (kind === 'nth_weekday') {
    const wantedWd = Math.max(1, Math.min(7, Math.trunc(rule.monthlyWeekday ?? 1)));
    const matching: string[] = [];
    for (let d = 1; d <= maxDay; d += 1) {
      const ds = formatDateParts(year, month, d);
      if (getWeekday(ds) === wantedWd) {
        matching.push(ds);
      }
    }
    if (matching.length === 0) return null;
    const rawNth = rule.monthlyNth ?? 1;
    const nth = rawNth === 0 ? 1 : Math.trunc(rawNth);
    const idx =
      nth > 0
        ? Math.min(nth - 1, matching.length - 1)
        : Math.max(0, matching.length + nth);
    return shiftDateForRestDay(matching[idx], rule.shiftIfRestDay, useCn);
  }

  // Default: fixed day_of_month (or 'last')
  const day =
    rule.dayOfMonth === 'last'
      ? maxDay
      : Math.min(typeof rule.dayOfMonth === 'number' ? rule.dayOfMonth : anchorDay, maxDay);
  const baseDate = formatDateParts(year, month, day);
  return shiftDateForRestDay(baseDate, rule.shiftIfRestDay, useCn);
}

function shiftYearMonth(year: number, month: number, deltaMonths: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + deltaMonths;
  return {
    year: Math.floor(total / 12),
    month: ((total % 12) + 12) % 12 + 1,
  };
}

function matchesFixedSolar(
  rule: FixedSolarRecurrence,
  dateStr: string,
  anchorDateStr: string,
): boolean {
  const interval = Math.max(1, Math.floor(rule.interval || 1));
  const { year, month, day } = parseDateStr(dateStr);
  const anchor = parseDateStr(anchorDateStr);

  switch (rule.freq) {
    case 'daily': {
      const delta = diffDays(anchorDateStr, dateStr);
      return delta >= 0 && delta % interval === 0;
    }

    case 'workdays': {
      if (dateStr < anchorDateStr) return false;
      if (rule.useChineseWorkdays) {
        return isChineseWorkday(dateStr);
      }
      const wd = getWeekday(dateStr);
      return wd >= 1 && wd <= 5;
    }

    case 'weekly': {
      if (dateStr < anchorDateStr) return false;
      const weekdays =
        rule.byWeekday && rule.byWeekday.length > 0
          ? rule.byWeekday
          : [getWeekday(anchorDateStr)];
      const wd = getWeekday(dateStr);
      if (!weekdays.includes(wd)) return false;
      const weekDiff = getMondayWeekIndex(dateStr) - getMondayWeekIndex(anchorDateStr);
      return weekDiff >= 0 && weekDiff % interval === 0;
    }

    case 'monthly': {
      if (dateStr < anchorDateStr) return false;
      const candidates: Array<{ year: number; month: number }> = [{ year, month }];
      if (rule.shiftIfRestDay === 'next_workday') {
        candidates.push(shiftYearMonth(year, month, -1));
      } else if (rule.shiftIfRestDay === 'prev_workday') {
        candidates.push(shiftYearMonth(year, month, 1));
      }

      for (const c of candidates) {
        const monthDiff = (c.year - anchor.year) * 12 + (c.month - anchor.month);
        if (monthDiff < 0 || monthDiff % interval !== 0) continue;
        const target = resolveMonthlyTargetDate(rule, c.year, c.month, anchor.day);
        if (target === dateStr) return true;
      }
      return false;
    }

    case 'yearly': {
      if (dateStr < anchorDateStr) return false;
      const yearDiff = year - anchor.year;
      if (yearDiff < 0 || yearDiff % interval !== 0) return false;
      const wantedMonth = rule.monthOfYear ?? anchor.month;
      if (month !== wantedMonth) return false;
      const maxDay = getDaysInMonth(year, month);
      if (rule.dayOfMonth === 'last') {
        return day === maxDay;
      }
      const wantedDay = typeof rule.dayOfMonth === 'number' ? rule.dayOfMonth : anchor.day;
      return day === Math.min(wantedDay, maxDay);
    }
  }
}

function matchesFixedLunar(rule: FixedLunarRecurrence, dateStr: string): boolean {
  const meta = getCalendarDayMeta(dateStr);
  const targetDay = Math.max(1, Math.min(30, Math.floor(rule.lunarDay)));

  // Day match: if rule asks for 30th and lunar month only has 29 days, match the 29th (last day)
  const dayMatches =
    meta.lunarDay === targetDay ||
    (targetDay === 30 && meta.lunarDay === 29 && isLastDayOfLunarMonth(dateStr));
  if (!dayMatches) return false;

  if (rule.freq === 'monthly') {
    const strategy = rule.leapStrategy ?? 'include_leap';
    if (strategy === 'regular_only' && meta.isLeapMonth) return false;
    return true;
  }

  // Yearly lunar recurrence
  const targetMonth = Math.max(1, Math.min(12, Math.floor(rule.lunarMonth ?? 1)));
  if (meta.lunarMonth !== targetMonth) return false;

  const strategy = rule.leapStrategy ?? 'regular_only';
  if (strategy === 'regular_only') {
    return !meta.isLeapMonth;
  }
  if (strategy === 'include_leap') {
    return true;
  }
  // prefer_leap: if this lunar year has a leap month equal to targetMonth, only match leap; else regular
  const leapMonth = getLunarLeapMonthForYear(meta.lunarYear);
  if (leapMonth === targetMonth) {
    return meta.isLeapMonth;
  }
  return !meta.isLeapMonth;
}

export function matchesRecurrenceOnDate(
  rule: RecurrenceRule,
  dateStr: string,
  anchorDateStr: string,
): boolean {
  if (rule.mode === 'fixed_solar') {
    return matchesFixedSolar(rule, dateStr, anchorDateStr);
  }
  if (rule.mode === 'fixed_lunar') {
    return dateStr >= anchorDateStr && matchesFixedLunar(rule, dateStr);
  }
  // after_completion does not have a fixed calendar recurrence formula
  return false;
}

export function computeAfterCompletionNextDate(
  rule: AfterCompletionRecurrence,
  completedOnDateStr: string,
): string {
  const interval = Math.max(1, Math.floor(rule.interval || 1));
  switch (rule.unit) {
    case 'day':
      return addDays(completedOnDateStr, interval);
    case 'week':
      return addDays(completedOnDateStr, interval * 7);
    case 'month':
      return addMonths(completedOnDateStr, interval);
  }
}

/**
 * Finds the next occurrence date for a rule.
 * - If `includeStart` is true, starts checking from `fromDateStr` (inclusive).
 * - Otherwise starts checking from `fromDateStr + 1 day`.
 */
export function getNextOccurrenceDate(
  rule: RecurrenceRule,
  fromDateStr: string,
  anchorDateStr?: string,
  includeStart = false,
): string | null {
  if (rule.mode === 'after_completion') {
    return includeStart ? fromDateStr : computeAfterCompletionNextDate(rule, fromDateStr);
  }

  const effectiveAnchor = anchorDateStr && anchorDateStr <= fromDateStr ? anchorDateStr : fromDateStr;
  let cursor = includeStart ? fromDateStr : addDays(fromDateStr, 1);

  for (let i = 0; i < MAX_SCAN_DAYS; i += 1) {
    if (matchesRecurrenceOnDate(rule, cursor, effectiveAnchor)) {
      return cursor;
    }
    cursor = addDays(cursor, 1);
  }
  return null;
}

export function getUpcomingOccurrences(
  rule: RecurrenceRule,
  fromDateStr: string,
  count: number,
  anchorDateStr?: string,
): string[] {
  const result: string[] = [];
  if (count <= 0) return result;

  if (rule.mode === 'after_completion') {
    let cursor = fromDateStr;
    for (let i = 0; i < count; i += 1) {
      cursor = computeAfterCompletionNextDate(rule, cursor);
      result.push(cursor);
    }
    return result;
  }

  let cursor = getNextOccurrenceDate(rule, fromDateStr, anchorDateStr, true);
  while (cursor && result.length < count) {
    result.push(cursor);
    cursor = getNextOccurrenceDate(rule, cursor, anchorDateStr, false);
  }
  return result;
}

/**
 * Immutable start anchor for a recurring rule.
 * IMPORTANT: Never falls back to mutable `nextOccurrenceDate`, so completing a later occurrence
 * or moving a future occurrence never erases earlier uncompleted occurrences from the calendar.
 */
export function getRecurrenceAnchor(
  item: Pick<Item, 'startDate' | 'dueDate' | 'createdAt'>,
): string {
  return (
    item.startDate ??
    item.dueDate ??
    isoToLocalDateStr(item.createdAt) ??
    item.createdAt.slice(0, 10)
  );
}

function cleanExceptions<T extends RecurrenceRule>(
  rule: T,
  excludedSet: Set<string>,
  movedMap: Record<string, string>,
): T {
  const next: T = { ...rule };
  const excludedArr = Array.from(excludedSet).sort();
  if (excludedArr.length > 0) {
    next.excludedDates = excludedArr;
  } else {
    delete next.excludedDates;
  }
  if (Object.keys(movedMap).length > 0) {
    next.movedDates = movedMap;
  } else {
    delete next.movedDates;
  }
  return next;
}

/**
 * Moves a single occurrence (`fromDate` -> `toDate`) of a fixed recurring rule
 * without altering any earlier or later occurrences.
 */
export function applyMoveToRecurrence<T extends RecurrenceRule>(
  rule: T,
  fromDate: string,
  toDate: string,
): T {
  if (rule.mode === 'after_completion' || fromDate === toDate) {
    return rule;
  }
  const excluded = new Set(rule.excludedDates ?? []);
  const moved: Record<string, string> = { ...(rule.movedDates ?? {}) };

  // Check if `fromDate` was itself already a moved target from an earlier formula date
  const chainedEntry = Object.entries(moved).find(([, target]) => target === fromDate);
  if (chainedEntry) {
    const [origDate] = chainedEntry;
    if (toDate === origDate) {
      delete moved[origDate];
      excluded.delete(origDate);
    } else {
      moved[origDate] = toDate;
      excluded.delete(origDate);
      excluded.delete(toDate);
    }
  } else {
    moved[fromDate] = toDate;
    excluded.delete(fromDate);
    excluded.delete(toDate);
  }

  return cleanExceptions(rule, excluded, moved);
}

/**
 * Skips / deletes a single occurrence (`targetDate`) of a fixed recurring rule
 * without affecting any other occurrence in the series.
 */
export function applySkipToRecurrence<T extends RecurrenceRule>(
  rule: T,
  targetDate: string,
): T {
  if (rule.mode === 'after_completion') {
    return rule;
  }
  const excluded = new Set(rule.excludedDates ?? []);
  const moved: Record<string, string> = { ...(rule.movedDates ?? {}) };

  const chainedEntry = Object.entries(moved).find(([, target]) => target === targetDate);
  if (chainedEntry) {
    const [origDate] = chainedEntry;
    delete moved[origDate];
    excluded.add(origDate);
  } else {
    delete moved[targetDate];
    excluded.add(targetDate);
  }

  return cleanExceptions(rule, excluded, moved);
}

/**
 * Finds the earliest non-excluded, non-completed occurrence date of a recurring item
 * on or after `minDateStr`, respecting per-occurrence `excludedDates` and `movedDates`.
 */
export function getNextPendingOccurrenceDate(
  item: Pick<Item, 'recurrence' | 'startDate' | 'dueDate' | 'nextOccurrenceDate' | 'createdAt'>,
  completedOccurrenceDates: Iterable<string>,
  minDateStr: string,
): string | null {
  if (!item.recurrence) return null;
  if (item.recurrence.mode === 'after_completion') {
    return computeAfterCompletionNextDate(item.recurrence, minDateStr);
  }

  const completedSet = new Set(completedOccurrenceDates);
  const excluded = new Set(item.recurrence.excludedDates ?? []);
  const moved = item.recurrence.movedDates ?? {};
  const anchor = getRecurrenceAnchor(item);

  let earliestMoved: string | null = null;
  for (const [origDate, movedTo] of Object.entries(moved)) {
    if (excluded.has(origDate)) continue;
    if (movedTo >= minDateStr && !completedSet.has(movedTo)) {
      if (!earliestMoved || movedTo < earliestMoved) {
        earliestMoved = movedTo;
      }
    }
  }

  let cursor = minDateStr >= anchor ? minDateStr : anchor;
  for (let i = 0; i < MAX_SCAN_DAYS; i += 1) {
    if (earliestMoved && cursor > earliestMoved) {
      return earliestMoved;
    }
    if (matchesRecurrenceOnDate(item.recurrence, cursor, anchor)) {
      if (!excluded.has(cursor)) {
        const effective = moved[cursor] ?? cursor;
        if (effective >= minDateStr && !completedSet.has(effective)) {
          return earliestMoved && earliestMoved < effective ? earliestMoved : effective;
        }
      }
    }
    cursor = addDays(cursor, 1);
  }
  return earliestMoved;
}

/**
 * Projects occurrences of a recurring item onto a visible calendar date range [rangeStart, rangeEnd].
 * - `fixed_solar` and `fixed_lunar`: dynamically expanded from immutable anchor, applying per-occurrence
 *   `excludedDates` & `movedDates` (including cross-range moves), plus any recorded completions in range.
 * - `after_completion`: shows `nextOccurrenceDate` (or `dueDate` / `startDate`) plus any recorded completions in range so completed cycles stay visible as strikethrough cards.
 */
export function expandOccurrencesInRange(
  item: Pick<Item, 'recurrence' | 'startDate' | 'dueDate' | 'nextOccurrenceDate' | 'createdAt'>,
  rangeStart: string,
  rangeEnd: string,
  completedOccurrenceDates: string[] = [],
): string[] {
  if (!item.recurrence) return [];

  const dateSet = new Set<string>();

  for (const d of completedOccurrenceDates) {
    if (d >= rangeStart && d <= rangeEnd) {
      dateSet.add(d);
    }
  }

  if (item.recurrence.mode === 'after_completion') {
    const target = item.nextOccurrenceDate ?? item.dueDate ?? item.startDate;
    if (target && target >= rangeStart && target <= rangeEnd) {
      dateSet.add(target);
    }
    return Array.from(dateSet).sort();
  }

  const excluded = new Set(item.recurrence.excludedDates ?? []);
  const moved = item.recurrence.movedDates ?? {};
  const anchor = getRecurrenceAnchor(item);

  const scanStart = rangeStart >= anchor ? rangeStart : anchor;
  if (scanStart <= rangeEnd) {
    let cursor = scanStart;
    while (cursor <= rangeEnd) {
      if (matchesRecurrenceOnDate(item.recurrence, cursor, anchor)) {
        if (!excluded.has(cursor)) {
          const effective = moved[cursor] ?? cursor;
          if (effective >= rangeStart && effective <= rangeEnd) {
            dateSet.add(effective);
          }
        }
      }
      cursor = addDays(cursor, 1);
    }
  }

  // Include occurrences moved from outside [rangeStart, rangeEnd] into this visible range
  for (const [origDate, movedTo] of Object.entries(moved)) {
    if (excluded.has(origDate)) continue;
    if (movedTo >= rangeStart && movedTo <= rangeEnd) {
      dateSet.add(movedTo);
    }
  }

  return Array.from(dateSet).sort();
}

/**
 * Resolves the completion log representing completion of the current cycle of a recurring item.
 * - When `explicitOccurrenceDate` is given (e.g. calendar cell date), matches that exact occurrence.
 * - Otherwise (list/board/recurring views), matches an occurrence scheduled for today or completed today
 *   whose next cycle is strictly in the future, so the item renders as a strikethrough completed row
 *   consistent with normal tasks rather than disappearing or snapping back to unchecked.
 */
export function getCurrentCycleCompletionLog(
  item: Pick<Item, 'id' | 'recurrence' | 'nextOccurrenceDate'>,
  completionLogs: CompletionLog[],
  todayStr: string,
  explicitOccurrenceDate?: string | null,
): CompletionLog | null {
  if (!item.recurrence) return null;
  if (explicitOccurrenceDate) {
    return (
      completionLogs.find(
        (l) => !l.deletedAt && l.itemId === item.id && l.occurrenceDate === explicitOccurrenceDate,
      ) ?? null
    );
  }

  let best: CompletionLog | null = null;
  for (const l of completionLogs) {
    if (l.deletedAt || l.itemId !== item.id) continue;
    const isTodayOcc = l.occurrenceDate === todayStr;
    const completedLocalDate = isoToLocalDateStr(l.completedAt);
    const completedTodayAndAdvanced =
      completedLocalDate === todayStr &&
      (!item.nextOccurrenceDate || item.nextOccurrenceDate > todayStr);

    if (isTodayOcc || completedTodayAndAdvanced) {
      if (!best || l.occurrenceDate > best.occurrenceDate || l.completedAt > best.completedAt) {
        best = l;
      }
    }
  }
  return best;
}

const WEEKDAY_SHORT = ['', '一', '二', '三', '四', '五', '六', '日'];

export function formatRecurrenceSummary(rule: RecurrenceRule | null | undefined): string {
  if (!rule) return '';

  if (rule.mode === 'after_completion') {
    const unitLabel = rule.unit === 'day' ? '天' : rule.unit === 'week' ? '周' : '个月';
    return `完成后每隔 ${rule.interval} ${unitLabel}`;
  }

  if (rule.mode === 'fixed_lunar') {
    const dayStr = formatLunarDayCn(rule.lunarDay);
    if (rule.freq === 'monthly') {
      return `每月农历${dayStr}`;
    }
    const monthStr = formatLunarMonthCn(rule.lunarMonth ?? 1);
    return `每年农历${monthStr}${dayStr}`;
  }

  const interval = Math.max(1, rule.interval || 1);
  switch (rule.freq) {
    case 'daily':
      return interval === 1 ? '每天' : `每 ${interval} 天`;
    case 'workdays':
      return rule.useChineseWorkdays ? '每法定工作日' : '每工作日（周一至五）';
    case 'weekly': {
      const days = (rule.byWeekday ?? [])
        .slice()
        .sort((a, b) => a - b)
        .map((d) => WEEKDAY_SHORT[d] ?? '')
        .filter(Boolean)
        .join('、');
      const prefix = interval === 1 ? '每周' : `每 ${interval} 周`;
      return days ? `${prefix}${days}` : prefix;
    }
    case 'monthly': {
      const prefix = interval === 1 ? '每月' : `每 ${interval} 个月`;
      const kind = rule.monthlyKind ?? 'day_of_month';
      const useCn = rule.useChineseWorkdays !== false;
      const shiftSuffix =
        rule.shiftIfRestDay === 'next_workday'
          ? '（遇休顺延）'
          : rule.shiftIfRestDay === 'prev_workday'
            ? '（遇休提前）'
            : '';

      if (kind === 'nth_workday') {
        const n = rule.monthlyNth ?? 1;
        const unit = useCn ? '法定工作日' : '工作日';
        if (n === -1) return `${prefix}最后一个${unit}`;
        if (n < 0) return `${prefix}倒数第 ${Math.abs(n)} 个${unit}`;
        return `${prefix}第 ${n} 个${unit}`;
      }

      if (kind === 'nth_restday') {
        const n = rule.monthlyNth ?? 1;
        const unit = useCn ? '休息日' : '周末';
        if (n === -1) return `${prefix}最后一个${unit}`;
        if (n < 0) return `${prefix}倒数第 ${Math.abs(n)} 个${unit}`;
        return `${prefix}第 ${n} 个${unit}`;
      }

      if (kind === 'nth_weekday') {
        const n = rule.monthlyNth ?? 1;
        const wd = WEEKDAY_SHORT[rule.monthlyWeekday ?? 1] ?? '一';
        const pos = n === -1 ? '最后一个' : n < 0 ? `倒数第 ${Math.abs(n)} 个` : `第 ${n} 个`;
        return `${prefix}${pos}周${wd}${shiftSuffix}`;
      }

      if (rule.dayOfMonth === 'last') return `${prefix}最后一天${shiftSuffix}`;
      return rule.dayOfMonth ? `${prefix} ${rule.dayOfMonth} 日${shiftSuffix}` : `${prefix}${shiftSuffix}`;
    }
    case 'yearly': {
      const prefix = interval === 1 ? '每年' : `每 ${interval} 年`;
      const m = rule.monthOfYear ? `${rule.monthOfYear}月` : '';
      const d =
        rule.dayOfMonth === 'last'
          ? '最后一天'
          : rule.dayOfMonth
            ? `${rule.dayOfMonth}日`
            : '';
      return `${prefix}${m}${d}`;
    }
  }
}
