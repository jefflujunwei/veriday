import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import type { DesktopLocalStore } from './db';

export interface LanAddressCandidate {
  ip: string;
  iface: string;
  label: string;
  url: string;
  priority: number;
}

export interface LanSyncHostStatus {
  running: boolean;
  enabled: boolean;
  port: number;
  secret: string;
  addresses: LanAddressCandidate[];
  primaryUrl: string;
  deviceName: string;
  error?: string;
}

const SHA256_RE = /^[a-f0-9]{64}$/;
const MAX_BLOB_BYTES = 25 * 1024 * 1024;
const MAX_JSON_BYTES = 20 * 1024 * 1024;

function safeTokenMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Discovers local IPv4 addresses sorted by usefulness for phone pairing:
 * 1) Wi-Fi / Ethernet LAN (192.168.*, 10.*)
 * 2) Tailscale / overlay VPN (100.*)
 * 3) Other private ranges (172.16-31.*, excluding virtual adapters where possible)
 */
export function discoverLanAddresses(port: number): LanAddressCandidate[] {
  const ifaces = os.networkInterfaces();
  const list: LanAddressCandidate[] = [];

  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    const lowerName = name.toLowerCase();
    const isVirtual = /vethernet|wsl|hyper-v|docker|vmware|virtualbox|loopback|vbox|bridge|awdl|llw/.test(lowerName);

    for (const info of entries) {
      if (info.family !== 'IPv4' || info.internal) continue;
      const ip = info.address;
      if (ip.startsWith('169.254.')) continue; // link-local unusable

      let priority = 50;
      let label = '局域网';
      if (ip.startsWith('100.')) {
        priority = 20;
        label = 'Tailscale / 组网';
      } else if (ip.startsWith('192.168.') || ip.startsWith('10.')) {
        priority = isVirtual ? 60 : 10;
        label = isVirtual
          ? '虚拟网卡'
          : /wi-?fi|wlan|无线|^en0$/i.test(name)
            ? 'Wi-Fi 局域网'
            : '有线局域网';
      } else if (ip.startsWith('172.')) {
        priority = isVirtual ? 70 : 30;
        label = isVirtual ? '虚拟网卡' : '内网';
      }

      list.push({
        ip,
        iface: name,
        label,
        url: `http://${ip}:${port}`,
        priority,
      });
    }
  }

  list.sort((a, b) => a.priority - b.priority || a.ip.localeCompare(b.ip));
  // Hide virtual adapters if we already found real Wi-Fi/Ethernet/Tailscale addresses
  const realOnes = list.filter((a) => a.priority < 60);
  return realOnes.length > 0 ? realOnes : list;
}

