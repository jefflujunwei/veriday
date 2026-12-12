import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Cloud,
  Download,
  Palette,
  Plus,
  RefreshCw,
  Send,
  Tag as TagIcon,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  APP_VERSION,
  AREA_COLOR_PRESETS,
  DEFAULT_WEBHOOK_SETTINGS,
  newId,
  type StatusGroup,
  type ThemeMode,
  type WebhookChannel,
  type WebhookSettings,
} from '@daybook/core';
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
    adapterKind,
    settings,
    activeStatuses,
    activeAreas,
    syncState,
    syncMessage,
    updateSettings,
    triggerSyncNow,
    upsertStatus,
    deleteStatus,
    upsertArea,
    deleteArea,
    exportBackupJson,
    importBackupJson,
  } = useDayBook();

  const [tab, setTab] = useState<'sync' | 'taxonomy' | 'appearance'>('sync');
  const [serverUrl, setServerUrl] = useState(settings.syncServerUrl);
  const [authToken, setAuthToken] = useState(settings.syncAuthToken);
  const [deviceName, setDeviceName] = useState(settings.deviceName);
  const [shortcut, setShortcut] = useState(settings.quickAddShortcut);

  const [webhook, setWebhook] = useState<WebhookSettings>(DEFAULT_WEBHOOK_SETTINGS);
  const [webhookStatus, setWebhookStatus] = useState<string>('');
  const [newAreaName, setNewAreaName] = useState('');
  const [newAreaPresetIdx, setNewAreaPresetIdx] = useState(0);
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
        <div className="flex gap-1 border-b border-[var(--border-warm)] bg-[var(--bg-sidebar)] px-6 py-2 text-xs">
          {[
            { id: 'sync', label: '私有同步 & 机器人推送', icon: Cloud },
            { id: 'taxonomy', label: '领域底色与状态流', icon: TagIcon },
            { id: 'appearance', label: '外观、快捷键与备份', icon: Palette },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as 'sync' | 'taxonomy' | 'appearance')}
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

          {tab === 'taxonomy' && (
            <div className="space-y-6">
              {/* Areas */}
              <section className="space-y-3">
                <h3 className="text-sm font-semibold text-[var(--ink-primary)]">
                  领域 Areas（单选归属，决定日历卡片底色）
                </h3>
                <div className="flex flex-wrap gap-2">
                  {activeAreas.map((area) => (
                    <span
                      key={area.id}
                      className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium"
                      style={{
                        backgroundColor: area.cardBgLight,
                        borderColor: `${area.color}40`,
                        color: area.color,
                      }}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: area.color }} />
                      {area.name}
                      <button
                        type="button"
                        onClick={() => void deleteArea(area)}
                        className="opacity-60 hover:opacity-100"
                        title="删除领域"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newAreaName}
                    onChange={(e) => setNewAreaName(e.target.value)}
                    placeholder="新领域名（如：副业、旅行）"
                    className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-paper)] px-3 py-1.5 text-xs"
                  />
                  <div className="flex items-center gap-1">
                    {AREA_COLOR_PRESETS.map((p, idx) => (
                      <button
                        key={p.name}
                        type="button"
                        title={p.name}
                        onClick={() => setNewAreaPresetIdx(idx)}
                        className={`h-5 w-5 rounded-full border-2 transition ${
                          newAreaPresetIdx === idx ? 'ring-2 ring-offset-1 ring-[var(--ink-primary)]' : ''
                        }`}
                        style={{ backgroundColor: p.cardBgLight, borderColor: p.color }}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!newAreaName.trim()) return;
                      const preset = AREA_COLOR_PRESETS[newAreaPresetIdx] ?? AREA_COLOR_PRESETS[0];
                      void upsertArea({
                        name: newAreaName,
                        color: preset.color,
                        cardBgLight: preset.cardBgLight,
                        cardBgDark: preset.cardBgDark,
                      });
                      setNewAreaName('');
                    }}
                    className="rounded-xl bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white"
                  >
                    添加领域
                  </button>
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
