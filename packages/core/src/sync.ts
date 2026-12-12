import { getCalendarDayMeta } from './calendar.js';
import { addDays, diffDays, formatChineseDate } from './date.js';
import { STATUS_IDS } from './defaults.js';
import { expandOccurrencesInRange, formatRecurrenceSummary } from './recurrence.js';
import type {
  Area,
  CompletionLog,
  DailyDigest,
  DigestEntry,
  HeatmapDay,
  Item,
  Priority,
  Project,
  ReviewSummary,
  Status,
  UrgentWidgetItem,
} from './types.js';

const CONFLICT_HEADER = '> ⚠️ [冲突保留版本';

export function mergeNotesOnConflict(
  existingNotes: string,
  incomingNotes: string,
  conflictTimestampIso: string,
): { mergedNotes: string; hadConflict: boolean } {
  const a = existingNotes.trim();
  const b = incomingNotes.trim();
  if (!a || !b || a === b) {
    return { mergedNotes: incomingNotes || existingNotes, hadConflict: false };
  }
  if (b.includes(a) || a.includes(b)) {
    return { mergedNotes: b.length >= a.length ? incomingNotes : existingNotes, hadConflict: false };
  }
  const stamp = conflictTimestampIso.replace('T', ' ').slice(0, 16);
  const quotedOlder = existingNotes
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
  const merged = `${incomingNotes}\n\n${CONFLICT_HEADER} · ${stamp}]\n${quotedOlder}`;
  return { mergedNotes: merged, hadConflict: true };
}

export function mergeItemLww(
  existing: Item | null | undefined,
  incoming: Item,
): { merged: Item; changed: boolean; hadNoteConflict: boolean } {
  if (!existing) {
    return { merged: incoming, changed: true, hadNoteConflict: false };
  }
  if (existing.updatedAt === incoming.updatedAt) {
    return { merged: existing, changed: false, hadNoteConflict: false };
  }

  const incomingWins = incoming.updatedAt > existing.updatedAt;
  const winner = incomingWins ? incoming : existing;
  const loser = incomingWins ? existing : incoming;

  let notesMd = winner.notesMd;
  let hadNoteConflict = false;
  if (
    !winner.deletedAt &&
    !loser.deletedAt &&
    loser.notesMd.trim() !== '' &&
    winner.notesMd.trim() !== '' &&
    loser.notesMd.trim() !== winner.notesMd.trim() &&
    Math.abs(Date.parse(winner.updatedAt) - Date.parse(loser.updatedAt)) < 7 * 86_400_000
  ) {
    if (!winner.notesMd.startsWith(loser.notesMd) && !loser.notesMd.startsWith(winner.notesMd)) {
      const res = mergeNotesOnConflict(loser.notesMd, winner.notesMd, loser.updatedAt);
      notesMd = res.mergedNotes;
      hadNoteConflict = res.hadConflict;
    }
  }

  return {
    merged: { ...winner, notesMd },
    changed: incomingWins || hadNoteConflict,
    hadNoteConflict,
  };
}

export function isItemDone(item: Item, statusMap: Map<string, Status>): boolean {
  const st = statusMap.get(item.statusId);
  return st?.groupType === 'done';
}

export function isItemDelegated(item: Item, statusMap: Map<string, Status>): boolean {
  const st = statusMap.get(item.statusId);
  if (st?.groupType === 'done') return false;
  return (
    item.statusId === STATUS_IDS.DELEGATED ||
    Boolean(item.assignee && item.assignee.trim().length > 0)
  );
}

/**
 * Resolves the effective single Area ID for an item (direct areaId, or inherited from its Project).
 */
export function resolveItemAreaId(
  item: Pick<Item, 'areaId' | 'projectId'>,
  projectMap: Map<string, Project>,
): string | null {
  if (item.areaId) return item.areaId;
  if (item.projectId) return projectMap.get(item.projectId)?.areaId ?? null;
  return null;
}

