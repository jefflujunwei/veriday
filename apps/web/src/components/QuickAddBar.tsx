import React, { useState } from 'react';
import { Calendar, Layers, Plus, UserRoundCheck } from 'lucide-react';
import { STATUS_IDS, addDays } from '@daybook/core';
import { useDayBook } from '../store/DayBookContext';

interface QuickAddBarProps {
  defaultDate?: string | null;
  defaultStatusId?: string;
  defaultAreaId?: string | null;
  defaultProjectId?: string | null;
  placeholder?: string;
  autoFocus?: boolean;
  onCreated?: () => void;
}

export const QuickAddBar: React.FC<QuickAddBarProps> = ({
  defaultDate = null,
  defaultStatusId = STATUS_IDS.TODO,
  defaultAreaId = null,
  defaultProjectId = null,
  placeholder = '记一条新事项，回车直接保存...',
  autoFocus = false,
  onCreated,
}) => {
  const { today, activeAreas, assigneesHistory, createItem } = useDayBook();

  const [title, setTitle] = useState('');
  const [date, setDate] = useState<string | null>(defaultDate);
  const [areaId, setAreaId] = useState<string | null>(defaultAreaId);
  const [assignee, setAssignee] = useState('');
  const [showExtras, setShowExtras] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const trimmedAssignee = assignee.trim();
    await createItem({
      title: title.trim(),
      dueDate: date,
      startDate: date,
      areaId,
      projectId: defaultProjectId,
      assignee: trimmedAssignee || null,
      statusId: trimmedAssignee ? STATUS_IDS.DELEGATED : defaultStatusId,
    });
    setTitle('');
    setAssignee('');
    onCreated?.();
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="journal-card rounded-2xl p-3 transition-all focus-within:border-[var(--accent)]"
    >
      <div className="flex items-center gap-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
          <Plus className="h-4 w-4" />
        </span>
        <input
          type="text"
          value={title}
          autoFocus={autoFocus}
          onFocus={() => setShowExtras(true)}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={placeholder}
          className="flex-1 bg-transparent text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none"
        />
        <button
          type="submit"
          disabled={!title.trim()}
          className="shrink-0 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-40"
        >
          记下
        </button>
      </div>

      {showExtras && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--border-warm)] pt-2.5 text-xs">
          <div className="flex items-center gap-1">
            <Calendar className="h-3.5 w-3.5 text-[var(--ink-muted)] mr-0.5" />
            {[
              { label: '今天', val: today },
              { label: '明天', val: addDays(today, 1) },
              { label: '无日期', val: null },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setDate(opt.val)}
                className={`rounded-full px-2.5 py-0.5 transition ${
                  date === opt.val
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
            <input
              type="date"
              value={date ?? ''}
              onChange={(e) => setDate(e.target.value || null)}
              className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[var(--ink-secondary)] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5">
            <UserRoundCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
            <input
              type="text"
              list="quick-add-assignees"
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
              placeholder="交办给..."
              className="w-20 bg-transparent text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none"
            />
            <datalist id="quick-add-assignees">
              {assigneesHistory.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>

          {/* Single-select Area pills */}
          <div className="flex flex-wrap items-center gap-1">
            <Layers className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
            {activeAreas.map((area) => {
              const active = areaId === area.id;
              return (
                <button
                  key={area.id}
                  type="button"
                  onClick={() => setAreaId(active ? null : area.id)}
                  className="rounded-full px-2.5 py-0.5 font-medium transition"
                  style={
                    active
                      ? { backgroundColor: area.color, color: '#fff' }
                      : { backgroundColor: area.cardBgLight, color: area.color, border: `1px solid ${area.color}38` }
                  }
                >
                  {area.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </form>
  );
};
