import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarArrowUp,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Inbox,
  Mic,
  Repeat,
  Sparkles,
  Sun,
  UserRoundCheck,
} from 'lucide-react';
import {
  addDays,
  buildDailyDigest,
  expandOccurrencesInRange,
  formatChineseDate,
  getCalendarDayMeta,
  isItemDone,
  isoToLocalDateStr,
  type Item,
} from '@daybook/core';
import { ItemRow } from '../components/ItemRow';
import { QuickAddBar } from '../components/QuickAddBar';
import { useDayBook } from '../store/DayBookContext';

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 6) return '夜深了';
  if (h < 12) return '早安';
  if (h < 18) return '午安';
  return '晚上好';
}

export const TodayView: React.FC = () => {
  const {
    today,
    activeItems,
    activeStatuses,
    activeAreas,
    activeProjects,
    completionLogs,
    postponeItemsBatchToTomorrow,
    openVoiceCapture,
  } = useDayBook();
  const [showDone, setShowDone] = useState(true);
  const [showUpcoming, setShowUpcoming] = useState(true);
  const [showInbox, setShowInbox] = useState(false);

  const meta = useMemo(() => getCalendarDayMeta(today), [today]);

  const digest = useMemo(
    () =>
      buildDailyDigest({
        items: activeItems,
        statuses: activeStatuses,
        areas: activeAreas,
        projects: activeProjects,
        completionLogs,
        todayStr: today,
      }),
    [activeItems, activeStatuses, activeAreas, activeProjects, completionLogs, today],
  );

  const itemMap = useMemo(() => new Map(activeItems.map((i) => [i.id, i])), [activeItems]);
  const statusMap = useMemo(() => new Map(activeStatuses.map((s) => [s.id, s])), [activeStatuses]);

  const doneTodayEntries = useMemo(() => {
    const recurringOccByItem = new Map<string, string>();
    for (const l of completionLogs) {
      if (l.deletedAt) continue;
      if (l.occurrenceDate === today || isoToLocalDateStr(l.completedAt) === today) {
        const prev = recurringOccByItem.get(l.itemId);
        if (!prev || l.occurrenceDate > prev) {
          recurringOccByItem.set(l.itemId, l.occurrenceDate);
        }
      }
    }
    const entries: Array<{ item: Item; occurrenceDate?: string }> = [];
    for (const it of activeItems) {
      if (it.recurrence) {
        const occ = recurringOccByItem.get(it.id);
        if (occ) entries.push({ item: it, occurrenceDate: occ });
      } else if (isItemDone(it, statusMap) && isoToLocalDateStr(it.completedAt) === today) {
        entries.push({ item: it });
      }
    }
    return entries;
  }, [activeItems, completionLogs, statusMap, today]);

  const overdueEntries = digest.overdue
    .map((e) => {
      const item = itemMap.get(e.itemId);
      return item
        ? { item, occurrenceDate: e.isRecurring ? (e.dueDate ?? undefined) : undefined }
        : null;
    })
    .filter((x): x is { item: Item; occurrenceDate: string | undefined } => x !== null);
  const overdueItems = overdueEntries.map((e) => e.item);
  const todayDueItems = digest.todayDue.map((e) => itemMap.get(e.itemId)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  const todayRecurItems = digest.todayRecurring.map((e) => itemMap.get(e.itemId)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  const delegatedItems = digest.delegatedActive
    .map((e) => itemMap.get(e.itemId))
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const unfinishedTodayBatch = useMemo(() => {
    const map = new Map<string, (typeof overdueItems)[number]>();
    for (const it of [...overdueItems, ...todayDueItems, ...todayRecurItems]) {
      map.set(it.id, it);
    }
    return Array.from(map.values());
  }, [overdueItems, todayDueItems, todayRecurItems]);

  const upcomingEntries = useMemo(() => {
    const tomorrow = addDays(today, 1);
    const horizon = addDays(today, 7);
    const completedKeys = new Set(
      completionLogs
        .filter((l) => !l.deletedAt)
        .map((l) => `${l.itemId}:${l.occurrenceDate}`),
    );
    const res: Array<{ item: Item; dateStr: string; occurrenceDate?: string }> = [];
    for (const it of activeItems) {
      if (isItemDone(it, statusMap)) continue;
      if (it.recurrence) {
        const occs = expandOccurrencesInRange(it, tomorrow, horizon);
        const firstPending = occs.find((d) => !completedKeys.has(`${it.id}:${d}`));
        if (firstPending) {
          res.push({ item: it, dateStr: firstPending, occurrenceDate: firstPending });
        }
      } else {
        const d = it.dueDate ?? it.startDate;
        if (d && d >= tomorrow && d <= horizon) {
          res.push({ item: it, dateStr: d });
        }
      }
    }
    res.sort((a, b) => a.dateStr.localeCompare(b.dateStr));
    return res;
  }, [activeItems, completionLogs, statusMap, today]);

  const inboxItems = useMemo(
    () =>
      activeItems
        .filter((it) => !it.recurrence && !it.startDate && !it.dueDate && !isItemDone(it, statusMap))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [activeItems, statusMap],
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-20 md:pb-8">
      {/* Warm journal header */}
      <header className="journal-card rounded-3xl p-4 sm:p-6 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-medium text-[var(--accent)]">
              <Sun className="h-3.5 w-3.5" />
              {getGreeting()} · My Day 今日手账
            </div>
            <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-[var(--ink-primary)] tabular-nums">
              {formatChineseDate(today, true)}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--ink-secondary)]">
              <span>{meta.lunarFullText}</span>
              {meta.solarTerm && (
                <span className="rounded-full bg-[var(--amber-soft)] px-2 py-0.5 text-[var(--amber)] font-medium">
                  节气 · {meta.solarTerm}
                </span>
              )}
              {meta.festival && (
                <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[var(--accent)] font-medium">
                  {meta.festival}
                </span>
              )}
              {meta.holidayName && (
                <span
                  className={`rounded-full px-2 py-0.5 font-medium ${
                    meta.isHolidayRest
                      ? 'bg-[var(--sage-soft)] text-[var(--sage)]'
                      : 'bg-[var(--rose-soft)] text-[var(--rose)]'
                  }`}
                >
                  {meta.holidayName} {meta.isHolidayRest ? '休' : '调休班'}
                </span>
              )}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
            <div className="rounded-2xl bg-[var(--bg-subtle)]/75 px-3.5 py-2">
              <div className="text-lg font-bold text-[var(--accent)]">
                {overdueItems.length + todayDueItems.length + todayRecurItems.length}
              </div>
              <div className="text-[11px] text-[var(--ink-muted)]">今日待完成</div>
            </div>
            <div className="rounded-2xl bg-[var(--bg-subtle)]/75 px-3.5 py-2">
              <div className="text-lg font-bold text-[var(--amber)]">{delegatedItems.length}</div>
              <div className="text-[11px] text-[var(--ink-muted)]">交办待盯</div>
            </div>
            <div className="rounded-2xl bg-[var(--bg-subtle)]/75 px-3.5 py-2">
              <div className="text-lg font-bold text-[var(--sage)]">{doneTodayEntries.length}</div>
              <div className="text-[11px] text-[var(--ink-muted)]">今日已完成</div>
            </div>
          </div>
        </div>

        {/* Ultimate Brain My Day Wrap-up bar */}
        {unfinishedTodayBatch.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-warm)] pt-3 text-xs">
            <span className="hidden sm:inline text-[var(--ink-muted)]">
              日终收尾：今日做不完的事可一键顺延到明天，清零收尾不焦虑
            </span>
            <button
              type="button"
              onClick={() => void postponeItemsBatchToTomorrow(unfinishedTodayBatch)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] transition"
            >
              <CalendarArrowUp className="h-3.5 w-3.5" />
              未完成一键顺延明天 ({unfinishedTodayBatch.length})
            </button>
          </div>
        )}
      </header>

      {/* Quick Voice AI + Text capture bar */}
      <div className="space-y-2">
        <div className="flex items-stretch gap-2">
          <div className="flex-1 min-w-0">
            <QuickAddBar defaultDate={today} placeholder="记一件今天要做的事，或点右侧直接语音速记..." />
          </div>
          <button
            type="button"
            onClick={() => openVoiceCapture(true)}
            title="一键语音录入 · AI 自动归类（收件箱 / 当天 / 周期）"
            className="hidden sm:inline-flex shrink-0 items-center gap-1.5 rounded-2xl bg-[var(--accent)] px-4 text-xs font-bold text-white shadow-xs hover:bg-[var(--accent-hover)] active:scale-[0.98] transition"
          >
            <Mic className="h-4 w-4" />
            <span>语音速记</span>
          </button>
        </div>
      </div>

      {/* Overdue section */}
      {overdueItems.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-[var(--rose)]">
            <AlertCircle className="h-3.5 w-3.5" />
            逾期未完成 ({overdueItems.length})
          </h2>
          <div className="space-y-2">
            {overdueEntries.map(({ item, occurrenceDate }) => (
              <ItemRow key={item.id} item={item} occurrenceDate={occurrenceDate} showPostpone />
            ))}
          </div>
        </section>
      )}

      {/* Today's due / spanning tasks */}
      <section className="space-y-2.5">
        <h2 className="flex items-center gap-1.5 px-1 text-xs font-semibold text-[var(--ink-secondary)]">
          <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
          今日事项 ({todayDueItems.length})
        </h2>
        {todayDueItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-warm)] px-4 py-6 text-center text-xs text-[var(--ink-muted)]">
            今天还没有安排具体事项，可以在上方快速记一条。
          </div>
        ) : (
          <div className="space-y-2">
            {todayDueItems.map((it) => (
              <ItemRow key={it.id} item={it} showPostpone />
            ))}
          </div>
        )}
      </section>

      {/* Today's recurring items */}
      {todayRecurItems.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-1.5 px-1 text-xs font-semibold text-[var(--ink-secondary)]">
            <Repeat className="h-3.5 w-3.5 text-[var(--sage)]" />
            今日周期例行 ({todayRecurItems.length})
          </h2>
          <div className="space-y-2">
            {todayRecurItems.map((it) => (
              <ItemRow key={it.id} item={it} occurrenceDate={today} showPostpone />
            ))}
          </div>
        </section>
      )}

      {/* Active delegated items */}
      {delegatedItems.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-1.5 px-1 text-xs font-semibold text-[var(--accent)]">
            <UserRoundCheck className="h-3.5 w-3.5" />
            交办待盯结果 ({delegatedItems.length})
          </h2>
          <div className="space-y-2">
            {delegatedItems.map((it) => (
              <ItemRow key={`del_${it.id}`} item={it} />
            ))}
          </div>
        </section>
      )}

      {/* Upcoming next 7 days (great for mobile glance) */}
      {upcomingEntries.length > 0 && (
        <section className="space-y-2">
          <button
            type="button"
            onClick={() => setShowUpcoming((v) => !v)}
            className="flex items-center gap-1.5 px-1 text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
          >
            {showUpcoming ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <CalendarClock className="h-3.5 w-3.5 text-[var(--accent)]" />
            近期 7 天预告 ({upcomingEntries.length})
          </button>
          {showUpcoming && (
            <div className="space-y-2">
              {upcomingEntries.map(({ item, occurrenceDate }) => (
                <ItemRow
                  key={`up_${item.id}_${occurrenceDate ?? ''}`}
                  item={item}
                  occurrenceDate={occurrenceDate}
                  compact
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Undated Inbox quick drawer section */}
      {inboxItems.length > 0 && (
        <section className="space-y-2">
          <button
            type="button"
            onClick={() => setShowInbox((v) => !v)}
            className="flex items-center gap-1.5 px-1 text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
          >
            {showInbox ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <Inbox className="h-3.5 w-3.5 text-[var(--amber)]" />
            收件箱 · 无日期 ({inboxItems.length})
          </button>
          {showInbox && (
            <div className="space-y-2">
              {inboxItems.map((it) => (
                <ItemRow key={`inb_${it.id}`} item={it} compact />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Completed today */}
      {doneTodayEntries.length > 0 && (
        <section className="space-y-2">
          <button
            type="button"
            onClick={() => setShowDone((v) => !v)}
            className="flex items-center gap-1.5 px-1 text-xs font-semibold text-[var(--sage)] hover:opacity-80"
          >
            {showDone ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <CheckCircle2 className="h-3.5 w-3.5" />
            今日已完成 ({doneTodayEntries.length})
          </button>
          {showDone && (
            <div className="space-y-2">
              {doneTodayEntries.map(({ item, occurrenceDate }) => (
                <ItemRow
                  key={`done_${item.id}`}
                  item={item}
                  occurrenceDate={occurrenceDate}
                  compact
                />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
