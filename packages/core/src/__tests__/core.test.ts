import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AREAS,
  DEFAULT_STATUSES,
  STATUS_IDS,
  addDays,
  addMonths,
  buildDailyDigest,
  buildHeatmapData,
  buildReviewSummary,
  expandOccurrencesInRange,
  formatDigestMarkdown,
  formatRecurrenceSummary,
  getCalendarDayMeta,
  getMonthGridDays,
  getNextOccurrenceDate,
  getUpcomingOccurrences,
  isChineseWorkday,
  mergeItemLww,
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
});