export function buildDailyDigest(params: {
  items: Item[];
  statuses: Status[];
  areas: Area[];
  projects?: Project[];
  completionLogs: CompletionLog[];
  todayStr: string;
}): DailyDigest {
  const { items, statuses, areas, projects = [], completionLogs, todayStr } = params;
  const statusMap = new Map(statuses.filter((s) => !s.deletedAt).map((s) => [s.id, s]));
  const areaMap = new Map(areas.filter((a) => !a.deletedAt).map((a) => [a.id, a]));
  const projectMap = new Map(projects.filter((p) => !p.deletedAt).map((p) => [p.id, p]));

  const completedTodaySet = new Set(
    completionLogs
      .filter((log) => !log.deletedAt && log.occurrenceDate === todayStr)
      .map((log) => log.itemId),
  );

  const overdue: DigestEntry[] = [];
  const todayDue: DigestEntry[] = [];
  const todayRecurring: DigestEntry[] = [];
  const delegatedActive: DigestEntry[] = [];

  const toEntry = (item: Item, dueOverride?: string | null): DigestEntry => {
    const effectiveDue = dueOverride ?? item.dueDate ?? item.startDate;
    const overdueDays =
      effectiveDue && effectiveDue < todayStr ? diffDays(effectiveDue, todayStr) : 0;
    const effAreaId = resolveItemAreaId(item, projectMap);
    return {
      itemId: item.id,
      title: item.title,
      statusName: statusMap.get(item.statusId)?.name ?? '待办',
      assignee: item.assignee,
      dueDate: effectiveDue,
      areaName: effAreaId ? (areaMap.get(effAreaId)?.name ?? null) : null,
      projectName: item.projectId ? (projectMap.get(item.projectId)?.name ?? null) : null,
      isRecurring: Boolean(item.recurrence),
      recurrenceLabel: item.recurrence ? formatRecurrenceSummary(item.recurrence) : null,
      overdueDays,
    };
  };

  for (const item of items) {
    if (item.deletedAt || item.archivedAt) continue;
    if (isItemDone(item, statusMap)) continue;

    if (item.recurrence) {
      if (completedTodaySet.has(item.id)) continue;
      const nextDue = item.nextOccurrenceDate;
      const occursToday =
        nextDue === todayStr ||
        expandOccurrencesInRange(item, todayStr, todayStr).includes(todayStr);

      if (nextDue && nextDue < todayStr) {
        overdue.push(toEntry(item, nextDue));
      } else if (occursToday) {
        todayRecurring.push(toEntry(item, todayStr));
      }
    } else {
      const start = item.startDate;
      const due = item.dueDate ?? item.startDate;
      if (due && due < todayStr) {
        overdue.push(toEntry(item, due));
      } else if (
        due === todayStr ||
        start === todayStr ||
        (start && due && start <= todayStr && due >= todayStr)
      ) {
        todayDue.push(toEntry(item, due));
      }
    }

    if (isItemDelegated(item, statusMap)) {
      delegatedActive.push(toEntry(item));
    }
  }

  overdue.sort((a, b) => b.overdueDays - a.overdueDays);
  delegatedActive.sort((a, b) => {
    const da = a.dueDate ?? '9999-12-31';
    const db = b.dueDate ?? '9999-12-31';
    return da.localeCompare(db);
  });

  const meta = getCalendarDayMeta(todayStr);
  const holidayTag = meta.holidayName
    ? meta.isHolidayRest
      ? ` · ${meta.holidayName}(休)`
      : ` · ${meta.holidayName}(班)`
    : '';
  const lunarSummary = `${formatChineseDate(todayStr, true)} · ${meta.lunarFullText}${holidayTag}`;

  return {
    dateStr: todayStr,
    lunarSummary,
    overdue,
    todayDue,
    todayRecurring,
    delegatedActive,
  };
}

const PRIORITY_RANK: Record<Priority, number> = {
  high: 3,
  medium: 2,
  low: 1,
  none: 0,
};

/**
 * Ranks active non-done items by urgency for compact mobile & 4x2 Android Focus Widget:
 * 1) Overdue (high priority & most overdue first)
 * 2) Today due / Today recurring (high priority first)
 * 3) Nearest upcoming within next 7 days (nearest date, then priority)
 */
