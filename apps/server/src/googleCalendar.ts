import crypto from 'node:crypto';
import {
  STATUS_IDS,
  addDays,
  applyMoveToRecurrence,
  applySkipToRecurrence,
  expandOccurrencesInRange,
  getNextPendingOccurrenceDate,
  isItemDone,
  newId,
  nowIso,
  type GoogleCalendarPublicStatus,
  type GoogleCalendarRemoteItem,
  type GoogleCalendarSettings,
  type GoogleCalendarSyncReport,
  type Item,
} from '@daybook/core';
import type { DayBookServerDb, GCalLinkRecord, GCalTokens } from './db.js';

export interface ServerGCalEnvConfig {
  clientId?: string;
  clientSecret?: string;
  publicBaseUrl?: string;
}

interface GoogleEventDateTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

interface GoogleCalendarEvent {
  id?: string;
  etag?: string;
  status?: 'confirmed' | 'tentative' | 'cancelled';
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  updated?: string;
  start?: GoogleEventDateTime;
  end?: GoogleEventDateTime;
  extendedProperties?: {
    private?: Record<string, string>;
    shared?: Record<string, string>;
  };
}

interface GoogleEventListResponse {
  items?: GoogleCalendarEvent[];
  nextPageToken?: string;
  nextSyncToken?: string;
}

interface GoogleCalendarListResponse {
  items?: Array<{
    id: string;
    summary?: string;
    primary?: boolean;
    accessRole?: string;
    backgroundColor?: string;
    timeZone?: string;
    deleted?: boolean;
  }>;
}

const GOOGLE_AUTH_BASE = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const GOOGLE_CAL_API = 'https://www.googleapis.com/calendar/v3';
const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

function stripTrailingSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function hashPayload(input: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 24);
}

