import { HolidayUtil, Lunar, LunarYear, Solar } from 'lunar-typescript';
import { addDays, getWeekday, parseDateStr, toDateStr } from './date.js';

export interface CalendarDayMeta {
  dateStr: string;
  year: number;
  month: number;
  day: number;
  weekday: number; // 1 = Mon .. 7 = Sun
  lunarYear: number;
  lunarMonth: number; // 1..12 (always positive)
  lunarDay: number; // 1..30
  isLeapMonth: boolean;
  /** Short label ideal for month grid cell, e.g. "中秋", "冬至", "腊月", "初三" */
  lunarLabel: string;
  /** Full readable lunar date, e.g. "农历冬月初三" or "农历闰六月十五" */
  lunarFullText: string;
  solarTerm: string | null;
  festival: string | null;
  holidayName: string | null;
  /** Statutory public holiday rest day ("休") */
  isHolidayRest: boolean;
  /** Adjusted makeup workday on a weekend ("班") */
  isAdjustedWorkday: boolean;
  /** Effective non-working rest day considering Chinese statutory schedule */
  isRestDay: boolean;
}

interface StatutoryOverride {
  name: string;
  work: boolean; // false = 休, true = 班
}

/**
 * Explicit Chinese statutory holiday & adjusted workday overrides for 2026-2027,
 * supplementing lunar-typescript's built-in HolidayUtil table.
 */
const CN_HOLIDAY_OVERRIDES: Record<string, StatutoryOverride> = {
  // 2026 元旦: 1.1-1.3 放假, 1.4 调休上班
  '2026-01-01': { name: '元旦', work: false },
  '2026-01-02': { name: '元旦', work: false },
  '2026-01-03': { name: '元旦', work: false },
  '2026-01-04': { name: '元旦', work: true },
  // 2026 春节: 2.15-2.23 放假, 2.14 / 2.28 上班
  '2026-02-14': { name: '春节', work: true },
  '2026-02-15': { name: '春节', work: false },
  '2026-02-16': { name: '春节', work: false },
  '2026-02-17': { name: '春节', work: false },
  '2026-02-18': { name: '春节', work: false },
  '2026-02-19': { name: '春节', work: false },
  '2026-02-20': { name: '春节', work: false },
  '2026-02-21': { name: '春节', work: false },
  '2026-02-22': { name: '春节', work: false },
  '2026-02-23': { name: '春节', work: false },
  '2026-02-28': { name: '春节', work: true },
  // 2026 清明: 4.4-4.6
  '2026-04-04': { name: '清明节', work: false },
  '2026-04-05': { name: '清明节', work: false },
  '2026-04-06': { name: '清明节', work: false },
  // 2026 劳动节: 5.1-5.5 放假, 5.9 上班
  '2026-05-01': { name: '劳动节', work: false },
  '2026-05-02': { name: '劳动节', work: false },
  '2026-05-03': { name: '劳动节', work: false },
  '2026-05-04': { name: '劳动节', work: false },
  '2026-05-05': { name: '劳动节', work: false },
  '2026-05-09': { name: '劳动节', work: true },
  // 2026 端午: 6.19-6.21
  '2026-06-19': { name: '端午节', work: false },
  '2026-06-20': { name: '端午节', work: false },
  '2026-06-21': { name: '端午节', work: false },
  // 2026 中秋: 9.25-9.27
  '2026-09-25': { name: '中秋节', work: false },
  '2026-09-26': { name: '中秋节', work: false },
  '2026-09-27': { name: '中秋节', work: false },
  // 2026 国庆: 10.1-10.7 放假, 9.20 / 10.10 上班
  '2026-09-20': { name: '国庆节', work: true },
  '2026-10-01': { name: '国庆节', work: false },
  '2026-10-02': { name: '国庆节', work: false },
  '2026-10-03': { name: '国庆节', work: false },
  '2026-10-04': { name: '国庆节', work: false },
  '2026-10-05': { name: '国庆节', work: false },
  '2026-10-06': { name: '国庆节', work: false },
  '2026-10-07': { name: '国庆节', work: false },
  '2026-10-10': { name: '国庆节', work: true },
  // 2027 主要法定假日预置 (待国务院正式通知后可微调)
  '2027-01-01': { name: '元旦', work: false },
  '2027-01-02': { name: '元旦', work: false },
  '2027-01-03': { name: '元旦', work: false },
  '2027-02-05': { name: '春节', work: false },
  '2027-02-06': { name: '春节', work: false },
  '2027-02-07': { name: '春节', work: false },
  '2027-02-08': { name: '春节', work: false },
  '2027-02-09': { name: '春节', work: false },
  '2027-02-10': { name: '春节', work: false },
  '2027-02-11': { name: '春节', work: false },
  '2027-04-03': { name: '清明节', work: false },
  '2027-04-04': { name: '清明节', work: false },
  '2027-04-05': { name: '清明节', work: false },
  '2027-05-01': { name: '劳动节', work: false },
  '2027-05-02': { name: '劳动节', work: false },
  '2027-05-03': { name: '劳动节', work: false },
  '2027-06-09': { name: '端午节', work: false },
  '2027-09-15': { name: '中秋节', work: false },
  '2027-10-01': { name: '国庆节', work: false },
  '2027-10-02': { name: '国庆节', work: false },
  '2027-10-03': { name: '国庆节', work: false },
  '2027-10-04': { name: '国庆节', work: false },
  '2027-10-05': { name: '国庆节', work: false },
  '2027-10-06': { name: '国庆节', work: false },
  '2027-10-07': { name: '国庆节', work: false },
};