export function buildUrgentWidgetItems(params: {
  items: Item[];
  statuses: Status[];
  areas: Area[];
  projects?: Project[];
  completionLogs: CompletionLog[];
  todayStr: string;
  limit?: number;
}): UrgentWidgetItem[] {
  const { items, statuses, areas, projects = [], completionLogs, todayStr, limit = 8 } = params;
  const statusMap = new Map(statuses.filter((s) => !s.deletedAt).map((s) => [s.id, s]));
  const areaMap = new Map(areas.filter((a) => !a.deletedAt).map((a) => [a.id, a]));
  const projectMap = new Map(projects.filter((p) => !p.deletedAt).map((p) => [p.id, p]));
  const horizonEnd = addDays(todayStr, 7);

  const completedKeySet = new Set(
    completionLogs
      .filter((l) => !l.deletedAt)
      .map((l) => `${l.itemId}:${l.occurrenceDate}`),
  );

  interface RankedCandidate {
    tier: number; // 0 = overdue, 1 = today, 2 = upcoming 7d
    priorityRank: number;
    dateKey: string;
    createdAt: string;
    widgetItem: UrgentWidgetItem;
  }

  const candidates: RankedCandidate[] = [];

  for (const item of items) {
    if (item.deletedAt || item.archivedAt) continue;
    if (isItemDone(item, statusMap)) continue;

    let targetDate: string | null = null;
    if (item.recurrence) {
      const nextDue = item.nextOccurrenceDate;
      if (nextDue && nextDue <= horizonEnd && !completedKeySet.has(`${item.id}:${nextDue}`)) {
        targetDate = nextDue;
      } else {
        const occs = expandOccurrencesInRange(item, todayStr, horizonEnd);
        targetDate = occs.find((d) => !completedKeySet.has(`${item.id}:${d}`)) ?? null;
      }
    } else {
      const due = item.dueDate ?? item.startDate;
      const start = item.startDate ?? item.dueDate;
      if (!due) continue;
      if (due < todayStr) {
        targetDate = due;
      } else if (start && start <= todayStr && due >= todayStr) {
        targetDate = todayStr;
      } else if (due <= horizonEnd) {
        targetDate = due;
      }
    }

    if (!targetDate) continue;

    const effAreaId = resolveItemAreaId(item, projectMap);
    const area = effAreaId ? areaMap.get(effAreaId) : undefined;
    const isOverdue = targetDate < todayStr;
    const isToday = targetDate === todayStr;
    const tier = isOverdue ? 0 : isToday ? 1 : 2;
    const pRank = PRIORITY_RANK[item.priority] ?? 0;

    let urgencyLabel: string;
    let urgencyTone: UrgentWidgetItem['urgencyTone'];
    if (isOverdue) {
      const od = diffDays(targetDate, todayStr);
      urgencyLabel = `逾期${od}天`;
      urgencyTone = 'rose';
    } else if (isToday) {
      urgencyLabel = item.priority === 'high' ? '高优·今日' : '今日';
      urgencyTone = item.priority === 'high' ? 'rose' : 'accent';
    } else {
      const daysAhead = diffDays(todayStr, targetDate);
      urgencyLabel = daysAhead === 1 ? '明天' : daysAhead === 2 ? '后天' : `${daysAhead}天后`;
      urgencyTone = item.priority === 'high' ? 'amber' : 'muted';
    }

    const parts: string[] = [];
    if (area?.name) parts.push(area.name);
    if (item.assignee) parts.push(`交办·${item.assignee}`);
    if (item.recurrence) parts.push(formatRecurrenceSummary(item.recurrence));
    if (!parts.length) {
      parts.push(statusMap.get(item.statusId)?.name ?? '待办');
    }

    candidates.push({
      tier,
      priorityRank: pRank,
      dateKey: targetDate,
      createdAt: item.createdAt,
      widgetItem: {
        id: item.id,
        title: item.title || '未命名事项',
        tagColor: area?.color ?? '#0E8B67',
        subtitle: parts.join(' · '),
        urgencyLabel,
        urgencyTone,
        isRecurring: Boolean(item.recurrence),
        isOverdue,
        occurrenceDate: targetDate,
      },
    });
  }

  candidates.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.tier === 2 && a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
    if (a.priorityRank !== b.priorityRank) return b.priorityRank - a.priorityRank;
    if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
    return a.createdAt.localeCompare(b.createdAt);
  });

  return candidates.slice(0, limit).map((c) => c.widgetItem);
}

