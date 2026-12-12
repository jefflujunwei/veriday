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
  type SyncPushRequest,
  type WebhookSettings,
} from '@daybook/core';
import {
  runServerAiParseCapture,
  type ParseCaptureRequestBody,
  type ServerAiConfig,
} from './aiProxy.js';
import { DayBookServerDb } from './db.js';
import { dispatchDigestToChannels } from './webhook.js';

export interface ServerConfig {
  dataDir: string;
  dbPath?: string;
  authSecret: string;
  allowInsecureLocal?: boolean;
  maxBlobBytes?: number;
  fetchImpl?: typeof fetch;
  ai?: ServerAiConfig;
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

  // Single-user Bearer authentication hook (skip /api/health)
  app.addHook('onRequest', async (request, reply) => {
    if (request.url.startsWith('/api/health')) return;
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

  app.get('/api/health', async () => ({
    ok: true,
    service: 'daybook-server',
    version: APP_VERSION,
    latestSeq: db.getCurrentSeq(),
    aiAvailable: Boolean(config.ai?.apiKey?.trim()),
    serverTime: nowIso(),
  }));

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
    return db.pushChanges(body.changes ?? {});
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
    } catch (err) {
      console.error('[daybook-server] scheduler tick error:', err);
    }
  }, 60_000);
  timer.unref();

  return {
    app,
    db,
    stopScheduler: () => clearInterval(timer),
  };
}
