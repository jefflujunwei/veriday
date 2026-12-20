import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  APP_VERSION,
  buildDailyDigest,
  nowIso,
  type BackupBundle,
  type GoogleCalendarSettings,
  type SyncPushRequest,
  type WebhookSettings,
} from '@daybook/core';
import {
  runServerAiParseCapture,
  type ParseCaptureRequestBody,
  type ServerAiConfig,
} from './aiProxy.js';
import { DayBookServerDb } from './db.js';
import { GoogleCalendarBridge, type ServerGCalEnvConfig } from './googleCalendar.js';
import { dispatchDigestToChannels } from './webhook.js';

export interface ServerConfig {
  dataDir: string;
  dbPath?: string;
  authSecret: string;
  allowInsecureLocal?: boolean;
  maxBlobBytes?: number;
  fetchImpl?: typeof fetch;
  ai?: ServerAiConfig;
  gcal?: ServerGCalEnvConfig;
}

const SHA256_RE = /^[a-f0-9]{64}$/;

function safeTokenMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function getZonedDateAndTime(timezone: string, now = new Date()): {
  dateStr: string;
  hhmm: string;
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone || 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return {
    dateStr: `${get('year')}-${get('month')}-${get('day')}`,
    hhmm: `${hour}:${get('minute')}`,
  };
}