export function formatDigestMarkdown(digest: DailyDigest): string {
  const lines: string[] = [];
  lines.push(`**派序 veriday · 今日简报**`);
  lines.push(`> ${digest.lunarSummary}`);
  lines.push('');

  const fmtItem = (e: DigestEntry): string => {
    const scope = [e.areaName, e.projectName].filter(Boolean).join('/');
    const scopeTag = scope ? ` [${scope}]` : '';
    const who = e.assignee ? ` · 交办给 ${e.assignee}` : '';
    const recur = e.recurrenceLabel ? ` (${e.recurrenceLabel})` : '';
    const late = e.overdueDays > 0 ? ` ⚠️ 逾期 ${e.overdueDays} 天` : '';
    return `- ${e.title}${scopeTag}${who}${recur}${late}`;
  };

  if (digest.overdue.length > 0) {
    lines.push(`**逾期未完成 (${digest.overdue.length})**`);
    digest.overdue.slice(0, 10).forEach((e) => lines.push(fmtItem(e)));
    lines.push('');
  }
  if (digest.todayDue.length > 0) {
    lines.push(`**今日事项 (${digest.todayDue.length})**`);
    digest.todayDue.slice(0, 15).forEach((e) => lines.push(fmtItem(e)));
    lines.push('');
  }
  if (digest.todayRecurring.length > 0) {
    lines.push(`**今日周期 (${digest.todayRecurring.length})**`);
    digest.todayRecurring.slice(0, 15).forEach((e) => lines.push(fmtItem(e)));
    lines.push('');
  }
  if (digest.delegatedActive.length > 0) {
    lines.push(`**交办跟进中 (${digest.delegatedActive.length})**`);
    digest.delegatedActive.slice(0, 10).forEach((e) => lines.push(fmtItem(e)));
    lines.push('');
  }

  if (
    digest.overdue.length === 0 &&
    digest.todayDue.length === 0 &&
    digest.todayRecurring.length === 0 &&
    digest.delegatedActive.length === 0
  ) {
    lines.push('今天暂无到期与待盯事项，轻松享受这一天吧。');
  }

  return lines.join('\n').trim();
}

export function buildHeatmapData(params: {
  items: Item[];
  completionLogs: CompletionLog[];
  statuses: Status[];
  todayStr: string;
  days?: number;
}): HeatmapDay[] {
  const { items, completionLogs, statuses, todayStr, days = 182 } = params;
  const statusMap = new Map(statuses.filter((s) => !s.deletedAt).map((s) => [s.id, s]));
  const counts = new Map<string, number>();

  const bump = (d: string) => {
    counts.set(d, (counts.get(d) ?? 0) + 1);
  };

  for (const log of completionLogs) {
    if (log.deletedAt) continue;
    bump(log.occurrenceDate);
  }

  for (const item of items) {
    if (item.deletedAt || item.recurrence) continue;
    if (!item.completedAt) continue;
    const st = statusMap.get(item.statusId);
    if (st?.groupType !== 'done') continue;
    bump(item.completedAt.slice(0, 10));
  }

  const startStr = addDays(todayStr, -(days - 1));
  const result: HeatmapDay[] = [];
  for (let i = 0; i < days; i += 1) {
    const d = addDays(startStr, i);
    const count = counts.get(d) ?? 0;
    const level: 0 | 1 | 2 | 3 | 4 =
      count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 5 ? 3 : 4;
    result.push({ dateStr: d, count, level });
  }
  return result;
}

