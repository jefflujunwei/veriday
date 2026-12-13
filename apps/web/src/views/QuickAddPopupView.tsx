import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square, X } from 'lucide-react';
import { STATUS_IDS } from '@daybook/core';
import { CrossPlatformVoiceRecorder, analyzeCapture } from '../ai/voiceCapture';
import { BrandMark } from '../components/BrandMark';
import { QuickAddBar } from '../components/QuickAddBar';
import { useDayBook } from '../store/DayBookContext';

function formatSec(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
}

export const QuickAddPopupView: React.FC = () => {
  const { today, settings, activeAreas, activeProjects, createItem, addAttachment } = useDayBook();

  const recorderRef = useRef<CrossPlatformVoiceRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [analyzing, setAnalyzing] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void handleCancelRecording();
        window.daybookDesktop?.closeQuickAdd?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (timerRef.current) window.clearInterval(timerRef.current);
      window.daybookDesktop?.setQuickAddKeepOpen?.(false);
    };
  }, []);

  const handleCancelRecording = async () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    setElapsedMs(0);
    window.daybookDesktop?.setQuickAddKeepOpen?.(false);
    await recorderRef.current?.cancel();
  };

  const handleStartVoice = async () => {
    setStatusMsg('');
    window.daybookDesktop?.setQuickAddKeepOpen?.(true);
    try {
      const rec = new CrossPlatformVoiceRecorder();
      recorderRef.current = rec;
      await rec.start();
      const started = Date.now();
      setRecording(true);
      setElapsedMs(0);
      timerRef.current = window.setInterval(() => {
        setElapsedMs(Date.now() - started);
      }, 250);
    } catch (err) {
      window.daybookDesktop?.setQuickAddKeepOpen?.(false);
      setStatusMsg(err instanceof Error ? err.message : '无法开启麦克风，请直接打字速记');
    }
  };

  const handleStopAndSaveVoice = async () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    setAnalyzing(true);
    setStatusMsg('正在智能识别并归类...');
    try {
      const rec = recorderRef.current;
      if (!rec) return;
      const clip = await rec.stop();
      const res = await analyzeCapture({
        audioFile: clip.file,
        today,
        areas: activeAreas,
        projects: activeProjects,
        settings,
      });
      const task = res.parsed;
      const created = await createItem({
        title: task.title || '语音速记事项',
        notesMd: task.notesMd,
        statusId: task.assignee ? STATUS_IDS.DELEGATED : task.statusId,
        priority: task.priority,
        assignee: task.assignee,
        areaId: task.areaId,
        projectId: task.projectId,
        startDate: task.startDate,
        dueDate: task.dueDate,
        recurrence: task.recurrence,
      });
      await addAttachment(created.id, clip.file);
      window.daybookDesktop?.notifyQuickAddSaved?.();
      window.daybookDesktop?.setQuickAddKeepOpen?.(false);
      window.daybookDesktop?.closeQuickAdd?.();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : '语音保存失败，请重试');
      window.daybookDesktop?.setQuickAddKeepOpen?.(false);
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-[var(--bg-paper)] p-3.5">
      <div className="w-full space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
            <BrandMark className="h-4 w-4 shrink-0" />
            <span>派序全局速记 · 自然语言自动分流（收件箱 / 日期 / 周期）· Esc 关闭</span>
          </div>
          <button
            type="button"
            onClick={() => {
              void handleCancelRecording();
              window.daybookDesktop?.closeQuickAdd?.();
            }}
            className="rounded-lg p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {recording || analyzing ? (
          <div className="journal-card rounded-2xl p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs font-semibold text-[var(--ink-primary)]">
              {analyzing ? (
                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              ) : (
                <Mic className="h-4 w-4 text-[var(--rose)] animate-pulse" />
              )}
              <span>
                {analyzing ? 'AI 正在智能归类并保存...' : `正在语音速记 ${formatSec(elapsedMs)}`}
              </span>
            </div>
            {recording && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCancelRecording()}
                  className="rounded-xl px-3 py-1.5 text-xs text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)]"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => void handleStopAndSaveVoice()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--rose)] px-4 py-1.5 text-xs font-bold text-white shadow-xs"
                >
                  <Square className="h-3 w-3 fill-current" />
                  完成并归类
                </button>
              </div>
            )}
          </div>
        ) : (
          <QuickAddBar
            defaultDate={null}
            autoFocus
            placeholder="想到什么直接写：无日期入收件箱 · 「今天/下周三」自动排期 · 「每月第1个工作日」自动周期..."
            onVoiceClick={() => void handleStartVoice()}
            onCreated={() => {
              window.daybookDesktop?.notifyQuickAddSaved?.();
              window.daybookDesktop?.closeQuickAdd?.();
            }}
          />
        )}

        {statusMsg && (
          <div className="px-1 text-[11px] text-[var(--rose)]">{statusMsg}</div>
        )}
      </div>
    </div>
  );
};
