import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { STATUS_IDS, type Item } from '@daybook/core';
import { createServerApp } from '../app.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daybook-srv-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('DayBook private sync server', () => {
  it('enforces Bearer token auth, syncs items with note conflict merge, blobs, and webhook test', async () => {
    const dataDir = makeTempDir();
    const webhookRequests: Array<{ url: string; body: unknown }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      webhookRequests.push({
        url: String(input),
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return new Response(JSON.stringify({ errcode: 0 }), { status: 200 });
    };

    const { app, db, stopScheduler } = await createServerApp({
      dataDir,
      authSecret: 'super-secret-token',
      fetchImpl: mockFetch,
    });

    try {
      // Public health works without token
      const health = await app.inject({ method: 'GET', url: '/api/health' });
      expect(health.statusCode).toBe(200);
      expect(health.json().ok).toBe(true);

      // Sync endpoint rejects missing token
      const unauth = await app.inject({ method: 'GET', url: '/api/sync/pull' });
      expect(unauth.statusCode).toBe(401);

      const authHeaders = { authorization: 'Bearer super-secret-token' };

      // Initial pull includes seeded statuses (incl. 交办中) and tags
      const initialPull = await app.inject({
        method: 'GET',
        url: '/api/sync/pull?since=0',
        headers: authHeaders,
      });
      expect(initialPull.statusCode).toBe(200);
      const initialBody = initialPull.json();
      expect(initialBody.changes.statuses.some((s: { id: string }) => s.id === STATUS_IDS.DELEGATED)).toBe(true);
      expect(initialBody.changes.areas.length).toBeGreaterThanOrEqual(6);

      // Push an item from PC
      const itemV1: Item = {
        id: 'item_sync_1',
        title: '跟进年度体检预约',
        notesMd: 'PC端备注：已发消息给行政确认时间',
        statusId: STATUS_IDS.DELEGATED,
        priority: 'high',
        assignee: '小王',
        areaId: 'area_health',
        projectId: null,
        startDate: '2026-12-12',
        dueDate: '2026-12-12',
        recurrence: null,
        nextOccurrenceDate: null,
        completedAt: null,
        createdAt: '2026-12-12T01:00:00.000Z',
        updatedAt: '2026-12-12T01:00:00.000Z',
        archivedAt: null,
        deletedAt: null,
      };

      const push1 = await app.inject({
        method: 'POST',
        url: '/api/sync/push',
        headers: authHeaders,
        payload: {
          deviceId: 'win-pc',
          changes: {
            statuses: [],
            areas: [],
            projects: [],
            items: [itemV1],
            subtasks: [],
            completionLogs: [],
            attachments: [],
          },
        },
      });
      expect(push1.statusCode).toBe(200);
      expect(push1.json().appliedCount).toBe(1);

      // Concurrent offline edit from Android triggers conflict-preserving note merge
      const itemV2: Item = {
        ...itemV1,
        notesMd: '手机端备注：小王刚回复改到下周二',
        updatedAt: '2026-12-12T01:10:00.000Z',
      };
      const push2 = await app.inject({
        method: 'POST',
        url: '/api/sync/push',
        headers: authHeaders,
        payload: {
          deviceId: 'android-phone',
          changes: {
            statuses: [],
            areas: [],
            projects: [],
            items: [itemV2],
            subtasks: [],
            completionLogs: [],
            attachments: [],
          },
        },
      });
      expect(push2.statusCode).toBe(200);
      expect(push2.json().conflictItemIds).toEqual(['item_sync_1']);

      // Pull back and verify merged notes contain BOTH edits
      const pullAfter = await app.inject({
        method: 'GET',
        url: `/api/sync/pull?since=${initialBody.latestSeq}`,
        headers: authHeaders,
      });
      const pulledItem: Item = pullAfter.json().changes.items[0];
      expect(pulledItem.notesMd).toContain('手机端备注：小王刚回复改到下周二');
      expect(pulledItem.notesMd).toContain('PC端备注：已发消息给行政确认时间');

      // Blob deduplication + upload + download
      const sampleBytes = Buffer.from('hello-daybook-attachment-bytes');
      const sha256 = crypto.createHash('sha256').update(sampleBytes).digest('hex');

      const headMissing = await app.inject({
        method: 'HEAD',
        url: `/api/blobs/${sha256}`,
        headers: authHeaders,
      });
      expect(headMissing.statusCode).toBe(404);

      const putBlob = await app.inject({
        method: 'PUT',
        url: `/api/blobs/${sha256}`,
        headers: { ...authHeaders, 'content-type': 'application/octet-stream' },
        payload: sampleBytes,
      });
      expect(putBlob.statusCode).toBe(200);

      const headExists = await app.inject({
        method: 'HEAD',
        url: `/api/blobs/${sha256}`,
        headers: authHeaders,
      });
      expect(headExists.statusCode).toBe(200);

      const getBlob = await app.inject({
        method: 'GET',
        url: `/api/blobs/${sha256}`,
        headers: authHeaders,
      });
      expect(getBlob.statusCode).toBe(200);
      expect(getBlob.rawPayload.equals(sampleBytes)).toBe(true);

      // Configure WeCom + Feishu webhooks and trigger test digest
      const putWebhook = await app.inject({
        method: 'PUT',
        url: '/api/settings/webhook',
        headers: authHeaders,
        payload: {
          enabled: true,
          pushTime: '08:30',
          timezone: 'Asia/Shanghai',
          channels: [
            {
              id: 'ch_wecom',
              name: '企业微信',
              type: 'wecom',
              url: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=test',
              enabled: true,
            },
            {
              id: 'ch_feishu',
              name: '飞书',
              type: 'feishu',
              url: 'https://open.feishu.cn/open-apis/bot/v2/hook/test',
              enabled: true,
              secret: 'feishu-secret',
            },
          ],
        },
      });
      expect(putWebhook.statusCode).toBe(200);

      const testPush = await app.inject({
        method: 'POST',
        url: '/api/webhooks/test',
        headers: authHeaders,
      });
      expect(testPush.statusCode).toBe(200);
      expect(testPush.json().results).toHaveLength(2);
      expect(webhookRequests).toHaveLength(2);
      expect(JSON.stringify(webhookRequests[0].body)).toContain('跟进年度体检预约');
      expect((webhookRequests[1].body as { sign?: string }).sign).toBeTruthy();

      // Backup export
      const backup = await app.inject({
        method: 'GET',
        url: '/api/backup/export',
        headers: authHeaders,
      });
      expect(backup.statusCode).toBe(200);
      expect(backup.json().version).toBe(2);

      // Audio blob upload & download works seamlessly
      const audioBytes = Buffer.from('fake-m4a-voice-clip-bytes');
      const audioHash = crypto.createHash('sha256').update(audioBytes).digest('hex');
      const audioPut = await app.inject({
        method: 'PUT',
        url: `/api/blobs/${audioHash}`,
        headers: { ...authHeaders, 'content-type': 'audio/mp4' },
        payload: audioBytes,
      });
      expect(audioPut.statusCode).toBe(200);
      expect(audioPut.json().sha256).toBe(audioHash);

      // AI parse-capture gracefully falls back to local NLP when server AI key is not set
      const aiFallback = await app.inject({
        method: 'POST',
        url: '/api/ai/parse-capture',
        headers: authHeaders,
        payload: {
          text: '每个月第一个工作日提醒我核对月薪',
          today: '2026-12-13',
        },
      });
      expect(aiFallback.statusCode).toBe(200);
      expect(aiFallback.json().fallback).toBe(true);
      expect(aiFallback.json().parsed.bucket).toBe('recurring');
    } finally {
      stopScheduler();
      await app.close();
      db.close();
    }
  });

  it('proxies voice/text AI parsing when server AI config is enabled', async () => {
    const dataDir = makeTempDir();
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/audio/transcriptions')) {
        return new Response(JSON.stringify({ text: '今天下午找张三确认合同，很急' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  transcript: '今天下午找张三确认合同，很急',
                  bucket: 'dated',
                  title: '确认合同',
                  date: '2026-12-13',
                  priority: 'high',
                  assignee: '张三',
                  areaId: 'area_work',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const { app, db, stopScheduler } = await createServerApp({
      dataDir,
      authSecret: 'ai-token',
      fetchImpl: mockFetch,
      ai: {
        provider: 'openai_compat',
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-test',
        chatModel: 'qwen-test',
        asrModel: 'sensevoice-test',
      },
    });

    try {
      const health = await app.inject({ method: 'GET', url: '/api/health' });
      expect(health.json().aiAvailable).toBe(true);

      const res = await app.inject({
        method: 'POST',
        url: '/api/ai/parse-capture',
        headers: { authorization: 'Bearer ai-token' },
        payload: {
          audioBase64: Buffer.from('mock-audio').toString('base64'),
          audioMime: 'audio/mp4',
          today: '2026-12-13',
        },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.fallback).toBe(false);
      expect(body.parsed.bucket).toBe('dated');
      expect(body.parsed.assignee).toBe('张三');
      expect(body.parsed.priority).toBe('high');
      expect(body.parsed.title).toBe('确认合同');
    } finally {
      stopScheduler();
      await app.close();
      db.close();
    }
  });

  it('supports DashScope qwen3-asr-flash (input_audio) + qwen3.8-flash with enable_thinking=false', async () => {
    const dataDir = makeTempDir();
    const seenPayloads: Array<Record<string, unknown>> = [];
    const mockFetch: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      seenPayloads.push(body);
      if (body.model === 'qwen3-asr-flash') {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '每周五提醒我写销售周报，工作类' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  transcript: '每周五提醒我写销售周报，工作类',
                  bucket: 'recurring',
                  title: '写销售周报',
                  areaId: 'area_work',
                  recurrence: { mode: 'fixed_solar', freq: 'weekly', interval: 1, byWeekday: [5] },
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const { app, db, stopScheduler } = await createServerApp({
      dataDir,
      authSecret: 'dash-token',
      fetchImpl: mockFetch,
      ai: {
        provider: 'openai_compat',
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        apiKey: 'sk-dash-test',
        chatModel: 'qwen3.8-flash',
        asrModel: 'qwen3-asr-flash',
      },
    });

    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/ai/parse-capture',
        headers: { authorization: 'Bearer dash-token' },
        payload: {
          audioBase64: Buffer.from('mock-m4a').toString('base64'),
          audioMime: 'audio/mp4',
          today: '2026-12-20',
        },
      });
      expect(res.statusCode).toBe(200);
      const out = res.json();
      expect(out.fallback).toBe(false);
      expect(out.parsed.bucket).toBe('recurring');
      expect(out.parsed.title).toBe('写销售周报');
      expect(seenPayloads).toHaveLength(2);
      expect(seenPayloads[0].model).toBe('qwen3-asr-flash');
      expect(JSON.stringify(seenPayloads[0].messages)).toContain('data:audio/mp4;base64,');
      expect(seenPayloads[1].model).toBe('qwen3.8-flash');
      expect(seenPayloads[1].enable_thinking).toBe(false);
    } finally {
      stopScheduler();
      await app.close();
      db.close();
    }
  });

  it('persists and syncs Item.sortOrder for within-day vertical reordering', async () => {
    const dataDir = makeTempDir();
    const { app, db, stopScheduler } = await createServerApp({
      dataDir,
      authSecret: 'sort-secret',
    });

    try {
      const authHeaders = { authorization: 'Bearer sort-secret' };
      const initial = await app.inject({
        method: 'GET',
        url: '/api/sync/pull?since=0',
        headers: authHeaders,
      });
      const baseSeq = initial.json().latestSeq as number;

      const baseItem: Omit<Item, 'id' | 'title' | 'sortOrder'> = {
        notesMd: '',
        statusId: STATUS_IDS.TODO,
        priority: 'medium',
        assignee: null,
        areaId: 'area_work',
        projectId: null,
        startDate: '2026-12-28',
        dueDate: '2026-12-28',
        recurrence: null,
        nextOccurrenceDate: null,
        completedAt: null,
        createdAt: '2026-12-28T01:00:00.000Z',
        updatedAt: '2026-12-28T01:00:00.000Z',
        archivedAt: null,
        deletedAt: null,
      };

      const itemA: Item = { ...baseItem, id: 'item_order_a', title: '重要事项A', sortOrder: 200 };
      const itemB: Item = { ...baseItem, id: 'item_order_b', title: '置顶事项B', sortOrder: 100 };

      const push = await app.inject({
        method: 'POST',
        url: '/api/sync/push',
        headers: authHeaders,
        payload: {
          deviceId: 'win-pc',
          changes: {
            statuses: [],
            areas: [],
            projects: [],
            items: [itemA, itemB],
            subtasks: [],
            completionLogs: [],
            attachments: [],
          },
        },
      });
      expect(push.statusCode).toBe(200);
      expect(push.json().appliedCount).toBe(2);

      const pull = await app.inject({
        method: 'GET',
        url: `/api/sync/pull?since=${baseSeq}`,
        headers: authHeaders,
      });
      expect(pull.statusCode).toBe(200);
      const pulledItems = pull.json().changes.items as Item[];
      const map = new Map(pulledItems.map((i) => [i.id, i.sortOrder]));
      expect(map.get('item_order_a')).toBe(200);
      expect(map.get('item_order_b')).toBe(100);
    } finally {
      stopScheduler();
      await app.close();
      db.close();
    }
  });
});
