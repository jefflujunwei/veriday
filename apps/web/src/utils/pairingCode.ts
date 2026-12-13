export interface ParsedPairingCode {
  serverUrl: string;
  authToken: string;
  hostName?: string;
}

export function buildPairingUri(serverUrl: string, authToken: string, hostName?: string): string {
  const params = new URLSearchParams();
  params.set('u', serverUrl.trim().replace(/\/+$/, ''));
  params.set('t', authToken.trim());
  if (hostName?.trim()) {
    params.set('n', hostName.trim());
  }
  return `veriday-pair://v1?${params.toString()}`;
}

export function parsePairingCode(raw: string): ParsedPairingCode | null {
  const clean = raw.trim();
  if (!clean) return null;

  // Format 1: veriday-pair://v1?u=...&t=...&n=...
  if (clean.startsWith('veriday-pair://')) {
    try {
      const qIdx = clean.indexOf('?');
      if (qIdx < 0) return null;
      const params = new URLSearchParams(clean.slice(qIdx + 1));
      const u = params.get('u')?.trim() ?? '';
      const t = params.get('t')?.trim() ?? '';
      const n = params.get('n')?.trim() || undefined;
      if (!u || !/^https?:\/\//i.test(u)) return null;
      return { serverUrl: u.replace(/\/+$/, ''), authToken: t, hostName: n };
    } catch {
      return null;
    }
  }

  // Format 2: JSON payload { url/serverUrl, token/authToken, name? }
  if (clean.startsWith('{')) {
    try {
      const obj = JSON.parse(clean) as Record<string, unknown>;
      const u = String(obj.serverUrl ?? obj.url ?? obj.u ?? '').trim();
      const t = String(obj.authToken ?? obj.token ?? obj.t ?? '').trim();
      const n = String(obj.hostName ?? obj.name ?? obj.n ?? '').trim() || undefined;
      if (!u || !/^https?:\/\//i.test(u)) return null;
      return { serverUrl: u.replace(/\/+$/, ''), authToken: t, hostName: n };
    } catch {
      return null;
    }
  }

  return null;
}
