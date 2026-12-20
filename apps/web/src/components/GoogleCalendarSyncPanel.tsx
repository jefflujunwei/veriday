import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarSync,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Link2Off,
  RefreshCw,
} from 'lucide-react';
import type {
  AppSettings,
  GoogleCalendarPublicStatus,
  GoogleCalendarRemoteItem,
} from '@daybook/core';
import {
  disconnectGoogleCalendar,
  fetchGoogleCalendarStatus,
  listGoogleCalendars,
  saveGoogleCalendarSettings,
  startGoogleCalendarOAuth,
  triggerGoogleCalendarSyncNow,
} from '../sync/syncEngine';

interface GoogleCalendarSyncPanelProps {
  settings: AppSettings;
  showToast: (message: string) => void;
  onSyncCompleted?: () => Promise<void> | void;
}

export const GoogleCalendarSyncPanel: React.FC<GoogleCalendarSyncPanelProps> = ({
  settings,
  showToast,
  onSyncCompleted,
}) => {
  const [status, setStatus] = useState<GoogleCalendarPublicStatus | null>(null);
  const [calendars, setCalendars] = useState<GoogleCalendarRemoteItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState('');
  const [copiedUri, setCopiedUri] = useState(false);

  // Editable form state
  const [enabled, setEnabled] = useState(true);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [publicBaseUrl, setPublicBaseUrl] = useState('');
  const [dedicatedName, setDedicatedName] = useState('派序 Veriday');
  const [syncDirection, setSyncDirection] = useState<'bidirectional' | 'push_only'>('bidirectional');
  const [onlyPending, setOnlyPending] = useState(true);
  const [pullCalendarIds, setPullCalendarIds] = useState<string[]>([]);
  const [horizonDays, setHorizonDays] = useState(60);
  const [pollIntervalMinutes, setPollIntervalMinutes] = useState(2);

  const serverUrl = settings.syncServerUrl.trim();
  const authToken = settings.syncAuthToken.trim();
  const serverConfigured = Boolean(serverUrl);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const applyStatus = useCallback((st: GoogleCalendarPublicStatus) => {
    setStatus(st);
    setEnabled(st.settings.enabled);
    setClientId(st.settings.clientId);
    setClientSecret('');
    setPublicBaseUrl(
      st.settings.publicBaseUrl ||
        (typeof window !== 'undefined' && window.location.protocol.startsWith('http')
          ? window.location.origin
          : serverUrl),
    );
    setDedicatedName(st.settings.dedicatedCalendarName || '派序 Veriday');
    setSyncDirection(st.settings.syncDirection || 'bidirectional');
    setOnlyPending(st.settings.onlyPending ?? true);
    setPullCalendarIds(st.settings.pullCalendarIds ?? []);
    setHorizonDays(st.settings.horizonDays || 60);
    setPollIntervalMinutes(st.settings.pollIntervalMinutes || 2);
  }, [serverUrl]);

  const loadStatus = useCallback(async () => {
    if (!serverConfigured) return;
    setLoading(true);
    try {
      const curSettings = settingsRef.current;
      const st = await fetchGoogleCalendarStatus(curSettings);
      applyStatus(st);
      setNotice('');
      if (st.connected) {
        const list = await listGoogleCalendars(curSettings).catch(() => []);
        setCalendars(list);
      } else {
        setCalendars([]);
      }
    } catch (err) {
      setNotice(`获取 Google Calendar 状态失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  }, [applyStatus, serverConfigured, serverUrl, authToken]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  // Listen for OAuth popup completion postMessage
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.data && typeof e.data === 'object' && (e.data as { type?: string }).type === 'veriday-gcal-connected') {
        showToast('✓ Google Calendar 授权成功，正在执行首次双向同步...');
        void loadStatus().then(() => onSyncCompleted?.());
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [loadStatus, onSyncCompleted, showToast]);

  const handleSave = async (quiet = false): Promise<GoogleCalendarPublicStatus | null> => {
    if (!serverConfigured) return null;
    setBusy(true);
    try {
      const saved = await saveGoogleCalendarSettings(settings, {
        enabled,
        clientId: clientId.trim(),
        ...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
        publicBaseUrl: publicBaseUrl.trim(),
        dedicatedCalendarName: dedicatedName.trim() || '派序 Veriday',
        syncDirection,
        onlyPending,
        pullCalendarIds,
        horizonDays,
        pollIntervalMinutes,
      });
      applyStatus(saved);
      if (!quiet) {
        setNotice('✓ Google Calendar 同步配置已保存到 VPS');
        showToast('✓ Google Calendar 同步配置已保存');
      }
      return saved;
    } catch (err) {
      setNotice(`保存配置失败：${err instanceof Error ? err.message : String(err)}`);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleAuthorize = async () => {
    const saved = await handleSave(true);
    if (!saved) return;
    setBusy(true);
    try {
      const res = await startGoogleCalendarOAuth(settings);
      if (res.authUrl) {
        const popup = window.open(res.authUrl, 'veriday-gcal-oauth', 'width=560,height=720');
        if (!popup) {
          window.location.href = res.authUrl;
        } else {
          setNotice('已打开 Google 授权窗口，完成授权后会自动回填连接状态...');
        }
      }
    } catch (err) {
      setNotice(`启动授权失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    setNotice('正在执行 Veriday ↔ Google Calendar 双向同步...');
    try {
      const report = await triggerGoogleCalendarSyncNow(settings);
      if (report.ok) {
        const summary = `推送 +${report.pushedCreated}/改${report.pushedUpdated}/删${report.pushedDeleted}，拉回 +${report.pulledCreated}/改${report.pulledUpdated}/删${report.pulledDeleted}`;
        setNotice(`✓ 双向同步完成：${summary}`);
        showToast(`✓ Google Calendar 同步完成（${summary}）`);
        await loadStatus();
        await onSyncCompleted?.();
      } else {
        setNotice(`同步失败：${report.error ?? '未知错误'}`);
      }
    } catch (err) {
      setNotice(`同步请求异常：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      const st = await disconnectGoogleCalendar(settings, false);
      applyStatus(st);
      setCalendars([]);
      setNotice('已断开 Google Calendar 连接（已同步到 Google 的日程不会被删除）');
      showToast('已断开 Google Calendar 授权');
    } catch (err) {
      setNotice(`断开失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const togglePullCalendar = (calId: string) => {
    setPullCalendarIds((prev) =>
      prev.includes(calId) ? prev.filter((id) => id !== calId) : [...prev, calId],
    );
  };

  const redirectUri =
    status?.redirectUri ||
    `${(publicBaseUrl || settings.syncServerUrl || '').replace(/\/+$/, '')}/api/gcal/oauth/callback`;

  const copyRedirectUri = () => {
    if (!redirectUri) return;
    void navigator.clipboard?.writeText(redirectUri).then(() => {
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 1800);
    });
  };

  if (!serverConfigured) {
    return (
      <section className="rounded-2xl border border-[var(--border-warm)] bg-[var(--bg-paper)] p-4 text-xs text-[var(--ink-muted)]">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--ink-primary)] mb-1">
          <CalendarSync className="h-4 w-4 text-[var(--accent)]" />
          Google Calendar 双向同步（VPS 服务端驱动）
        </div>
        请先在上方填写并连接你的 VPS 同步服务端地址与令牌，然后即可在这里授权绑定 Google Calendar。
      </section>
    );
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--ink-primary)]">
          <CalendarSync className="h-4 w-4 text-[var(--accent)]" />
          Google Calendar 双向同步（VPS 7×24 云端驱动）
        </h3>
        <div className="flex items-center gap-2 text-xs">
          <span
            className={`rounded-full px-2.5 py-0.5 font-medium ${
              status?.connected
                ? 'bg-[var(--sage-soft)] text-[var(--sage)]'
                : 'bg-[var(--bg-subtle)] text-[var(--ink-muted)]'
            }`}
          >
            {loading
              ? '检查中...'
              : status?.connected
                ? `已连接 · ${status.settings.connectedEmail || 'Google'}`
                : '未连接'}
          </span>
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--ink-secondary)]">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            启用
          </label>
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
        在你的 VPS 服务端直接与 Google Calendar API 双向同步：Veriday 的待办任务（含中国法定工作日与农历周期未来滚动实例）会自动写入专属子日历
        「<b>{dedicatedName || '派序 Veriday'}</b>」，不弄乱主日历；其他 Agent 或手机在 Google Calendar 新建/改期的日程也会自动回写到 Veriday。
      </p>

      {/* Connected summary bar */}
      {status?.connected && (
        <div className="rounded-2xl border border-[var(--sage)]/35 bg-[var(--sage-soft)]/35 p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="font-semibold text-[var(--ink-primary)]">
                专属写入日历：{status.settings.dedicatedCalendarName || '派序 Veriday'}
              </div>
              <div className="text-[11px] text-[var(--ink-secondary)]">
                已关联事件 {status.linkedCount} 条
                {status.settings.lastSyncedAt
                  ? ` · 上次同步 ${new Date(status.settings.lastSyncedAt).toLocaleString()}`
                  : ' · 尚未完成首次同步'}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={syncing || busy}
                onClick={() => void handleSyncNow()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--sage)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? '同步中...' : '立即双向同步'}
              </button>
              <button
                type="button"
                disabled={busy || syncing}
                onClick={() => void handleDisconnect()}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--ink-secondary)] hover:text-[var(--rose)]"
              >
                <Link2Off className="h-3.5 w-3.5" />
                断开
              </button>
            </div>
          </div>

          {status.settings.lastError && (
            <div className="rounded-xl bg-[var(--rose-soft)]/70 px-2.5 py-1.5 text-[11px] text-[var(--rose)]">
              最近一次同步报错：{status.settings.lastError}
            </div>
          )}

          {/* Extra calendars to pull into Veriday (e.g. primary work calendar or Agent calendar) */}
          {syncDirection === 'bidirectional' && calendars.length > 0 && (
            <div className="pt-1.5 border-t border-[var(--border-warm)]/60 space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--ink-secondary)]">
                同时把以下 Google 日历的新建/修改事件反向拉入 Veriday（专属子日历默认已双向开启）：
              </div>
              <div className="flex flex-wrap gap-1.5">
                {calendars
                  .filter((c) => c.id !== status.settings.dedicatedCalendarId)
                  .map((cal) => {
                    const checked = pullCalendarIds.includes(cal.id) || (cal.primary && pullCalendarIds.includes('primary'));
                    return (
                      <label
                        key={cal.id}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] cursor-pointer transition ${
                          checked
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]/70 text-[var(--ink-primary)] font-medium'
                            : 'border-[var(--border-warm)] bg-[var(--bg-card)] text-[var(--ink-secondary)]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePullCalendar(cal.id)}
                          className="accent-[var(--accent)]"
                        />
                        {cal.backgroundColor && (
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: cal.backgroundColor }}
                          />
                        )}
                        <span>
                          {cal.summary}
                          {cal.primary ? '（主日历）' : ''}
                        </span>
                      </label>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sync behavior options */}
      <div className="rounded-2xl border border-[var(--border-warm)] bg-[var(--bg-paper)] p-3.5 space-y-3 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-[var(--ink-muted)]">专属子日历名称</span>
            <input
              type="text"
              value={dedicatedName}
              onChange={(e) => setDedicatedName(e.target.value)}
              placeholder="派序 Veriday"
              className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[var(--ink-muted)]">同步方向</span>
            <select
              value={syncDirection}
              onChange={(e) => setSyncDirection(e.target.value as 'bidirectional' | 'push_only')}
              className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
            >
              <option value="bidirectional">双向同步（推荐：支持 Agent 反向写回）</option>
              <option value="push_only">仅单向推送（Veriday → Google）</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--ink-primary)]">
            <input
              type="checkbox"
              checked={onlyPending}
              onChange={(e) => setOnlyPending(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            只保留待办（任务标记完成后自动从 Google 日历移除）
          </label>
          <label className="inline-flex items-center gap-1.5 text-[var(--ink-secondary)]">
            <span>周期展开</span>
            <input
              type="number"
              min={14}
              max={180}
              value={horizonDays}
              onChange={(e) => setHorizonDays(Number(e.target.value) || 60)}
              className="w-16 rounded-lg border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-center text-xs"
            />
            <span>天</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-[var(--ink-secondary)]">
            <span>后台轮询</span>
            <input
              type="number"
              min={1}
              max={60}
              value={pollIntervalMinutes}
              onChange={(e) => setPollIntervalMinutes(Number(e.target.value) || 2)}
              className="w-14 rounded-lg border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1 text-center text-xs"
            />
            <span>分钟</span>
          </label>
        </div>

        {/* OAuth Credentials */}
        <div className="pt-2 border-t border-[var(--border-warm)]/70 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-[var(--ink-primary)]">
              Google Cloud OAuth 2.0 凭证
              {status?.settings.envManagedCredentials && (
                <span className="ml-1.5 rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] text-[var(--ink-secondary)]">
                  已由 VPS .env 托管
                </span>
              )}
            </span>
            <a
              href="https://console.cloud.google.com/apis/credentials"
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] hover:underline"
            >
              打开 Google Cloud Console <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="rounded-xl bg-[var(--bg-subtle)]/65 px-2.5 py-2 space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-[var(--ink-secondary)]">
                OAuth 已获授权的重定向 URI（复制到 Google Cloud 网页应用凭证里）：
              </span>
              <button
                type="button"
                onClick={copyRedirectUri}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-card)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-primary)] hover:text-[var(--accent)]"
              >
                {copiedUri ? <Check className="h-3 w-3 text-[var(--sage)]" /> : <Copy className="h-3 w-3" />}
                {copiedUri ? '已复制' : '复制'}
              </button>
            </div>
            <code className="block break-all font-mono text-[11px] text-[var(--ink-primary)]">
              {redirectUri}
            </code>
          </div>

          {!status?.settings.envManagedCredentials && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[var(--ink-muted)]">OAuth Client ID</span>
                <input
                  type="text"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="xxxx.apps.googleusercontent.com"
                  className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--ink-muted)]">
                  OAuth Client Secret{status?.settings.hasClientSecret ? '（已保存，留空则保持不变）' : ''}
                </span>
                <input
                  type="password"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  placeholder={status?.settings.hasClientSecret ? '••••••••（留空不变）' : 'GOCSPX-...'}
                  className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </label>
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-[var(--ink-muted)]">VPS 公网访问地址（用于生成 OAuth 回调）</span>
            <input
              type="url"
              value={publicBaseUrl}
              onChange={(e) => setPublicBaseUrl(e.target.value)}
              placeholder="https://veriday.daoyaotu.cn"
              className="w-full rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={busy || syncing}
            onClick={() => void handleSave(false)}
            className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
          >
            保存配置
          </button>
          <button
            type="button"
            disabled={busy || syncing}
            onClick={() => void handleAuthorize()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            <Link2 className="h-3.5 w-3.5" />
            {status?.connected ? '重新授权 Google 账号' : '连接并授权 Google Calendar'}
          </button>
          {notice && <span className="text-xs text-[var(--ink-secondary)]">{notice}</span>}
        </div>
      </div>
    </section>
  );
};
