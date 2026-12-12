import React, { useMemo, useState } from 'react';
import { Award, Flame, Layers, TrendingUp, UserRoundCheck } from 'lucide-react';
import {
  buildHeatmapData,
  buildReviewSummary,
  formatChineseDate,
  getCalendarDayMeta,
  type HeatmapDay,
} from '@daybook/core';
import { useDayBook } from '../store/DayBookContext';

const LEVEL_STYLES: Record<HeatmapDay['level'], string> = {
  0: 'bg-[var(--bg-subtle)]',
  1: 'bg-[#D3F5E6] dark:bg-[#14392C]',
  2: 'bg-[#64EEB8] dark:bg-[#195C44]',
  3: 'bg-[#23CA88] dark:bg-[#1E8E64]',
  4: 'bg-[#0E8B67] dark:bg-[#23CA88]',
};

export const ReviewView: React.FC = () => {
  const { today, nonDeletedItems, activeStatuses, activeAreas, activeProjects, completionLogs } = useDayBook();
  const [hoveredDay, setHoveredDay] = useState<HeatmapDay | null>(null);

  const heatmap = useMemo(
    () =>
      buildHeatmapData({
        items: nonDeletedItems,
        completionLogs,
        statuses: activeStatuses,
        todayStr: today,
        days: 182, // 26 weeks (~6 months)
      }),
    [nonDeletedItems, activeStatuses, completionLogs, today],
  );

  const summary = useMemo(
    () =>
      buildReviewSummary({
        items: nonDeletedItems,
        completionLogs,
        statuses: activeStatuses,
        areas: activeAreas,
        projects: activeProjects,
        todayStr: today,
      }),
    [nonDeletedItems, activeStatuses, activeAreas, activeProjects, completionLogs, today],
  );

  // Organize 182 days into 26 weekly columns of 7 rows
  const weeks = useMemo(() => {
    const cols: HeatmapDay[][] = [];
    for (let i = 0; i < heatmap.length; i += 7) {
      cols.push(heatmap.slice(i, i + 7));
    }
    return cols;
  }, [heatmap]);

  const maxAreaCount = Math.max(1, ...summary.areaBreakdown.map((a) => a.count));
  const hoveredMeta = hoveredDay ? getCalendarDayMeta(hoveredDay.dateStr) : null;

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-20 md:pb-8">
      <div>
        <h1 className="text-xl font-bold text-[var(--ink-primary)]">轻复盘与打卡印记</h1>
        <p className="text-xs text-[var(--ink-muted)]">
          每一笔划掉的待办与周期打卡，都会沉淀成你看得见的生长轨迹
        </p>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 tabular-nums">
        <div className="journal-card rounded-3xl p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <Flame className="h-4 w-4 text-[var(--accent)]" />
            连续完成天数
          </div>
          <div className="text-2xl font-bold text-[var(--accent)]">
            {summary.currentStreakDays} <span className="text-xs font-normal text-[var(--ink-muted)]">天</span>
          </div>
        </div>

        <div className="journal-card rounded-3xl p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <TrendingUp className="h-4 w-4 text-[var(--sage)]" />
            近 7 天完成
          </div>
          <div className="text-2xl font-bold text-[var(--sage)]">
            {summary.completedLast7Days} <span className="text-xs font-normal text-[var(--ink-muted)]">项</span>
          </div>
        </div>

        <div className="journal-card rounded-3xl p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <Award className="h-4 w-4 text-[var(--amber)]" />
            近 30 天完成
          </div>
          <div className="text-2xl font-bold text-[var(--ink-primary)]">
            {summary.completedLast30Days} <span className="text-xs font-normal text-[var(--ink-muted)]">项</span>
          </div>
        </div>

        <div className="journal-card rounded-3xl p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <UserRoundCheck className="h-4 w-4 text-[var(--accent)]" />
            交办跟进中
          </div>
          <div className="text-2xl font-bold text-[var(--ink-primary)]">
            {summary.totalDelegated} <span className="text-xs font-normal text-[var(--ink-muted)]">项</span>
          </div>
        </div>
      </div>

      {/* Veripaic photosynthesis green completion heatmap */}
      <section className="journal-card rounded-3xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink-primary)]">近半年完成热力图</h2>
            <p className="text-xs text-[var(--ink-muted)]">
              {hoveredDay && hoveredMeta
                ? `${formatChineseDate(hoveredDay.dateStr, true)} (${hoveredMeta.lunarFullText}) · 完成 ${hoveredDay.count} 项`
                : '将鼠标悬停或轻点色块，查看当日完成数'}
            </p>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
            <span>少</span>
            {([0, 1, 2, 3, 4] as const).map((lvl) => (
              <span key={lvl} className={`h-3 w-3 rounded-[4px] ${LEVEL_STYLES[lvl]}`} />
            ))}
            <span>多</span>
          </div>
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="inline-flex gap-1">
            {weeks.map((week, wIdx) => (
              <div key={wIdx} className="flex flex-col gap-1">
                {week.map((day) => (
                  <button
                    key={day.dateStr}
                    type="button"
                    onMouseEnter={() => setHoveredDay(day)}
                    onClick={() => setHoveredDay(day)}
                    title={`${day.dateStr}: ${day.count} 项`}
                    className={`h-3.5 w-3.5 rounded-[4px] transition hover:scale-125 ${LEVEL_STYLES[day.level]}`}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Bottom 2 columns: Tag breakdown & Assignee load */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="journal-card rounded-3xl p-5 space-y-3">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--ink-primary)]">
            <Layers className="h-4 w-4 text-[var(--accent)]" />
            领域精力分布 (Areas)
          </h2>
          <div className="space-y-2.5">
            {summary.areaBreakdown.map((a) => (
              <div key={a.areaId} className="space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium" style={{ color: a.color }}>
                    {a.name}
                  </span>
                  <span className="text-[var(--ink-muted)] tabular-nums">{a.count} 项进行中</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.max(4, Math.round((a.count / maxAreaCount) * 100))}%`,
                      backgroundColor: a.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="journal-card rounded-3xl p-5 space-y-3">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--ink-primary)]">
            <UserRoundCheck className="h-4 w-4 text-[var(--accent)]" />
            交办对象进度汇总
          </h2>
          {summary.assigneeBreakdown.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
              当前暂无进行中的交办事项。
            </p>
          ) : (
            <div className="space-y-2">
              {summary.assigneeBreakdown.map((row) => (
                <div
                  key={row.assignee}
                  className="flex items-center justify-between rounded-2xl bg-[var(--bg-subtle)]/65 px-3.5 py-2.5 text-xs"
                >
                  <span className="font-semibold text-[var(--ink-primary)]">{row.assignee}</span>
                  <div className="flex items-center gap-2 tabular-nums">
                    <span className="text-[var(--ink-secondary)]">待盯 {row.activeCount} 项</span>
                    {row.overdueCount > 0 && (
                      <span className="rounded-full bg-[var(--rose-soft)] px-2 py-0.5 text-[var(--rose)] font-medium">
                        逾期 {row.overdueCount}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
