import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Cloud,
  Download,
  Palette,
  Plus,
  RefreshCw,
  Send,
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
  DEFAULT_WEBHOOK_SETTINGS,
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
import { LanSyncPairPanel } from './LanSyncPairPanel';
import { useDayBook } from '../store/DayBookContext';
import {
  fetchServerWebhookSettings,
  saveServerWebhookSettings,
  triggerServerWebhookTest,
} from '../sync/syncEngine';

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
    updateSettings,
    triggerSyncNow,
    upsertStatus,
    deleteStatus,
    upsertArea,
    deleteArea,
    getAreaCardSurface,
    showToast,
    exportBackupJson,
    importBackupJson,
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
  const [newStatusName, setNewStatusName] = useState('');
  const [newStatusGroup, setNewStatusGroup] = useState<StatusGroup>('active');
  const [newStatusColor, setNewStatusColor] = useState<string>('#0E8B67');
  const [backupNotice, setBackupNotice] = useState('');
  const importRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setServerUrl(settings.syncServerUrl);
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
    const next = {
      ...settings,
      syncServerUrl: serverUrl.trim(),
      syncAuthToken: authToken.trim(),
      deviceName: deviceName.trim() || '我的设备',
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

  const handleExport = () => {
    const json = exportBackupJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `veriday-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupNotice('已导出完整本地 JSON 备份');
  };

  const handleImport = async (file: File) => {
    try {
      const text = await file.text();
      await importBackupJson(text);
      setBackupNotice('备份恢复成功！');
    } catch (err) {
      setBackupNotice(`导入失败：${err instanceof Error ? err.message : String(err)}`);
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
              当前存储引擎：{adapterKind === 'electron' ? 'Windows 本地 SQLite' : adapterKind === 'capacitor' ? 'Android 本地存储 + 桌面小组件' : '浏览器 IndexedDB 本地缓存'}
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
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void saveSyncConfig()}
                    disabled={syncState === 'syncing'}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncState === 'syncing' ? 'animate-spin' : ''}`} />
                    保存并立即同步
                  </button>
                  {settings.lastSyncedAt && (
                    <span className="text-xs text-[var(--ink-muted)]">
                      上次同步：{new Date(settings.lastSyncedAt).toLocaleString()} (seq #{settings.lastServerSeq})
                    </span>
                  )}
                </div>
              </section>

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
                  <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                    领域 Areas（单选归属，决定卡片底色）
                  </h3>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    点击任意已有领域即可调整颜色或改名
                  </span>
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
                      }}
                      className="rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] transition"
                    >
                      添加领域
                    </button>
                  </div>
                  <AreaColorPalette
                    selectedColor={newAreaPalette.color}
                    onSelect={setNewAreaPalette}
                    compact
                  />
                </div>
              </section>

              <hr className="border-[var(--border-warm)]" />

              {/* Statuses */}
              <section className="space-y-3">
                <h3 className="text-sm font-semibold text-[var(--ink-primary)]">状态流管理</h3>
                <div className="space-y-1.5">
                  {activeStatuses.map((st) => (
                    <div
                      key={st.id}
                      className="flex items-center justify-between rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: st.color }} />
                        <span className="font-medium text-[var(--ink-primary)]">{st.name}</span>
                        <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)]">
                          {st.groupType === 'todo' ? '未开始组' : st.groupType === 'active' ? '进行中组' : '已结束组'}
                        </span>
                      </div>
                      {!st.isSystem ? (
                        <button
                          type="button"
                          onClick={() => void deleteStatus(st)}
                          className="text-[var(--ink-muted)] hover:text-[var(--rose)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <span className="text-[11px] text-[var(--ink-muted)]">系统内置</span>
                      )}
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <input
                    type="text"
                    value={newStatusName}
                    onChange={(e) => setNewStatusName(e.target.value)}
                    placeholder="新增状态（如：等待验收）"
                    className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-1.5"
                  />
                  <select
                    value={newStatusGroup}
                    onChange={(e) => setNewStatusGroup(e.target.value as StatusGroup)}
                    className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-2.5 py-1.5"
                  >
                    <option value="todo">归属：未开始</option>
                    <option value="active">归属：进行中</option>
                    <option value="done">归属：已结束</option>
                  </select>
                  <input
                    type="color"
                    value={newStatusColor}
                    onChange={(e) => setNewStatusColor(e.target.value)}
                    className="h-7 w-8 cursor-pointer rounded border-0 bg-transparent"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newStatusName.trim()) return;
                      void upsertStatus({
                        name: newStatusName,
                        groupType: newStatusGroup,
                        color: newStatusColor,
                      });
                      setNewStatusName('');
                    }}
                    className="rounded-xl bg-[var(--accent)] px-3 py-1.5 font-medium text-white"
                  >
                    添加状态
                  </button>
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
                  <h3 className="text-sm font-semibold text-[var(--ink-primary)]">Windows 全局速记快捷键</h3>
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

              <section className="space-y-2.5">
                <h3 className="text-sm font-semibold text-[var(--ink-primary)]">数据自主与本地备份</h3>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={handleExport}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2 font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Download className="h-3.5 w-3.5" /> 导出完整 JSON 备份
                  </button>
                  <button
                    type="button"
                    onClick={() => importRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2 font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                  >
                    <Upload className="h-3.5 w-3.5" /> 从 JSON 恢复
                  </button>
                  <input
                    ref={importRef}
                    type="file"
                    accept="application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImport(f);
                      e.target.value = '';
                    }}
                  />
                </div>
                {backupNotice && <p className="text-xs text-[var(--sage)]">{backupNotice}</p>}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
