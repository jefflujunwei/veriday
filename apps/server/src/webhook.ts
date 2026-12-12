import crypto from 'node:crypto';
import {
  formatDigestMarkdown,
  type DailyDigest,
  type WebhookChannel,
} from '@daybook/core';

export interface WebhookDispatchResult {
  channelId: string;
  channelName: string;
  type: WebhookChannel['type'];
  ok: boolean;
  statusCode?: number;
  error?: string;
}

function buildFeishuSignature(secret: string, timestampSec: string): string {
  const stringToSign = `${timestampSec}\n${secret}`;
  return crypto.createHmac('sha256', stringToSign).update('').digest('base64');
}

export function buildWebhookPayload(channel: WebhookChannel, digest: DailyDigest): unknown {
  const markdown = formatDigestMarkdown(digest);

  if (channel.type === 'wecom') {
    return {
      msgtype: 'markdown',
      markdown: {
        content: markdown,
      },
    };
  }

  if (channel.type === 'feishu') {
    const payload: Record<string, unknown> = {
      msg_type: 'interactive',
      card: {
        config: { wide_screen_mode: true },
        header: {
          template: 'orange',
          title: {
            tag: 'plain_text',
            content: `拾光 DayBook · 今日简报 (${digest.dateStr})`,
          },
        },
        elements: [
          {
            tag: 'markdown',
            content: markdown,
          },
        ],
      },
    };

    if (channel.secret && channel.secret.trim()) {
      const ts = String(Math.floor(Date.now() / 1000));
      payload.timestamp = ts;
      payload.sign = buildFeishuSignature(channel.secret.trim(), ts);
    }
    return payload;
  }

  // Generic JSON webhook
  return {
    event: 'daybook.daily_digest',
    date: digest.dateStr,
    title: `拾光 DayBook · 今日简报 (${digest.dateStr})`,
    markdown,
    digest,
  };
}

export async function dispatchDigestToChannels(
  digest: DailyDigest,
  channels: WebhookChannel[],
  fetchImpl: typeof fetch = fetch,
): Promise<WebhookDispatchResult[]> {
  const enabledChannels = channels.filter((c) => c.enabled && c.url.trim().length > 0);
  const results: WebhookDispatchResult[] = [];

  for (const ch of enabledChannels) {
    try {
      const payload = buildWebhookPayload(ch, digest);
      const res = await fetchImpl(ch.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
      results.push({
        channelId: ch.id,
        channelName: ch.name,
        type: ch.type,
        ok: res.ok,
        statusCode: res.status,
        error: res.ok ? undefined : await res.text().catch(() => res.statusText),
      });
    } catch (err) {
      results.push({
        channelId: ch.id,
        channelName: ch.name,
        type: ch.type,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return results;
}
