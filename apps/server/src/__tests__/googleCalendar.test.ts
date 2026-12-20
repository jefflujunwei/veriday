import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { STATUS_IDS, addDays, todayStr, type Item } from '@daybook/core';
import { createServerApp } from '../app.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daybook-gcal-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

interface MockEvent {
  id: string;
  etag: string;
  status: 'confirmed' | 'cancelled';
  summary?: string;
  description?: string;
  location?: string;
  updated: string;
  start?: { date?: string; dateTime?: string; timeZone?: string };
  end?: { date?: string; dateTime?: string; timeZone?: string };
  extendedProperties?: { private?: Record<string, string> };
}

function createMockGoogleApi() {
  const calendars = new Map<string, { id: string; summary: string; primary?: boolean; accessRole: string }>([
    [
      'jefflujunwei@gmail.com',
      { id: 'jefflujunwei@gmail.com', summary: '万达工作', primary: true, accessRole: 'owner' },
    ],
  ]);
  const eventsByCal = new Map<string, Map<string, MockEvent>>([
    ['jefflujunwei@gmail.com', new Map()],
  ]);
  let seq = 1;

  const nextEtag = () => `"etag-${++seq}"`;

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = (init?.method ?? 'GET').toUpperCase();
    const rawBody = init?.body ? String(init.body) : '';

    // OAuth token exchange / refresh
    if (url.href === 'https://oauth2.googleapis.com/token' && method === 'POST') {
      return new Response(
        JSON.stringify({
          access_token: 'mock-access-token',
          refresh_token: 'mock-refresh-token',
          expires_in: 3600,
          scope: 'https://www.googleapis.com/auth/calendar',
        }),
        { status: 200 },
      );
    }

    // Userinfo email
    if (url.href === 'https://www.googleapis.com/oauth2/v2/userinfo') {
      return new Response(JSON.stringify({ email: 'jefflujunwei@gmail.com' }), { status: 200 });
    }

    // Calendar list
    if (url.pathname === '/calendar/v3/users/me/calendarList' && method === 'GET') {
      return new Response(
        JSON.stringify({ items: Array.from(calendars.values()) }),
        { status: 200 },
      );
    }

    // Create secondary calendar
    if (url.pathname === '/calendar/v3/calendars' && method === 'POST') {
      const body = JSON.parse(rawBody) as { summary: string };
      const id = `veriday-cal-${++seq}@group.calendar.google.com`;
      const cal = { id, summary: body.summary, primary: false, accessRole: 'owner' };
      calendars.set(id, cal);
      eventsByCal.set(id, new Map());
      return new Response(JSON.stringify(cal), { status: 200 });
    }

    // Calendar events endpoints
    const evMatch = /^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/.exec(url.pathname);
    if (evMatch) {
      const calId = decodeURIComponent(evMatch[1]);
      const evId = evMatch[2] ? decodeURIComponent(evMatch[2]) : null;
      const store = eventsByCal.get(calId);
      if (!store) return new Response(JSON.stringify({ error: { message: 'Calendar not found' } }), { status: 404 });

      if (method === 'GET' && !evId) {
        return new Response(
          JSON.stringify({
            items: Array.from(store.values()),
            nextSyncToken: `sync-tok-${seq}`,
          }),
          { status: 200 },
        );
      }

      if (method === 'POST' && !evId) {
        const body = JSON.parse(rawBody) as Partial<MockEvent>;
        const id = `gev_${++seq}`;
        const created: MockEvent = {
          id,
          etag: nextEtag(),
          status: 'confirmed',
          summary: body.summary,
          description: body.description,
          start: body.start,
          end: body.end,
          extendedProperties: body.extendedProperties,
          updated: new Date().toISOString(),
        };
        store.set(id, created);
        return new Response(JSON.stringify(created), { status: 200 });
      }

      if (method === 'PATCH' && evId) {
        const existing = store.get(evId);
        if (!existing || existing.status === 'cancelled') {
          return new Response(null, { status: 404 });
        }
        const body = JSON.parse(rawBody) as Partial<MockEvent>;
        const updated: MockEvent = {
          ...existing,
          ...body,
          etag: nextEtag(),
          updated: new Date().toISOString(),
        };
        store.set(evId, updated);
        return new Response(JSON.stringify(updated), { status: 200 });
      }

      if (method === 'DELETE' && evId) {
        const existing = store.get(evId);
        if (existing) {
          existing.status = 'cancelled';
          existing.etag = nextEtag();
          existing.updated = new Date().toISOString();
        }
        return new Response(null, { status: 204 });
      }
    }

    return new Response(`Unhandled mock URL: ${method} ${url.href}`, { status: 500 });
  };

  return { fetchImpl, calendars, eventsByCal, nextEtag };
}

