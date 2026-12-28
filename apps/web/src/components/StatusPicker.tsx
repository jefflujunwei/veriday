import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import {
  STATUS_IDS,
  getCurrentCycleCompletionLog,
  isItemDone,
  type Item,
  type Status,
} from '@daybook/core';
import { useDayBook } from '../store/DayBookContext';

const STATUS_PICKER_EVENT = 'veriday:status-picker-open';

function getContrastTextColor(hex: string): string {
  const clean = hex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return '#FFFFFF';
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.68 ? '#111827' : '#FFFFFF';
}

function getStatusBadgeStyle(status: Status, isOpen = false): {
  style: React.CSSProperties;
  isSolid: boolean;
  dotColor: string;
} {
  // "未开始 (todo)" stays an opaque crisp framed pill so it reads immediately as pending/open;
  // "进行中 / 交办中 (active)" and "已完成 / 已挂起 / 已取消 (done)" use solid vivid fill
  // so status badges NEVER muddy into pastel Area card backgrounds.
  const isSolid = status.groupType !== 'todo';
  if (isSolid) {
    const fg = getContrastTextColor(status.color);
    return {
      isSolid: true,
      dotColor: fg,
      style: {
        backgroundColor: status.color,
        color: fg,
        borderColor: isOpen ? 'var(--ink-primary)' : 'rgba(255,255,255,0.42)',
      },
    };
  }
  return {
    isSolid: false,
    dotColor: status.color,
    style: {
      backgroundColor: 'var(--bg-card)',
      color: status.color,
      borderColor: status.color,
    },
  };
}

interface StatusPickerProps {
  item: Item;
  occurrenceDate?: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

export const StatusPicker: React.FC<StatusPickerProps> = ({
  item,
  occurrenceDate,
  size = 'sm',
  className = '',
}) => {
  const { today, activeStatuses, completionLogs, changeItemStatus } = useDayBook();
  const instanceId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const statusMap = useMemo(
    () => new Map(activeStatuses.map((s) => [s.id, s])),
    [activeStatuses],
  );

  const doneLog = getCurrentCycleCompletionLog(item, completionLogs, today, occurrenceDate);
  const done = item.recurrence ? Boolean(doneLog) : isItemDone(item, statusMap);
  const rawStatus = statusMap.get(item.statusId) ?? activeStatuses[0];
  const currentStatus =
    item.recurrence && done ? (statusMap.get(STATUS_IDS.DONE) ?? rawStatus) : rawStatus;

  const computeCoords = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuW = 152;
    const menuH = Math.min(260, activeStatuses.length * 36 + 16);
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const openUp = spaceBelow < menuH && rect.top > menuH + 10;
    const top = openUp
      ? Math.max(8, rect.top - menuH - 4)
      : Math.min(window.innerHeight - menuH - 8, rect.bottom + 4);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuW - 8));
    setCoords({ top, left });
  }, [activeStatuses.length]);

  useLayoutEffect(() => {
    if (open) computeCoords();
  }, [open, computeCoords]);

  useEffect(() => {
    if (!open) return;

    const onOtherOpen = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail !== instanceId) setOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      setOpen(false);
    };
    const onResize = () => setOpen(false);

    window.addEventListener(STATUS_PICKER_EVENT, onOtherOpen);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener(STATUS_PICKER_EVENT, onOtherOpen);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, instanceId]);

  if (!currentStatus) return null;

  const sizeClass =
    size === 'xs'
      ? 'px-2 py-0.5 text-[10.5px] gap-1'
      : size === 'md'
        ? 'px-2.5 py-1 text-xs gap-1.5'
        : 'px-2 py-0.5 text-[11px] gap-1';

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        window.dispatchEvent(new CustomEvent(STATUS_PICKER_EVENT, { detail: instanceId }));
      }
      return next;
    });
  };

  const badgeVisual = getStatusBadgeStyle(currentStatus, open);
  const isCheckDone = currentStatus.id === STATUS_IDS.DONE;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        draggable={false}
        data-drawer-keep-open="true"
        aria-haspopup="listbox"
        aria-expanded={open}
        title={`当前状态：${currentStatus.name}（点击切换）`}
        onDragStart={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onClick={handleToggle}
        onDoubleClick={(e) => e.stopPropagation()}
        style={badgeVisual.style}
        className={`inline-flex shrink-0 items-center rounded-full border font-semibold leading-none shadow-2xs transition hover:brightness-95 active:scale-[0.98] cursor-pointer select-none ${sizeClass} ${className}`}
      >
        {isCheckDone ? (
          <Check
            className={`shrink-0 stroke-[3] ${size === 'xs' ? 'h-2.5 w-2.5' : 'h-3 w-3'}`}
            style={{ color: badgeVisual.dotColor }}
          />
        ) : (
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: badgeVisual.dotColor }}
          />
        )}
        <span className="whitespace-nowrap">{currentStatus.name}</span>
        <ChevronDown
          className={`shrink-0 opacity-85 transition-transform ${
            size === 'xs' ? 'h-2.5 w-2.5' : 'h-3 w-3'
          } ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            data-drawer-keep-open="true"
            style={{ top: coords.top, left: coords.left, width: 164 }}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className="fixed z-[85] journal-float rounded-2xl p-1.5 text-xs shadow-xl select-none space-y-0.5"
          >
            {activeStatuses.map((st) => {
              const selected = currentStatus.id === st.id;
              const optVisual = getStatusBadgeStyle(st, false);
              const optDoneCheck = st.id === STATUS_IDS.DONE;
              return (
                <button
                  key={st.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpen(false);
                    void changeItemStatus(item, st.id, occurrenceDate);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-left transition cursor-pointer ${
                    selected
                      ? 'bg-[var(--bg-subtle)] font-semibold'
                      : 'hover:bg-[var(--bg-subtle)]/80'
                  }`}
                >
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-none"
                    style={optVisual.style}
                  >
                    {optDoneCheck ? (
                      <Check className="h-2.5 w-2.5 shrink-0 stroke-[3]" />
                    ) : (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: optVisual.dotColor }}
                      />
                    )}
                    {st.name}
                  </span>
                  {selected && (
                    <Check className="h-3.5 w-3.5 shrink-0" style={{ color: st.color }} />
                  )}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
};
