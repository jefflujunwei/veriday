import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Flag,
  FolderKanban,
  Inbox,
  Milestone,
  Plus,
  Repeat,
  RotateCcw,
  UserRoundCheck,
  X,
} from 'lucide-react';
import {
  addDays,
  expandOccurrencesInRange,
  formatChineseDate,
  formatDateParts,
  getCalendarDayMeta,
  getWeekday,
  isItemDone,
  parseDateStr,
  type Item,
  type Project,
} from '@daybook/core';
import { StatusPicker } from '../components/StatusPicker';
import { useDayBook } from '../store/DayBookContext';

const HEADERS_MON = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const HEADERS_SUN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const ROLLING_WEEKS_BEFORE = 6;
const ROLLING_INITIAL_WEEKS = 16;
const ROLLING_EXTEND_STEP = 8;

function getStartOfWeek(dateStr: string, weekStartsOn: 1 | 7): string {
  const wd = getWeekday(dateStr); // 1=Mon..7=Sun
  const offset = weekStartsOn === 1 ? wd - 1 : wd % 7;
  return addDays(dateStr, -offset);
}

interface DayEntry {
  item: Item;
  isRecurringInstance: boolean;
  done: boolean;
}

interface CalendarPointerDrag {
  itemId: string;
  occDate: string | null;
  sourceDate: string | null;
  title: string;
  bg: string;
  border: string;
  accent: string;
  hasArea: boolean;
  width: number;
  offsetX: number;
  offsetY: number;
  clientX: number;
  clientY: number;
}

const PRIORITY_COLORS: Record<string, string> = {
  high: '#C85A5A',
  medium: '#B07B2F',
  low: '#537F65',
};

