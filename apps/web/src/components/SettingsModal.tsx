import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Check,
  Cloud,
  Download,
  FolderOpen,
  HardDrive,
  Palette,
  Pipette,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Tag as TagIcon,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AI_PROVIDER_PRESETS,
  APP_VERSION,
  AREA_COLOR_PRESETS,
  DEFAULT_STATUSES,
  DEFAULT_WEBHOOK_SETTINGS,
  STATUS_COLOR_PRESETS,
  newId,
  type AiCaptureMode,
  type AiProvider,
  type StatusGroup,
  type ThemeMode,
  type WebhookChannel,
  type WebhookSettings,
} from '@daybook/core';
import { analyzeCapture } from '../ai/voiceCapture';
import { AreaColorPalette } from './AreaColorPalette';
import { GoogleCalendarSyncPanel } from './GoogleCalendarSyncPanel';
import { LanSyncPairPanel } from './LanSyncPairPanel';
import { useDayBook } from '../store/DayBookContext';
import {
  fetchServerWebhookSettings,
  saveServerWebhookSettings,
  triggerServerWebhookTest,
} from '../sync/syncEngine';
import type { DesktopAutoBackupConfig } from '../storage/adapter';
import { formatBytes } from '../utils/backup';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const {
    today,
    adapterKind,
    settings,
    activeStatuses,
    activeAreas,
    activeProjects,
    syncState,
    syncMessage,
    sameOriginServer,
    updateSettings,
    triggerSyncNow,
    triggerFullPushRescue,
    upsertStatus,
    deleteStatus,
    upsertArea,
    deleteArea,
    getAreaCardSurface,
    showToast,
    exportBackupBundle,
    importBackupBundle,
    reloadFromStorage,
  } = useDayBook();

  const [tab, setTab] = useState<'sync' | 'ai' | 'taxonomy' | 'appearance'>('sync');
  const [serverUrl, setServerUrl] = useState(settings.syncServerUrl);
  const [authToken, setAuthToken] = useState(settings.syncAuthToken);
  const [deviceName, setDeviceName] = useState(settings.deviceName);
  const [shortcut, setShortcut] = useState(settings.quickAddShortcut);
  const [aiMode, setAiMode] = useState<AiCaptureMode>(settings.aiMode ?? 'auto');
  const [aiProvider, setAiProvider] = useState<AiProvider>(settings.aiProvider ?? 'openai_compat');
  const [aiBaseUrl, setAiBaseUrl] = useState(settings.aiBaseUrl ?? '');
  const [aiApiKey, setAiApiKey] = useState(settings.aiApiKey ?? '');
  const [aiChatModel, setAiChatModel] = useState(settings.aiChatModel ?? '');
  const [aiAsrModel, setAiAsrModel] = useState(settings.aiAsrModel ?? '');
  const [aiTestMsg, setAiTestMsg] = useState('');
  const [aiTesting, setAiTesting] = useState(false);

  const [webhook, setWebhook] = useState<WebhookSettings>(DEFAULT_WEBHOOK_SETTINGS);
  const [webhookStatus, setWebhookStatus] = useState<string>('');
  const [newAreaName, setNewAreaName] = useState('');
  const [newAreaPalette, setNewAreaPalette] = useState(() => ({
    color: AREA_COLOR_PRESETS[0].color,
    cardBgLight: AREA_COLOR_PRESETS[0].cardBgLight,
    cardBgDark: AREA_COLOR_PRESETS[0].cardBgDark,
  }));
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);
  const [editingAreaName, setEditingAreaName] = useState('');
  const [editingStatusId, setEditingStatusId] = useState<string | null>(null);
  const [newStatusName, setNewStatusName] = useState('');
  const [newStatusGroup, setNewStatusGroup] = useState<StatusGroup>('active');
  const [newStatusColor, setNewStatusColor] = useState<string>(STATUS_COLOR_PRESETS[5].color);
  const [backupNotice, setBackupNotice] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [rescueBusy, setRescueBusy] = useState(false);
  const [dataDirPath, setDataDirPath] = useState('');
  const [autoBackup, setAutoBackup] = useState<DesktopAutoBackupConfig | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setServerUrl(settings.syncServerUrl || sameOriginServer?.origin || '');
    setAuthToken(settings.syncAuthToken);
    setDeviceName(settings.deviceName);
    setShortcut(settings.quickAddShortcut);
    setAiMode(settings.aiMode ?? 'auto');
    setAiProvider(settings.aiProvider ?? 'openai_compat');
    setAiBaseUrl(settings.aiBaseUrl ?? '');
    setAiApiKey(settings.aiApiKey ?? '');
    setAiChatModel(settings.aiChatModel ?? '');
    setAiAsrModel(settings.aiAsrModel ?? '');
    setAiTestMsg('');

    const usedStatusColors = new Set(activeStatuses.map((s) => s.color.toLowerCase()));
    const nextFreeStatus = STATUS_COLOR_PRESETS.find(
      (p) => !usedStatusColors.has(p.color.toLowerCase()),
    );
    if (nextFreeStatus) setNewStatusColor(nextFreeStatus.color);

    const usedAreaColors = new Set(activeAreas.map((a) => a.color.toLowerCase()));
    const nextFreeArea = AREA_COLOR_PRESETS.find((p) => !usedAreaColors.has(p.color.toLowerCase()));
    if (nextFreeArea) {
      setNewAreaPalette({
        color: nextFreeArea.color,
        cardBgLight: nextFreeArea.cardBgLight,
        cardBgDark: nextFreeArea.cardBgDark,
      });
    }

    if (adapterKind === 'electron') {
      void window.daybookDesktop?.getDataDir?.().then((dir) => setDataDirPath(dir || ''));
      void window.daybookDesktop?.getAutoBackupConfig?.().then((cfg) => setAutoBackup(cfg));
    }

    if (settings.syncServerUrl.trim()) {
      fetchServerWebhookSettings(settings)
        .then((res) => {
          setWebhook(res);
          setWebhookStatus('');
        })
        .catch(() => setWebhookStatus('连接服务端获取推送配置失败（请先保存并测试同步连接）'));
    }
  }, [open, settings.syncServerUrl, settings.syncAuthToken]);

  if (!open) return null;

  const saveSyncConfig = async () => {
    const trimmedUrl = serverUrl.trim();
    const trimmedToken = authToken.trim();
    const hostChanged =
      trimmedUrl !== settings.syncServerUrl.trim() ||
      trimmedToken !== settings.syncAuthToken.trim();
    const next = {
      ...settings,
      syncServerUrl: trimmedUrl,
      syncAuthToken: trimmedToken,
      deviceName: deviceName.trim() || '我的设备',
      ...(hostChanged ? { lastServerSeq: 0 } : {}),
    };
    await updateSettings(next);
    const res = await triggerSyncNow();
    if (res.ok && next.syncServerUrl) {
      fetchServerWebhookSettings(next)
        .then((w) => {
          setWebhook(w);
          setWebhookStatus('已连接服务端并加载推送配置');
        })
        .catch(() => {});
    }
  };

  const handleFullPushRescue = async () => {
    const trimmedUrl = serverUrl.trim();
    const trimmedToken = authToken.trim();
    if (!trimmedUrl) {
      showToast('请先配对或填写同步宿主地址');
      return;
    }
    setRescueBusy(true);
    try {
      const hostChanged =
        trimmedUrl !== settings.syncServerUrl.trim() ||
        trimmedToken !== settings.syncAuthToken.trim();
      if (hostChanged) {
        await updateSettings({
          ...settings,
          syncServerUrl: trimmedUrl,
          syncAuthToken: trimmedToken,
          deviceName: deviceName.trim() || '我的设备',
          lastServerSeq: 0,
        });
      }
      const res = await triggerFullPushRescue();
      if (res.ok) {
        showToast(
          `✓ 全量救回完成：已推送 ${res.pushedCount} 条记录、补传 ${res.uploadedBlobs} 个图片/语音附件`,
        );
      } else {
        showToast(`全量推送失败：${res.error ?? '请确认已连接同一网络'}`);
      }
    } finally {
      setRescueBusy(false);
    }
  };

  const addWebhookChannel = () => {
    const ch: WebhookChannel = {
      id: newId('wh'),
      name: '飞书 / 企微机器人',
      type: 'wecom',
      url: '',
      enabled: true,
    };
    setWebhook((prev) => ({ ...prev, channels: [...prev.channels, ch] }));
  };

  const handleSaveWebhook = async (sendTest = false) => {
    if (!settings.syncServerUrl.trim()) {
      setWebhookStatus('请先配置并保存私有同步服务端地址');
      return;
    }
    try {
      setWebhookStatus(sendTest ? '正在保存并发送测试简报...' : '正在保存...');
      const saved = await saveServerWebhookSettings(settings, webhook);
      setWebhook(saved);
      if (sendTest) {
        const res = await triggerServerWebhookTest(settings);
        const okCount = res.results.filter((r) => r.ok).length;
        setWebhookStatus(
          res.results.length === 0
            ? '已保存，但没有已启用的机器人渠道'
            : `测试简报发送完毕：成功 ${okCount}/${res.results.length} 个渠道`,
        );
      } else {
        setWebhookStatus('服务端定时推送配置已保存');
      }
    } catch (err) {
      setWebhookStatus(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleExport = async (includeBlobs: boolean) => {
    setBackupBusy(true);
    setBackupNotice(includeBlobs ? '正在打包任务、图片与语音附件...' : '正在导出轻量文字备份...');
    try {
      if (adapterKind === 'electron' && window.daybookDesktop?.exportBackupDialog) {
        const res = await window.daybookDesktop.exportBackupDialog(includeBlobs);
        if (res.canceled) {
          setBackupNotice('');
          return;
        }
        if (!res.ok) {
          setBackupNotice(`导出失败：${res.error ?? '未知错误'}`);
          return;
        }
        const missTip =
          res.missingBlobCount && res.missingBlobCount > 0
            ? `（另有 ${res.missingBlobCount} 个附件未缓存在本机）`
            : '';
        const msg = includeBlobs
          ? `✓ 已导出完整备份包（${formatBytes(res.bytes ?? 0)}，含 ${res.blobCount ?? 0} 个附件）${missTip}`
          : `✓ 已导出轻量文字 JSON 备份（${formatBytes(res.bytes ?? 0)}）`;
        setBackupNotice(msg);
        showToast(msg);
        return;
      }

      const exported = await exportBackupBundle({ includeBlobs });
      const nativeShare = window.Capacitor?.Plugins?.DayBookWidget?.shareBackupFile;
      if (adapterKind === 'capacitor' && nativeShare) {
        await nativeShare({ filename: exported.filename, content: exported.json });
      } else {
        const blob = new Blob([exported.json], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = exported.filename;
        a.click();
        URL.revokeObjectURL(url);
      }

      const missTip =
        exported.missingBlobCount > 0
          ? `（另有 ${exported.missingBlobCount} 个附件尚未同步到本机）`
          : '';
      const msg = includeBlobs
        ? `✓ 已导出完整备份包（${formatBytes(exported.totalBytes)}，含 ${exported.blobCount} 个附件）${missTip}`
        : `✓ 已导出轻量文字 JSON 备份（${formatBytes(exported.totalBytes)}）`;
      setBackupNotice(msg);
      showToast(msg);
    } catch (err) {
      setBackupNotice(`导出失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleDesktopImport = async () => {
    if (!window.daybookDesktop?.importBackupDialog) {
      importRef.current?.click();
      return;
    }
    setBackupBusy(true);
    try {
      const res = await window.daybookDesktop.importBackupDialog();
      if (res.canceled) return;
      if (!res.ok) {
        setBackupNotice(`导入失败：${res.error ?? '备份文件格式不正确'}`);
        return;
      }
      await reloadFromStorage();
      const msg = `✓ 备份恢复成功！已恢复 ${res.itemCount ?? 0} 条任务、${res.projectCount ?? 0} 个项目、${res.blobCount ?? 0} 个图片/语音附件`;
      setBackupNotice(msg);
      showToast(msg);
    } catch (err) {
      setBackupNotice(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImport = async (file: File) => {
    setBackupBusy(true);
    setBackupNotice('正在恢复备份与附件...');
    try {
      const text = await file.text();
      const res = await importBackupBundle(text);
      const msg = `✓ 备份恢复成功！已恢复 ${res.itemCount} 条任务、${res.projectCount} 个项目、${res.blobCount} 个图片/语音附件`;
      setBackupNotice(msg);
      showToast(msg);
    } catch (err) {
      setBackupNotice(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleUpdateAutoBackup = async (patch: Partial<DesktopAutoBackupConfig>) => {
    if (!window.daybookDesktop?.updateAutoBackupConfig) return;
    const updated = await window.daybookDesktop.updateAutoBackupConfig(patch);
    setAutoBackup(updated);
  };

  const handlePickAutoBackupDir = async () => {
    if (!window.daybookDesktop?.pickBackupDir) return;
    const picked = await window.daybookDesktop.pickBackupDir();
    if (picked.canceled || !picked.dirPath) return;
    await handleUpdateAutoBackup({ dirPath: picked.dirPath, enabled: true });
    showToast('✓ 已设置自动备份目录并开启定时备份');
  };

  const handleRunAutoBackupNow = async () => {
    if (!window.daybookDesktop?.runAutoBackupNow) return;
    setBackupBusy(true);
    try {
      const { result, config } = await window.daybookDesktop.runAutoBackupNow();
      setAutoBackup(config);
      if (result.ok) {
        const pruneTip =
          result.prunedCount && result.prunedCount > 0 ? `，清理 ${result.prunedCount} 份旧档` : '';
        const msg = `✓ 自动备份完成（${formatBytes(result.bytes ?? 0)}，含 ${result.blobCount ?? 0} 个附件${pruneTip}）`;
        setBackupNotice(msg);
        showToast(msg);
      } else {
        setBackupNotice(`自动备份失败：${result.error ?? '请检查目录权限'}`);
      }
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1px]">
      <div className="journal-float flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-warm)] px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink-primary)]">
              偏好与同步设置 <span className="ml-1 text-xs font-normal text-[var(--ink-muted)]">v{APP_VERSION}</span>
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">
              当前存储引擎：
              {adapterKind === 'electron'
                ? '桌面端本地 SQLite'
                : adapterKind === 'capacitor'
                  ? window.Capacitor?.getPlatform?.() === 'ios'
                    ? 'iOS 本地存储（原生录音与备份分享）'
                    : 'Android 本地存储 + 桌面小组件'
                  : '浏览器 IndexedDB 本地缓存'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-[var(--border-warm)] bg-[var(--bg-sidebar)] px-6 py-2 text-xs">
          {[
            { id: 'sync', label: '私有同步 & 推送', icon: Cloud },
            { id: 'ai', label: 'AI 语音解析', icon: Sparkles },
            { id: 'taxonomy', label: '领域底色与状态流', icon: TagIcon },
            { id: 'appearance', label: '外观、快捷键与备份', icon: Palette },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as 'sync' | 'ai' | 'taxonomy' | 'appearance')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium transition ${
                  tab === t.id
                    ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-xs'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {tab === 'sync' && (
            <>
              <LanSyncPairPanel
                adapterKind={adapterKind}
                showToast={(msg) => showToast(msg)}
                onApplyPairing={async (pairedUrl, pairedToken, hostName) => {
                  setServerUrl(pairedUrl);
                  setAuthToken(pairedToken);
                  const next = {
                    ...settings,
                    syncServerUrl: pairedUrl,
                    syncAuthToken: pairedToken,
                    lastServerSeq: 0,
                  };
                  await updateSettings(next);
                  const res = await triggerSyncNow();
                  if (res.ok) {
                    showToast(`✓ 已与 ${hostName ?? pairedUrl} 同步成功！`);
                  } else {
                    showToast(`配对信息已保存，首次同步未连上：${res.error ?? '请确认与电脑在同一网络'}`);
                  }
                }}
              />

              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[var(--ink-primary)]">私有同步服务端（双通道增量 + 附件）</h3>
                  <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs text-[var(--ink-secondary)]">
                    状态：{syncMessage}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-[var(--ink-muted)]">服务端地址（如 https://sync.yourdomain.com 或 http://127.0.0.1:8787）</span>
                    <input
                      type="url"
                      value={serverUrl}
                      onChange={(e) => setServerUrl(e.target.value)}
                      placeholder="https://your-vps-domain"
                      className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="text-[var(--ink-muted)]">访问令牌（AUTH_SECRET）</span>
                      <input
                        type="password"
                        value={authToken}
                        onChange={(e) => setAuthToken(e.target.value)}
                        placeholder="服务端配置的随机令牌"
                        className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[var(--ink-muted)]">本机设备名</span>
                      <input
                        type="text"
                        value={deviceName}
                        onChange={(e) => setDeviceName(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-2 text-sm text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </label>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void saveSyncConfig()}
                    disabled={syncState === 'syncing' || rescueBusy}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncState === 'syncing' ? 'animate-spin' : ''}`} />
                    保存并立即同步
                  </button>
                  {serverUrl.trim() && (
                    <button
                      type="button"
                      onClick={() => void handleFullPushRescue()}
                      disabled={syncState === 'syncing' || rescueBusy}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent)]/45 bg-[var(--accent-soft)]/50 px-3.5 py-2 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:opacity-50"
                      title="将本机全部任务、项目与图片/语音附件强制完整推送到当前同步宿主"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {rescueBusy ? '正在全量推送...' : '全量推送本机数据到当前宿主'}
                    </button>
                  )}
                  {settings.lastSyncedAt && (
                    <span className="text-xs text-[var(--ink-muted)]">
                      上次同步：{new Date(settings.lastSyncedAt).toLocaleString()} (seq #{settings.lastServerSeq})
                    </span>
                  )}
                </div>
                {serverUrl.trim() && (
                  <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                    <b>换新电脑灾备提示：</b>若旧电脑损坏、仅剩手机保存了历史数据，可在新电脑开启局域网同步主机并扫码配对后，点击「全量推送本机数据到当前宿主」，一键将全部历史任务、项目与图片/语音附件无损推回新电脑。
                  </p>
                )}
              </section>

              <hr className="border-[var(--border-warm)]" />

              {/* Google Calendar Bidirectional Sync (VPS Server-Driven) */}
              <GoogleCalendarSyncPanel
                settings={settings}
                showToast={(msg) => showToast(msg)}
                onSyncCompleted={async () => {
                  await triggerSyncNow();
                }}
              />

              <hr className="border-[var(--border-warm)]" />

              {/* Server Webhook Push Section */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--ink-primary)]">
                    <Bell className="h-4 w-4 text-[var(--accent)]" />
                    每日机器人简报推送（由服务端定时发送）
                  </h3>
                  <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={webhook.enabled}
                      onChange={(e) => setWebhook({ ...webhook, enabled: e.target.checked })}
                      className="accent-[var(--accent)]"
                    />
                    启用定时推送
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <label className="inline-flex items-center gap-2">
                    <span className="text-[var(--ink-muted)]">每天推送时间</span>
                    <input
                      type="time"
                      value={webhook.pushTime}
                      onChange={(e) => setWebhook({ ...webhook, pushTime: e.target.value })}
                      className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-2.5 py-1.5 text-[var(--ink-primary)]"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={addWebhookChannel}
                    className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" /> 添加推送渠道
                  </button>
                </div>

                <div className="space-y-2.5">
                  {webhook.channels.map((ch, idx) => (
                    <div
                      key={ch.id}
                      className="rounded-2xl border border-[var(--border-warm)] bg-[var(--bg-paper)] p-3 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="checkbox"
                          checked={ch.enabled}
                          onChange={(e) => {
                            const next = [...webhook.channels];
                            next[idx] = { ...ch, enabled: e.target.checked };
                            setWebhook({ ...webhook, channels: next });
                          }}
                          className="accent-[var(--accent)]"
                        />
                        <select
                          value={ch.type}
                          onChange={(e) => {
                            const next = [...webhook.channels];
                            next[idx] = { ...ch, type: e.target.value as WebhookChannel['type'] };
                            setWebhook({ ...webhook, channels: next });
                          }}
                          className="rounded-lg border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1"
                        >
                          <option value="wecom">企业微信机器人</option>
                          <option value="feishu">飞书机器人</option>
                          <option value="generic">通用 JSON Webhook</option>
                        </select>
                        <input
                          type="text"
                          value={ch.name}
                          onChange={(e) => {
                            const next = [...webhook.channels];
                            next[idx] = { ...ch, name: e.target.value };
                            setWebhook({ ...webhook, channels: next });
                          }}
                          placeholder="渠道备注名"
                          className="flex-1 rounded-lg border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setWebhook({
                              ...webhook,
                              channels: webhook.channels.filter((x) => x.id !== ch.id),
                            })
                          }
                          className="text-[var(--ink-muted)] hover:text-[var(--rose)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <input
                        type="url"
                        value={ch.url}
                        onChange={(e) => {
                          const next = [...webhook.channels];
                          next[idx] = { ...ch, url: e.target.value };
                          setWebhook({ ...webhook, channels: next });
                        }}
                        placeholder="Webhook URL"
                        className="w-full rounded-lg border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1.5"
                      />
                      {ch.type === 'feishu' && (
                        <input
                          type="password"
                          value={ch.secret ?? ''}
                          onChange={(e) => {
                            const next = [...webhook.channels];
                            next[idx] = { ...ch, secret: e.target.value };
                            setWebhook({ ...webhook, channels: next });
                          }}
                          placeholder="飞书签名校验密钥（可选）"
                          className="w-full rounded-lg border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1.5"
                        />
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveWebhook(false)}
                    className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    保存推送配置
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveWebhook(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--sage)] px-3.5 py-1.5 text-xs font-medium text-white hover:opacity-90"
                  >
                    <Send className="h-3.5 w-3.5" /> 保存并发送测试简报
                  </button>
                  {webhookStatus && (
                    <span className="text-xs text-[var(--ink-secondary)]">{webhookStatus}</span>
                  )}
                </div>
              </section>
            </>
          )}

          {tab === 'ai' && (
            <div className="space-y-5 text-xs">
              <section className="space-y-2.5">
                <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                  语音速记 AI 解析模式（离线自动兜底）
                </h3>
                <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  支持将随口说的话自动分流为「无日期收件箱 / 当天近期 / 周期任务」并提取领域、交办人和优先级。
                  配置后会自动同步到安卓桌面 4×2 小部件悬浮窗；离线或未配置 Key 时自动用本地规则解析并保留原声录音。
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'auto', label: '智能混合（推荐）' },
                      { id: 'server', label: '仅同步服务端代理' },
                      { id: 'direct', label: '仅本机直连 API' },
                      { id: 'local', label: '纯本地离线规则' },
                    ] as Array<{ id: AiCaptureMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setAiMode(m.id)}
                      className={`rounded-xl border px-2.5 py-2 font-medium transition ${
                        aiMode === m.id
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border-warm)] bg-[var(--bg-paper)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </section>

              {aiMode !== 'local' && aiMode !== 'server' && (
                <section className="space-y-3">
                  <div className="space-y-1.5">
                    <span className="font-semibold text-[var(--ink-primary)]">
                      一键套用常用 AI 预设
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {AI_PROVIDER_PRESETS.map((p) => {
                        const active =
                          aiProvider === p.provider &&
                          aiBaseUrl.trim() === p.baseUrl &&
                          aiChatModel.trim() === p.chatModel;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setAiProvider(p.provider);
                              setAiBaseUrl(p.baseUrl);
                              setAiChatModel(p.chatModel);
                              setAiAsrModel(p.asrModel);
                            }}
                            className={`rounded-xl border p-2.5 text-left transition ${
                              active
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                                : 'border-[var(--border-warm)] bg-[var(--bg-paper)] hover:border-[var(--border-strong)]'
                            }`}
                          >
                            <div className="font-semibold text-[var(--ink-primary)]">{p.name}</div>
                            <div className="mt-0.5 text-[10.5px] text-[var(--ink-muted)]">{p.note}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1 sm:col-span-2">
                      <span className="text-[var(--ink-muted)]">API Base URL</span>
                      <input
                        type="url"
                        value={aiBaseUrl}
                        onChange={(e) => setAiBaseUrl(e.target.value)}
                        placeholder="https://api.siliconflow.cn/v1"
                        className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-2 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1 sm:col-span-2">
                      <span className="text-[var(--ink-muted)]">API Key（仅存本机，不上传给第三方）</span>
                      <input
                        type="password"
                        value={aiApiKey}
                        onChange={(e) => setAiApiKey(e.target.value)}
                        placeholder="sk-..."
                        className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-2 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[var(--ink-muted)]">语义理解模型（Chat Model）</span>
                      <input
                        type="text"
                        value={aiChatModel}
                        onChange={(e) => setAiChatModel(e.target.value)}
                        placeholder="Qwen/Qwen2.5-7B-Instruct 或 gemini-2.5-flash"
                        className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-2 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[var(--ink-muted)]">
                        语音转写模型（ASR，Gemini 原生音频留空即可）
                      </span>
                      <input
                        type="text"
                        value={aiAsrModel}
                        onChange={(e) => setAiAsrModel(e.target.value)}
                        placeholder="FunAudioLLM/SenseVoiceSmall"
                        className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-2 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </label>
                  </div>
                </section>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    await updateSettings({
                      aiMode,
                      aiProvider,
                      aiBaseUrl: aiBaseUrl.trim(),
                      aiApiKey: aiApiKey.trim(),
                      aiChatModel: aiChatModel.trim(),
                      aiAsrModel: aiAsrModel.trim(),
                    });
                    showToast('AI 语音解析配置已保存');
                  }}
                  className="rounded-xl bg-[var(--accent)] px-4 py-2 font-semibold text-white hover:bg-[var(--accent-hover)] transition"
                >
                  保存 AI 配置
                </button>
                <button
                  type="button"
                  disabled={aiTesting}
                  onClick={async () => {
                    setAiTesting(true);
                    setAiTestMsg('正在用示例语句测试解析...');
                    try {
                      const testSettings = {
                        ...settings,
                        aiMode,
                        aiProvider,
                        aiBaseUrl: aiBaseUrl.trim(),
                        aiApiKey: aiApiKey.trim(),
                        aiChatModel: aiChatModel.trim(),
                        aiAsrModel: aiAsrModel.trim(),
                      };
                      const res = await analyzeCapture({
                        text: '今天下午找张三把服务器合同盖章发出去，非常急',
                        today,
                        areas: activeAreas,
                        projects: activeProjects,
                        settings: testSettings,
                      });
                      setAiTestMsg(
                        `✓ 测试成功（${res.usedMode === 'local' ? '本地规则' : res.usedMode === 'server_ai' ? '服务端 AI' : '直连 AI'}）：标题「${res.parsed.title}」· 归类「${res.parsed.bucketLabel}」${res.parsed.assignee ? `· 交办 ${res.parsed.assignee}` : ''}`,
                      );
                    } catch (err) {
                      setAiTestMsg(`测试失败：${err instanceof Error ? err.message : String(err)}`);
                    } finally {
                      setAiTesting(false);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2 font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                  测试一句解析
                </button>
              </div>
              {aiTestMsg && (
                <div className="rounded-xl bg-[var(--bg-paper)] border border-[var(--border-warm)] px-3 py-2 text-[11px] text-[var(--ink-secondary)]">
                  {aiTestMsg}
                </div>
              )}
            </div>
          )}

          {tab === 'taxonomy' && (
            <div className="space-y-6">
              {/* Areas */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                      领域 Areas（单选归属，决定卡片底色）
                    </h3>
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      点击任意已有领域即可调整颜色或改名，避免底色重复
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      for (let i = 0; i < activeAreas.length; i++) {
                        const a = activeAreas[i];
                        const preset = AREA_COLOR_PRESETS[i % AREA_COLOR_PRESETS.length];
                        await upsertArea({
                          id: a.id,
                          name: a.name,
                          color: preset.color,
                          cardBgLight: preset.cardBgLight,
                          cardBgDark: preset.cardBgDark,
                        });
                      }
                      showToast('已为所有领域分配高区分度不重复底色');
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" />
                    一键去重高区分度配色
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeAreas.map((area) => {
                    const isEditing = editingAreaId === area.id;
                    const surface = getAreaCardSurface(area);
                    return (
                      <div
                        key={area.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          if (isEditing) {
                            setEditingAreaId(null);
                          } else {
                            setEditingAreaId(area.id);
                            setEditingAreaName(area.name);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            if (isEditing) {
                              setEditingAreaId(null);
                            } else {
                              setEditingAreaId(area.id);
                              setEditingAreaName(area.name);
                            }
                          }
                        }}
                        title="点击选中并修改此领域颜色"
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                          isEditing
                            ? 'ring-2 ring-[var(--ink-primary)] ring-offset-1 ring-offset-[var(--bg-card)] shadow-xs'
                            : 'hover:brightness-95'
                        }`}
                        style={{
                          backgroundColor: surface.bg,
                          borderTopColor: isEditing ? area.color : surface.border,
                          borderRightColor: isEditing ? area.color : surface.border,
                          borderBottomColor: isEditing ? area.color : surface.border,
                          borderLeftColor: area.color,
                          borderLeftWidth: 3,
                          color: area.color,
                        }}
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: area.color }}
                        />
                        <span>{area.name}</span>
                        <Palette className="h-3 w-3 opacity-65" />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (editingAreaId === area.id) setEditingAreaId(null);
                            void deleteArea(area);
                          }}
                          className="ml-0.5 rounded-full p-0.5 opacity-60 hover:bg-black/10 hover:opacity-100"
                          title="删除领域"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Selected existing Area color & name editor */}
                {(() => {
                  const editingArea = activeAreas.find((a) => a.id === editingAreaId) ?? null;
                  if (!editingArea) return null;
                  const previewSurface = getAreaCardSurface(editingArea);
                  return (
                    <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-paper)] p-3.5 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[var(--ink-primary)]">
                            编辑已有领域：
                          </span>
                          <input
                            type="text"
                            value={editingAreaName}
                            onChange={(e) => setEditingAreaName(e.target.value)}
                            onBlur={() => {
                              const trimmed = editingAreaName.trim();
                              if (trimmed && trimmed !== editingArea.name) {
                                void upsertArea({ id: editingArea.id, name: trimmed });
                                showToast(`已重命名领域为「${trimmed}」`);
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                const trimmed = editingAreaName.trim();
                                if (trimmed && trimmed !== editingArea.name) {
                                  void upsertArea({ id: editingArea.id, name: trimmed });
                                  showToast(`已重命名领域为「${trimmed}」`);
                                }
                              }
                            }}
                            className="w-36 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1 text-xs font-medium text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
                          />
                          <span
                            className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold"
                            style={{
                              backgroundColor: previewSurface.bg,
                              borderTopColor: previewSurface.border,
                              borderRightColor: previewSurface.border,
                              borderBottomColor: previewSurface.border,
                              borderLeftColor: previewSurface.accent,
                              borderLeftWidth: 3,
                              color: previewSurface.accent,
                            }}
                          >
                            卡片效果预览
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditingAreaId(null)}
                          className="rounded-lg px-2 py-1 text-[11px] text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                        >
                          完成
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        <span className="text-[11px] text-[var(--ink-muted)]">
                          点选高对比度配色或右侧吸管自定义，立即生效：
                        </span>
                        <AreaColorPalette
                          selectedColor={editingArea.color}
                          usedColors={activeAreas
                            .filter((a) => a.id !== editingArea.id)
                            .map((a) => a.color)}
                          onSelect={(palette) => {
                            void upsertArea({
                              id: editingArea.id,
                              name: editingAreaName.trim() || editingArea.name,
                              color: palette.color,
                              cardBgLight: palette.cardBgLight,
                              cardBgDark: palette.cardBgDark,
                            });
                            showToast(`已更新「${editingAreaName.trim() || editingArea.name}」的配色`);
                          }}
                        />
                      </div>
                    </div>
                  );
                })()}

                {/* Create New Area */}
                <div className="rounded-2xl border border-dashed border-[var(--border-warm)] bg-[var(--bg-paper)]/60 p-3 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={newAreaName}
                      onChange={(e) => setNewAreaName(e.target.value)}
                      placeholder="新建领域名（如：副业、旅行）"
                      className="flex-1 min-w-[160px] rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-3 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newAreaName.trim()) return;
                        void upsertArea({
                          name: newAreaName.trim(),
                          color: newAreaPalette.color,
                          cardBgLight: newAreaPalette.cardBgLight,
                          cardBgDark: newAreaPalette.cardBgDark,
                        });
                        showToast(`已新建领域「${newAreaName.trim()}」`);
                        setNewAreaName('');
                        const usedAfter = new Set([
                          ...activeAreas.map((a) => a.color.toLowerCase()),
                          newAreaPalette.color.toLowerCase(),
                        ]);
                        const nextUnused = AREA_COLOR_PRESETS.find(
                          (p) => !usedAfter.has(p.color.toLowerCase()),
                        );
                        if (nextUnused) {
                          setNewAreaPalette({
                            color: nextUnused.color,
                            cardBgLight: nextUnused.cardBgLight,
                            cardBgDark: nextUnused.cardBgDark,
                          });
                        }
                      }}
                      className="rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] transition"
                    >
                      添加领域
                    </button>
                  </div>
                  <AreaColorPalette
                    selectedColor={newAreaPalette.color}
                    usedColors={activeAreas.map((a) => a.color)}
                    onSelect={setNewAreaPalette}
                    compact
                  />
                </div>
              </section>

              <hr className="border-[var(--border-warm)]" />

              {/* Statuses */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                      状态流管理（高对比徽章配色）
                    </h3>
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      点击任意状态即可更改徽章颜色；未开始用白底描边，进行中/已完成用实心高亮色
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const defaultMap = new Map(DEFAULT_STATUSES.map((d) => [d.id, d.color]));
                      const assigned = new Set<string>();
                      for (const st of activeStatuses) {
                        let nextColor = defaultMap.get(st.id);
                        if (!nextColor) {
                          nextColor =
                            STATUS_COLOR_PRESETS.find(
                              (p) =>
                                !assigned.has(p.color.toLowerCase()) &&
                                !Array.from(defaultMap.values()).some(
                                  (dc) => dc.toLowerCase() === p.color.toLowerCase(),
                                ),
                            )?.color ??
                            STATUS_COLOR_PRESETS.find((p) => !assigned.has(p.color.toLowerCase()))
                              ?.color ??
                            '#7C3AED';
                        }
                        assigned.add(nextColor.toLowerCase());
                        await upsertStatus({
                          id: st.id,
                          name: st.name,
                          groupType: st.groupType,
                          color: nextColor,
                        });
                      }
                      const nextFree = STATUS_COLOR_PRESETS.find(
                        (p) => !assigned.has(p.color.toLowerCase()),
                      );
                      if (nextFree) setNewStatusColor(nextFree.color);
                      showToast('已为所有状态应用高对比不重复配色');
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" />
                    一键去重高对比配色
                  </button>
                </div>

                <div className="space-y-1.5">
                  {activeStatuses.map((st) => {
                    const isEditing = editingStatusId === st.id;
                    const isSolid = st.groupType !== 'todo';
                    const otherColors = new Set(
                      activeStatuses
                        .filter((o) => o.id !== st.id)
                        .map((o) => o.color.toLowerCase()),
                    );
                    return (
                      <div
                        key={st.id}
                        className={`rounded-xl border bg-[var(--bg-paper)] px-3 py-2 text-xs transition ${
                          isEditing ? 'border-[var(--accent)] shadow-xs' : 'border-[var(--border-warm)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingStatusId(isEditing ? null : st.id)}
                            className="flex flex-1 items-center gap-2 text-left cursor-pointer"
                            title="点击修改该状态的颜色"
                          >
                            <span
                              className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-none"
                              style={
                                isSolid
                                  ? {
                                      backgroundColor: st.color,
                                      color: '#FFFFFF',
                                      borderColor: 'rgba(255,255,255,0.35)',
                                    }
                                  : {
                                      backgroundColor: 'var(--bg-card)',
                                      color: st.color,
                                      borderColor: st.color,
                                    }
                              }
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: isSolid ? '#FFFFFF' : st.color }}
                              />
                              {st.name}
                            </span>
                            <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)]">
                              {st.groupType === 'todo'
                                ? '未开始组'
                                : st.groupType === 'active'
                                  ? '进行中组'
                                  : '已结束组'}
                            </span>
                            <Palette className="h-3 w-3 text-[var(--ink-muted)]" />
                          </button>

                          <div className="flex items-center gap-2">
                            {!st.isSystem ? (
                              <button
                                type="button"
                                onClick={() => {
                                  if (editingStatusId === st.id) setEditingStatusId(null);
                                  void deleteStatus(st);
                                }}
                                className="text-[var(--ink-muted)] hover:text-[var(--rose)] cursor-pointer"
                                title="删除状态"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <span className="text-[11px] text-[var(--ink-muted)]">系统内置</span>
                            )}
                          </div>
                        </div>

                        {isEditing && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--border-warm)]/70 pt-2">
                            {STATUS_COLOR_PRESETS.map((preset) => {
                              const active =
                                preset.color.toLowerCase() === st.color.toLowerCase();
                              const usedByOther =
                                !active && otherColors.has(preset.color.toLowerCase());
                              return (
                                <button
                                  key={preset.color}
                                  type="button"
                                  title={`${preset.name} (${preset.color})${usedByOther ? ' · 已被其他状态使用' : ''}`}
                                  onClick={() => {
                                    void upsertStatus({
                                      id: st.id,
                                      name: st.name,
                                      groupType: st.groupType,
                                      color: preset.color,
                                    });
                                    showToast(`已更新「${st.name}」的颜色`);
                                  }}
                                  className={`relative flex h-6 w-6 items-center justify-center rounded-full border-2 transition hover:scale-110 cursor-pointer ${
                                    active
                                      ? 'scale-110 ring-2 ring-[var(--ink-primary)] ring-offset-1 ring-offset-[var(--bg-paper)]'
                                      : usedByOther
                                        ? 'opacity-45 hover:opacity-100'
                                        : ''
                                  }`}
                                  style={{ backgroundColor: preset.color, borderColor: '#fff' }}
                                >
                                  {active && <Check className="h-3 w-3 text-white stroke-[3]" />}
                                  {usedByOther && (
                                    <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-white bg-[var(--ink-muted)]" />
                                  )}
                                </button>
                              );
                            })}
                            <label
                              title="自定义状态颜色"
                              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-dashed border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--ink-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            >
                              <Pipette className="h-3 w-3" />
                              <input
                                type="color"
                                value={/^#[0-9a-fA-F]{6}$/.test(st.color) ? st.color : '#2563EB'}
                                onChange={(e) =>
                                  void upsertStatus({
                                    id: st.id,
                                    name: st.name,
                                    groupType: st.groupType,
                                    color: e.target.value.toUpperCase(),
                                  })
                                }
                                className="sr-only"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => setEditingStatusId(null)}
                              className="ml-auto rounded-lg px-2 py-0.5 text-[11px] text-[var(--ink-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
                            >
                              完成
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="rounded-2xl border border-dashed border-[var(--border-warm)] bg-[var(--bg-paper)]/60 p-3 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={newStatusName}
                      onChange={(e) => setNewStatusName(e.target.value)}
                      placeholder="新增状态（如：等待验收）"
                      className="flex-1 min-w-[140px] rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-3 py-1.5"
                    />
                    <select
                      value={newStatusGroup}
                      onChange={(e) => setNewStatusGroup(e.target.value as StatusGroup)}
                      className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1.5"
                    >
                      <option value="todo">归属：未开始</option>
                      <option value="active">归属：进行中</option>
                      <option value="done">归属：已结束</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        if (!newStatusName.trim()) return;
                        void upsertStatus({
                          name: newStatusName,
                          groupType: newStatusGroup,
                          color: newStatusColor,
                        });
                        const usedAfter = new Set([
                          ...activeStatuses.map((s) => s.color.toLowerCase()),
                          newStatusColor.toLowerCase(),
                        ]);
                        const nextFree = STATUS_COLOR_PRESETS.find(
                          (p) => !usedAfter.has(p.color.toLowerCase()),
                        );
                        if (nextFree) setNewStatusColor(nextFree.color);
                        setNewStatusName('');
                      }}
                      className="rounded-xl bg-[var(--accent)] px-3 py-1.5 font-medium text-white hover:bg-[var(--accent-hover)] transition"
                    >
                      添加状态
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {STATUS_COLOR_PRESETS.map((preset) => {
                      const active =
                        preset.color.toLowerCase() === newStatusColor.toLowerCase();
                      const used = activeStatuses.some(
                        (s) => s.color.toLowerCase() === preset.color.toLowerCase(),
                      );
                      return (
                        <button
                          key={preset.color}
                          type="button"
                          title={`${preset.name} (${preset.color})${used ? ' · 已被现有状态使用' : ''}`}
                          onClick={() => setNewStatusColor(preset.color)}
                          className={`relative flex h-6 w-6 items-center justify-center rounded-full border-2 transition hover:scale-110 cursor-pointer ${
                            active
                              ? 'scale-110 ring-2 ring-[var(--ink-primary)] ring-offset-1 ring-offset-[var(--bg-paper)]'
                              : used
                                ? 'opacity-45 hover:opacity-100'
                                : ''
                          }`}
                          style={{ backgroundColor: preset.color, borderColor: '#fff' }}
                        >
                          {active && <Check className="h-3 w-3 text-white stroke-[3]" />}
                          {used && !active && (
                            <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-white bg-[var(--ink-muted)]" />
                          )}
                        </button>
                      );
                    })}
                    <label
                      title="自定义新状态颜色"
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-dashed border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--ink-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      <Pipette className="h-3 w-3" />
                      <input
                        type="color"
                        value={newStatusColor}
                        onChange={(e) => setNewStatusColor(e.target.value.toUpperCase())}
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>
              </section>
            </div>
          )}

          {tab === 'appearance' && (
            <div className="space-y-6">
              <section className="space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--ink-primary)]">手账配色主题（5 套精选 + 跟随系统）</h3>
                  <p className="text-[11px] text-[var(--ink-muted)]">
                    切换后全局界面、复盘热力图与移动端状态栏同步联动
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  {(
                    [
                      {
                        id: 'system',
                        label: '跟随系统',
                        desc: '自动切换深浅模式',
                        swatches: ['#FAF7F2', '#0E8B67', '#161A18'],
                      },
                      {
                        id: 'light',
                        label: '森系手账',
                        desc: '暖米白 · 维瑞派绿',
                        swatches: ['#FAF7F2', '#0E8B67', '#64EEB8'],
                      },
                      {
                        id: 'terracotta',
                        label: '暖陶赤霞',
                        desc: '温润亚麻 · 经典赤陶',
                        swatches: ['#FBF6F0', '#C96A4B', '#E4AE94'],
                      },
                      {
                        id: 'mist',
                        label: '晴岚蓝瓷',
                        desc: '清透雾白 · 青瓷石板蓝',
                        swatches: ['#F4F7FA', '#2F6B9A', '#98C4EA'],
                      },
                      {
                        id: 'dark',
                        label: '深林夜读',
                        desc: '深森墨绿 · 薄荷微光',
                        swatches: ['#161A18', '#23CA88', '#64EEB8'],
                      },
                      {
                        id: 'midnight',
                        label: '星夜琥珀',
                        desc: '静谧蓝黑 · 暖金琥珀',
                        swatches: ['#141820', '#E0A44B', '#A17430'],
                      },
                    ] as Array<{
                      id: ThemeMode;
                      label: string;
                      desc: string;
                      swatches: [string, string, string];
                    }>
                  ).map((opt) => {
                    const active = settings.themeMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => void updateSettings({ themeMode: opt.id })}
                        className={`flex flex-col items-start gap-2 rounded-2xl border p-3 text-left transition ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]/40'
                            : 'border-[var(--border-warm)] bg-[var(--bg-paper)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          {opt.swatches.map((hex, i) => (
                            <span
                              key={i}
                              className="h-4 w-4 rounded-full border border-black/10 shadow-2xs"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                        <div>
                          <div
                            className={`font-semibold ${
                              active ? 'text-[var(--accent)]' : 'text-[var(--ink-primary)]'
                            }`}
                          >
                            {opt.label}
                          </div>
                          <div className="text-[10.5px] text-[var(--ink-muted)]">{opt.desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="space-y-2.5">
                <h3 className="text-sm font-semibold text-[var(--ink-primary)]">日历起始星期</h3>
                <div className="flex gap-2 text-xs">
                  {[
                    { val: 1 as const, label: '周一为每周第一天（推荐）' },
                    { val: 7 as const, label: '周日为每周第一天' },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => void updateSettings({ weekStartsOn: opt.val })}
                      className={`rounded-xl border px-3.5 py-2 font-medium transition ${
                        settings.weekStartsOn === opt.val
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border-warm)] bg-[var(--bg-paper)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </section>

              {adapterKind === 'electron' && (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-[var(--ink-primary)]">桌面全局速记快捷键</h3>
                  <div className="flex items-center gap-2 text-xs">
                    <input
                      type="text"
                      value={shortcut}
                      onChange={(e) => setShortcut(e.target.value)}
                      className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-1.5 font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => void updateSettings({ quickAddShortcut: shortcut })}
                      className="rounded-xl bg-[var(--accent)] px-3 py-1.5 font-medium text-white"
                    >
                      应用快捷键
                    </button>
                  </div>
                </section>
              )}

              <hr className="border-[var(--border-warm)]" />

              <section className="space-y-3.5">
                <div>
                  <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--ink-primary)]">
                    <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
                    数据自主、完整备份与换机迁移
                  </h3>
                  <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                    单文件完整备份包内嵌全部任务、Markdown 详情、领域/项目与截图/语音原文件，跨 Windows / macOS / Android 通用恢复。
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={() => void handleExport(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" /> 导出完整备份包（含图片与语音）
                  </button>
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={() => void handleExport(false)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] px-3 py-2 font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                  >
                    仅文字 JSON
                  </button>
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={() =>
                      adapterKind === 'electron'
                        ? void handleDesktopImport()
                        : importRef.current?.click()
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-paper)] px-3.5 py-2 font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5" /> 从备份文件恢复
                  </button>
                  <input
                    ref={importRef}
                    type="file"
                    accept=".json,application/json,text/plain"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImport(f);
                      e.target.value = '';
                    }}
                  />
                </div>

                {backupNotice && (
                  <p className="rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--sage)]">
                    {backupNotice}
                  </p>
                )}

                {adapterKind === 'electron' && autoBackup && (
                  <div className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent-soft)]/25 p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[var(--accent)] text-white">
                          <HardDrive className="h-3.5 w-3.5" />
                        </span>
                        <div>
                          <div className="font-semibold text-[var(--ink-primary)]">
                            自动定期备份到同步盘（防电脑损坏）
                          </div>
                          <div className="text-[11px] text-[var(--ink-muted)]">
                            推荐选在 OneDrive、iCloud Drive、坚果云或群晖 Drive 同步目录内，自动按份保留不爆盘
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (!autoBackup.enabled && !autoBackup.dirPath) {
                            void handlePickAutoBackupDir();
                          } else {
                            void handleUpdateAutoBackup({ enabled: !autoBackup.enabled });
                          }
                        }}
                        className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 font-semibold transition ${
                          autoBackup.enabled
                            ? 'bg-[var(--sage-soft)] text-[var(--sage)]'
                            : 'bg-[var(--bg-card)] text-[var(--ink-secondary)] border border-[var(--border-warm)]'
                        }`}
                      >
                        {autoBackup.enabled && <Check className="h-3.5 w-3.5" />}
                        {autoBackup.enabled ? '已开启自动备份' : '开启自动备份'}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex-1 min-w-[200px] truncate rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-3 py-1.5 font-mono text-[11px] text-[var(--ink-secondary)]">
                        {autoBackup.dirPath || '尚未选择备份目录'}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handlePickAutoBackupDir()}
                        className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-card)] border border-[var(--border-warm)] px-3 py-1.5 font-medium text-[var(--ink-primary)] hover:border-[var(--accent)]"
                      >
                        <FolderOpen className="h-3.5 w-3.5" /> 选择目录
                      </button>
                      {autoBackup.dirPath && (
                        <button
                          type="button"
                          onClick={() => void window.daybookDesktop?.openFolder?.(autoBackup.dirPath)}
                          className="rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                        >
                          打开
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-1.5">
                        <span className="text-[var(--ink-muted)]">备份频率</span>
                        <select
                          value={autoBackup.intervalHours}
                          onChange={(e) =>
                            void handleUpdateAutoBackup({ intervalHours: Number(e.target.value) })
                          }
                          className="rounded-lg border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-[var(--ink-primary)]"
                        >
                          <option value={6}>每 6 小时</option>
                          <option value={12}>每 12 小时</option>
                          <option value={24}>每 24 小时（推荐）</option>
                          <option value={72}>每 3 天</option>
                        </select>
                      </label>
                      <label className="inline-flex items-center gap-1.5">
                        <span className="text-[var(--ink-muted)]">滚动保留</span>
                        <select
                          value={autoBackup.keepCount}
                          onChange={(e) =>
                            void handleUpdateAutoBackup({ keepCount: Number(e.target.value) })
                          }
                          className="rounded-lg border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-[var(--ink-primary)]"
                        >
                          <option value={3}>最近 3 份</option>
                          <option value={7}>最近 7 份（推荐）</option>
                          <option value={14}>最近 14 份</option>
                          <option value={30}>最近 30 份</option>
                        </select>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoBackup.includeBlobs}
                          onChange={(e) =>
                            void handleUpdateAutoBackup({ includeBlobs: e.target.checked })
                          }
                          className="accent-[var(--accent)]"
                        />
                        <span className="text-[var(--ink-secondary)]">包含图片与语音</span>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border-warm)]/60">
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        {autoBackup.lastError ? (
                          <span className="text-[var(--rose)]">上次失败：{autoBackup.lastError}</span>
                        ) : autoBackup.lastBackupAt ? (
                          <span>
                            上次备份：{new Date(autoBackup.lastBackupAt).toLocaleString()} ·{' '}
                            {formatBytes(autoBackup.lastBackupBytes)}（含 {autoBackup.lastBlobCount} 个附件）
                          </span>
                        ) : (
                          <span>尚未执行过自动备份</span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={backupBusy || !autoBackup.dirPath}
                        onClick={() => void handleRunAutoBackupNow()}
                        className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent)] px-3 py-1.5 font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-40"
                      >
                        <RefreshCw className={`h-3 w-3 ${backupBusy ? 'animate-spin' : ''}`} />
                        立即备份一份
                      </button>
                    </div>
                  </div>
                )}

                {adapterKind === 'electron' && dataDirPath && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-2 text-[11px]">
                    <div className="min-w-0 flex-1 truncate text-[var(--ink-muted)]">
                      本地数据库目录：<span className="font-mono text-[var(--ink-secondary)]">{dataDirPath}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void window.daybookDesktop?.openDataDir?.()}
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 font-medium text-[var(--ink-primary)] hover:text-[var(--accent)]"
                    >
                      <FolderOpen className="h-3 w-3" /> 打开数据目录
                    </button>
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