function getZonedToday(timezone: string, now = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone || 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '01';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function extractLocalDateFromIso(dateTime: string, timezone: string): string {
  const dt = new Date(dateTime);
  if (Number.isNaN(dt.getTime())) {
    return dateTime.slice(0, 10);
  }
  return getZonedToday(timezone, dt);
}

function extractHHMMFromIso(dateTime: string, timezone: string): string | null {
  const dt = new Date(dateTime);
  if (Number.isNaN(dt.getTime())) return null;
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone || 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(dt);
  const h = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const m = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${h === '24' ? '00' : h}:${m}`;
}

/**
 * Shifts an RFC3339 timestamp to targetDate (YYYY-MM-DD) while preserving its original time-of-day
 * and timezone offset (so dragging a timed Google meeting in Veriday keeps e.g. 10:00-11:00 intact).
 */
function shiftDateTimePreservingClock(
  originalIso: string,
  targetDate: string,
  fallbackDurationMs?: number,
  referenceStartIso?: string,
): string {
  const match = /^(\d{4}-\d{2}-\d{2})(T.*)$/.exec(originalIso.trim());
  if (match) {
    return `${targetDate}${match[2]}`;
  }
  if (referenceStartIso && fallbackDurationMs !== undefined) {
    const startMs = Date.parse(referenceStartIso);
    if (!Number.isNaN(startMs)) {
      return new Date(startMs + fallbackDurationMs).toISOString();
    }
  }
  return `${targetDate}T09:00:00+08:00`;
}

function stripTimePrefix(title: string): string {
  return title.replace(/^\[(\d{2}:\d{2}(?:-\d{2}:\d{2})?)\]\s*/, '').trim();
}

function buildVeridayDescription(
  item: Item,
  areaName: string | null,
  projectName: string | null,
  statusName: string,
  isRecurringInstance: boolean,
): string {
  const metaLines: string[] = [];
  if (areaName) metaLines.push(`领域：${areaName}`);
  if (projectName) metaLines.push(`项目：${projectName}`);
  metaLines.push(`状态：${statusName}`);
  if (item.assignee) metaLines.push(`交办人：${item.assignee}`);
  if (item.priority !== 'none') {
    const pMap: Record<string, string> = { high: '高', medium: '中', low: '低' };
    metaLines.push(`优先级：${pMap[item.priority] ?? item.priority}`);
  }
  if (isRecurringInstance) metaLines.push('来源：派序周期实例');

  const body = (item.notesMd ?? '').trim();
  const header = `[派序 Veriday] ${metaLines.join(' · ')}`;
  return body ? `${body}\n\n---\n${header}` : header;
}

function stripVeridayFooterFromDescription(description: string | undefined): string {
  const raw = (description ?? '').trim();
  if (!raw) return '';
  if (raw.startsWith('[派序 Veriday]')) return '';
  const idx = raw.lastIndexOf('\n\n---\n[派序 Veriday]');
  if (idx >= 0) return raw.slice(0, idx).trim();
  return raw;
}

export class GoogleCalendarBridge {
  private syncing = false;
  private debouncePushTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPollAtMs = 0;

  constructor(
    private readonly db: DayBookServerDb,
    private readonly authSecret: string,
    private readonly envConfig: ServerGCalEnvConfig = {},
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private getEffectiveCredentials(): {
    clientId: string;
    clientSecret: string;
    envManaged: boolean;
  } {
    const saved = this.db.getGCalSettings();
    const envId = (this.envConfig.clientId ?? '').trim();
    const envSecret = (this.envConfig.clientSecret ?? '').trim();
    const envManaged = Boolean(envId && envSecret);
    return {
      clientId: envId || saved.clientId.trim(),
      clientSecret: envSecret || saved.clientSecret.trim(),
      envManaged,
    };
  }

  getRedirectUri(requestOrigin?: string): string {
    const saved = this.db.getGCalSettings();
    const base = stripTrailingSlash(
      this.envConfig.publicBaseUrl || saved.publicBaseUrl || requestOrigin || '',
    );
    if (!base) return '/api/gcal/oauth/callback';
    return `${base}/api/gcal/oauth/callback`;
  }

  getPublicStatus(requestOrigin?: string): GoogleCalendarPublicStatus {
    const saved = this.db.getGCalSettings();
    const creds = this.getEffectiveCredentials();
    const tokens = this.db.getGCalTokens();
    const { clientSecret: _omitted, ...safeSettings } = saved;
    return {
      settings: {
        ...safeSettings,
        clientId: creds.clientId,
        publicBaseUrl:
          stripTrailingSlash(this.envConfig.publicBaseUrl || saved.publicBaseUrl || requestOrigin || ''),
        hasClientSecret: Boolean(creds.clientSecret),
        envManagedCredentials: creds.envManaged,
      },
      connected: Boolean(tokens?.refreshToken),
      redirectUri: this.getRedirectUri(requestOrigin),
      linkedCount: this.db.listGCalLinks().length,
      syncing: this.syncing,
    };
  }

  updateSettings(
    patch: Partial<GoogleCalendarSettings>,
    requestOrigin?: string,
  ): GoogleCalendarPublicStatus {
    const cur = this.db.getGCalSettings();
    const next: GoogleCalendarSettings = {
      ...cur,
      ...patch,
      clientId:
        patch.clientId !== undefined ? patch.clientId.trim() : cur.clientId,
      // Keep existing clientSecret if caller passed empty string / omitted
      clientSecret:
        patch.clientSecret !== undefined && patch.clientSecret.trim()
          ? patch.clientSecret.trim()
          : cur.clientSecret,
      publicBaseUrl:
        patch.publicBaseUrl !== undefined
          ? stripTrailingSlash(patch.publicBaseUrl)
          : cur.publicBaseUrl,
      dedicatedCalendarName:
        patch.dedicatedCalendarName !== undefined
          ? patch.dedicatedCalendarName.trim() || '派序 Veriday'
          : cur.dedicatedCalendarName,
      pullCalendarIds: Array.isArray(patch.pullCalendarIds)
        ? Array.from(new Set(patch.pullCalendarIds.map((x) => String(x).trim()).filter(Boolean)))
        : cur.pullCalendarIds,
      horizonDays:
        typeof patch.horizonDays === 'number' && Number.isFinite(patch.horizonDays)
          ? Math.max(14, Math.min(180, Math.round(patch.horizonDays)))
          : cur.horizonDays,
      pollIntervalMinutes:
        typeof patch.pollIntervalMinutes === 'number' && Number.isFinite(patch.pollIntervalMinutes)
          ? Math.max(1, Math.min(60, Math.round(patch.pollIntervalMinutes)))
          : cur.pollIntervalMinutes,
    };
    this.db.saveGCalSettings(next);
    return this.getPublicStatus(requestOrigin);
  }

  private getStateSecret(): string {
    return this.authSecret || 'veriday-local-gcal-state-secret';
  }

  private signState(payload: { ts: number; redirectUri: string }): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.getStateSecret())
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  private verifyState(state: string): { ts: number; redirectUri: string } | null {
    const dot = state.indexOf('.');
    if (dot <= 0) return null;
    const encoded = state.slice(0, dot);
    const sig = state.slice(dot + 1);
    const expected = crypto
      .createHmac('sha256', this.getStateSecret())
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as {
        ts: number;
        redirectUri: string;
      };
      // Valid for 15 minutes
      if (!parsed?.ts || Date.now() - parsed.ts > 15 * 60_000) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  buildAuthUrl(requestOrigin?: string): { authUrl: string; redirectUri: string } {
    const creds = this.getEffectiveCredentials();
    if (!creds.clientId || !creds.clientSecret) {
      throw new Error('请先填写 Google OAuth Client ID 和 Client Secret');
    }
    const redirectUri = this.getRedirectUri(requestOrigin);
    if (!redirectUri.startsWith('http://') && !redirectUri.startsWith('https://')) {
      throw new Error('请填写公网访问地址（例如 https://veriday.daoyaotu.cn）');
    }
    const state = this.signState({ ts: Date.now(), redirectUri });
    const params = new URLSearchParams({
      client_id: creds.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: GOOGLE_SCOPES,
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
    });
    return {
      authUrl: `${GOOGLE_AUTH_BASE}?${params.toString()}`,
      redirectUri,
    };
  }

  async handleOAuthCallback(code: string, state: string): Promise<{
    email: string;
    dedicatedCalendarId: string;
    dedicatedCalendarName: string;
  }> {
    const verified = this.verifyState(state);
    if (!verified) {
      throw new Error('授权状态已过期或签名无效，请回到派序设置页重新点击授权');
    }
    const creds = this.getEffectiveCredentials();
    if (!creds.clientId || !creds.clientSecret) {
      throw new Error('服务端缺少 Google OAuth 凭证');
    }

    const body = new URLSearchParams({
      code,
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: verified.redirectUri,
      grant_type: 'authorization_code',
    });

    const tokenRes = await this.fetchImpl(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
      error_description?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(
        `Google 换取 Token 失败: ${tokenJson.error_description ?? tokenJson.error ?? `HTTP ${tokenRes.status}`}`,
      );
    }

    const prevTokens = this.db.getGCalTokens();
    const refreshToken = tokenJson.refresh_token || prevTokens?.refreshToken || '';
    if (!refreshToken) {
      throw new Error('Google 未返回 Refresh Token，请取消旧授权后重新授权');
    }

    const tokens: GCalTokens = {
      accessToken: tokenJson.access_token,
      refreshToken,
      expiresAt: Date.now() + Math.max(60, Number(tokenJson.expires_in ?? 3600) - 60) * 1000,
      scope: tokenJson.scope,
    };
    this.db.saveGCalTokens(tokens);

    // Fetch connected Google account email
    let email = '';
    try {
      const uiRes = await this.fetchImpl(GOOGLE_USERINFO_URL, {
        headers: { Authorization: `Bearer ${tokens.accessToken}` },
      });
      if (uiRes.ok) {
        const ui = (await uiRes.json()) as { email?: string };
        email = ui.email ?? '';
      }
    } catch {
      // ignore email lookup failure
    }

    const settings = this.db.getGCalSettings();
    settings.connectedEmail = email || settings.connectedEmail;
    settings.enabled = true;
    settings.lastError = '';
    this.db.saveGCalSettings(settings);

    // Ensure dedicated calendar exists right away
    const dedicated = await this.ensureDedicatedCalendar();
    // Kick off initial background sync
    this.scheduleBackgroundSync(500);
    return {
      email: settings.connectedEmail,
      dedicatedCalendarId: dedicated.id,
      dedicatedCalendarName: dedicated.summary,
    };
  }

  disconnect(clearLinks = false): void {
    this.db.saveGCalTokens(null);
    const settings = this.db.getGCalSettings();
    settings.connectedEmail = '';
    settings.lastError = '';
    if (clearLinks) {
      settings.dedicatedCalendarId = '';
      this.db.clearAllGCalLinks();
    }
    this.db.saveGCalSettings(settings);
  }

  private async getValidAccessToken(): Promise<string> {
    const tokens = this.db.getGCalTokens();
    if (!tokens?.refreshToken) {
      throw new Error('尚未连接 Google Calendar 账号');
    }
    if (tokens.accessToken && tokens.expiresAt > Date.now() + 30_000) {
      return tokens.accessToken;
    }

    const creds = this.getEffectiveCredentials();
    if (!creds.clientId || !creds.clientSecret) {
      throw new Error('Google OAuth Client ID / Secret 未配置');
    }

    const body = new URLSearchParams({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      refresh_token: tokens.refreshToken,
      grant_type: 'refresh_token',
    });

    const res = await this.fetchImpl(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const json = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };
    if (!res.ok || !json.access_token) {
      throw new Error(
        `刷新 Google Token 失败: ${json.error_description ?? json.error ?? `HTTP ${res.status}`}`,
      );
    }

    const updated: GCalTokens = {
      ...tokens,
      accessToken: json.access_token,
      expiresAt: Date.now() + Math.max(60, Number(json.expires_in ?? 3600) - 60) * 1000,
    };
    this.db.saveGCalTokens(updated);
    return updated.accessToken;
  }

  private async gcalRequest<T>(
    method: string,
    pathAndQuery: string,
    body?: unknown,
  ): Promise<{ status: number; data: T | null }> {
    const token = await this.getValidAccessToken();
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await this.fetchImpl(`${GOOGLE_CAL_API}${pathAndQuery}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (res.status === 204 || res.status === 410 || res.status === 404) {
      return { status: res.status, data: null };
    }
    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as T & { error?: { message?: string } }) : null;
    if (!res.ok) {
      const msg =
        (parsed as { error?: { message?: string } } | null)?.error?.message ??
        `Google Calendar API HTTP ${res.status}`;
      throw new Error(msg);
    }
    return { status: res.status, data: parsed };
  }

  async listRemoteCalendars(): Promise<GoogleCalendarRemoteItem[]> {
    const res = await this.gcalRequest<GoogleCalendarListResponse>(
      'GET',
      '/users/me/calendarList?minAccessRole=reader',
    );
    return (res.data?.items ?? [])
      .filter((c) => !c.deleted)
      .map((c) => ({
        id: c.id,
        summary: c.summary || c.id,
        primary: Boolean(c.primary),
        accessRole: c.accessRole,
        backgroundColor: c.backgroundColor,
        timeZone: c.timeZone,
      }));
  }

  async ensureDedicatedCalendar(): Promise<{ id: string; summary: string }> {
    const settings = this.db.getGCalSettings();
    const calendars = await this.listRemoteCalendars();

    if (settings.dedicatedCalendarId) {
      const existing = calendars.find((c) => c.id === settings.dedicatedCalendarId);
      if (existing) {
        return { id: existing.id, summary: existing.summary };
      }
    }

    const desiredName = settings.dedicatedCalendarName.trim() || '派序 Veriday';
    const byName = calendars.find(
      (c) => !c.primary && c.accessRole === 'owner' && c.summary.trim() === desiredName,
    );
    if (byName) {
      settings.dedicatedCalendarId = byName.id;
      this.db.saveGCalSettings(settings);
      return { id: byName.id, summary: byName.summary };
    }

    // Create a clean dedicated secondary calendar so primary calendar stays uncluttered
    const created = await this.gcalRequest<{ id: string; summary: string }>(
      'POST',
      '/calendars',
      {
        summary: desiredName,
        description: '派序 veriday 双向同步专属待办日历（自动维护未完成任务，供个人与 AI Agent 读取）',
        timeZone: settings.timezone || 'Asia/Shanghai',
      },
    );
    if (!created.data?.id) {
      throw new Error('创建专属 Google 子日历失败');
    }
    settings.dedicatedCalendarId = created.data.id;
    settings.dedicatedCalendarName = created.data.summary || desiredName;
    this.db.saveGCalSettings(settings);
    return { id: created.data.id, summary: settings.dedicatedCalendarName };
  }

  scheduleBackgroundSync(delayMs = 1800): void {
    const settings = this.db.getGCalSettings();
    if (!settings.enabled || !this.db.getGCalTokens()?.refreshToken) return;
    if (this.debouncePushTimer) clearTimeout(this.debouncePushTimer);
    this.debouncePushTimer = setTimeout(() => {
      this.debouncePushTimer = null;
      void this.syncNow();
    }, delayMs);
    this.debouncePushTimer.unref?.();
  }

  async maybePollTick(): Promise<void> {
    const settings = this.db.getGCalSettings();
    if (!settings.enabled || !this.db.getGCalTokens()?.refreshToken) return;
    if (this.syncing) return;
    const intervalMs = Math.max(1, settings.pollIntervalMinutes || 2) * 60_000;
    if (Date.now() - this.lastPollAtMs < intervalMs) return;
    await this.syncNow();
  }

  /**
   * Full bidirectional sync:
   *  1. Pull incremental changes from Google Calendar (dedicated calendar + subscribed pullCalendarIds)
   *     into Veriday SQLite first so remote Agent edits/new meetings are absorbed before push.
   *  2. Diff desired Veriday pending tasks (non-recurring + recurring horizon) against `gcal_links`
   *     and create / update / delete events on Google Calendar (removing completed/archived/deleted
   *     tasks when `onlyPending` is enabled).
   */
  async syncNow(): Promise<GoogleCalendarSyncReport> {
    if (this.syncing) {
      return {
        ok: true,
        pushedCreated: 0,
        pushedUpdated: 0,
        pushedDeleted: 0,
        pulledCreated: 0,
        pulledUpdated: 0,
        pulledDeleted: 0,
        syncedAt: nowIso(),
      };
    }

    this.syncing = true;
    const report: GoogleCalendarSyncReport = {
      ok: true,
      pushedCreated: 0,
      pushedUpdated: 0,
      pushedDeleted: 0,
      pulledCreated: 0,
      pulledUpdated: 0,
      pulledDeleted: 0,
      syncedAt: nowIso(),
    };

    try {
      const settings = this.db.getGCalSettings();
      if (!this.db.getGCalTokens()?.refreshToken) {
        throw new Error('尚未连接 Google Calendar');
      }

      const dedicated = await this.ensureDedicatedCalendar();
      report.dedicatedCalendarId = dedicated.id;
      report.dedicatedCalendarName = dedicated.summary;

      const latestSettings = this.db.getGCalSettings();

      // Phase 1: Google Calendar -> Veriday (when bidirectional)
      if (latestSettings.syncDirection === 'bidirectional') {
        const pullTargets = Array.from(
          new Set([dedicated.id, ...(latestSettings.pullCalendarIds ?? [])].filter(Boolean)),
        );
        for (const calId of pullTargets) {
          await this.pullCalendarIntoVeriday(calId, calId === dedicated.id, latestSettings, report);
        }
      }

      // Phase 2: Veriday -> Google Calendar (push pending tasks & remove completed/deleted ones)
      await this.pushVeridayToGoogle(dedicated.id, latestSettings, report);

      const finalSettings = this.db.getGCalSettings();
      finalSettings.lastSyncedAt = nowIso();
      finalSettings.lastError = '';
      this.db.saveGCalSettings(finalSettings);
      report.syncedAt = finalSettings.lastSyncedAt;
      this.lastPollAtMs = Date.now();
      return report;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const s = this.db.getGCalSettings();
      s.lastError = msg;
      this.db.saveGCalSettings(s);
      this.lastPollAtMs = Date.now();
      return {
        ...report,
        ok: false,
        syncedAt: nowIso(),
        error: msg,
      };
    } finally {
      this.syncing = false;
    }
  }

  private async pullCalendarIntoVeriday(
    calendarId: string,
    isDedicatedCalendar: boolean,
    settings: GoogleCalendarSettings,
    report: GoogleCalendarSyncReport,
  ): Promise<void> {
    const tz = settings.timezone || 'Asia/Shanghai';
    const syncTokens = this.db.getGCalSyncTokens();
    const savedSyncToken = syncTokens[calendarId];

    const fetchEvents = async (useSyncToken: string | undefined) => {
      const collected: GoogleCalendarEvent[] = [];
      let pageToken: string | undefined;
      let nextSyncToken: string | undefined;

      do {
        const params = new URLSearchParams({
          maxResults: '250',
          singleEvents: 'true',
          showDeleted: 'true',
        });
        if (useSyncToken) {
          params.set('syncToken', useSyncToken);
        } else {
          // Initial baseline window: 14 days ago -> horizonDays ahead
          const today = getZonedToday(tz);
          const timeMin = `${addDays(today, -14)}T00:00:00Z`;
          const timeMax = `${addDays(today, settings.horizonDays || 60)}T23:59:59Z`;
          params.set('timeMin', timeMin);
          params.set('timeMax', timeMax);
        }
        if (pageToken) params.set('pageToken', pageToken);

        const res = await this.gcalRequest<GoogleEventListResponse>(
          'GET',
          `/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
        );
        if (res.status === 410) {
          return { expired: true as const, events: [] as GoogleCalendarEvent[], nextSyncToken: undefined };
        }
        if (res.data?.items) collected.push(...res.data.items);
        pageToken = res.data?.nextPageToken;
        if (res.data?.nextSyncToken) nextSyncToken = res.data.nextSyncToken;
      } while (pageToken);

      return { expired: false as const, events: collected, nextSyncToken };
    };

    let result = await fetchEvents(savedSyncToken);
    if (result.expired) {
      result = await fetchEvents(undefined);
    }

    if (result.nextSyncToken) {
      syncTokens[calendarId] = result.nextSyncToken;
      this.db.saveGCalSyncTokens(syncTokens);
    }

    if (result.events.length === 0) return;

    const allData = this.db.getAllData();
    const itemsById = new Map(allData.items.map((i) => [i.id, i]));
    const logsByItem = new Map<string, string[]>();
    for (const l of allData.completionLogs) {
      if (l.deletedAt) continue;
      const arr = logsByItem.get(l.itemId) ?? [];
      arr.push(l.occurrenceDate);
      logsByItem.set(l.itemId, arr);
    }

    const updatedItems: Item[] = [];
    const today = getZonedToday(tz);

    for (const ev of result.events) {
      if (!ev.id) continue;
      const existingLink = this.db.getGCalLinkByCalendarEvent(calendarId, ev.id);

      // Ignore unchanged echo of our own write
      if (existingLink && ev.etag && existingLink.etag === ev.etag && ev.status !== 'cancelled') {
        continue;
      }

      if (ev.status === 'cancelled') {
        if (!existingLink) continue;
        const linkedItem = itemsById.get(existingLink.itemId);
        this.db.deleteGCalLink(existingLink.linkKey);
        if (!linkedItem || linkedItem.deletedAt) continue;

        if (linkedItem.recurrence && existingLink.occurrenceDate) {
          // Deleting a single recurring instance on Google Calendar skips only that occurrence in Veriday
          if (linkedItem.recurrence.mode !== 'after_completion') {
            const nextRule = applySkipToRecurrence(linkedItem.recurrence, existingLink.occurrenceDate);
            const nextPending = getNextPendingOccurrenceDate(
              { ...linkedItem, recurrence: nextRule },
              logsByItem.get(linkedItem.id) ?? [],
              today,
            );
            const nextItem: Item = {
              ...linkedItem,
              recurrence: nextRule,
              nextOccurrenceDate: nextPending,
              updatedAt: nowIso(),
            };
            itemsById.set(nextItem.id, nextItem);
            updatedItems.push(nextItem);
            report.pulledDeleted += 1;
          }
        } else {
          // Non-recurring event deleted on Google -> soft-delete in Veriday (recoverable in Trash)
          const now = nowIso();
          const deleted: Item = {
            ...linkedItem,
            deletedAt: now,
            updatedAt: now,
          };
          itemsById.set(deleted.id, deleted);
          updatedItems.push(deleted);
          report.pulledDeleted += 1;
        }
        continue;
      }

      // Parse start/end dates & timed info
      const isTimed = Boolean(ev.start?.dateTime);
      let startDate: string | null = null;
      let dueDate: string | null = null;
      let timePrefix = '';

      if (ev.start?.date) {
        startDate = ev.start.date;
        // Google all-day end.date is EXCLUSIVE (e.g. 2026-12-20..2026-12-21 means single day 2026-12-20)
        if (ev.end?.date) {
          const inclusiveEnd = addDays(ev.end.date, -1);
          dueDate = inclusiveEnd >= startDate ? inclusiveEnd : startDate;
        } else {
          dueDate = startDate;
        }
      } else if (ev.start?.dateTime) {
        startDate = extractLocalDateFromIso(ev.start.dateTime, tz);
        dueDate = ev.end?.dateTime ? extractLocalDateFromIso(ev.end.dateTime, tz) : startDate;
        if (dueDate < startDate) dueDate = startDate;
        const startHHMM = extractHHMMFromIso(ev.start.dateTime, tz);
        const endHHMM = ev.end?.dateTime ? extractHHMMFromIso(ev.end.dateTime, tz) : null;
        if (startHHMM) {
          timePrefix = endHHMM && endHHMM !== startHHMM ? `[${startHHMM}-${endHHMM}] ` : `[${startHHMM}] `;
        }
      }

      if (!startDate) continue;

      const rawSummary = (ev.summary ?? '(无标题日程)').trim();
      const displayTitle = isTimed && !rawSummary.startsWith('[') ? `${timePrefix}${rawSummary}` : rawSummary;
      const cleanNotes = stripVeridayFooterFromDescription(ev.description);
      const locationNote = ev.location?.trim() ? `📍 ${ev.location.trim()}` : '';
      const combinedNotes =
        locationNote && !cleanNotes.includes(locationNote)
          ? cleanNotes
            ? `${locationNote}\n\n${cleanNotes}`
            : locationNote
          : cleanNotes;

      if (existingLink) {
        const linkedItem = itemsById.get(existingLink.itemId);
        if (!linkedItem || linkedItem.deletedAt) continue;

        // If Veriday already has a newer local update than Google's event.updated, skip overwriting
        if (ev.updated && linkedItem.updatedAt > ev.updated) {
          continue;
        }

        if (linkedItem.recurrence && existingLink.occurrenceDate) {
          // Handle single occurrence reschedule or title update on Google Calendar
          let nextItem: Item = { ...linkedItem };
          let changed = false;
          if (startDate !== existingLink.occurrenceDate && linkedItem.recurrence.mode !== 'after_completion') {
            const nextRule = applyMoveToRecurrence(
              linkedItem.recurrence,
              existingLink.occurrenceDate,
              startDate,
            );
            const nextPending = getNextPendingOccurrenceDate(
              { ...linkedItem, recurrence: nextRule },
              logsByItem.get(linkedItem.id) ?? [],
              today,
            );
            nextItem = {
              ...nextItem,
              recurrence: nextRule,
              nextOccurrenceDate: nextPending,
            };
            changed = true;
            // Re-key link to the new occurrence date
            this.db.deleteGCalLink(existingLink.linkKey);
            this.db.upsertGCalLink({
              ...existingLink,
              linkKey: `${linkedItem.id}::${startDate}`,
              occurrenceDate: startDate,
              etag: ev.etag ?? null,
              isTimed,
              startDateTime: ev.start?.dateTime ?? null,
              endDateTime: ev.end?.dateTime ?? null,
              gcalUpdatedAt: ev.updated ?? null,
              updatedAt: nowIso(),
            });
          } else {
            this.db.upsertGCalLink({
              ...existingLink,
              etag: ev.etag ?? null,
              isTimed,
              startDateTime: ev.start?.dateTime ?? null,
              endDateTime: ev.end?.dateTime ?? null,
              gcalUpdatedAt: ev.updated ?? null,
              updatedAt: nowIso(),
            });
          }

          if (displayTitle && displayTitle !== linkedItem.title) {
            nextItem.title = displayTitle;
            changed = true;
          }
          if (changed) {
            nextItem.updatedAt = nowIso();
            itemsById.set(nextItem.id, nextItem);
            updatedItems.push(nextItem);
            report.pulledUpdated += 1;
          }
        } else {
          const nextItem: Item = {
            ...linkedItem,
            title: displayTitle,
            notesMd: combinedNotes,
            startDate,
            dueDate,
            updatedAt: nowIso(),
          };
          itemsById.set(nextItem.id, nextItem);
          updatedItems.push(nextItem);
          this.db.upsertGCalLink({
            ...existingLink,
            etag: ev.etag ?? null,
            isTimed,
            startDateTime: ev.start?.dateTime ?? null,
            endDateTime: ev.end?.dateTime ?? null,
            gcalUpdatedAt: ev.updated ?? null,
            updatedAt: nowIso(),
          });
          report.pulledUpdated += 1;
        }
      } else {
        // Brand-new event created directly in Google Calendar (e.g. by another Agent or invite)
        // Skip if extendedProperties already points to an existing Veriday item (avoid duplicate on relink)
        const taggedItemId = ev.extendedProperties?.private?.veridayItemId;
        if (taggedItemId && itemsById.has(taggedItemId)) {
          const occ = ev.extendedProperties?.private?.veridayOccurrenceDate ?? '';
          this.db.upsertGCalLink({
            linkKey: occ ? `${taggedItemId}::${occ}` : taggedItemId,
            itemId: taggedItemId,
            occurrenceDate: occ,
            calendarId,
            eventId: ev.id,
            etag: ev.etag ?? null,
            syncHash: '',
            origin: isDedicatedCalendar ? 'veriday' : 'google',
            isTimed,
            startDateTime: ev.start?.dateTime ?? null,
            endDateTime: ev.end?.dateTime ?? null,
            gcalUpdatedAt: ev.updated ?? null,
            updatedAt: nowIso(),
          });
          continue;
        }

        const now = nowIso();
        const newItem: Item = {
          id: newId('item'),
          title: displayTitle,
          notesMd: combinedNotes,
          statusId: STATUS_IDS.TODO,
          priority: 'none',
          assignee: null,
          areaId: isDedicatedCalendar ? null : 'area_work',
          projectId: null,
          startDate,
          dueDate,
          recurrence: null,
          nextOccurrenceDate: null,
          completedAt: null,
          createdAt: now,
          updatedAt: now,
          archivedAt: null,
          deletedAt: null,
        };
        itemsById.set(newItem.id, newItem);
        updatedItems.push(newItem);

        this.db.upsertGCalLink({
          linkKey: newItem.id,
          itemId: newItem.id,
          occurrenceDate: '',
          calendarId,
          eventId: ev.id,
          etag: ev.etag ?? null,
          syncHash: '',
          origin: 'google',
          isTimed,
          startDateTime: ev.start?.dateTime ?? null,
          endDateTime: ev.end?.dateTime ?? null,
          gcalUpdatedAt: ev.updated ?? null,
          updatedAt: now,
        });
        report.pulledCreated += 1;
      }
    }

    if (updatedItems.length > 0) {
      this.db.pushChanges({ items: updatedItems });
    }
  }

  private async pushVeridayToGoogle(
    dedicatedCalendarId: string,
    settings: GoogleCalendarSettings,
    report: GoogleCalendarSyncReport,
  ): Promise<void> {
    const tz = settings.timezone || 'Asia/Shanghai';
    const today = getZonedToday(tz);
    const rangeStart = addDays(today, -14);
    const rangeEnd = addDays(today, settings.horizonDays || 60);

    const data = this.db.getAllData();
    const statusMap = new Map(data.statuses.map((s) => [s.id, s]));
    const areaMap = new Map(data.areas.filter((a) => !a.deletedAt).map((a) => [a.id, a]));
    const projectMap = new Map(data.projects.filter((p) => !p.deletedAt).map((p) => [p.id, p]));

    const completedKeySet = new Set<string>();
    const completedDatesByItem = new Map<string, string[]>();
    for (const log of data.completionLogs) {
      if (log.deletedAt) continue;
      completedKeySet.add(`${log.itemId}:${log.occurrenceDate}`);
      const list = completedDatesByItem.get(log.itemId) ?? [];
      list.push(log.occurrenceDate);
      completedDatesByItem.set(log.itemId, list);
    }

    const existingLinks = this.db.listGCalLinks();
    const linkByKey = new Map(existingLinks.map((l) => [l.linkKey, l]));

    interface DesiredEvent {
      linkKey: string;
      item: Item;
      occurrenceDate: string;
      startDate: string;
      dueDate: string;
      targetCalendarId: string;
      existingLink?: GCalLinkRecord;
    }

    const desiredMap = new Map<string, DesiredEvent>();

    for (const item of data.items) {
      if (item.deletedAt || item.archivedAt) continue;
      if (!item.title.trim()) continue;

      if (item.recurrence) {
        const completedDates = completedDatesByItem.get(item.id) ?? [];
        const occs = expandOccurrencesInRange(item, rangeStart, rangeEnd, completedDates);
        for (const occ of occs) {
          const done = completedKeySet.has(`${item.id}:${occ}`);
          if (settings.onlyPending && done) continue;
          const linkKey = `${item.id}::${occ}`;
          const existing = linkByKey.get(linkKey);
          desiredMap.set(linkKey, {
            linkKey,
            item,
            occurrenceDate: occ,
            startDate: occ,
            dueDate: occ,
            targetCalendarId: existing?.calendarId || dedicatedCalendarId,
            existingLink: existing,
          });
        }
      } else {
        const done = isItemDone(item, statusMap);
        if (settings.onlyPending && done) continue;
        const startDate = item.startDate ?? item.dueDate;
        const dueDate = item.dueDate ?? item.startDate;
        if (!startDate || !dueDate) continue; // Inbox undated tasks do not clutter Calendar

        const linkKey = item.id;
        const existing = linkByKey.get(linkKey);
        desiredMap.set(linkKey, {
          linkKey,
          item,
          occurrenceDate: '',
          startDate,
          dueDate: dueDate >= startDate ? dueDate : startDate,
          targetCalendarId: existing?.calendarId || dedicatedCalendarId,
          existingLink: existing,
        });
      }
    }

    // 1. Create or update desired events
    for (const desired of desiredMap.values()) {
      const { item, occurrenceDate, startDate, dueDate, targetCalendarId, existingLink } = desired;
      const status = statusMap.get(item.statusId);
      const project = item.projectId ? projectMap.get(item.projectId) ?? null : null;
      const areaId = item.areaId ?? project?.areaId ?? null;
      const area = areaId ? areaMap.get(areaId) ?? null : null;

      const done = occurrenceDate
        ? completedKeySet.has(`${item.id}:${occurrenceDate}`)
        : isItemDone(item, statusMap);

      const cleanTitle = existingLink?.isTimed ? stripTimePrefix(item.title) : item.title.trim();
      const summary = !settings.onlyPending && done ? `✅ ${cleanTitle}` : cleanTitle;
      const description = buildVeridayDescription(
        item,
        area?.name ?? null,
        project?.name ?? null,
        status?.name ?? '待办',
        Boolean(occurrenceDate),
      );

      let startObj: GoogleEventDateTime;
      let endObj: GoogleEventDateTime;
      if (existingLink?.isTimed && existingLink.startDateTime) {
        const nextStartDt = shiftDateTimePreservingClock(existingLink.startDateTime, startDate);
        const origDur =
          existingLink.endDateTime && existingLink.startDateTime
            ? Math.max(
                15 * 60_000,
                Date.parse(existingLink.endDateTime) - Date.parse(existingLink.startDateTime),
              )
            : 60 * 60_000;
        const nextEndDt = existingLink.endDateTime
          ? shiftDateTimePreservingClock(existingLink.endDateTime, dueDate, origDur, nextStartDt)
          : new Date(Date.parse(nextStartDt) + origDur).toISOString();
        startObj = { dateTime: nextStartDt, timeZone: tz };
        endObj = { dateTime: nextEndDt, timeZone: tz };
      } else {
        startObj = { date: startDate };
        // Google Calendar all-day end date is exclusive
        endObj = { date: addDays(dueDate, 1) };
      }

      const payload: GoogleCalendarEvent = {
        summary,
        description,
        start: startObj,
        end: endObj,
        extendedProperties: {
          private: {
            veridayItemId: item.id,
            veridayOccurrenceDate: occurrenceDate,
            veridayStatus: status?.id ?? item.statusId,
            veridayArea: area?.name ?? '',
            veridayPriority: item.priority,
            veridaySource: 'veriday',
          },
        },
      };

      const nextHash = hashPayload({
        cal: targetCalendarId,
        summary: payload.summary,
        description: payload.description,
        start: payload.start,
        end: payload.end,
        priv: payload.extendedProperties?.private,
      });

      if (existingLink) {
        // For Google-originated events we only push back if the user actually modified them in Veriday
        if (existingLink.syncHash === nextHash) continue;
        if (
          existingLink.origin === 'google' &&
          !existingLink.syncHash &&
          existingLink.updatedAt >= item.updatedAt
        ) {
          // Initialize syncHash baseline right after initial pull without echoing an unnecessary PATCH
          this.db.upsertGCalLink({
            ...existingLink,
            syncHash: nextHash,
          });
          continue;
        }

        const patchRes = await this.gcalRequest<GoogleCalendarEvent>(
          'PATCH',
          `/calendars/${encodeURIComponent(targetCalendarId)}/events/${encodeURIComponent(existingLink.eventId)}`,
          payload,
        );
        if (patchRes.status === 404 || patchRes.status === 410) {
          // Event vanished remotely -> recreate on dedicated calendar
          const insRes = await this.gcalRequest<GoogleCalendarEvent>(
            'POST',
            `/calendars/${encodeURIComponent(dedicatedCalendarId)}/events`,
            payload,
          );
          if (insRes.data?.id) {
            this.db.upsertGCalLink({
              linkKey: desired.linkKey,
              itemId: item.id,
              occurrenceDate,
              calendarId: dedicatedCalendarId,
              eventId: insRes.data.id,
              etag: insRes.data.etag ?? null,
              syncHash: nextHash,
              origin: 'veriday',
              isTimed: Boolean(insRes.data.start?.dateTime),
              startDateTime: insRes.data.start?.dateTime ?? null,
              endDateTime: insRes.data.end?.dateTime ?? null,
              gcalUpdatedAt: insRes.data.updated ?? null,
              updatedAt: nowIso(),
            });
            report.pushedCreated += 1;
          }
        } else if (patchRes.data?.id) {
          this.db.upsertGCalLink({
            ...existingLink,
            etag: patchRes.data.etag ?? existingLink.etag,
            syncHash: nextHash,
            startDateTime: patchRes.data.start?.dateTime ?? existingLink.startDateTime,
            endDateTime: patchRes.data.end?.dateTime ?? existingLink.endDateTime,
            gcalUpdatedAt: patchRes.data.updated ?? existingLink.gcalUpdatedAt,
            updatedAt: nowIso(),
          });
          report.pushedUpdated += 1;
        }
      } else {
        const insRes = await this.gcalRequest<GoogleCalendarEvent>(
          'POST',
          `/calendars/${encodeURIComponent(dedicatedCalendarId)}/events`,
          payload,
        );
        if (insRes.data?.id) {
          this.db.upsertGCalLink({
            linkKey: desired.linkKey,
            itemId: item.id,
            occurrenceDate,
            calendarId: dedicatedCalendarId,
            eventId: insRes.data.id,
            etag: insRes.data.etag ?? null,
            syncHash: nextHash,
            origin: 'veriday',
            isTimed: false,
            startDateTime: null,
            endDateTime: null,
            gcalUpdatedAt: insRes.data.updated ?? null,
            updatedAt: nowIso(),
          });
          report.pushedCreated += 1;
        }
      }
    }

    // 2. Remove stale links (completed when onlyPending=true, archived, deleted, moved to inbox, or outside horizon)
    for (const link of existingLinks) {
      if (desiredMap.has(link.linkKey)) continue;

      // Safety guard: never delete external primary-calendar meetings created by other people/agents
      // just because they rolled past the 14-day historical window; only delete on Google if the user
      // explicitly completed/archived/deleted them on Veriday or if they live in our dedicated Veriday calendar.
      const item = data.items.find((i) => i.id === link.itemId);
      const isExternalCalendar = link.calendarId !== dedicatedCalendarId;
      if (isExternalCalendar && item && !item.deletedAt && !item.archivedAt) {
        const done = link.occurrenceDate
          ? completedKeySet.has(`${item.id}:${link.occurrenceDate}`)
          : isItemDone(item, statusMap);
        if (!done) {
          // Still active but simply aged out of window -> drop local link without deleting historical meeting
          this.db.deleteGCalLink(link.linkKey);
          continue;
        }
        // User marked an imported primary-calendar meeting as Done in Veriday -> keep historical meeting
        // untouched on primary calendar, just unlink if onlyPending is on (unless explicitly deleted)
        if (settings.onlyPending && !item.deletedAt) {
          this.db.deleteGCalLink(link.linkKey);
          continue;
        }
      }

      await this.gcalRequest(
        'DELETE',
        `/calendars/${encodeURIComponent(link.calendarId)}/events/${encodeURIComponent(link.eventId)}`,
      );
      this.db.deleteGCalLink(link.linkKey);
      report.pushedDeleted += 1;
    }
  }
}