const LUNAR_MONTH_NAMES = [
  '', '正月', '二月', '三月', '四月', '五月', '六月',
  '七月', '八月', '九月', '十月', '冬月', '腊月',
];

const LUNAR_DAY_NAMES = [
  '', '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
];

export function formatLunarMonthCn(month: number, isLeap = false): string {
  const base = LUNAR_MONTH_NAMES[month] ?? `${month}月`;
  return isLeap ? `闰${base}` : base;
}

export function formatLunarDayCn(day: number): string {
  return LUNAR_DAY_NAMES[day] ?? `${day}日`;
}

const metaCache = new Map<string, CalendarDayMeta>();

export function getCalendarDayMeta(dateStr: string): CalendarDayMeta {
  const cached = metaCache.get(dateStr);
  if (cached) return cached;

  const { year, month, day } = parseDateStr(dateStr);
  const weekday = getWeekday(dateStr);
  const solar = Solar.fromYmd(year, month, day);
  const lunar = solar.getLunar();

  const rawLunarMonth = lunar.getMonth();
  const isLeapMonth = rawLunarMonth < 0;
  const lunarMonth = Math.abs(rawLunarMonth);
  const lunarDay = lunar.getDay();
  const lunarYear = lunar.getYear();

  const solarTermRaw = lunar.getJieQi();
  const solarTerm = solarTermRaw ? solarTermRaw : null;

  const lunarFestivals = lunar.getFestivals();
  const solarFestivals = solar.getFestivals();
  const festival = lunarFestivals[0] ?? solarFestivals[0] ?? null;

  const override = CN_HOLIDAY_OVERRIDES[dateStr];
  const libHoliday = override ? null : HolidayUtil.getHoliday(year, month, day);

  let holidayName: string | null = null;
  let isHolidayRest = false;
  let isAdjustedWorkday = false;

  if (override) {
    holidayName = override.name;
    isHolidayRest = !override.work;
    isAdjustedWorkday = override.work;
  } else if (libHoliday) {
    holidayName = libHoliday.getName();
    isHolidayRest = !libHoliday.isWork();
    isAdjustedWorkday = libHoliday.isWork();
  }

  const isWeekend = weekday === 6 || weekday === 7;
  const isRestDay = isHolidayRest || (isWeekend && !isAdjustedWorkday);

  const monthCn = formatLunarMonthCn(lunarMonth, isLeapMonth);
  const dayCn = formatLunarDayCn(lunarDay);
  const lunarFullText = `农历${monthCn}${dayCn}`;

  // Prioritize concise label for calendar cell: festival -> solarTerm -> month name on 初一 -> day name
  const lunarLabel = festival ?? solarTerm ?? (lunarDay === 1 ? monthCn : dayCn);

  const meta: CalendarDayMeta = {
    dateStr,
    year,
    month,
    day,
    weekday,
    lunarYear,
    lunarMonth,
    lunarDay,
    isLeapMonth,
    lunarLabel,
    lunarFullText,
    solarTerm,
    festival,
    holidayName,
    isHolidayRest,
    isAdjustedWorkday,
    isRestDay,
  };

  if (metaCache.size > 4000) {
    metaCache.clear();
  }
  metaCache.set(dateStr, meta);
  return meta;
}

export function isChineseWorkday(dateStr: string): boolean {
  return !getCalendarDayMeta(dateStr).isRestDay;
}

export function getLunarLeapMonthForYear(lunarYear: number): number {
  return LunarYear.fromYear(lunarYear).getLeapMonth();
}

export function isLastDayOfLunarMonth(dateStr: string): boolean {
  const nextMeta = getCalendarDayMeta(addDays(dateStr, 1));
  return nextMeta.lunarDay === 1;
}

/**
 * Convert a lunar Y/M/D to YYYY-MM-DD solar string. Clamps day 30 to 29 for 29-day lunar months.
 */
export function solarFromLunar(
  lunarYear: number,
  lunarMonth: number,
  lunarDay: number,
  isLeapMonth = false,
): string | null {
  const signedMonth = isLeapMonth ? -Math.abs(lunarMonth) : Math.abs(lunarMonth);
  const tryDays = lunarDay === 30 ? [30, 29] : [lunarDay];
  for (const d of tryDays) {
    try {
      const lunar = Lunar.fromYmd(lunarYear, signedMonth, d);
      const solar = lunar.getSolar();
      return toDateStr(new Date(solar.getYear(), solar.getMonth() - 1, solar.getDay(), 12, 0, 0));
    } catch {
      // Try clamped day or return null if leap month does not exist
    }
  }
  return null;
}