export const CalendarView: React.FC = () => {
  const {
    today,
    settings,
    activeItems,
    activeStatuses,
    activeAreas,
    activeProjects,
    completionLogs,
    selectedItemId,
    openItemDrawer,
    openNewItemDrawer,
    setContextMenu,
    showToast,
    getEffectiveArea,
    getAreaCardSurface,
    moveRecurringOccurrence,
    updateItem,
    reorderItems,
  } = useDayBook();

  const initParsed = parseDateStr(today);
  const [calMode, setCalMode] = useState<'month' | 'week' | 'next7'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'next7' : 'month',
  );
  const [viewYear, setViewYear] = useState(initParsed.year);
  const [viewMonth, setViewMonth] = useState(initParsed.month);
  const [weekAnchor, setWeekAnchor] = useState(today);
  const [rollingStartWeek, setRollingStartWeek] = useState(() =>
    addDays(getStartOfWeek(today, settings.weekStartsOn), -ROLLING_WEEKS_BEFORE * 7),
  );
  const [rollingWeekCount, setRollingWeekCount] = useState(ROLLING_INITIAL_WEEKS);
  const [filterAreaId, setFilterAreaId] = useState<string | null>(null);
  const [showInboxDock, setShowInboxDock] = useState(false);
  const [showProjectMilestones, setShowProjectMilestones] = useState(true);
  const [focusedCardKey, setFocusedCardKey] = useState<string | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);
  const [dragOverInbox, setDragOverInbox] = useState(false);
  const [dragInsertHint, setDragInsertHint] = useState<{
    date: string;
    targetItemId: string;
    position: 'before' | 'after';
  } | null>(null);
  const [activeDrag, setActiveDrag] = useState<CalendarPointerDrag | null>(null);
  const [periodFlashBanner, setPeriodFlashBanner] = useState<string | null>(null);

  const calendarScrollRef = useRef<HTMLDivElement | null>(null);
  const initialTodayCenteredRef = useRef(false);
  const pendingScrollTargetRef = useRef<{ date: string; behavior: ScrollBehavior } | null>(null);
  const prependAnchorRef = useRef<{ prevScrollHeight: number; prevScrollTop: number } | null>(null);
  const extendingRef = useRef(false);
  const rollingRangeRef = useRef({ startWeek: rollingStartWeek, weekCount: rollingWeekCount });
  rollingRangeRef.current = { startWeek: rollingStartWeek, weekCount: rollingWeekCount };
  const pendingDragRef = useRef<
    (CalendarPointerDrag & { startX: number; startY: number }) | null
  >(null);
  const activeDragRef = useRef<CalendarPointerDrag | null>(null);
  const dragInsertHintRef = useRef<{
    date: string;
    targetItemId: string;
    position: 'before' | 'after';
  } | null>(null);
  const suppressNextClickRef = useRef(false);
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const wheelEdgeAccumRef = useRef(0);
  const periodFlashTimerRef = useRef<number | null>(null);
  const lastPeriodFlipAtRef = useRef(0);
  const edgeScrollRafRef = useRef<number | null>(null);
  const hoverShiftTimerRef = useRef<number | null>(null);
  const hoverShiftDirRef = useRef<number>(0);

  // Re-align rolling week start when user toggles weekStartsOn (Mon vs Sun)
  useEffect(() => {
    setRollingStartWeek((prev) => getStartOfWeek(prev, settings.weekStartsOn));
  }, [settings.weekStartsOn]);

  const visibleDays = useMemo(() => {
    if (calMode === 'month') {
      const total = rollingWeekCount * 7;
      return Array.from({ length: total }, (_, i) => addDays(rollingStartWeek, i));
    }
    if (calMode === 'next7') {
      return Array.from({ length: 7 }, (_, i) => addDays(today, i));
    }
    const start = getStartOfWeek(weekAnchor, settings.weekStartsOn);
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [calMode, rollingStartWeek, rollingWeekCount, weekAnchor, today, settings.weekStartsOn]);

  const statusMap = useMemo(() => new Map(activeStatuses.map((s) => [s.id, s])), [activeStatuses]);
  const projectMap = useMemo(() => new Map(activeProjects.map((p) => [p.id, p])), [activeProjects]);
  const areaMap = useMemo(() => new Map(activeAreas.map((a) => [a.id, a])), [activeAreas]);

  const { completedKeySet, completedDatesByItem } = useMemo(() => {
    const keySet = new Set<string>();
    const byItem = new Map<string, string[]>();
    for (const l of completionLogs) {
      if (l.deletedAt) continue;
      keySet.add(`${l.itemId}:${l.occurrenceDate}`);
      const list = byItem.get(l.itemId) ?? [];
      list.push(l.occurrenceDate);
      byItem.set(l.itemId, list);
    }
    return { completedKeySet: keySet, completedDatesByItem: byItem };
  }, [completionLogs]);

  const undatedItems = useMemo(
    () =>
      activeItems.filter((it) => {
        if (it.recurrence || it.startDate || it.dueDate) return false;
        if (isItemDone(it, statusMap)) return false;
        if (filterAreaId && getEffectiveArea(it)?.id !== filterAreaId) return false;
        return true;
      }),
    [activeItems, filterAreaId, getEffectiveArea, statusMap],
  );

  const projectMilestonesByDate = useMemo(() => {
    const map = new Map<string, Project[]>();
    if (!showProjectMilestones) return map;
    for (const proj of activeProjects) {
      if (proj.status === 'completed' || !proj.targetDate) continue;
      if (filterAreaId && proj.areaId !== filterAreaId) continue;
      const list = map.get(proj.targetDate) ?? [];
      list.push(proj);
      map.set(proj.targetDate, list);
    }
    return map;
  }, [activeProjects, filterAreaId, showProjectMilestones]);

  const entriesByDate = useMemo(() => {
    const map = new Map<string, DayEntry[]>();
    if (visibleDays.length === 0) return map;
    const rangeStart = visibleDays[0];
    const rangeEnd = visibleDays[visibleDays.length - 1];

    const push = (dateStr: string, entry: DayEntry) => {
      const list = map.get(dateStr) ?? [];
      list.push(entry);
      map.set(dateStr, list);
    };

    for (const item of activeItems) {
      if (filterAreaId && getEffectiveArea(item)?.id !== filterAreaId) continue;

      if (item.recurrence) {
        const occs = expandOccurrencesInRange(
          item,
          rangeStart,
          rangeEnd,
          completedDatesByItem.get(item.id) ?? [],
        );
        for (const d of occs) {
          push(d, {
            item,
            isRecurringInstance: true,
            done: completedKeySet.has(`${item.id}:${d}`),
          });
        }
      } else {
        const s = item.startDate ?? item.dueDate;
        const e = item.dueDate ?? item.startDate;
        if (!s || !e) continue;
        if (e < rangeStart || s > rangeEnd) continue;
        const done = isItemDone(item, statusMap);
        for (const d of visibleDays) {
          if (d >= s && d <= e) {
            push(d, { item, isRecurringInstance: false, done });
          }
        }
      }
    }

    for (const [, list] of map) {
      list.sort((a, b) => {
        if (a.done !== b.done) return a.done ? 1 : -1;
        const oa = a.item.sortOrder;
        const ob = b.item.sortOrder;
        const hasA = typeof oa === 'number' && Number.isFinite(oa);
        const hasB = typeof ob === 'number' && Number.isFinite(ob);
        if (hasA && hasB && oa !== ob) return oa - ob;
        if (hasA !== hasB) return hasA ? -1 : 1;
        return a.item.createdAt.localeCompare(b.item.createdAt);
      });
    }
    return map;
  }, [activeItems, completedDatesByItem, completedKeySet, filterAreaId, getEffectiveArea, statusMap, visibleDays]);

  const entriesByDateRef = useRef(entriesByDate);
  entriesByDateRef.current = entriesByDate;

  const periodRef = useRef({ calMode, viewYear, viewMonth, weekAnchor });
  periodRef.current = { calMode, viewYear, viewMonth, weekAnchor };

  const flashPeriodLabel = useCallback((label: string) => {
    setPeriodFlashBanner(label);
    if (periodFlashTimerRef.current !== null) {
      window.clearTimeout(periodFlashTimerRef.current);
    }
    periodFlashTimerRef.current = window.setTimeout(() => {
      periodFlashTimerRef.current = null;
      setPeriodFlashBanner(null);
    }, 1200);
  }, []);

  const scrollDateToCenter = useCallback((dateStr: string, behavior: ScrollBehavior = 'auto'): boolean => {
    const container = calendarScrollRef.current;
    if (!container) return false;
    const cell = container.querySelector<HTMLElement>(`[data-calendar-day="${dateStr}"]`);
    if (!cell) return false;
    const containerRect = container.getBoundingClientRect();
    const cellRect = cell.getBoundingClientRect();
    const cellCenterInScroll =
      container.scrollTop + (cellRect.top - containerRect.top) + cellRect.height / 2;
    const targetScrollTop = Math.max(0, Math.round(cellCenterInScroll - container.clientHeight / 2));
    if (behavior === 'smooth') {
      container.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
    } else {
      container.scrollTop = targetScrollTop;
    }
    return true;
  }, []);

  const ensureDateCenteredInRolling = useCallback(
    (targetDate: string, behavior: ScrollBehavior) => {
      const { startWeek, weekCount } = rollingRangeRef.current;
      const safeStart = addDays(startWeek, 14);
      const safeEnd = addDays(startWeek, Math.max(0, weekCount - 2) * 7);
      if (targetDate >= safeStart && targetDate <= safeEnd) {
        if (scrollDateToCenter(targetDate, behavior)) {
          return;
        }
      }
      // Target is outside current rolling window: recenter rolling range around targetDate
      const nextStart = addDays(
        getStartOfWeek(targetDate, settings.weekStartsOn),
        -ROLLING_WEEKS_BEFORE * 7,
      );
      pendingScrollTargetRef.current = { date: targetDate, behavior: 'auto' };
      setRollingStartWeek(nextStart);
      setRollingWeekCount(ROLLING_INITIAL_WEEKS);
    },
    [scrollDateToCenter, settings.weekStartsOn],
  );

  const shiftPeriod = useCallback(
    (delta: number, opts?: { flash?: boolean }) => {
      const cur = periodRef.current;
      if (cur.calMode === 'next7') {
        const next = addDays(today, delta * 7);
        const p = parseDateStr(next);
        periodRef.current = { calMode: 'week', viewYear: p.year, viewMonth: p.month, weekAnchor: next };
        setCalMode('week');
        setWeekAnchor(next);
        setViewYear(p.year);
        setViewMonth(p.month);
        if (opts?.flash) flashPeriodLabel(`${p.year}年${p.month}月`);
        return;
      }
      if (cur.calMode === 'week') {
        const next = addDays(cur.weekAnchor, delta * 7);
        const p = parseDateStr(next);
        periodRef.current = { ...cur, viewYear: p.year, viewMonth: p.month, weekAnchor: next };
        setWeekAnchor(next);
        setViewYear(p.year);
        setViewMonth(p.month);
        if (opts?.flash) flashPeriodLabel(`${p.year}年${p.month}月`);
        return;
      }
      const total = cur.viewYear * 12 + (cur.viewMonth - 1) + delta;
      const nextYear = Math.floor(total / 12);
      const nextMonth = (((total % 12) + 12) % 12) + 1;
      periodRef.current = { ...cur, viewYear: nextYear, viewMonth: nextMonth };
      setViewYear(nextYear);
      setViewMonth(nextMonth);
      const todayP = parseDateStr(today);
      const targetDate =
        nextYear === todayP.year && nextMonth === todayP.month
          ? today
          : formatDateParts(nextYear, nextMonth, 15);
      ensureDateCenteredInRolling(targetDate, 'smooth');
      if (opts?.flash) flashPeriodLabel(`${nextYear}年${nextMonth}月`);
    },
    [ensureDateCenteredInRolling, flashPeriodLabel, today],
  );

  // Preserve exact pixel scroll offset synchronously when prepending earlier weeks at the top
  useLayoutEffect(() => {
    const anchor = prependAnchorRef.current;
    const el = calendarScrollRef.current;
    if (anchor && el) {
      const deltaH = el.scrollHeight - anchor.prevScrollHeight;
      if (deltaH > 0) {
        el.scrollTop = anchor.prevScrollTop + deltaH;
      }
      prependAnchorRef.current = null;
    }
    extendingRef.current = false;
  }, [rollingStartWeek, rollingWeekCount]);

  // Auto-center "today" on first mount or jump to any pending rolling target date
  useEffect(() => {
    if (calMode !== 'month') return;
    const pending = pendingScrollTargetRef.current;
    if (!initialTodayCenteredRef.current || pending) {
      const targetDate = pending?.date ?? today;
      const behavior: ScrollBehavior = pending?.behavior ?? 'auto';
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          if (scrollDateToCenter(targetDate, behavior)) {
            initialTodayCenteredRef.current = true;
            pendingScrollTargetRef.current = null;
          }
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        if (raf2) window.cancelAnimationFrame(raf2);
      };
    }
  }, [calMode, rollingStartWeek, rollingWeekCount, today, scrollDateToCenter]);

  // Re-center today right after initial sync populates calendar cards (only if user hasn't scrolled/interacted yet)
  const userScrolledRef = useRef(false);
  const initialCardCountRef = useRef<number | null>(null);
  useEffect(() => {
    const scrollEl = calendarScrollRef.current;
    if (!scrollEl) return;
    const onUserScroll = () => {
      userScrolledRef.current = true;
    };
    scrollEl.addEventListener('wheel', onUserScroll, { passive: true });
    scrollEl.addEventListener('touchmove', onUserScroll, { passive: true });
    scrollEl.addEventListener('pointerdown', onUserScroll, { passive: true });
    return () => {
      scrollEl.removeEventListener('wheel', onUserScroll);
      scrollEl.removeEventListener('touchmove', onUserScroll);
      scrollEl.removeEventListener('pointerdown', onUserScroll);
    };
  }, []);

  useEffect(() => {
    if (calMode !== 'month' || userScrolledRef.current) return;
    const prevCount = initialCardCountRef.current;
    initialCardCountRef.current = activeItems.length;
    if (prevCount !== null && prevCount !== activeItems.length) {
      const raf = window.requestAnimationFrame(() => {
        if (!userScrolledRef.current) {
          scrollDateToCenter(today, 'auto');
        }
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [activeItems.length, calMode, today, scrollDateToCenter]);

  // Continuous rolling calendar: live viewport-center month indicator + seamless top/bottom week extension
  useEffect(() => {
    if (calMode !== 'month') return;
    const scrollEl = calendarScrollRef.current;
    if (!scrollEl) return;

    let rafId = 0;
    const syncViewportMonthAndBounds = () => {
      rafId = 0;
      const el = calendarScrollRef.current;
      if (!el) return;

      // 1) Detect which month dominates the upper-middle focal line of the viewport
      const containerRect = el.getBoundingClientRect();
      const focalY = containerRect.top + containerRect.height * 0.42;
      const midCells = el.querySelectorAll<HTMLElement>('[data-calendar-week-mid]');
      let bestMid: HTMLElement | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const cell of midCells) {
        const r = cell.getBoundingClientRect();
        if (r.top <= focalY && r.bottom >= focalY) {
          bestMid = cell;
          break;
        }
        const center = (r.top + r.bottom) / 2;
        const dist = Math.abs(center - focalY);
        if (dist < bestDist) {
          bestDist = dist;
          bestMid = cell;
        }
      }
      if (bestMid?.dataset.calendarWeekMid) {
        const [yStr, mStr] = bestMid.dataset.calendarWeekMid.split('-');
        const ny = Number(yStr);
        const nm = Number(mStr);
        if (
          Number.isFinite(ny) &&
          Number.isFinite(nm) &&
          (ny !== periodRef.current.viewYear || nm !== periodRef.current.viewMonth)
        ) {
          periodRef.current = { ...periodRef.current, viewYear: ny, viewMonth: nm };
          setViewYear(ny);
          setViewMonth(nm);
        }
      }

      // 2) Seamlessly extend weeks ahead or behind when scrolling near edges
      if (!initialTodayCenteredRef.current || extendingRef.current || pendingScrollTargetRef.current) {
        return;
      }
      const distBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (distBottom < 420) {
        extendingRef.current = true;
        setRollingWeekCount((c) => c + ROLLING_EXTEND_STEP);
      } else if (el.scrollTop < 380) {
        extendingRef.current = true;
        prependAnchorRef.current = {
          prevScrollHeight: el.scrollHeight,
          prevScrollTop: el.scrollTop,
        };
        setRollingStartWeek((prev) => addDays(prev, -ROLLING_EXTEND_STEP * 7));
        setRollingWeekCount((c) => c + ROLLING_EXTEND_STEP);
      }
    };

    const onScroll = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(syncViewportMonthAndBounds);
    };

    scrollEl.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scrollEl.removeEventListener('scroll', onScroll);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, [calMode]);

  const jumpToday = () => {
    const p = parseDateStr(today);
    userScrolledRef.current = false;
    setViewYear(p.year);
    setViewMonth(p.month);
    setWeekAnchor(today);
    if (calMode === 'month') {
      const { startWeek, weekCount } = rollingRangeRef.current;
      const safeStart = addDays(startWeek, 14);
      const safeEnd = addDays(startWeek, Math.max(0, weekCount - 2) * 7);
      // If user had expanded huge range (>40 weeks) or scrolled outside current range, reset cleanly around today
      if (weekCount > 40 || today < safeStart || today > safeEnd) {
        pendingScrollTargetRef.current = { date: today, behavior: 'auto' };
        setRollingStartWeek(
          addDays(getStartOfWeek(today, settings.weekStartsOn), -ROLLING_WEEKS_BEFORE * 7),
        );
        setRollingWeekCount(ROLLING_INITIAL_WEEKS);
      } else {
        scrollDateToCenter(today, 'smooth');
      }
    }
  };

  const commitDropOnDay = useCallback(
    (
      itemId: string,
      draggedOccDate: string | null,
      dateStr: string,
      insertHint?: { date: string; targetItemId: string; position: 'before' | 'after' } | null,
      sourceDate?: string | null,
    ) => {
      const item = activeItems.find((i) => i.id === itemId);
      if (!item) return;

      const dayEntries = entriesByDateRef.current.get(dateStr) ?? [];
      const computeOrderedIdsForDay = (): string[] | null => {
        const baseIds = dayEntries.map((e) => e.item.id).filter((id) => id !== itemId);
        if (!insertHint || insertHint.date !== dateStr) {
          return null;
        }
        const targetIdx = baseIds.indexOf(insertHint.targetItemId);
        if (targetIdx === -1) return null;
        const insertAt = insertHint.position === 'before' ? targetIdx : targetIdx + 1;
        const next = [...baseIds];
        next.splice(insertAt, 0, itemId);
        return next;
      };

      const isSameDay =
        (Boolean(sourceDate) && sourceDate === dateStr) ||
        (item.recurrence
          ? (draggedOccDate || item.nextOccurrenceDate || today) === dateStr
          : item.startDate === dateStr && item.dueDate === dateStr);

      // Same-day vertical reordering (drag up/down within the same day cell!)
      if (isSameDay) {
        const ordered = computeOrderedIdsForDay();
        if (ordered && ordered.length > 1) {
          const prevOrder = dayEntries.map((e) => e.item.id);
          const changed = ordered.some((id, idx) => prevOrder[idx] !== id);
          if (changed) {
            void reorderItems(ordered);
          }
        }
        return;
      }

      if (item.recurrence) {
        const fromDate = draggedOccDate || item.nextOccurrenceDate || today;
        if (fromDate !== dateStr) {
          void moveRecurringOccurrence(item.id, fromDate, dateStr);
        }
        const ordered = computeOrderedIdsForDay();
        if (ordered && ordered.length > 1) {
          void reorderItems(ordered);
        }
        return;
      }

      const prevStart = item.startDate;
      const prevDue = item.dueDate;
      const ordered = computeOrderedIdsForDay();
      if (ordered && ordered.length > 1) {
        const targetIndex = ordered.indexOf(itemId);
        const nextSortOrder = (targetIndex + 1) * 100;
        void updateItem(item.id, {
          startDate: dateStr,
          dueDate: dateStr,
          sortOrder: nextSortOrder,
        }).then(() => reorderItems(ordered));
      } else {
        void updateItem(item.id, { startDate: dateStr, dueDate: dateStr });
      }
      showToast(`已将「${item.title || '事项'}」排期至 ${formatChineseDate(dateStr)}`, {
        undoLabel: '撤销',
        onUndo: () =>
          updateItem(item.id, {
            startDate: prevStart,
            dueDate: prevDue,
          }),
      });
    },
    [activeItems, moveRecurringOccurrence, reorderItems, showToast, today, updateItem],
  );

  const commitDropOnInbox = useCallback(
    (itemId: string) => {
      const item = activeItems.find((i) => i.id === itemId);
      if (!item || item.recurrence) return;
      if (!item.startDate && !item.dueDate) return;
      const prevStart = item.startDate;
      const prevDue = item.dueDate;
      void updateItem(item.id, { startDate: null, dueDate: null });
      showToast(`已将「${item.title || '事项'}」移回无日期收件箱`, {
        undoLabel: '撤销',
        onUndo: () => updateItem(item.id, { startDate: prevStart, dueDate: prevDue }),
      });
    },
    [activeItems, showToast, updateItem],
  );

  const shiftPeriodRef = useRef(shiftPeriod);
  shiftPeriodRef.current = shiftPeriod;
  const calModeRef = useRef(calMode);
  calModeRef.current = calMode;
  const commitDropOnDayRef = useRef(commitDropOnDay);
  commitDropOnDayRef.current = commitDropOnDay;
  const commitDropOnInboxRef = useRef(commitDropOnInbox);
  commitDropOnInboxRef.current = commitDropOnInbox;

  const hitTestCalendarTarget = useCallback((x: number, y: number) => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    if (!el) {
      setDragOverDate(null);
      setDragOverInbox(false);
      dragInsertHintRef.current = null;
      setDragInsertHint(null);
      return { day: null as string | null, inbox: false, shiftDir: 0 };
    }
    const shiftBtn = el.closest?.('[data-calendar-shift]') as HTMLElement | null;
    const shiftDir = shiftBtn ? Number(shiftBtn.dataset.calendarShift || '0') : 0;

    const dayEl = el.closest?.('[data-calendar-day]') as HTMLElement | null;
    if (dayEl?.dataset.calendarDay) {
      const dayStr = dayEl.dataset.calendarDay;
      setDragOverDate(dayStr);
      setDragOverInbox(false);

      // Compute exact vertical insertion slot inside this day's card stack for within-day reordering
      const draggingItemId = activeDragRef.current?.itemId ?? null;
      const cardEls = Array.from(dayEl.querySelectorAll<HTMLElement>('[data-card-item-id]')).filter(
        (c) => c.dataset.cardItemId && c.dataset.cardItemId !== draggingItemId,
      );
      let nextHint: { date: string; targetItemId: string; position: 'before' | 'after' } | null = null;
      if (cardEls.length > 0) {
        let placed = false;
        for (const c of cardEls) {
          const rect = c.getBoundingClientRect();
          const midY = rect.top + rect.height / 2;
          if (y < midY) {
            nextHint = {
              date: dayStr,
              targetItemId: c.dataset.cardItemId!,
              position: 'before',
            };
            placed = true;
            break;
          }
        }
        if (!placed) {
          const last = cardEls[cardEls.length - 1];
          nextHint = {
            date: dayStr,
            targetItemId: last.dataset.cardItemId!,
            position: 'after',
          };
        }
      }
      const prevHint = dragInsertHintRef.current;
      if (
        prevHint?.date !== nextHint?.date ||
        prevHint?.targetItemId !== nextHint?.targetItemId ||
        prevHint?.position !== nextHint?.position
      ) {
        dragInsertHintRef.current = nextHint;
        setDragInsertHint(nextHint);
      }

      return { day: dayStr, inbox: false, shiftDir };
    }
    const inboxEl = el.closest?.('[data-calendar-inbox="true"]');
    if (inboxEl) {
      setDragOverDate(null);
      setDragOverInbox(true);
      dragInsertHintRef.current = null;
      setDragInsertHint(null);
      return { day: null, inbox: true, shiftDir };
    }
    setDragOverDate(null);
    setDragOverInbox(false);
    dragInsertHintRef.current = null;
    setDragInsertHint(null);
    return { day: null, inbox: false, shiftDir };
  }, []);

  const clearPointerDragState = useCallback((suppressClick: boolean) => {
    pendingDragRef.current = null;
    activeDragRef.current = null;
    dragInsertHintRef.current = null;
    wheelEdgeAccumRef.current = 0;
    hoverShiftDirRef.current = 0;
    if (hoverShiftTimerRef.current !== null) {
      window.clearTimeout(hoverShiftTimerRef.current);
      hoverShiftTimerRef.current = null;
    }
    if (edgeScrollRafRef.current !== null) {
      window.cancelAnimationFrame(edgeScrollRafRef.current);
      edgeScrollRafRef.current = null;
    }
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    setActiveDrag(null);
    setDragOverDate(null);
    setDragOverInbox(false);
    setDragInsertHint(null);
    if (suppressClick) {
      suppressNextClickRef.current = true;
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 120);
    }
  }, []);

  // Pointer-event drag lifecycle: supports simultaneous left-button drag + mouse wheel scroll/period flip!
  useEffect(() => {
    const startEdgeAutoScrollLoop = () => {
      if (edgeScrollRafRef.current !== null) return;
      const tick = () => {
        if (!activeDragRef.current) {
          edgeScrollRafRef.current = null;
          return;
        }
        const scrollEl = calendarScrollRef.current;
        if (scrollEl) {
          const rect = scrollEl.getBoundingClientRect();
          const { x, y } = lastPointerRef.current;
          const edgeZone = 68;
          let dy = 0;
          if (x >= rect.left && x <= rect.right) {
            if (y >= rect.top && y < rect.top + edgeZone) {
              dy = -Math.ceil(((rect.top + edgeZone - y) / edgeZone) * 18);
            } else if (y <= rect.bottom && y > rect.bottom - edgeZone) {
              dy = Math.ceil(((y - (rect.bottom - edgeZone)) / edgeZone) * 18);
            }
          }
          if (dy !== 0) {
            const prev = scrollEl.scrollTop;
            scrollEl.scrollTop += dy;
            if (scrollEl.scrollTop !== prev) {
              hitTestCalendarTarget(x, y);
            }
          }
        }
        edgeScrollRafRef.current = window.requestAnimationFrame(tick);
      };
      edgeScrollRafRef.current = window.requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      lastPointerRef.current = { x: e.clientX, y: e.clientY };

      if (!activeDragRef.current) {
        const pending = pendingDragRef.current;
        if (!pending) return;
        // If mouse left button was released outside window, abort cleanly
        if ((e.buttons & 1) === 0) {
          pendingDragRef.current = null;
          return;
        }
        const dist = Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY);
        if (dist < 6) return;

        const started: CalendarPointerDrag = {
          itemId: pending.itemId,
          occDate: pending.occDate,
          sourceDate: pending.sourceDate,
          title: pending.title,
          bg: pending.bg,
          border: pending.border,
          accent: pending.accent,
          hasArea: pending.hasArea,
          width: pending.width,
          offsetX: pending.offsetX,
          offsetY: pending.offsetY,
          clientX: e.clientX,
          clientY: e.clientY,
        };
        activeDragRef.current = started;
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'grabbing';
        setActiveDrag(started);
        startEdgeAutoScrollLoop();
      } else {
        const updated: CalendarPointerDrag = {
          ...activeDragRef.current,
          clientX: e.clientX,
          clientY: e.clientY,
        };
        activeDragRef.current = updated;
        setActiveDrag(updated);
      }

      const hit = hitTestCalendarTarget(e.clientX, e.clientY);
      // Allow hovering the < / > period buttons while dragging to flip weeks/months
      if (hit.shiftDir !== 0 && hit.shiftDir !== hoverShiftDirRef.current) {
        hoverShiftDirRef.current = hit.shiftDir;
        if (hoverShiftTimerRef.current !== null) window.clearTimeout(hoverShiftTimerRef.current);
        hoverShiftTimerRef.current = window.setTimeout(() => {
          if (activeDragRef.current && hoverShiftDirRef.current !== 0) {
            shiftPeriodRef.current(hoverShiftDirRef.current);
            hoverShiftDirRef.current = 0;
          }
        }, 420);
      } else if (hit.shiftDir === 0 && hoverShiftDirRef.current !== 0) {
        hoverShiftDirRef.current = 0;
        if (hoverShiftTimerRef.current !== null) {
          window.clearTimeout(hoverShiftTimerRef.current);
          hoverShiftTimerRef.current = null;
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (!activeDragRef.current) return;
      const rawDy =
        e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * 300 : e.deltaY;
      if (rawDy === 0) return;

      e.preventDefault();
      const scrollEl = calendarScrollRef.current;

      // In Continuous Rolling Month mode, wheeling while dragging glides seamlessly across weeks & months!
      if (calModeRef.current === 'month' && scrollEl) {
        scrollEl.scrollTop += rawDy;
        window.requestAnimationFrame(() => {
          if (activeDragRef.current) {
            hitTestCalendarTarget(lastPointerRef.current.x, lastPointerRef.current.y);
          }
        });
        return;
      }

      // In Week / Next 7 Days mode: wheel flips directly to next/prev week while dragging
      const canScrollDown =
        scrollEl !== null && scrollEl.scrollTop + scrollEl.clientHeight < scrollEl.scrollHeight - 2;
      const canScrollUp = scrollEl !== null && scrollEl.scrollTop > 2;

      if (rawDy > 0 && canScrollDown && scrollEl) {
        scrollEl.scrollTop += rawDy;
        wheelEdgeAccumRef.current = 0;
      } else if (rawDy < 0 && canScrollUp && scrollEl) {
        scrollEl.scrollTop += rawDy;
        wheelEdgeAccumRef.current = 0;
      } else {
        const sameDir =
          (rawDy > 0 && wheelEdgeAccumRef.current >= 0) ||
          (rawDy < 0 && wheelEdgeAccumRef.current <= 0);
        wheelEdgeAccumRef.current = sameDir ? wheelEdgeAccumRef.current + rawDy : rawDy;
        const threshold = 60;
        const cooldownMs = 380;
        const now = Date.now();
        if (
          Math.abs(wheelEdgeAccumRef.current) >= threshold &&
          now - lastPeriodFlipAtRef.current >= cooldownMs
        ) {
          const dir: 1 | -1 = wheelEdgeAccumRef.current > 0 ? 1 : -1;
          wheelEdgeAccumRef.current = 0;
          lastPeriodFlipAtRef.current = now;
          shiftPeriodRef.current(dir, { flash: true });
          if (scrollEl) {
            window.requestAnimationFrame(() => {
              scrollEl.scrollTop = dir > 0 ? 0 : scrollEl.scrollHeight;
              hitTestCalendarTarget(lastPointerRef.current.x, lastPointerRef.current.y);
            });
            return;
          }
        }
      }

      window.requestAnimationFrame(() => {
        if (activeDragRef.current) {
          hitTestCalendarTarget(lastPointerRef.current.x, lastPointerRef.current.y);
        }
      });
    };

    const onPointerUp = (e: PointerEvent) => {
      const drag = activeDragRef.current;
      if (!drag) {
        pendingDragRef.current = null;
        return;
      }
      const hit = hitTestCalendarTarget(e.clientX, e.clientY);
      const insertHint = dragInsertHintRef.current;
      clearPointerDragState(true);
      if (hit.day) {
        commitDropOnDayRef.current(
          drag.itemId,
          drag.occDate,
          hit.day,
          insertHint,
          drag.sourceDate,
        );
      } else if (hit.inbox) {
        commitDropOnInboxRef.current(drag.itemId);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (activeDragRef.current || pendingDragRef.current)) {
        clearPointerDragState(true);
      }
    };

    const onCancel = () => {
      if (activeDragRef.current || pendingDragRef.current) {
        clearPointerDragState(false);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('wheel', onWheel);
      if (periodFlashTimerRef.current !== null) {
        window.clearTimeout(periodFlashTimerRef.current);
        periodFlashTimerRef.current = null;
      }
      clearPointerDragState(false);
    };
  }, [clearPointerDragState, hitTestCalendarTarget]);

  const beginCardPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    item: Item,
    surface: { bg: string; border: string; accent: string },
    hasArea: boolean,
    occDate: string | null,
    sourceDate: string | null,
  ) => {
    // Only initiate left-button mouse/pen drag (keep native touch scrolling on mobile)
    if (e.button !== 0 || e.pointerType === 'touch') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, textarea, a')) return;

    const rect = e.currentTarget.getBoundingClientRect();
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
    pendingDragRef.current = {
      itemId: item.id,
      occDate,
      sourceDate,
      title: item.title || '未命名事项',
      bg: surface.bg,
      border: surface.border,
      accent: surface.accent,
      hasArea,
      width: Math.min(240, Math.max(140, rect.width)),
      offsetX: Math.min(rect.width - 12, Math.max(12, e.clientX - rect.left)),
      offsetY: Math.min(rect.height - 8, Math.max(8, e.clientY - rect.top)),
      clientX: e.clientX,
      clientY: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
    };
  };

  const todayParsed = parseDateStr(today);
  const monthOffset = (viewYear - todayParsed.year) * 12 + (viewMonth - todayParsed.month);
  const isViewingOtherMonth = calMode === 'month' && monthOffset !== 0;
  const monthOffsetBadge =
    monthOffset === 0
      ? '本月'
      : monthOffset === 1
        ? '下个月'
        : monthOffset === -1
          ? '上个月'
          : monthOffset > 1
            ? `${monthOffset} 个月后`
            : `${Math.abs(monthOffset)} 个月前`;

  const weekdayHeaders =
    calMode === 'next7'
      ? visibleDays.map((d) => formatChineseDate(d))
      : settings.weekStartsOn === 1
        ? HEADERS_MON
        : HEADERS_SUN;

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Top Command Toolbar (Notion Ultimate Brain style) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h1
            className={`text-xl font-bold tracking-tight tabular-nums transition-colors ${
              isViewingOtherMonth ? 'text-[#B45309] dark:text-[#FBBF24]' : 'text-[var(--ink-primary)]'
            }`}
          >
            {calMode === 'next7' ? '未来 7 天排期' : `${viewYear}年${viewMonth}月`}
          </h1>

          {calMode === 'month' && (
            isViewingOtherMonth ? (
              <div
                data-calendar-month-badge="other"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#D97706]/50 bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-semibold text-[#92400E] shadow-2xs dark:border-[#F59E0B]/40 dark:bg-[#451A03]/70 dark:text-[#FDE68A]"
              >
                <span>非本月 · {monthOffsetBadge}</span>
                <button
                  type="button"
                  onClick={jumpToday}
                  className="inline-flex items-center gap-0.5 rounded-full bg-[#D97706] px-1.5 py-0.5 text-[10.5px] font-semibold text-white hover:bg-[#B45309] transition cursor-pointer"
                  title={`回到本月（${todayParsed.year}年${todayParsed.month}月）`}
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  回本月
                </button>
              </div>
            ) : (
              <span
                data-calendar-month-badge="current"
                className="inline-flex items-center rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]"
              >
                本月
              </span>
            )
          )}

          {/* Month / Week / Next 7 Days tabs */}
          <div className="inline-flex rounded-xl bg-[var(--bg-subtle)] p-0.5 text-xs font-medium">
            {[
              { id: 'month', label: '月历' },
              { id: 'week', label: '周历' },
              { id: 'next7', label: '近 7 天' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  const nextMode = tab.id as 'month' | 'week' | 'next7';
                  if (nextMode === 'month') {
                    const anchor = calMode === 'week' ? weekAnchor : today;
                    pendingScrollTargetRef.current = { date: anchor, behavior: 'auto' };
                  }
                  setCalMode(nextMode);
                }}
                className={`rounded-lg px-2.5 py-1 transition ${
                  calMode === tab.id
                    ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-xs'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {calMode !== 'next7' && (
            <div className="flex items-center gap-0.5 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-1 py-0.5">
              <button
                type="button"
                data-calendar-shift="-1"
                onClick={() => shiftPeriod(-1)}
                className="rounded-lg p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                title="上一周期（拖卡片悬停于此或向上滚轮可翻页）"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={jumpToday}
                className="rounded-lg px-2 py-0.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                今天
              </button>
              <button
                type="button"
                data-calendar-shift="1"
                onClick={() => shiftPeriod(1)}
                className="rounded-lg p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                title="下一周期（拖卡片悬停于此或向下滚轮可翻页）"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* Right: Single-Area color filter pills + Project milestone toggle + Dockable Inbox + New */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setFilterAreaId(null)}
              className={`rounded-full px-2.5 py-1 font-medium transition ${
                filterAreaId === null
                  ? 'bg-[var(--ink-primary)] text-[var(--bg-card)]'
                  : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              全部领域
            </button>
            {activeAreas.map((area) => {
              const active = filterAreaId === area.id;
              return (
                <button
                  key={area.id}
                  type="button"
                  onClick={() => setFilterAreaId(active ? null : area.id)}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium transition"
                  style={
                    active
                      ? { backgroundColor: area.color, color: '#fff' }
                      : {
                          backgroundColor: getAreaCardSurface(area).bg,
                          color: area.color,
                          border: `1px solid ${area.color}55`,
                        }
                  }
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: active ? '#fff' : area.color }}
                  />
                  {area.name}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowProjectMilestones((v) => !v)}
            title="在日历中叠加显示各项目的目标截止日"
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-medium transition ${
              showProjectMilestones
                ? 'border-[var(--amber)]/50 bg-[var(--amber-soft)] text-[var(--amber)]'
                : 'border-[var(--border-warm)] bg-[var(--bg-card)] text-[var(--ink-muted)]'
            }`}
          >
            <Milestone className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">项目节点</span>
          </button>

          <button
            type="button"
            onClick={() => setShowInboxDock((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-medium transition ${
              showInboxDock
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border-warm)] bg-[var(--bg-card)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)]'
            }`}
          >
            <Inbox className="h-3.5 w-3.5" />
            无日期 ({undatedItems.length})
          </button>

          <button
            type="button"
            onClick={() =>
              void openNewItemDrawer({
                startDate: today,
                dueDate: today,
                areaId: filterAreaId,
              })
            }
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 font-medium text-white shadow-xs hover:bg-[var(--accent-hover)] transition"
          >
            <Plus className="h-3.5 w-3.5" /> 新建
          </button>
        </div>
      </div>

      {/* Main Split Workspace: Optional Dockable Inbox (left) + Full-Width Calendar Grid */}
      <div className="flex min-h-0 flex-1 gap-3 overflow-hidden">
        {/* Non-blocking Dockable Inbox Panel (drag cards straight into ANY calendar day!) */}
        {showInboxDock && (
          <aside
            data-calendar-inbox="true"
            className={`journal-card flex w-64 shrink-0 flex-col rounded-2xl p-3 transition ${
              dragOverInbox ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50' : ''
            }`}
          >
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Inbox className="h-4 w-4 text-[var(--accent)]" />
                <span className="text-xs font-bold text-[var(--ink-primary)]">
                  收件箱 Inbox ({undatedItems.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowInboxDock(false)}
                className="rounded-lg p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <p className="mb-2.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
              直接把卡片拖进右侧任意一天完成排期，或把日历卡片拖回这里取消日期。
            </p>

            <div className="flex-1 space-y-2 overflow-y-auto pr-0.5">
              {undatedItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-warm)] py-10 text-center text-xs text-[var(--ink-muted)]">
                  收件箱已清空 ✨
                </div>
              ) : (
                undatedItems.map((it) => {
                  const area = getEffectiveArea(it);
                  const surface = getAreaCardSurface(area);
                  const isDraggingThis = activeDrag?.itemId === it.id && !activeDrag.sourceDate;
                  return (
                    <div
                      key={it.id}
                      data-item-card={`${it.id}::`}
                      onPointerDown={(e) =>
                        beginCardPointerDown(e, it, surface, Boolean(area), null, null)
                      }
                      onClick={() => {
                        if (suppressNextClickRef.current) return;
                        openItemDrawer(it.id, null);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextMenu({ item: it, x: e.clientX, y: e.clientY });
                      }}
                      style={{
                        backgroundColor: surface.bg,
                        borderTopColor: surface.border,
                        borderRightColor: surface.border,
                        borderBottomColor: surface.border,
                        borderLeftColor: area ? surface.accent : surface.border,
                        borderLeftWidth: area ? 3 : 1,
                      }}
                      className={`cursor-grab active:cursor-grabbing rounded-xl border p-2.5 shadow-2xs transition hover:shadow-xs select-none ${
                        isDraggingThis ? 'opacity-35 ring-1 ring-dashed ring-[var(--accent)]' : ''
                      }`}
                    >
                      <p
                        title={it.title || '未命名事项'}
                        className="truncate text-xs font-semibold text-[var(--ink-primary)] leading-snug"
                      >
                        {it.title || '未命名事项'}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between gap-1">
                        <StatusPicker item={it} size="xs" />
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void updateItem(it.id, { startDate: today, dueDate: today });
                            }}
                            className="rounded-md bg-[var(--bg-card)]/90 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:underline"
                          >
                            今天
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const tmr = addDays(today, 1);
                              void updateItem(it.id, { startDate: tmr, dueDate: tmr });
                            }}
                            className="rounded-md bg-[var(--bg-card)]/90 px-1.5 py-0.5 text-[10px] text-[var(--ink-secondary)] hover:underline"
                          >
                            明天
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                void openNewItemDrawer({
                  startDate: null,
                  dueDate: null,
                  areaId: filterAreaId,
                })
              }
              className="mt-2.5 flex w-full items-center justify-center gap-1 rounded-xl bg-[var(--bg-subtle)] py-2 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
            >
              <Plus className="h-3.5 w-3.5" /> 速记一条到收件箱
            </button>
          </aside>
        )}

        {/* Full-Width Calendar Grid (Continuous Rolling Weeks in Month Mode) */}
        <div className="journal-card relative flex-1 min-h-0 overflow-hidden rounded-2xl flex flex-col">
          <div
            className={`${
              calMode === 'month' ? 'grid' : 'hidden md:grid'
            } shrink-0 grid-cols-7 border-b border-[var(--border-warm)] bg-[var(--bg-sidebar)]/70 text-center text-xs font-medium text-[var(--ink-muted)]`}
          >
            {weekdayHeaders.map((h) => {
              const isWeekendHeader = h === '周六' || h === '周日' || h.endsWith('周六') || h.endsWith('周日');
              return (
                <div
                  key={h}
                  className={`py-2 truncate px-1 ${
                    isWeekendHeader ? 'bg-[var(--bg-subtle)]/45 text-[var(--ink-muted)]/85' : ''
                  }`}
                >
                  {h}
                </div>
              );
            })}
          </div>

          <div ref={calendarScrollRef} className="flex-1 min-h-0 overflow-y-auto">
            <div
              className={`grid ${
                calMode === 'month'
                  ? 'grid-cols-7 auto-rows-[minmax(140px,auto)]'
                  : 'grid-cols-1 md:grid-cols-7 min-h-full auto-rows-[minmax(88px,auto)] md:auto-rows-[minmax(420px,1fr)]'
              }`}
            >
              {visibleDays.map((d, idx) => {
                const meta = getCalendarDayMeta(d);
                const isEvenMonth = meta.month % 2 === 0;
                const isToday = d === today;
                const isDragTarget = dragOverDate === d;
                const entries = entriesByDate.get(d) ?? [];
                const milestones = projectMilestonesByDate.get(d) ?? [];
                const colIdx = idx % 7;
                const isLastCol = colIdx === 6;
                const isWeekMid = calMode === 'month' && colIdx === 3;
                const prevWeekDay = idx >= 7 ? visibleDays[idx - 7] : null;
                const isMonthTopBoundary =
                  calMode === 'month' &&
                  prevWeekDay !== null &&
                  parseDateStr(prevWeekDay).month !== meta.month;
                const isMonthLeftBoundary =
                  calMode === 'month' && colIdx !== 0 && meta.day === 1;

                return (
                  <div
                    key={d}
                    data-calendar-day={d}
                    data-calendar-week-mid={isWeekMid ? `${meta.year}-${meta.month}` : undefined}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      void openNewItemDrawer({
                        startDate: d,
                        dueDate: d,
                        areaId: filterAreaId,
                      });
                    }}
                    className={`group/cell min-w-0 flex flex-col border-b border-[var(--border-warm)]/75 p-2 transition-colors ${
                      isLastCol ? '' : calMode === 'month' ? 'border-r' : 'md:border-r'
                    } ${isMonthTopBoundary ? 'border-t-2 border-t-[var(--accent)]/55' : ''} ${
                      isMonthLeftBoundary ? 'border-l-2 border-l-[var(--accent)]/55' : ''
                    } ${
                      isDragTarget
                        ? 'bg-[var(--accent-soft)]/70 ring-2 ring-inset ring-[var(--accent)]/60'
                        : isToday
                          ? 'bg-[var(--accent-soft)]/25 ring-1 ring-inset ring-[#DC5B4B]/55'
                          : calMode === 'month'
                            ? isEvenMonth
                              ? meta.isRestDay
                                ? 'bg-[var(--bg-subtle)]/50'
                                : 'bg-[var(--bg-subtle)]/28'
                              : meta.isRestDay
                                ? 'bg-[var(--bg-paper)]/75'
                                : 'bg-[var(--bg-card)]'
                            : meta.isRestDay
                              ? 'bg-[var(--bg-paper)]/85'
                              : 'bg-[var(--bg-card)]'
                    }`}
                  >
                  {/* Day Header */}
                  <div className="mb-1.5 flex items-center justify-between gap-1 select-none">
                    <div className="flex items-center gap-1 min-w-0">
                      <button
                        type="button"
                        title={`双击或点此在 ${d} 新建事项`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void openNewItemDrawer({
                            startDate: d,
                            dueDate: d,
                            areaId: filterAreaId,
                          });
                        }}
                        className={`${
                          calMode === 'month'
                            ? 'opacity-0 group-hover/cell:opacity-100'
                            : 'opacity-100 md:opacity-0 md:group-hover/cell:opacity-100'
                        } focus:opacity-100 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[var(--border-warm)] bg-[var(--bg-card)] text-[var(--ink-secondary)] shadow-2xs hover:border-[var(--accent)] hover:text-[var(--accent)] transition`}
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      {calMode !== 'month' && (
                        <span className="md:hidden text-xs font-bold text-[var(--ink-primary)] shrink-0">
                          {formatChineseDate(d, true)}
                        </span>
                      )}
                      <span
                        className={`truncate text-[10px] ${
                          meta.festival || meta.solarTerm
                            ? 'font-medium text-[var(--accent)]'
                            : 'text-[var(--ink-muted)]'
                        }`}
                      >
                        {meta.lunarLabel}
                      </span>
                      {meta.isHolidayRest && (
                        <span className="shrink-0 rounded bg-[var(--sage-soft)] px-1 text-[9px] font-semibold text-[var(--sage)]">
                          休
                        </span>
                      )}
                      {meta.isAdjustedWorkday && (
                        <span className="shrink-0 rounded bg-[var(--rose-soft)] px-1 text-[9px] font-semibold text-[var(--rose)]">
                          班
                        </span>
                      )}
                    </div>

                    <span
                      className={`inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums ${
                        isToday
                          ? 'bg-[#DC5B4B] text-white shadow-xs'
                          : calMode === 'month' && meta.day === 1
                            ? 'bg-[var(--accent)] text-white shadow-2xs'
                            : meta.isRestDay
                              ? 'text-[var(--ink-muted)]'
                              : 'text-[var(--ink-primary)]'
                      }`}
                    >
                      {calMode === 'month' && meta.day === 1
                        ? meta.month === 1
                          ? `${meta.year}年1月1日`
                          : `${meta.month}月1日`
                        : calMode === 'month' && idx === 0
                          ? `${meta.month}月${meta.day}日`
                          : meta.day}
                    </span>
                  </div>

                  {/* Optional Project Target Milestone ribbons */}
                  {milestones.length > 0 && (
                    <div className="mb-1.5 space-y-1">
                      {milestones.map((proj) => {
                        const pArea = proj.areaId ? areaMap.get(proj.areaId) : null;
                        return (
                          <div
                            key={`ms_${proj.id}`}
                            title={`项目目标截止日：${proj.name}`}
                            className="flex items-center gap-1 truncate rounded-lg border border-dashed px-1.5 py-0.5 text-[10px] font-semibold"
                            style={{
                              borderColor: `${pArea?.color ?? '#B07B2F'}80`,
                              color: pArea?.color ?? '#B07B2F',
                              backgroundColor: `${pArea?.color ?? '#B07B2F'}10`,
                            }}
                          >
                            <Milestone className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">目标 · {proj.name}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Stacked Notion-style Area-tinted Task Cards */}
                  <div className="space-y-1.5">
                    {entries.map((entry) => {
                      const { item, isRecurringInstance, done } = entry;
                      const area = getEffectiveArea(item);
                      const surface = getAreaCardSurface(area);
                      const project = item.projectId ? projectMap.get(item.projectId) : null;
                      const cardKey = `${d}_${item.id}`;
                      const isSelected = selectedItemId === item.id || focusedCardKey === cardKey;
                      const prioColor = PRIORITY_COLORS[item.priority];

                      const isDraggingThis =
                        activeDrag?.itemId === item.id && activeDrag.sourceDate === d;
                      const showInsertBefore =
                        Boolean(activeDrag) &&
                        dragInsertHint?.date === d &&
                        dragInsertHint.targetItemId === item.id &&
                        dragInsertHint.position === 'before';
                      const showInsertAfter =
                        Boolean(activeDrag) &&
                        dragInsertHint?.date === d &&
                        dragInsertHint.targetItemId === item.id &&
                        dragInsertHint.position === 'after';

                      return (
                        <div key={cardKey} data-card-item-id={item.id} className="relative">
                          {showInsertBefore && (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute -top-1.5 left-0 right-0 z-10 flex items-center"
                            >
                              <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
                              <span className="h-0.5 flex-1 rounded-full bg-[var(--accent)]" />
                            </div>
                          )}
                          <div
                            data-item-card={`${item.id}::${isRecurringInstance ? d : ''}`}
                            onPointerDown={(e) =>
                              beginCardPointerDown(
                                e,
                                item,
                                surface,
                                Boolean(area),
                                isRecurringInstance ? d : null,
                                d,
                              )
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              if (suppressNextClickRef.current) return;
                              setFocusedCardKey(cardKey);
                              openItemDrawer(item.id, isRecurringInstance ? d : null);
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setFocusedCardKey(cardKey);
                              setContextMenu({
                                item,
                                occurrenceDate: isRecurringInstance ? d : undefined,
                                x: e.clientX,
                                y: e.clientY,
                              });
                            }}
                            style={{
                              backgroundColor: surface.bg,
                              borderTopColor: isSelected ? surface.accent : surface.border,
                              borderRightColor: isSelected ? surface.accent : surface.border,
                              borderBottomColor: isSelected ? surface.accent : surface.border,
                              borderLeftColor: area
                                ? surface.accent
                                : isSelected
                                  ? surface.accent
                                  : surface.border,
                              borderLeftWidth: area ? 4 : 1,
                            }}
                            className={`group/card relative min-w-0 overflow-hidden cursor-grab active:cursor-grabbing select-none rounded-xl border p-2 transition-all shadow-[0_1px_2px_rgba(64,48,32,0.06)] hover:shadow-[0_3px_10px_rgba(64,48,32,0.12)] ${
                              isSelected ? 'ring-2 ring-offset-0' : ''
                            } ${isDraggingThis ? 'opacity-35 ring-1 ring-dashed ring-[var(--accent)]' : done ? 'opacity-72' : ''}`}
                          >
                            <div
                              title={item.title || '未命名事项...'}
                              className={`min-w-0 truncate text-[12.5px] font-semibold leading-snug ${
                                done
                                  ? 'line-through text-[var(--ink-muted)]'
                                  : item.title
                                    ? 'text-[var(--ink-primary)]'
                                    : 'italic text-[var(--ink-muted)]'
                              }`}
                            >
                              {item.title || '未命名事项...'}
                            </div>

                            <div className="mt-1.5 flex flex-wrap items-center gap-1">
                              <StatusPicker
                                item={item}
                                occurrenceDate={isRecurringInstance ? d : undefined}
                                size="xs"
                              />

                              {item.assignee && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--bg-card)]/90 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] shadow-2xs">
                                  <UserRoundCheck className="h-2.5 w-2.5" />
                                  {item.assignee}
                                </span>
                              )}

                              {prioColor && !done && (
                                <span
                                  title={`优先级：${item.priority}`}
                                  className="inline-flex items-center"
                                  style={{ color: prioColor }}
                                >
                                  <Flag className="h-2.5 w-2.5 fill-current" />
                                </span>
                              )}

                              {isRecurringInstance && (
                                <Repeat className="h-2.5 w-2.5 text-[var(--sage)]" />
                              )}
                            </div>

                            {project && (
                              <div className="mt-1 flex items-center gap-1 truncate text-[10px] text-[var(--ink-muted)]">
                                <FolderKanban className="h-2.5 w-2.5 shrink-0" />
                                <span className="truncate">{project.name}</span>
                              </div>
                            )}
                          </div>
                          {showInsertAfter && (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute -bottom-1.5 left-0 right-0 z-10 flex items-center"
                            >
                              <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
                              <span className="h-0.5 flex-1 rounded-full bg-[var(--accent)]" />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Zero-layout-shift floating non-current-month indicator pill inside rolling calendar */}
          {isViewingOtherMonth && !activeDrag && (
            <div
              data-calendar-floating-month="true"
              className="pointer-events-auto absolute right-4 top-10 z-20 flex items-center gap-2 rounded-full border border-[#D97706]/45 bg-[#FEF3C7]/95 px-3 py-1 text-xs font-semibold text-[#92400E] shadow-md backdrop-blur-xs dark:border-[#F59E0B]/40 dark:bg-[#451A03]/90 dark:text-[#FDE68A]"
            >
              <span>
                {viewYear}年{viewMonth}月 · {monthOffsetBadge}
              </span>
              <button
                type="button"
                onClick={jumpToday}
                className="inline-flex items-center gap-0.5 rounded-full bg-[#D97706] px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-[#B45309] transition cursor-pointer"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                回本月
              </button>
            </div>
          )}

          {/* Transient month-switch banner (for < / > button clicks or week flips) */}
          {periodFlashBanner && (
            <div
              data-calendar-period-flash="true"
              className="pointer-events-none absolute left-1/2 top-11 z-30 -translate-x-1/2 rounded-full bg-[var(--ink-primary)]/90 px-4 py-1.5 text-xs font-semibold text-[var(--bg-card)] shadow-lg backdrop-blur-xs"
            >
              已定位至 {periodFlashBanner}
            </div>
          )}
        </div>
      </div>

      {/* Floating Drag Ghost Card (pointer-events-none so wheel & elementFromPoint hit target days cleanly) */}
      {activeDrag &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            aria-hidden="true"
            style={{
              position: 'fixed',
              left: 0,
              top: 0,
              width: activeDrag.width,
              transform: `translate3d(${Math.round(activeDrag.clientX - activeDrag.offsetX)}px, ${Math.round(activeDrag.clientY - activeDrag.offsetY)}px, 0) rotate(1.2deg)`,
              backgroundColor: activeDrag.bg,
              borderTopColor: activeDrag.accent,
              borderRightColor: activeDrag.accent,
              borderBottomColor: activeDrag.accent,
              borderLeftColor: activeDrag.accent,
              borderLeftWidth: activeDrag.hasArea ? 4 : 1,
            }}
            className="pointer-events-none fixed z-[80] rounded-xl border p-2 shadow-[0_14px_32px_rgba(32,48,40,0.24)] ring-1 ring-[var(--accent)]/40"
          >
            <div className="truncate text-[12.5px] font-semibold leading-snug text-[var(--ink-primary)]">
              {activeDrag.title}
            </div>
            <div className="mt-1 flex items-center justify-between gap-1 text-[10px] font-medium text-[var(--accent)]">
              <span className="truncate">
                {dragOverDate
                  ? dragOverDate === activeDrag.sourceDate
                    ? '松手调整今日排序'
                    : `松手排期至 ${formatChineseDate(dragOverDate)}`
                  : dragOverInbox
                    ? '松手移回无日期收件箱'
                    : '拖近上下沿或滚轮可无缝跨月'}
              </span>
              <span className="shrink-0 text-[9.5px] text-[var(--ink-muted)]">Esc</span>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
