import { describe, expect, it } from 'vitest';
import {
  AREA_COLOR_PRESETS,
  DEFAULT_AREAS,
  DEFAULT_STATUSES,
  STATUS_IDS,
  addDays,
  addMonths,
  applyMoveToRecurrence,
  applySkipToRecurrence,
  buildDailyDigest,
  buildHeatmapData,
  buildReviewSummary,
  buildUrgentWidgetItems,
  deriveAreaPaletteFromHex,
  expandOccurrencesInRange,
  formatDigestMarkdown,
  formatRecurrenceSummary,
  getCalendarDayMeta,
  getCurrentCycleCompletionLog,
  getMonthGridDays,
  getNextOccurrenceDate,
  getNextPendingOccurrenceDate,
  getUpcomingOccurrences,
  isChineseWorkday,
  mergeItemLww,
  normalizeAiCaptureResponse,
  parseCaptureTextLocally,
  solarFromLunar,
  type CompletionLog,
  type Item,
  type Project,
} from '../index.js';

function makeItem(overrides: Partial<Item> = {}): Item {
  return {
    id: 'item_1',
    title: '测试事项',
    notesMd: '',
    statusId: STATUS_IDS.TODO,
    priority: 'none',
    assignee: null,
    areaId: null,
    projectId: null,
    startDate: null,
    dueDate: null,
    recurrence: null,
    nextOccurrenceDate: null,
    completedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

describe('date & calendar utilities', () => {
  it('performs pure YYYY-MM-DD arithmetic without timezone drift', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    const grid = getMonthGridDays(2026, 12, 7);
    expect(grid.length === 35 || grid.length === 42).toBe(true);
    expect(grid).toContain('2026-12-01');
    expect(grid).toContain('2026-12-31');
  });

  it('resolves lunar dates and Chinese statutory holidays / adjusted workdays', () => {
    const cny = getCalendarDayMeta('2026-02-17');
    expect(cny.lunarMonth).toBe(1);
    expect(cny.lunarDay).toBe(1);
    expect(cny.isHolidayRest).toBe(true);
    expect(isChineseWorkday('2026-02-17')).toBe(false);

    const makeup = getCalendarDayMeta('2026-02-14');
    expect(makeup.isAdjustedWorkday).toBe(true);
    expect(isChineseWorkday('2026-02-14')).toBe(true);

    const midAutumn = getCalendarDayMeta('2026-09-25');
    expect(midAutumn.lunarMonth).toBe(8);
    expect(midAutumn.lunarDay).toBe(15);
    expect(solarFromLunar(2026, 8, 15)).toBe('2026-09-25');
  });
});

describe('recurrence engine (solar, rolling, lunar)', () => {
  it('handles weekly & monthly clamping fixed solar rules', () => {
    const monWedFri = {
      mode: 'fixed_solar' as const,
      freq: 'weekly' as const,
      interval: 1,
      byWeekday: [1, 3, 5],
    };
    expect(getUpcomingOccurrences(monWedFri, '2026-12-07', 4, '2026-12-07')).toEqual([
      '2026-12-07',
      '2026-12-09',
      '2026-12-11',
      '2026-12-14',
    ]);
    expect(formatRecurrenceSummary(monWedFri)).toBe('每周一、三、五');

    const monthEnd = {
      mode: 'fixed_solar' as const,
      freq: 'monthly' as const,
      interval: 1,
      dayOfMonth: 'last' as const,
    };
    expect(getUpcomingOccurrences(monthEnd, '2026-01-01', 3, '2026-01-01')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
  });

  it('respects Chinese statutory workdays when useChineseWorkdays is true', () => {
    const cnWorkday = {
      mode: 'fixed_solar' as const,
      freq: 'workdays' as const,
      interval: 1,
      useChineseWorkdays: true,
    };
    expect(getNextOccurrenceDate(cnWorkday, '2026-02-13', '2026-02-01')).toBe('2026-02-14');
    expect(getNextOccurrenceDate(cnWorkday, '2026-02-14', '2026-02-01')).toBe('2026-02-24');
  });

  it('computes after-completion rolling schedules', () => {
    const haircut = {
      mode: 'after_completion' as const,
      unit: 'day' as const,
      interval: 30,
    };
    expect(getNextOccurrenceDate(haircut, '2026-12-01')).toBe('2026-12-31');
    expect(formatRecurrenceSummary(haircut)).toBe('完成后每隔 30 天');
  });

  it('computes yearly lunar schedules cleanly', () => {
    const lunarBirthday = {
      mode: 'fixed_lunar' as const,
      freq: 'yearly' as const,
      lunarMonth: 8,
      lunarDay: 15,
      leapStrategy: 'regular_only' as const,
    };
    expect(getUpcomingOccurrences(lunarBirthday, '2026-01-01', 2, '2026-01-01')).toEqual([
      '2026-09-25',
      '2027-09-15',
    ]);
    expect(formatRecurrenceSummary(lunarBirthday)).toBe('每年农历八月十五');

    const item = makeItem({ startDate: '2026-01-01', recurrence: lunarBirthday });
    expect(expandOccurrencesInRange(item, '2026-09-01', '2026-09-30')).toEqual(['2026-09-25']);
  });

  it('retains completed recurring occurrences in calendar range and resolves current cycle log', () => {
    const rolling = makeItem({
      id: 'item_roll',
      startDate: '2026-12-12',
      nextOccurrenceDate: '2026-12-26',
      recurrence: { mode: 'after_completion', unit: 'day', interval: 14 },
    });
    expect(
      expandOccurrencesInRange(rolling, '2026-12-01', '2026-12-31', ['2026-12-12']),
    ).toEqual(['2026-12-12', '2026-12-26']);

    const log: CompletionLog = {
      id: 'log_roll',
      itemId: 'item_roll',
      occurrenceDate: '2026-12-12',
      completedAt: '2026-12-12T06:00:00.000Z',
      note: null,
      updatedAt: '2026-12-12T06:00:00.000Z',
      deletedAt: null,
    };
    expect(getCurrentCycleCompletionLog(rolling, [log], '2026-12-12')?.id).toBe('log_roll');
    // Once the next cycle arrives, it is no longer considered completed
    expect(getCurrentCycleCompletionLog(rolling, [log], '2026-12-26')).toBeNull();
  });

  it('supports single-occurrence move/skip without affecting earlier or later cycles', () => {
    const monWedFri = {
      mode: 'fixed_solar' as const,
      freq: 'weekly' as const,
      interval: 1,
      byWeekday: [1, 3, 5],
    };
    // Even with startDate=null, anchor stays at createdAt (2026-12-12), NEVER drifting with nextOccurrenceDate
    const baseItem = makeItem({
      id: 'item_workout',
      startDate: null,
      dueDate: null,
      createdAt: '2026-12-12T08:00:00.000Z',
      recurrence: monWedFri,
      nextOccurrenceDate: '2026-12-14',
    });

    // 1. Move Wednesday (12-16) to Thursday (12-17): Monday (12-14) and Friday (12-18) stay intact
    const movedWed = {
      ...baseItem,
      recurrence: applyMoveToRecurrence(monWedFri, '2026-12-16', '2026-12-17'),
    };
    expect(expandOccurrencesInRange(movedWed, '2026-12-14', '2026-12-20')).toEqual([
      '2026-12-14',
      '2026-12-17',
      '2026-12-18',
    ]);
    expect(getNextPendingOccurrenceDate(movedWed, ['2026-12-14'], '2026-12-15')).toBe('2026-12-17');

    // 2. Move Friday (12-18) to next Tuesday (12-22): Monday (12-14) & Wednesday (12-16) DO NOT disappear
    const movedFri = {
      ...baseItem,
      recurrence: applyMoveToRecurrence(monWedFri, '2026-12-18', '2026-12-22'),
      nextOccurrenceDate: '2026-12-22', // Even if nextOccurrenceDate moves forward
    };
    expect(expandOccurrencesInRange(movedFri, '2026-12-14', '2026-12-25')).toEqual([
      '2026-12-14',
      '2026-12-16',
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-25',
    ]);

    // 3. Skip/delete only Wednesday (12-16): Monday & Friday stay intact
    const skippedWed = {
      ...baseItem,
      recurrence: applySkipToRecurrence(monWedFri, '2026-12-16'),
    };
    expect(expandOccurrencesInRange(skippedWed, '2026-12-14', '2026-12-20')).toEqual([
      '2026-12-14',
      '2026-12-18',
    ]);

    // 4. Complete Friday (12-18) while Mon (12-14) & Wed (12-16) remain uncompleted: earlier days DO NOT vanish
    const afterCompletingFri = {
      ...baseItem,
      nextOccurrenceDate: '2026-12-21',
    };
    expect(
      expandOccurrencesInRange(afterCompletingFri, '2026-12-14', '2026-12-21', ['2026-12-18']),
    ).toEqual(['2026-12-14', '2026-12-16', '2026-12-18', '2026-12-21']);
  });

  it('supports monthly nth/last workday, restday, nth weekday, and rest-day shifting', () => {
    // 1. 1st Chinese workday of each month:
    //    2026-01: Jan 1-3 元旦休, Jan 4 周日调休上班 -> 2026-01-04
    //    2026-05: May 1-5 劳动节休 -> 2026-05-06
    //    2026-10: Oct 1-7 国庆休 -> 2026-10-08
    const firstCnWorkday = {
      mode: 'fixed_solar' as const,
      freq: 'monthly' as const,
      interval: 1,
      monthlyKind: 'nth_workday' as const,
      monthlyNth: 1,
      useChineseWorkdays: true,
    };
    expect(getUpcomingOccurrences(firstCnWorkday, '2026-01-01', 1, '2026-01-01')).toEqual([
      '2026-01-04',
    ]);
    expect(getUpcomingOccurrences(firstCnWorkday, '2026-05-01', 1, '2026-01-01')).toEqual([
      '2026-05-06',
    ]);
    expect(getUpcomingOccurrences(firstCnWorkday, '2026-10-01', 1, '2026-01-01')).toEqual([
      '2026-10-08',
    ]);
    expect(formatRecurrenceSummary(firstCnWorkday)).toBe('每月第 1 个法定工作日');

    // 2. Last Chinese workday of month (2026-02-28 is Saturday makeup workday; 2026-05-29 is Friday)
    const lastCnWorkday = {
      mode: 'fixed_solar' as const,
      freq: 'monthly' as const,
      interval: 1,
      monthlyKind: 'nth_workday' as const,
      monthlyNth: -1,
      useChineseWorkdays: true,
    };
    expect(getUpcomingOccurrences(lastCnWorkday, '2026-02-01', 1, '2026-01-01')).toEqual([
      '2026-02-28',
    ]);
    expect(getUpcomingOccurrences(lastCnWorkday, '2026-05-01', 1, '2026-01-01')).toEqual([
      '2026-05-29',
    ]);
    expect(formatRecurrenceSummary(lastCnWorkday)).toBe('每月最后一个法定工作日');

    // 3. 1st Monday of month, shifted to next workday if holiday (May 4, 2026 is Labor Day rest -> May 6)
    const firstMonShift = {
      mode: 'fixed_solar' as const,
      freq: 'monthly' as const,
      interval: 1,
      monthlyKind: 'nth_weekday' as const,
      monthlyNth: 1,
      monthlyWeekday: 1,
      shiftIfRestDay: 'next_workday' as const,
      useChineseWorkdays: true,
    };
    expect(getUpcomingOccurrences(firstMonShift, '2026-05-01', 2, '2026-01-01')).toEqual([
      '2026-05-06',
      '2026-06-01',
    ]);
    expect(formatRecurrenceSummary(firstMonShift)).toBe('每月第 1 个周一（遇休顺延）');

    // 4. 1st restday of month (2026-05-01 is Friday Labor Day rest; 2026-12-05 is Saturday)
    const firstRestday = {
      mode: 'fixed_solar' as const,
      freq: 'monthly' as const,
      interval: 1,
      monthlyKind: 'nth_restday' as const,
      monthlyNth: 1,
      useChineseWorkdays: true,
    };
    expect(getUpcomingOccurrences(firstRestday, '2026-05-01', 1, '2026-01-01')).toEqual([
      '2026-05-01',
    ]);
    expect(getUpcomingOccurrences(firstRestday, '2026-12-01', 1, '2026-01-01')).toEqual([
      '2026-12-05',
    ]);
    expect(formatRecurrenceSummary(firstRestday)).toBe('每月第 1 个休息日');

    // 5. Cross-month shift: Monthly 1st with prev_workday -> May 1, 2026 shifts back to Apr 30, 2026!
    const firstPrevWorkday = {
      mode: 'fixed_solar' as const,
      freq: 'monthly' as const,
      interval: 1,
      monthlyKind: 'day_of_month' as const,
      dayOfMonth: 1,
      shiftIfRestDay: 'prev_workday' as const,
      useChineseWorkdays: true,
    };
    const aprilMay = expandOccurrencesInRange(
      makeItem({ startDate: '2026-04-01', recurrence: firstPrevWorkday }),
      '2026-04-01',
      '2026-05-31',
    );
    expect(aprilMay).toEqual(['2026-04-01', '2026-04-30']);
  });
});

describe('Area-Project-Task sync merge, digest, and review summary', () => {
  it('preserves both note versions on concurrent offline conflict', () => {
    const existing = makeItem({
      notesMd: 'PC端记录：供应商确认周三发货',
      updatedAt: '2026-12-12T08:00:00.000Z',
    });
    const incoming = makeItem({
      notesMd: '手机端记录：刚打电话说改成周四上午',
      updatedAt: '2026-12-12T08:05:00.000Z',
    });
    const res = mergeItemLww(existing, incoming);
    expect(res.changed).toBe(true);
    expect(res.hadNoteConflict).toBe(true);
    expect(res.merged.notesMd).toContain('手机端记录：刚打电话说改成周四上午');
    expect(res.merged.notesMd).toContain('冲突保留版本');
    expect(res.merged.notesMd).toContain('PC端记录：供应商确认周三发货');
  });

  it('builds daily digest with single Area, Project inheritance, and delegated tracking', () => {
    const projects: Project[] = [
      {
        id: 'proj_q4',
        name: 'Q4 合同归档',
        areaId: 'area_work',
        status: 'active',
        targetDate: '2026-12-31',
        notesMd: '',
        sortOrder: 0,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        archivedAt: null,
        deletedAt: null,
      },
    ];
    const items: Item[] = [
      makeItem({
        id: 'i_overdue',
        title: '月薪核对',
        dueDate: '2026-12-10',
        areaId: 'area_finance',
      }),
      makeItem({
        id: 'i_delegated',
        title: '服务器采购合同',
        statusId: STATUS_IDS.DELEGATED,
        assignee: '张三',
        projectId: 'proj_q4',
        areaId: null, // Inherits area_work from proj_q4
        dueDate: '2026-12-12',
      }),
      makeItem({
        id: 'i_recur',
        title: '晚上拉伸 15 分钟',
        startDate: '2026-12-01',
        nextOccurrenceDate: '2026-12-12',
        areaId: 'area_health',
        recurrence: { mode: 'fixed_solar', freq: 'daily', interval: 1 },
      }),
    ];

    const digest = buildDailyDigest({
      items,
      statuses: DEFAULT_STATUSES,
      areas: DEFAULT_AREAS,
      projects,
      completionLogs: [],
      todayStr: '2026-12-12',
    });

    expect(digest.overdue[0].areaName).toBe('财务');
    expect(digest.todayDue[0].areaName).toBe('工作');
    expect(digest.todayDue[0].projectName).toBe('Q4 合同归档');
    expect(digest.delegatedActive[0].assignee).toBe('张三');

    const md = formatDigestMarkdown(digest);
    expect(md).toContain('[工作/Q4 合同归档]');
    expect(md).toContain('交办给 张三');
  });

  it('computes heatmap and area breakdown review summary', () => {
    const logs: CompletionLog[] = [
      {
        id: 'log1',
        itemId: 'i_recur',
        occurrenceDate: '2026-12-11',
        completedAt: '2026-12-11T10:00:00.000Z',
        note: null,
        updatedAt: '2026-12-11T10:00:00.000Z',
        deletedAt: null,
      },
      {
        id: 'log2',
        itemId: 'i_recur',
        occurrenceDate: '2026-12-12',
        completedAt: '2026-12-12T10:00:00.000Z',
        note: null,
        updatedAt: '2026-12-12T10:00:00.000Z',
        deletedAt: null,
      },
    ];
    const items: Item[] = [
      makeItem({
        id: 'i_del',
        title: '盯设计初稿',
        statusId: STATUS_IDS.DELEGATED,
        assignee: '李四',
        areaId: 'area_work',
        dueDate: '2026-12-10',
      }),
    ];
    const heatmap = buildHeatmapData({
      items,
      completionLogs: logs,
      statuses: DEFAULT_STATUSES,
      todayStr: '2026-12-12',
      days: 7,
    });
    expect(heatmap).toHaveLength(7);

    const summary = buildReviewSummary({
      items,
      completionLogs: logs,
      statuses: DEFAULT_STATUSES,
      areas: DEFAULT_AREAS,
      todayStr: '2026-12-12',
    });
    expect(summary.currentStreakDays).toBe(2);
    expect(summary.areaBreakdown.find((a) => a.areaId === 'area_work')?.count).toBe(1);
    expect(summary.assigneeBreakdown[0]).toEqual({
      assignee: '李四',
      activeCount: 1,
      overdueCount: 1,
    });
  });

  it('provides 16 distinct high-contrast area presets and custom hex derivation', () => {
    expect(AREA_COLOR_PRESETS.length).toBe(16);
    const uniqueColors = new Set(AREA_COLOR_PRESETS.map((p) => p.color.toLowerCase()));
    expect(uniqueColors.size).toBe(16);

    const vivid = deriveAreaPaletteFromHex('#1D4ED8');
    expect(vivid.color).toBe('#1D4ED8');
    expect(vivid.cardBgLight).toMatch(/^#[0-9A-F]{6}$/);
    expect(vivid.cardBgDark).toMatch(/^#[0-9A-F]{6}$/);

    // Very bright hex should automatically darken accent for text contrast
    const bright = deriveAreaPaletteFromHex('#FFFF00');
    expect(bright.color).not.toBe('#FFFF00');
    expect(bright.cardBgLight).toMatch(/^#[0-9A-F]{6}$/);

    // Invalid hex falls back cleanly
    const fallback = deriveAreaPaletteFromHex('not-a-color');
    expect(fallback.color).toBe(AREA_COLOR_PRESETS[0].color);
  });

  it('classifies Chinese voice captures into inbox, dated, and recurring tasks with elements', () => {
    const today = '2026-12-13'; // Sunday

    // 1. Undated -> Inbox
    const inboxTask = parseCaptureTextLocally(
      '回头找时间看看服务器续费合同',
      today,
      DEFAULT_AREAS,
    );
    expect(inboxTask.bucket).toBe('inbox');
    expect(inboxTask.dueDate).toBeNull();
    expect(inboxTask.startDate).toBeNull();
    expect(inboxTask.assignee).toBeNull();
    expect(inboxTask.areaId).toBe('area_work');

    // 2. Today + urgent + assignee -> Dated & Delegated
    const todayTask = parseCaptureTextLocally(
      '今天下午找张三把美中嘉和合同盖章发出去，非常急',
      today,
      DEFAULT_AREAS,
    );
    expect(todayTask.bucket).toBe('dated');
    expect(todayTask.dueDate).toBe(today);
    expect(todayTask.assignee).toBe('张三');
    expect(todayTask.statusId).toBe(STATUS_IDS.DELEGATED);
    expect(todayTask.priority).toBe('high');
    expect(todayTask.areaId).toBe('area_work');

    // 3. Recurring (nth workday)
    const recurWorkday = parseCaptureTextLocally(
      '每个月第一个工作日提醒我核对月薪发工资',
      today,
      DEFAULT_AREAS,
    );
    expect(recurWorkday.bucket).toBe('recurring');
    expect(recurWorkday.recurrence?.mode).toBe('fixed_solar');
    if (recurWorkday.recurrence?.mode === 'fixed_solar') {
      expect(recurWorkday.recurrence.monthlyKind).toBe('nth_workday');
      expect(recurWorkday.recurrence.monthlyNth).toBe(1);
    }
    expect(recurWorkday.areaId).toBe('area_finance');

    // 4. Recurring (weekly Mon/Wed/Fri)
    const recurWeekly = parseCaptureTextLocally('每周一三五晚上锻炼健身', today, DEFAULT_AREAS);
    expect(recurWeekly.bucket).toBe('recurring');
    if (recurWeekly.recurrence?.mode === 'fixed_solar') {
      expect(recurWeekly.recurrence.byWeekday).toEqual([1, 3, 5]);
    }
    expect(recurWeekly.areaId).toBe('area_health');

    // 5. AI JSON normalization & fallback
    const aiParsed = normalizeAiCaptureResponse(
      '```json\n{"transcript":"明天发周报","bucket":"dated","title":"发送项目周报","date":"2026-12-14","priority":"medium","assignee":null,"areaId":"area_work"}\n```',
      '明天发周报',
      today,
      DEFAULT_AREAS,
    );
    expect(aiParsed.source).toBe('ai');
    expect(aiParsed.bucket).toBe('dated');
    expect(aiParsed.dueDate).toBe('2026-12-14');
    expect(aiParsed.title).toBe('发送项目周报');
    expect(aiParsed.areaId).toBe('area_work');
  });

  it('ranks urgent widget items: overdue > high-priority today > today > nearest upcoming', () => {
    const today = '2026-12-13';
    const items: Item[] = [
      makeItem({ id: 'upcoming', title: '后天开会', dueDate: '2026-12-15', startDate: '2026-12-15' }),
      makeItem({ id: 'today_normal', title: '今日普通', dueDate: today, startDate: today }),
      makeItem({
        id: 'today_high',
        title: '今日紧急',
        priority: 'high',
        dueDate: today,
        startDate: today,
      }),
      makeItem({
        id: 'overdue',
        title: '逾期合同',
        dueDate: '2026-12-11',
        startDate: '2026-12-11',
      }),
    ];
    const ranked = buildUrgentWidgetItems({
      items,
      statuses: DEFAULT_STATUSES,
      areas: DEFAULT_AREAS,
      completionLogs: [],
      todayStr: today,
      limit: 4,
    });
    expect(ranked.map((r) => r.id)).toEqual(['overdue', 'today_high', 'today_normal', 'upcoming']);
    expect(ranked[0].urgencyLabel).toBe('逾期2天');
    expect(ranked[1].urgencyLabel).toBe('高优·今日');
    expect(ranked[3].urgencyLabel).toBe('后天');
  });
});