export function buildReviewSummary(params: {
  items: Item[];
  completionLogs: CompletionLog[];
  statuses: Status[];
  areas: Area[];
  projects?: Project[];
  todayStr: string;
}): ReviewSummary {
  const { items, completionLogs, statuses, areas, projects = [], todayStr } = params;
  const statusMap = new Map(statuses.filter((s) => !s.deletedAt).map((s) => [s.id, s]));
  const projectMap = new Map(projects.filter((p) => !p.deletedAt).map((p) => [p.id, p]));
  const activeItems = items.filter((it) => !it.deletedAt);

  const d7 = addDays(todayStr, -6);
  const d30 = addDays(todayStr, -29);

  let totalActive = 0;
  let totalDelegated = 0;
  let completedLast7Days = 0;
  let completedLast30Days = 0;

  const areaCounts = new Map<string, number>();
  const assigneeStats = new Map<string, { activeCount: number; overdueCount: number }>();

  for (const item of activeItems) {
    if (item.archivedAt) {
      if (!item.recurrence && item.completedAt) {
        const cDate = item.completedAt.slice(0, 10);
        if (cDate >= d7 && cDate <= todayStr) completedLast7Days += 1;
        if (cDate >= d30 && cDate <= todayStr) completedLast30Days += 1;
      }
      continue;
    }
    const done = isItemDone(item, statusMap);
    if (!done) {
      totalActive += 1;
      const aid = resolveItemAreaId(item, projectMap);
      if (aid) {
        areaCounts.set(aid, (areaCounts.get(aid) ?? 0) + 1);
      }
      if (isItemDelegated(item, statusMap)) {
        totalDelegated += 1;
        const person = item.assignee?.trim() || '未指定人';
        const cur = assigneeStats.get(person) ?? { activeCount: 0, overdueCount: 0 };
        cur.activeCount += 1;
        const due = item.dueDate ?? item.nextOccurrenceDate;
        if (due && due < todayStr) cur.overdueCount += 1;
        assigneeStats.set(person, cur);
      }
    } else if (!item.recurrence && item.completedAt) {
      const cDate = item.completedAt.slice(0, 10);
      if (cDate >= d7 && cDate <= todayStr) completedLast7Days += 1;
      if (cDate >= d30 && cDate <= todayStr) completedLast30Days += 1;
    }
  }

  let recurringCheckinsLast30Days = 0;
  const activeDates = new Set<string>();

  for (const log of completionLogs) {
    if (log.deletedAt) continue;
    activeDates.add(log.occurrenceDate);
    if (log.occurrenceDate >= d7 && log.occurrenceDate <= todayStr) completedLast7Days += 1;
    if (log.occurrenceDate >= d30 && log.occurrenceDate <= todayStr) {
      completedLast30Days += 1;
      recurringCheckinsLast30Days += 1;
    }
  }
  for (const item of activeItems) {
    if (item.completedAt && isItemDone(item, statusMap)) {
      activeDates.add(item.completedAt.slice(0, 10));
    }
  }

  let currentStreakDays = 0;
  let cursor = activeDates.has(todayStr) ? todayStr : addDays(todayStr, -1);
  while (activeDates.has(cursor)) {
    currentStreakDays += 1;
    cursor = addDays(cursor, -1);
  }

  const areaBreakdown = areas
    .filter((a) => !a.deletedAt)
    .map((a) => ({
      areaId: a.id,
      name: a.name,
      color: a.color,
      count: areaCounts.get(a.id) ?? 0,
    }))
    .sort((a, b) => b.count - a.count);

  const assigneeBreakdown = Array.from(assigneeStats.entries())
    .map(([assignee, st]) => ({ assignee, ...st }))
    .sort((a, b) => b.overdueCount - a.overdueCount || b.activeCount - a.activeCount);

  return {
    totalActive,
    totalDelegated,
    completedLast7Days,
    completedLast30Days,
    recurringCheckinsLast30Days,
    currentStreakDays,
    areaBreakdown,
    assigneeBreakdown,
  };
}
