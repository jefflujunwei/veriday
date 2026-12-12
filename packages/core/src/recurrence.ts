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
  getDaysInMonth,
  getWeekday,
  parseDateStr,
} from './date.js';
import type {
  AfterCompletionRecurrence,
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
      const monthDiff = (year - anchor.year) * 12 + (month - anchor.month);
      if (monthDiff < 0 || monthDiff % interval !== 0) return false;
      const maxDay = getDaysInMonth(year, month);
      if (rule.dayOfMonth === 'last') {
        return day === maxDay;
      }
      const wantedDay = typeof rule.dayOfMonth === 'number' ? rule.dayOfMonth : anchor.day;
      return day === Math.min(wantedDay, maxDay);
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
 * Projects occurrences of a recurring item onto a visible calendar date range [rangeStart, rangeEnd].
 * - `fixed_solar` and `fixed_lunar`: dynamically expanded without mutating DB.
 * - `after_completion`: shows only `nextOccurrenceDate` (or `dueDate` / `startDate`) plus any recorded completions.
 */
export function expandOccurrencesInRange(
  item: Pick<Item, 'recurrence' | 'startDate' | 'dueDate' | 'nextOccurrenceDate' | 'createdAt'>,
  rangeStart: string,
  rangeEnd: string,
): string[] {
  if (!item.recurrence) return [];

  if (item.recurrence.mode === 'after_completion') {
    const target = item.nextOccurrenceDate ?? item.dueDate ?? item.startDate;
    if (target && target >= rangeStart && target <= rangeEnd) {
      return [target];
    }
    return [];
  }

  const anchor =
    item.startDate ??
    item.dueDate ??
    item.nextOccurrenceDate ??
    item.createdAt.slice(0, 10);

  const scanStart = rangeStart >= anchor ? rangeStart : anchor;
  if (scanStart > rangeEnd) return [];

  const dates: string[] = [];
  let cursor = scanStart;
  while (cursor <= rangeEnd) {
    if (matchesRecurrenceOnDate(item.recurrence, cursor, anchor)) {
      dates.push(cursor);
    }
    cursor = addDays(cursor, 1);
  }
  return dates;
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
      if (rule.dayOfMonth === 'last') return `${prefix}最后一天`;
      return rule.dayOfMonth ? `${prefix} ${rule.dayOfMonth} 日` : prefix;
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
