export interface ParsedDate {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDateStr(value: string | null | undefined): value is string {
  if (!value) return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= getDaysInMonth(year, month);
}

export function parseDateStr(dateStr: string): ParsedDate {
  const match = DATE_RE.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid YYYY-MM-DD date string: "${dateStr}"`);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

export function formatDateParts(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toDateStr(date: Date): string {
  return formatDateParts(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function todayStr(now: Date = new Date()): string {
  return toDateStr(now);
}

/**
 * Converts an ISO timestamp string to local YYYY-MM-DD, avoiding UTC midnight drift.
 */
export function isoToLocalDateStr(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const raw: string = iso;
  if (DATE_RE.test(raw) && isValidDateStr(raw)) return raw;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    const prefix = raw.slice(0, 10);
    return isValidDateStr(prefix) ? prefix : null;
  }
  return toDateStr(d);
}

/**
 * Construct a local-noon Date so arithmetic never breaks around DST shifts.
 */
export function makeLocalDate(year: number, month: number, day: number): Date {
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function addDays(dateStr: string, deltaDays: number): string {
  const { year, month, day } = parseDateStr(dateStr);
  const d = makeLocalDate(year, month, day + deltaDays);
  return toDateStr(d);
}

export function addMonths(dateStr: string, deltaMonths: number, preferredDay?: number): string {
  const { year, month, day } = parseDateStr(dateStr);
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = ((totalMonths % 12) + 12) % 12 + 1;
  const maxDay = getDaysInMonth(nextYear, nextMonth);
  const targetDay = Math.min(preferredDay ?? day, maxDay);
  return formatDateParts(nextYear, nextMonth, targetDay);
}

export function diffDays(fromStr: string, toStr: string): number {
  const a = parseDateStr(fromStr);
  const b = parseDateStr(toStr);
  const utcA = Date.UTC(a.year, a.month - 1, a.day);
  const utcB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((utcB - utcA) / 86_400_000);
}

/**
 * ISO weekday: 1 = Monday ... 7 = Sunday
 */
export function getWeekday(dateStr: string): number {
  const { year, month, day } = parseDateStr(dateStr);
  const jsDay = makeLocalDate(year, month, day).getDay(); // 0 = Sun..6 = Sat
  return jsDay === 0 ? 7 : jsDay;
}

export function compareDateStr(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function isDateInRange(dateStr: string, startStr: string, endStr: string): boolean {
  return dateStr >= startStr && dateStr <= endStr;
}

/**
 * Returns 35 or 42 YYYY-MM-DD strings covering the visible calendar month grid.
 * weekStartsOn: 1 = Monday (Chinese convention), 7 = Sunday.
 */
export function getMonthGridDays(year: number, month: number, weekStartsOn: 1 | 7 = 1): string[] {
  const firstDayStr = formatDateParts(year, month, 1);
  const firstWeekday = getWeekday(firstDayStr); // 1..7
  const leadingOffset = weekStartsOn === 1 ? firstWeekday - 1 : firstWeekday % 7;
  const daysInMonth = getDaysInMonth(year, month);
  const totalCells = leadingOffset + daysInMonth <= 35 ? 35 : 42;
  const gridStart = addDays(firstDayStr, -leadingOffset);

  const cells: string[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    cells.push(addDays(gridStart, i));
  }
  return cells;
}

const WEEKDAY_CN = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export function getWeekdayCn(dateStr: string): string {
  return WEEKDAY_CN[getWeekday(dateStr)] ?? '';
}

export function formatChineseDate(dateStr: string, includeYear = false): string {
  const { year, month, day } = parseDateStr(dateStr);
  const wd = getWeekdayCn(dateStr);
  return includeYear ? `${year}年${month}月${day}日 ${wd}` : `${month}月${day}日 ${wd}`;
}
