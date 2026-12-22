import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Flag,
  Inbox,
  Layers,
  Mic,
  Plus,
  Repeat,
  Sparkles,
  UserRoundCheck,
} from 'lucide-react';
import {
  STATUS_IDS,
  addDays,
  formatChineseDate,
  formatRecurrenceSummary,
  parseCaptureTextLocally,
} from '@daybook/core';
import { useDayBook } from '../store/DayBookContext';

interface QuickAddBarProps {
  defaultDate?: string | null;
  defaultStatusId?: string;
  defaultAreaId?: string | null;
  defaultProjectId?: string | null;
  placeholder?: string;
  autoFocus?: boolean;
  showVoiceButton?: boolean;
  onVoiceClick?: () => void;
  onCreated?: () => void;
}

const EXPLICIT_INBOX_RE = /回头|有空|抽空|找时间|以后|无日期|待定|收件箱/;

export const QuickAddBar: React.FC<QuickAddBarProps> = ({
  defaultDate = null,
  defaultStatusId = STATUS_IDS.TODO,
  defaultAreaId = null,
  defaultProjectId = null,
  placeholder = '记一条新事项（支持自然语言，如「明天找张三确认合同 很急」「每月第1个工作日核对月薪」），回车保存...',
  autoFocus = false,
  showVoiceButton = true,
  onVoiceClick,
  onCreated,
}) => {
  // Track whether the user is currently typing/focused in QuickAddBar so background sync yields
  const {
    today,
    activeAreas,
    activeProjects,
    assigneesHistory,
    getAreaCardSurface,
    createItem,
    openVoiceCapture,
    showToast,
    setTextEditingActive,
  } = useDayBook();

  const [title, setTitle] = useState('');
  const [date, setDate] = useState<string | null>(defaultDate);
  const [areaId, setAreaId] = useState<string | null>(defaultAreaId);
  const [assignee, setAssignee] = useState('');
  const [manualDateTouched, setManualDateTouched] = useState(false);
  const [manualAreaTouched, setManualAreaTouched] = useState(false);
  const [manualAssigneeTouched, setManualAssigneeTouched] = useState(false);
  const [smartParse, setSmartParse] = useState(true);
  const [showExtras, setShowExtras] = useState(false);

  const parsed = useMemo(() => {
    if (!smartParse || !title.trim()) return null;
    return parseCaptureTextLocally(title, today, activeAreas, activeProjects);
  }, [smartParse, title, today, activeAreas, activeProjects]);

  const effectiveRecurrence =
    smartParse && !manualDateTouched && parsed?.bucket === 'recurring' ? parsed.recurrence : null;

  const effectiveDate: string | null = useMemo(() => {
    if (manualDateTouched) return date;
    if (!smartParse || !parsed) return date;
    if (parsed.bucket === 'recurring') return null;
    if (parsed.bucket === 'dated' && parsed.dueDate) return parsed.dueDate;
    if (EXPLICIT_INBOX_RE.test(title)) return null;
    return defaultDate;
  }, [manualDateTouched, date, smartParse, parsed, title, defaultDate]);

  const effectiveAreaId = manualAreaTouched
    ? areaId
    : (parsed?.areaId ?? areaId ?? defaultAreaId);
  const effectiveAssignee = manualAssigneeTouched
    ? assignee.trim() || null
    : (parsed?.assignee ?? (assignee.trim() || null));
  const effectivePriority = smartParse && parsed ? parsed.priority : 'none';
  const effectiveProjectId = defaultProjectId ?? (smartParse ? parsed?.projectId ?? null : null);

  const effectiveArea = effectiveAreaId
    ? activeAreas.find((a) => a.id === effectiveAreaId) ?? null
    : null;

  const hasSmartSignals = Boolean(
    smartParse &&
      parsed &&
      (effectiveRecurrence ||
        parsed.bucket === 'dated' ||
        EXPLICIT_INBOX_RE.test(title) ||
        parsed.assignee ||
        parsed.areaId ||
        parsed.priority !== 'none'),
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const finalTitle = smartParse && parsed ? parsed.title : title.trim();
    const finalNotes = smartParse && parsed ? parsed.notesMd : '';
    const finalStart = effectiveRecurrence ? today : effectiveDate;
    const finalDue = effectiveRecurrence ? null : effectiveDate;

    const created = await createItem({
      title: finalTitle,
      notesMd: finalNotes,
      startDate: finalStart,
      dueDate: finalDue,
      recurrence: effectiveRecurrence,
      areaId: effectiveAreaId,
      projectId: effectiveProjectId,
      assignee: effectiveAssignee,
      priority: effectivePriority,
      statusId: effectiveAssignee ? STATUS_IDS.DELEGATED : defaultStatusId,
    });

    if (hasSmartSignals) {
      const bucketHint = effectiveRecurrence
        ? `周期 · ${formatRecurrenceSummary(effectiveRecurrence)}`
        : finalDue
          ? finalDue === today
            ? '今天'
            : formatChineseDate(finalDue)
          : '收件箱（无日期）';
      showToast(`✓ 已智能归类至「${bucketHint}」：${created.title}`);
    }

    setTitle('');
    setAssignee('');
    setDate(defaultDate);
    setAreaId(defaultAreaId);
    setManualDateTouched(false);
    setManualAreaTouched(false);
    setManualAssigneeTouched(false);
    onCreated?.();
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="journal-card rounded-2xl p-3 transition-all focus-within:border-[var(--accent)]"
    >
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
          <Plus className="h-4 w-4" />
        </span>
        <input
          type="text"
          value={title}
          autoFocus={autoFocus}
          onFocus={() => {
            setShowExtras(true);
            setTextEditingActive(true);
          }}
          onBlur={() => setTextEditingActive(false)}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none"
        />
        {showVoiceButton && (
          <button
            type="button"
            title="一键语音速记（AI 智能归类）"
            aria-label="一键语音速记"
            onClick={() => (onVoiceClick ? onVoiceClick() : openVoiceCapture(true))}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition"
          >
            <Mic className="h-4 w-4" />
          </button>
        )}
        <button
          type="submit"
          disabled={!title.trim()}
          className="shrink-0 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-40"
        >
          记下
        </button>
      </div>

      {/* Real-time Smart Chinese NLP Preview Strip */}
      {hasSmartSignals && parsed && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/35 px-2.5 py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent)]">
              <Sparkles className="h-3 w-3" />
              智能识别
            </span>

            {effectiveRecurrence ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--sage-soft)] px-2 py-0.5 font-medium text-[var(--sage)]">
                <Repeat className="h-3 w-3" />
                {formatRecurrenceSummary(effectiveRecurrence)}
              </span>
            ) : effectiveDate ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-card)] px-2 py-0.5 font-medium text-[var(--ink-primary)]">
                <Calendar className="h-3 w-3 text-[var(--accent)]" />
                {effectiveDate === today
                  ? '今天'
                  : effectiveDate === addDays(today, 1)
                    ? '明天'
                    : formatChineseDate(effectiveDate)}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--amber-soft)] px-2 py-0.5 font-medium text-[var(--amber)]">
                <Inbox className="h-3 w-3" />
                收件箱（无日期）
              </span>
            )}

            {effectiveArea && (
              <span
                className="rounded-full px-2 py-0.5 font-semibold"
                style={{
                  backgroundColor: getAreaCardSurface(effectiveArea).bg,
                  color: effectiveArea.color,
                }}
              >
                {effectiveArea.name}
              </span>
            )}

            {effectiveAssignee && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)]">
                <UserRoundCheck className="h-3 w-3" />
                交办 · {effectiveAssignee}
              </span>
            )}

            {effectivePriority !== 'none' && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--rose-soft)] px-2 py-0.5 font-medium text-[var(--rose)]">
                <Flag className="h-2.5 w-2.5 fill-current" />
                {effectivePriority === 'high' ? '高优先' : effectivePriority === 'medium' ? '中优先' : '低优先'}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSmartParse(false)}
            className="shrink-0 text-[10.5px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] underline"
          >
            按原句保存
          </button>
        </div>
      )}

      {!smartParse && title.trim() && (
        <div className="mt-1.5 flex items-center justify-end text-[11px]">
          <button
            type="button"
            onClick={() => setSmartParse(true)}
            className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
          >
            <Sparkles className="h-3 w-3" /> 重新开启智能解析
          </button>
        </div>
      )}

      {showExtras && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-[var(--border-warm)] pt-2.5 text-xs">
          <div className="flex items-center gap-1">
            <Calendar className="h-3.5 w-3.5 text-[var(--ink-muted)] mr-0.5" />
            {[
              { label: '今天', val: today },
              { label: '明天', val: addDays(today, 1) },
              { label: '无日期', val: null },
            ].map((opt) => {
              const active = !effectiveRecurrence && effectiveDate === opt.val;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    setDate(opt.val);
                    setManualDateTouched(true);
                  }}
                  className={`rounded-full px-2.5 py-0.5 transition ${
                    active
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
            <input
              type="date"
              value={effectiveDate ?? ''}
              onChange={(e) => {
                setDate(e.target.value || null);
                setManualDateTouched(true);
              }}
              className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[var(--ink-secondary)] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5">
            <UserRoundCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
            <input
              type="text"
              list="quick-add-assignees"
              value={manualAssigneeTouched ? assignee : (effectiveAssignee ?? '')}
              onChange={(e) => {
                setAssignee(e.target.value);
                setManualAssigneeTouched(true);
              }}
              placeholder="交办给..."
              className="w-20 bg-transparent text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none"
            />
            <datalist id="quick-add-assignees">
              {assigneesHistory.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>

          {/* Single-select Area pills (theme-aware) */}
          <div className="flex flex-wrap items-center gap-1">
            <Layers className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
            {activeAreas.map((area) => {
              const active = effectiveAreaId === area.id;
              return (
                <button
                  key={area.id}
                  type="button"
                  onClick={() => {
                    setAreaId(active ? null : area.id);
                    setManualAreaTouched(true);
                  }}
                  className="rounded-full px-2.5 py-0.5 font-medium transition"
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
