import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { QuickAddBar } from '../components/QuickAddBar';
import { useDayBook } from '../store/DayBookContext';

export const QuickAddPopupView: React.FC = () => {
  const { today } = useDayBook();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        window.daybookDesktop?.closeQuickAdd?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-[var(--bg-paper)] p-3">
      <div className="w-full space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
            <BrandMark className="h-4 w-4 shrink-0" />
            派序速记 · 回车直存本地，Esc 关闭
          </div>
          <button
            type="button"
            onClick={() => window.daybookDesktop?.closeQuickAdd?.()}
            className="rounded-lg p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <QuickAddBar
          defaultDate={today}
          autoFocus
          placeholder="想到什么记什么，回车保存..."
          onCreated={() => {
            window.daybookDesktop?.notifyQuickAddSaved?.();
            window.daybookDesktop?.closeQuickAdd?.();
          }}
        />
      </div>
    </div>
  );
};