function readRequestBuffer(req: http.IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function setCorsHeaders(res: http.ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, PUT, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Id');
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  setCorsHeaders(res);
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

/**
 * Zero-dependency embedded LAN Sync Host running inside the Windows Electron app.
 * Speaks the exact same REST sync protocol as @daybook/server directly against DesktopLocalStore.
 */
export class DesktopLanSyncHost {
  private server: http.Server | null = null;
  private running = false;
  private boundPort = 8787;
  private activeSecret = '';
  private lastError = '';

  constructor(
    private readonly store: DesktopLocalStore,
    private readonly onRemoteChange: () => void,
    private readonly appVersion = '0.5.0',
  ) {}

  async start(port: number, secret: string): Promise<LanSyncHostStatus> {
    await this.stop();
    this.lastError = '';
    this.activeSecret = secret;
    this.boundPort = port;

    return new Promise((resolve) => {
      const srv = http.createServer((req, res) => {
        void this.handleRequest(req, res);
      });

      srv.once('error', (err: NodeJS.ErrnoException) => {
        this.running = false;
        this.server = null;
        this.lastError =
          err.code === 'EADDRINUSE'
            ? `端口 ${port} 已被占用，请更换其他端口（如 8788）`
            : `启动失败：${err.message}`;
        resolve(this.getStatus());
      });

      srv.listen(port, '0.0.0.0', () => {
        const addr = srv.address();
        if (addr && typeof addr === 'object') {
          this.boundPort = addr.port;
        }
        this.server = srv;
        this.running = true;
        this.lastError = '';
        resolve(this.getStatus());
      });
    });
  }

  async stop(): Promise<void> {
    if (!this.server) {
      this.running = false;
      return;
    }
    const srv = this.server;
    this.server = null;
    this.running = false;
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
    });
  }

  getStatus(): LanSyncHostStatus {
    const cfg = this.store.getLanHostConfig();
    const settings = this.store.getSettings();
    const port = this.running ? this.boundPort : cfg.port;
    const addresses = discoverLanAddresses(port);
    const primaryUrl = addresses[0]?.url ?? `http://127.0.0.1:${port}`;

    return {
      running: this.running,
      enabled: cfg.enabled,
      port,
      secret: cfg.secret,
      addresses,
      primaryUrl,
      deviceName:
        typeof settings.deviceName === 'string' && settings.deviceName.trim()
          ? settings.deviceName.trim()
          : os.hostname() || 'Windows PC',
      error: this.lastError || undefined,
    };
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    setCorsHeaders(res);
    const method = (req.method ?? 'GET').toUpperCase();
    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = parsedUrl.pathname;

    // Public health endpoint (no auth required)
    if (method === 'GET' && pathname === '/api/health') {
      const settings = this.store.getSettings();
      sendJson(res, 200, {
        ok: true,
        service: 'veriday-desktop-lan',
        version: this.appVersion,
        latestSeq: this.store.getLanSyncSeq(),
        aiAvailable: false,
        deviceName:
          typeof settings.deviceName === 'string' ? settings.deviceName : 'Windows PC',
        serverTime: new Date().toISOString(),
      });
      return;
    }

    // Bearer token check for all data routes
    const authHeader = req.headers.authorization ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token || !this.activeSecret || !safeTokenMatch(token, this.activeSecret)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    try {
      if (method === 'POST' && pathname === '/api/sync/push') {
        const raw = await readRequestBuffer(req, MAX_JSON_BYTES);
        const body = raw.length > 0 ? (JSON.parse(raw.toString('utf-8')) as { changes?: Record<string, Array<Record<string, unknown> & { id: string }>> }) : {};
        const result = this.store.pushFromLanClient(body.changes ?? {});
        if (result.appliedCount > 0) {
          this.onRemoteChange();
        }
        sendJson(res, 200, result);
        return;
      }

      if (method === 'GET' && pathname === '/api/sync/pull') {
        const since = Number(parsedUrl.searchParams.get('since') ?? 0);
        const result = this.store.pullForLanClient(Number.isFinite(since) ? since : 0);
        sendJson(res, 200, result);
        return;
      }

      if (pathname.startsWith('/api/blobs/')) {
        const hash = pathname.slice('/api/blobs/'.length).toLowerCase();
        if (!SHA256_RE.test(hash)) {
          sendJson(res, 400, { error: 'Invalid SHA-256 hash' });
          return;
        }

        if (method === 'HEAD') {
          if (!this.store.hasBlob(hash)) {
            res.writeHead(404);
            res.end();
            return;
          }
          const bytes = this.store.getBlob(hash);
          res.writeHead(200, { 'Content-Length': String(bytes?.byteLength ?? 0) });
          res.end();
          return;
        }

        if (method === 'PUT') {
          const buf = await readRequestBuffer(req, MAX_BLOB_BYTES);
          const computed = crypto.createHash('sha256').update(buf).digest('hex');
          if (computed !== hash) {
            sendJson(res, 400, { error: 'SHA-256 checksum mismatch', computed });
            return;
          }
          this.store.putBlob(hash, new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
          sendJson(res, 200, { ok: true, sha256: hash, sizeBytes: buf.byteLength });
          return;
        }

        if (method === 'GET') {
          const bytes = this.store.getBlob(hash);
          if (!bytes) {
            sendJson(res, 404, { error: 'Blob not found' });
            return;
          }
          const out = Buffer.from(bytes);
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Cache-Control': 'public, max-age=31536000, immutable',
            'Content-Length': String(out.byteLength),
          });
          res.end(out);
          return;
        }
      }

      if (method === 'GET' && pathname === '/api/backup/export') {
        const pull = this.store.pullForLanClient(0);
        sendJson(res, 200, {
          version: 2,
          exportedAt: new Date().toISOString(),
          data: pull.changes,
        });
        return;
      }

      // Optional graceful fallback if Android overlay pings desktop LAN host for AI parse
      if (method === 'POST' && pathname === '/api/ai/parse-capture') {
        sendJson(res, 200, { ok: true, fallback: true });
        return;
      }

      sendJson(res, 404, { error: 'Not Found' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'PAYLOAD_TOO_LARGE') {
        sendJson(res, 413, { error: 'Payload too large' });
        return;
      }
      sendJson(res, 500, { error: msg });
    }
  }
}