export async function createServerApp(config: ServerConfig): Promise<{
  app: FastifyInstance;
  db: DayBookServerDb;
  gcal: GoogleCalendarBridge;
  stopScheduler: () => void;
}> {
  const maxBlobBytes = config.maxBlobBytes ?? 20 * 1024 * 1024; // 20 MB
  const dbPath = config.dbPath ?? path.join(config.dataDir, 'daybook.sqlite');
  const blobsDir = path.join(config.dataDir, 'blobs');
  const backupsDir = path.join(config.dataDir, 'backups');

  if (dbPath !== ':memory:') {
    fs.mkdirSync(blobsDir, { recursive: true });
    fs.mkdirSync(backupsDir, { recursive: true });
  } else {
    fs.mkdirSync(blobsDir, { recursive: true });
  }

  const db = new DayBookServerDb(dbPath);
  const gcal = new GoogleCalendarBridge(
    db,
    config.authSecret,
    config.gcal,
    config.fetchImpl ?? fetch,
  );
  const app = Fastify({
    logger: false,
    bodyLimit: Math.max(maxBlobBytes + 1024 * 1024, 25 * 1024 * 1024),
  });

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'HEAD', 'PUT', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Device-Id'],
  });

  // Accept raw binary payloads for attachment blob uploads (images, audio recordings, PDFs, generic)
  const bufferParser = (
    _req: unknown,
    body: Buffer,
    done: (err: Error | null, parsed?: Buffer) => void,
  ) => {
    done(null, body);
  };
  app.addContentTypeParser(
    ['application/octet-stream', 'application/pdf', 'text/plain'],
    { parseAs: 'buffer' },
    bufferParser,
  );
  app.addContentTypeParser(/^image\//, { parseAs: 'buffer' }, bufferParser);
  app.addContentTypeParser(/^audio\//, { parseAs: 'buffer' }, bufferParser);
  app.addContentTypeParser(/^video\//, { parseAs: 'buffer' }, bufferParser);

  // Single-user Bearer authentication hook (skip /api/health and HMAC-verified Google OAuth callback)
  app.addHook('onRequest', async (request, reply) => {
    if (
      request.url.startsWith('/api/health') ||
      request.url.startsWith('/api/gcal/oauth/callback')
    ) {
      return;
    }
    if (!config.authSecret) {
      if (config.allowInsecureLocal) return;
      return reply.code(503).send({ error: 'Server AUTH_SECRET is not configured' });
    }
    const header = request.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token || !safeTokenMatch(token, config.authSecret)) {
      return reply.code(401).send({ error: 'Unauthorized' });
    }
  });

  const deriveRequestOrigin = (request: {
    headers: Record<string, string | string[] | undefined>;
  }): string => {
    const xfProto = String(request.headers['x-forwarded-proto'] ?? '').split(',')[0].trim();
    const xfHost = String(request.headers['x-forwarded-host'] ?? request.headers.host ?? '')
      .split(',')[0]
      .trim();
    if (!xfHost) return '';
    const proto = xfProto || (xfHost.includes('localhost') || xfHost.startsWith('127.') ? 'http' : 'https');
    return `${proto}://${xfHost}`;
  };

  app.get('/api/health', async () => {
    const gcalStatus = gcal.getPublicStatus();
    return {
      ok: true,
      service: 'daybook-server',
      version: APP_VERSION,
      latestSeq: db.getCurrentSeq(),
      aiAvailable: Boolean(config.ai?.apiKey?.trim()),
      gcalConnected: gcalStatus.connected,
      serverTime: nowIso(),
    };
  });

  app.post<{ Body: ParseCaptureRequestBody }>('/api/ai/parse-capture', async (request) => {
    const body = request.body ?? {};
    const all = db.getAllData();
    const mergedBody: ParseCaptureRequestBody = {
      ...body,
      areas: body.areas?.length ? body.areas : all.areas.filter((a) => !a.deletedAt),
      projects: body.projects?.length ? body.projects : all.projects.filter((p) => !p.deletedAt),
    };
    return runServerAiParseCapture(mergedBody, config.ai, config.fetchImpl ?? fetch);
  });

  app.post<{ Body: SyncPushRequest }>('/api/sync/push', async (request) => {
    const body = request.body ?? { deviceId: 'unknown', changes: {} };
    const res = db.pushChanges(body.changes ?? {});
    if (res.appliedCount > 0) {
      gcal.scheduleBackgroundSync(1500);
    }
    return res;
  });

  app.get<{ Querystring: { since?: string } }>('/api/sync/pull', async (request) => {
    const since = Number(request.query.since ?? 0);
    return db.pullChanges(since);
  });

  app.head<{ Params: { sha256: string } }>('/api/blobs/:sha256', async (request, reply) => {
    const hash = request.params.sha256.toLowerCase();
    if (!SHA256_RE.test(hash)) return reply.code(400).send();
    const target = path.join(blobsDir, hash);
    if (!fs.existsSync(target)) return reply.code(404).send();
    const stat = fs.statSync(target);
    return reply.code(200).header('Content-Length', String(stat.size)).send();
  });

  app.put<{ Params: { sha256: string } }>('/api/blobs/:sha256', async (request, reply) => {
    const hash = request.params.sha256.toLowerCase();
    if (!SHA256_RE.test(hash)) {
      return reply.code(400).send({ error: 'Invalid SHA-256 hash' });
    }
    const raw = request.body;
    const buffer = Buffer.isBuffer(raw)
      ? raw
      : typeof raw === 'string'
        ? Buffer.from(raw)
        : null;
    if (!buffer) {
      return reply.code(400).send({ error: 'Binary body required' });
    }
    if (buffer.byteLength > maxBlobBytes) {
      return reply.code(413).send({ error: `File exceeds limit (${maxBlobBytes} bytes)` });
    }
    const computed = crypto.createHash('sha256').update(buffer).digest('hex');
    if (computed !== hash) {
      return reply.code(400).send({ error: 'SHA-256 checksum mismatch', computed });
    }
    const target = path.join(blobsDir, hash);
    if (!fs.existsSync(target)) {
      const tmp = `${target}.tmp-${Date.now()}`;
      fs.writeFileSync(tmp, buffer);
      fs.renameSync(tmp, target);
    }
    return { ok: true, sha256: hash, sizeBytes: buffer.byteLength };
  });

  app.get<{ Params: { sha256: string } }>('/api/blobs/:sha256', async (request, reply) => {
    const hash = request.params.sha256.toLowerCase();
    if (!SHA256_RE.test(hash)) {
      return reply.code(400).send({ error: 'Invalid SHA-256 hash' });
    }
    const target = path.join(blobsDir, hash);
    if (!fs.existsSync(target)) {
      return reply.code(404).send({ error: 'Blob not found' });
    }
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    reply.header('Content-Type', 'application/octet-stream');
    return reply.send(fs.createReadStream(target));
  });

  app.get('/api/backup/export', async (): Promise<BackupBundle> => ({
    version: 2,
    exportedAt: nowIso(),
    data: db.getAllData(),
  }));

  app.get('/api/settings/webhook', async () => db.getWebhookSettings());

  app.put<{ Body: WebhookSettings }>('/api/settings/webhook', async (request) => {
    const body = request.body;
    db.saveWebhookSettings(body);
    return { ok: true, settings: db.getWebhookSettings() };
  });

  app.post('/api/webhooks/test', async () => {
    const settings = db.getWebhookSettings();
    const { dateStr } = getZonedDateAndTime(settings.timezone);
    const data = db.getAllData();
    const digest = buildDailyDigest({
      items: data.items,
      statuses: data.statuses,
      areas: data.areas,
      projects: data.projects,
      completionLogs: data.completionLogs,
      todayStr: dateStr,
    });
    const results = await dispatchDigestToChannels(
      digest,
      settings.channels,
      config.fetchImpl ?? fetch,
    );
    return { ok: true, dateStr, digest, results };
  });

  // ---- Google Calendar Bidirectional Sync Bridge APIs ----
  app.get('/api/gcal/config', async (request) => {
    return gcal.getPublicStatus(deriveRequestOrigin(request));
  });

  app.put<{ Body: Partial<GoogleCalendarSettings> }>('/api/gcal/config', async (request) => {
    const status = gcal.updateSettings(request.body ?? {}, deriveRequestOrigin(request));
    return { ok: true, status };
  });

  app.post('/api/gcal/oauth/start', async (request, reply) => {
    try {
      const { authUrl, redirectUri } = gcal.buildAuthUrl(deriveRequestOrigin(request));
      return { ok: true, authUrl, redirectUri };
    } catch (err) {
      return reply.code(400).send({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.get<{ Querystring: { code?: string; state?: string; error?: string } }>(
    '/api/gcal/oauth/callback',
    async (request, reply) => {
      const { code, state, error } = request.query ?? {};
      const renderHtml = (ok: boolean, title: string, detail: string) => `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>派序 veriday · Google Calendar 授权</title>
  <style>
    body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#FAF7F2;color:#2E2A25;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px;}
    .card{max-width:440px;width:100%;background:#fff;border:1px solid #E8DFD3;border-radius:20px;padding:28px;box-shadow:0 12px 36px rgba(60,45,30,.08);text-align:center;}
    .badge{display:inline-flex;align-items:center;justify-content:center;width:48px;height:48px;border-radius:16px;font-size:24px;margin-bottom:14px;background:${ok ? '#E6F4EC' : '#FDECEC'};color:${ok ? '#1E7A52' : '#C84B4B'};}
    h1{font-size:18px;margin:0 0 8px;}
    p{font-size:13px;line-height:1.6;color:#6E655A;margin:0 0 20px;word-break:break-word;}
    a{display:inline-block;background:#0E8B67;color:#fff;text-decoration:none;padding:10px 22px;border-radius:12px;font-size:13px;font-weight:600;}
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">${ok ? '✓' : '!'}</div>
    <h1>${title}</h1>
    <p>${detail}</p>
    <a href="/">返回派序 veriday</a>
  </div>
  ${
    ok
      ? `<script>try{if(window.opener){window.opener.postMessage({type:'veriday-gcal-connected'},'*');setTimeout(()=>window.close(),1200);}else{setTimeout(()=>{window.location.href='/';},1800);}}catch(e){}</script>`
      : ''
  }
</body>
</html>`;

      if (error) {
        return reply
          .code(400)
          .type('text/html; charset=utf-8')
          .send(renderHtml(false, '授权已取消或失败', `Google 返回错误：${error}`));
      }
      if (!code || !state) {
        return reply
          .code(400)
          .type('text/html; charset=utf-8')
          .send(renderHtml(false, '授权参数不完整', '缺少 code 或 state 参数，请回到派序设置页重试。'));
      }
      try {
        const res = await gcal.handleOAuthCallback(code, state);
        return reply
          .code(200)
          .type('text/html; charset=utf-8')
          .send(
            renderHtml(
              true,
              'Google Calendar 已连接成功！',
              `已绑定账号 ${res.email || 'Google'}，专属同步日历「${res.dedicatedCalendarName}」已就绪，正在后台执行首次双向同步...`,
            ),
          );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return reply
          .code(400)
          .type('text/html; charset=utf-8')
          .send(renderHtml(false, '连接 Google Calendar 失败', msg));
      }
    },
  );

  app.get('/api/gcal/calendars', async (_request, reply) => {
    try {
      const calendars = await gcal.listRemoteCalendars();
      return { ok: true, calendars };
    } catch (err) {
      return reply.code(400).send({
        ok: false,
        calendars: [],
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/gcal/sync', async () => {
    return gcal.syncNow();
  });

  app.post<{ Body?: { clearLinks?: boolean } }>('/api/gcal/disconnect', async (request) => {
    gcal.disconnect(Boolean(request.body?.clearLinks));
    return { ok: true, status: gcal.getPublicStatus(deriveRequestOrigin(request)) };
  });

  // Periodic background check for daily digest webhook push + daily hot backup
  const timer = setInterval(async () => {
    try {
      const settings = db.getWebhookSettings();
      const { dateStr, hhmm } = getZonedDateAndTime(settings.timezone);

      if (settings.enabled && settings.channels.some((c) => c.enabled && c.url.trim())) {
        const lastDigestDate = db.getMeta('last_digest_date');
        if (lastDigestDate !== dateStr && hhmm >= settings.pushTime) {
          const data = db.getAllData();
          const digest = buildDailyDigest({
            items: data.items,
            statuses: data.statuses,
            areas: data.areas,
            projects: data.projects,
            completionLogs: data.completionLogs,
            todayStr: dateStr,
          });
          await dispatchDigestToChannels(digest, settings.channels, config.fetchImpl ?? fetch);
          db.setMeta('last_digest_date', dateStr);
        }
      }

      if (dbPath !== ':memory:' && hhmm >= '03:30') {
        const lastBackup = db.getMeta('last_backup_date');
        if (lastBackup !== dateStr) {
          db.runHotBackup(backupsDir, dateStr, 14);
        }
      }

      // Background Google Calendar bidirectional poll
      await gcal.maybePollTick();
    } catch (err) {
      console.error('[daybook-server] scheduler tick error:', err);
    }
  }, 60_000);
  timer.unref();

  return {
    app,
    db,
    gcal,
    stopScheduler: () => clearInterval(timer),
  };
}
