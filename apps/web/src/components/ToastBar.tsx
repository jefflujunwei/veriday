import React from 'react';
import { RotateCcw, X } from 'lucide-react';
import { useDayBook } from '../store/DayBookContext';

export const ToastBar: React.FC = () => {
  const { toast, dismissToast } = useDayBook();
  if (!toast) return null;

  return (
    <div
      data-drawer-keep-open="true"
      className="fixed bottom-16 md:bottom-6 left-1/2 z-[75] -translate-x-1/2 px-4"
    >
      <div className="journal-float flex items-center gap-3 rounded-2xl px-4 py-2.5 text-xs text-[var(--ink-primary)]">
        <span>{toast.message}</span>
        {toast.undoLabel && toast.onUndo && (
          <button
            type="button"
            onClick={() => {
              const fn = toast.onUndo;
              dismissToast();
              void fn?.();
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2.5 py-1 font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition"
          >
            <RotateCcw className="h-3 w-3" />
            {toast.undoLabel}
          </button>
        )}
        <button
          type="button"
          onClick={dismissToast}
          className="rounded-lg p-0.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