describe('Google Calendar bidirectional sync bridge', () => {
  it('completes OAuth, creates dedicated calendar, pushes pending items, removes completed items, and pulls Agent edits preserving timed hours', async () => {
    const dataDir = makeTempDir();
    const mock = createMockGoogleApi();
    const authHeaders = { authorization: 'Bearer vps-secret' };

    const { app, db, gcal, stopScheduler } = await createServerApp({
      dataDir,
      authSecret: 'vps-secret',
      fetchImpl: mock.fetchImpl,
      gcal: {
        clientId: 'test-client-id.apps.googleusercontent.com',
        clientSecret: 'test-client-secret',
        publicBaseUrl: 'https://veriday.daoyaotu.cn',
      },
    });

    try {
      // 1. Check initial config status
      const cfg1 = await app.inject({
        method: 'GET',
        url: '/api/gcal/config',
        headers: authHeaders,
      });
      expect(cfg1.statusCode).toBe(200);
      expect(cfg1.json().connected).toBe(false);
      expect(cfg1.json().redirectUri).toBe('https://veriday.daoyaotu.cn/api/gcal/oauth/callback');

      // 2. Start OAuth & complete callback (without Bearer header — browser redirect!)
      const startRes = await app.inject({
        method: 'POST',
        url: '/api/gcal/oauth/start',
        headers: authHeaders,
      });
      expect(startRes.statusCode).toBe(200);
      const authUrl = new URL(startRes.json().authUrl);
      const state = authUrl.searchParams.get('state')!;
      expect(state).toBeTruthy();

      const cbRes = await app.inject({
        method: 'GET',
        url: `/api/gcal/oauth/callback?code=auth-code-123&state=${encodeURIComponent(state)}`,
      });
      expect(cbRes.statusCode).toBe(200);
      expect(cbRes.body).toContain('Google Calendar 已连接成功');

      // Dedicated secondary calendar '派序 Veriday' should have been auto-created
      const cfg2 = await app.inject({
        method: 'GET',
        url: '/api/gcal/config',
        headers: authHeaders,
      });
      const dedicatedCalId = cfg2.json().settings.dedicatedCalendarId as string;
      expect(cfg2.json().connected).toBe(true);
      expect(cfg2.json().settings.connectedEmail).toBe('jefflujunwei@gmail.com');
      expect(dedicatedCalId).toContain('@group.calendar.google.com');

      // Enable pulling from primary work calendar too
      await app.inject({
        method: 'PUT',
        url: '/api/gcal/config',
        headers: authHeaders,
        payload: {
          pullCalendarIds: ['jefflujunwei@gmail.com'],
          onlyPending: true,
          syncDirection: 'bidirectional',
        },
      });

      // 3. Push a pending Veriday task + an undated inbox task + a completed task
      const today = todayStr();
      const tomorrow = addDays(today, 1);
      const dayAfter = addDays(today, 2);
      const baseNow = new Date().toISOString();

      const pendingTask: Item = {
        id: 'item_pending_1',
        title: '提交季度预算表',
        notesMd: '找财务确认税率',
        statusId: STATUS_IDS.TODO,
        priority: 'high',
        assignee: null,
        areaId: 'area_work',
        projectId: null,
        startDate: tomorrow,
        dueDate: tomorrow,
        recurrence: null,
        nextOccurrenceDate: null,
        completedAt: null,
        createdAt: baseNow,
        updatedAt: baseNow,
        archivedAt: null,
        deletedAt: null,
      };
      const inboxTask: Item = {
        ...pendingTask,
        id: 'item_inbox_1',
        title: '无日期随手记',
        startDate: null,
        dueDate: null,
      };
      const doneTask: Item = {
        ...pendingTask,
        id: 'item_done_1',
        title: '已完成任务不应推到Google',
        statusId: STATUS_IDS.DONE,
        completedAt: baseNow,
      };

      db.pushChanges({ items: [pendingTask, inboxTask, doneTask] });

      // Seed an external timed meeting created by another Agent on primary calendar
      mock.eventsByCal.get('jefflujunwei@gmail.com')!.set('agent_meeting_1', {
        id: 'agent_meeting_1',
        etag: mock.nextEtag(),
        status: 'confirmed',
        summary: '产品方案评审会',
        description: '由 Agent 自动安排',
        location: '3楼会议室',
        start: { dateTime: `${tomorrow}T14:00:00+08:00`, timeZone: 'Asia/Shanghai' },
        end: { dateTime: `${tomorrow}T15:30:00+08:00`, timeZone: 'Asia/Shanghai' },
        updated: new Date(Date.now() + 1000).toISOString(),
      });

      // Run first bidirectional sync
      const sync1 = await gcal.syncNow();
      expect(sync1.ok).toBe(true);
      expect(sync1.pushedCreated).toBe(1); // only pendingTask pushed (inbox & done excluded!)
      expect(sync1.pulledCreated).toBe(1); // agent_meeting_1 pulled from primary!

      const dedicatedEvents = Array.from(mock.eventsByCal.get(dedicatedCalId)!.values()).filter(
        (e) => e.status !== 'cancelled',
      );
      expect(dedicatedEvents).toHaveLength(1);
      expect(dedicatedEvents[0].summary).toBe('提交季度预算表');
      expect(dedicatedEvents[0].start?.date).toBe(tomorrow);
      expect(dedicatedEvents[0].end?.date).toBe(dayAfter); // exclusive end date

      // Check pulled meeting inside Veriday DB
      const importedMeeting = db
        .getAllData()
        .items.find((i) => i.title.includes('产品方案评审会'));
      expect(importedMeeting).toBeDefined();
      expect(importedMeeting?.title).toBe('[14:00-15:30] 产品方案评审会');
      expect(importedMeeting?.startDate).toBe(tomorrow);
      expect(importedMeeting?.notesMd).toContain('📍 3楼会议室');

      // 4. Drag that imported meeting in Veriday to dayAfter -> Google should keep 14:00-15:30 clock!
      db.pushChanges({
        items: [
          {
            ...importedMeeting!,
            startDate: dayAfter,
            dueDate: dayAfter,
            updatedAt: new Date(Date.now() + 5000).toISOString(),
          },
        ],
      });

      const sync2 = await gcal.syncNow();
      expect(sync2.ok).toBe(true);
      expect(sync2.pushedUpdated).toBe(1);
      const updatedMeetingOnGoogle = mock.eventsByCal
        .get('jefflujunwei@gmail.com')!
        .get('agent_meeting_1')!;
      expect(updatedMeetingOnGoogle.start?.dateTime).toBe(`${dayAfter}T14:00:00+08:00`);
      expect(updatedMeetingOnGoogle.end?.dateTime).toBe(`${dayAfter}T15:30:00+08:00`);

      // 5. Mark pendingTask as DONE in Veriday -> since onlyPending=true, it MUST be deleted from Google!
      db.pushChanges({
        items: [
          {
            ...pendingTask,
            statusId: STATUS_IDS.DONE,
            completedAt: new Date(Date.now() + 8000).toISOString(),
            updatedAt: new Date(Date.now() + 8000).toISOString(),
          },
        ],
      });

      const sync3 = await gcal.syncNow();
      expect(sync3.ok).toBe(true);
      expect(sync3.pushedDeleted).toBe(1);
      const activeDedicatedAfterDone = Array.from(
        mock.eventsByCal.get(dedicatedCalId)!.values(),
      ).filter((e) => e.status !== 'cancelled');
      expect(activeDedicatedAfterDone).toHaveLength(0);
    } finally {
      stopScheduler();
      await app.close();
      db.close();
    }
  });
});
