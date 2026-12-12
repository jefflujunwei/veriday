import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ImagePlus,
  Inbox,
  Loader2,
  Mic,
  Repeat,
  Sparkles,
  Square,
  Trash2,
  UserRoundCheck,
  X,
} from 'lucide-react';
import {
  STATUS_IDS,
  formatBucketLabel,
  formatRecurrenceSummary,
  type CaptureBucket,
  type ParsedCaptureTask,
} from '@daybook/core';
import {
  CrossPlatformVoiceRecorder,
  analyzeCapture,
  type VoiceRecordingClip,
} from '../ai/voiceCapture';
import { useDayBook } from '../store/DayBookContext';

interface VoiceCaptureModalProps {
  open: boolean;
  autoStartRecording?: boolean;
  onClose: () => void;
}

function formatSec(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export const VoiceCaptureModal: React.FC<VoiceCaptureModalProps> = ({
  open,
  autoStartRecording = false,
  onClose,
}) => {
  const {
    today,
    settings,
    activeAreas,
    activeProjects,
    createItem,
    addAttachment,
    openItemDrawer,
    showToast,
  } = useDayBook();

  const recorderRef = useRef<CrossPlatformVoiceRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [recording, setRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [clip, setClip] = useState<VoiceRecordingClip | null>(null);
  const [clipPreviewUrl, setClipPreviewUrl] = useState<string | null>(null);
  const [extraFiles, setExtraFiles] = useState<File[]>([]);
  const [text, setText] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [parsed, setParsed] = useState<ParsedCaptureTask | null>(null);
  const [usedMode, setUsedMode] = useState<'server_ai' | 'direct_ai' | 'local' | null>(null);

  const resetAll = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    if (clipPreviewUrl) URL.revokeObjectURL(clipPreviewUrl);
    setRecording(false);
    setElapsedMs(0);
    setClip(null);
    setClipPreviewUrl(null);
    setExtraFiles([]);
    setText('');
    setAnalyzing(false);
    setSaving(false);
    setErrorMsg('');
    setNoticeMsg('');
    setParsed(null);
    setUsedMode(null);
  };

  useEffect(() => {
    if (!open) {
      void recorderRef.current?.cancel();
      resetAll();
      return;
    }
    if (autoStartRecording) {
      void handleStartRecording();
    }
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [open]);

  if (!open) return null;

  const runAnalysis = async (nextText: string, nextClip: VoiceRecordingClip | null) => {
    if (!nextText.trim() && !nextClip) return;
    setAnalyzing(true);
    setErrorMsg('');
    setNoticeMsg('');
    try {
      const res = await analyzeCapture({
        text: nextText,
        audioFile: nextClip?.file ?? null,
        today,
        areas: activeAreas,
        projects: activeProjects,
        settings,
      });
      setParsed(res.parsed);
      setUsedMode(res.usedMode);
      if (res.parsed.rawTranscript && !nextText.trim()) {
        setText(res.parsed.rawTranscript);
      }
      if (res.notice) setNoticeMsg(res.notice);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '解析失败，可直接保存进收件箱');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleStartRecording = async () => {
    setErrorMsg('');
    setNoticeMsg('');
    try {
      const rec = new CrossPlatformVoiceRecorder();
      recorderRef.current = rec;
      await rec.start();
      const startTs = Date.now();
      setRecording(true);
      setElapsedMs(0);
      timerRef.current = window.setInterval(() => {
        setElapsedMs(Date.now() - startTs);
      }, 250);
    } catch (err) {
      setRecording(false);
      setErrorMsg(
        err instanceof Error ? err.message : '无法启动录音，请授予麦克风权限或直接输入文字',
      );
    }
  };

  const handleStopRecording = async () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    try {
      const rec = recorderRef.current;
      if (!rec) return;
      const recorded = await rec.stop();
      if (clipPreviewUrl) URL.revokeObjectURL(clipPreviewUrl);
      const url = URL.createObjectURL(recorded.file);
      setClip(recorded);
      setClipPreviewUrl(url);
      // Immediately run AI / local analysis once recording completes
      await runAnalysis(text, recorded);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '录音保存失败');
    }
  };

  const handleOverrideBucket = (bucket: CaptureBucket) => {
    if (!parsed) return;
    if (bucket === 'inbox') {
      setParsed({
        ...parsed,
        bucket: 'inbox',
        startDate: null,
        dueDate: null,
        recurrence: null,
        bucketLabel: formatBucketLabel('inbox', null, null, today),
      });
    } else if (bucket === 'dated') {
      const d = parsed.dueDate ?? today;
      setParsed({
        ...parsed,
        bucket: 'dated',
        startDate: d,
        dueDate: d,
        recurrence: null,
        bucketLabel: formatBucketLabel('dated', d, null, today),
      });
    } else {
      const recur = parsed.recurrence ?? { mode: 'fixed_solar', freq: 'weekly', interval: 1, byWeekday: [1] };
      setParsed({
        ...parsed,
        bucket: 'recurring',
        startDate: today,
        dueDate: null,
        recurrence: recur,
        bucketLabel: formatBucketLabel('recurring', null, recur, today),
      });
    }
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      let finalTask = parsed;
      if (!finalTask) {
        const res = await analyzeCapture({
          text,
          audioFile: clip?.file ?? null,
          today,
          areas: activeAreas,
          projects: activeProjects,
          settings,
        });
        finalTask = res.parsed;
      }

      const created = await createItem({
        title: finalTask.title || '语音速记事项',
        notesMd: finalTask.notesMd,
        statusId: finalTask.assignee ? STATUS_IDS.DELEGATED : finalTask.statusId,
        priority: finalTask.priority,
        assignee: finalTask.assignee,
        areaId: finalTask.areaId,
        projectId: finalTask.projectId,
        startDate: finalTask.startDate,
        dueDate: finalTask.dueDate,
        recurrence: finalTask.recurrence,
      });

      if (clip?.file) {
        await addAttachment(created.id, clip.file);
      }
      for (const f of extraFiles) {
        await addAttachment(created.id, f);
      }

      const bucketText = finalTask.bucketLabel;
      const attHint =
        (clip ? 1 : 0) + extraFiles.length > 0
          ? `（含 ${(clip ? 1 : 0) + extraFiles.length} 个附件）`
          : '';
      showToast(`✓ 已记入「${bucketText}」：${created.title}${attHint}`, {
        undoLabel: '查看详情',
        onUndo: () => openItemDrawer(created.id, null, true),
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const selectedArea = parsed?.areaId
    ? activeAreas.find((a) => a.id === parsed.areaId) ?? null
    : null;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border border-[var(--border-warm)] bg-[var(--bg-card)] shadow-2xl p-5 safe-bottom space-y-4 max-h-[90vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[var(--ink-primary)]">一键语音 / AI 速记</h2>
              <p className="text-[11px] text-[var(--ink-muted)]">
                自动分流：无日期收件箱 · 当天/近期 · 周期任务，同时保留原声
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Hero Mic Recording Button */}
        <div className="flex flex-col items-center gap-2.5 rounded-2xl border border-[var(--border-warm)] bg-[var(--bg-paper)] p-4">
          {recording ? (
            <button
              type="button"
              onClick={() => void handleStopRecording()}
              className="flex items-center gap-2.5 rounded-full bg-[var(--rose)] px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-[var(--rose)]/30 active:scale-95 transition"
            >
              <Square className="h-4 w-4 fill-current animate-pulse" />
              <span>正在录音 {formatSec(elapsedMs)} · 点此完成并识别</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={analyzing}
              onClick={() => void handleStartRecording()}
              className="flex items-center gap-2.5 rounded-full bg-[var(--accent)] px-6 py-3.5 text-sm font-bold text-white shadow-md hover:bg-[var(--accent-hover)] active:scale-95 transition disabled:opacity-60"
            >
              <Mic className="h-4 w-4" />
              <span>{clip ? '重新录制语音' : '点此开始语音速记'}</span>
            </button>
          )}

          {clipPreviewUrl && clip && (
            <div className="flex w-full items-center gap-2 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1.5">
              <audio controls src={clipPreviewUrl} className="h-8 flex-1 min-w-0" />
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(clipPreviewUrl);
                  setClip(null);
                  setClipPreviewUrl(null);
                }}
                className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:text-[var(--rose)]"
                title="移除录音"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Text input + quick attach image/file */}
        <div className="space-y-2">
          <textarea
            rows={2}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (parsed) setParsed(null);
            }}
            placeholder="也可直接说话（用手机输入法语音）或输入/粘贴一段话，例如：「每个月第一个工作日核对月薪」「今天找张三确认合同很急」「回头看看服务器续费」"
            className="w-full rounded-2xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3.5 py-2.5 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--accent)] focus:outline-none resize-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1.5 font-medium text-[var(--ink-secondary)] hover:text-[var(--accent)] transition"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                附截图/文件 {extraFiles.length > 0 ? `(${extraFiles.length})` : ''}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    setExtraFiles((prev) => [...prev, ...Array.from(e.target.files!)]);
                    e.target.value = '';
                  }
                }}
              />
            </div>

            <button
              type="button"
              disabled={analyzing || (!text.trim() && !clip)}
              onClick={() => void runAnalysis(text, clip)}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-1.5 font-semibold text-[var(--accent)] hover:brightness-95 disabled:opacity-45 transition"
            >
              {analyzing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {analyzing ? 'AI 正在识别...' : '智能分析预览'}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-[var(--rose-soft)] px-3 py-2 text-xs text-[var(--rose)]">
            {errorMsg}
          </div>
        )}
        {noticeMsg && (
          <div className="rounded-xl bg-[var(--amber-soft)] px-3 py-2 text-xs text-[var(--amber)]">
            {noticeMsg}
          </div>
        )}

        {/* Parsed Result Preview & 1-Tap Override */}
        {parsed && (
          <div className="rounded-2xl border border-[var(--accent)]/35 bg-[var(--bg-paper)] p-3.5 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent)]">
                <Sparkles className="h-3.5 w-3.5" />
                {usedMode === 'local' ? '本地规则识别结果' : 'AI 智能解析结果'}
              </span>
              <span className="rounded-full bg-[var(--bg-card)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)]">
                {parsed.bucketLabel}
              </span>
            </div>

            <input
              type="text"
              value={parsed.title}
              onChange={(e) => setParsed({ ...parsed, title: e.target.value })}
              className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-3 py-2 text-sm font-semibold text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
            />

            {/* 3-Bucket Quick Toggle */}
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'inbox' as const, label: '收件箱(无日期)', icon: Inbox },
                { id: 'dated' as const, label: parsed.dueDate === today ? '今天' : (parsed.dueDate ?? '今天'), icon: Calendar },
                { id: 'recurring' as const, label: '周期任务', icon: Repeat },
              ].map((b) => {
                const Icon = b.icon;
                const active = parsed.bucket === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleOverrideBucket(b.id)}
                    className={`flex items-center justify-center gap-1 rounded-xl border py-1.5 font-medium transition ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                        : 'border-[var(--border-warm)] bg-[var(--bg-card)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    <Icon className="h-3 w-3" />
                    <span className="truncate">{b.label}</span>
                  </button>
                );
              })}
            </div>

            {parsed.bucket === 'recurring' && parsed.recurrence && (
              <div className="text-[11px] text-[var(--sage)] font-medium">
                已识别周期：{formatRecurrenceSummary(parsed.recurrence)}
              </div>
            )}

            {/* Quick Area / Assignee / Priority badges */}
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedArea && (
                <span
                  className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                  style={{
                    backgroundColor: `${selectedArea.color}20`,
                    color: selectedArea.color,
                  }}
                >
                  领域 · {selectedArea.name}
                </span>
              )}
              {parsed.assignee && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                  <UserRoundCheck className="h-3 w-3" />
                  交办 · {parsed.assignee}
                </span>
              )}
              {parsed.priority !== 'none' && (
                <span className="rounded-full bg-[var(--rose-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--rose)]">
                  {parsed.priority === 'high' ? '高优先' : parsed.priority === 'medium' ? '中优先' : '低优先'}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Footer Save Action */}
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2.5 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving || recording || (!text.trim() && !clip && !extraFiles.length)}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[var(--accent-hover)] disabled:opacity-45 transition"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {saving ? '保存中...' : '确认记入待办'}
          </button>
        </div>
      </div>
    </div>
  );
};
