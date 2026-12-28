export type StatusGroup = 'todo' | 'active' | 'done';
export type Priority = 'none' | 'low' | 'medium' | 'high';
export type ProjectStatus = 'planned' | 'active' | 'on_hold' | 'completed';

export interface Status {
  id: string;
  name: string;
  groupType: StatusGroup;
  color: string;
  sortOrder: number;
  isSystem: boolean;
  updatedAt: string;
  deletedAt: string | null;
}

/**
 * Single-ownership life/work domain (Ultimate Brain "Area").
 * Determines the pastel card background tint on the Calendar and boards.
 */
export interface Area {
  id: string;
  name: string;
  /** Accent / text color */
  color: string;
  /** Soft pastel card background in light journal mode */
  cardBgLight: string;
  /** Soft low-saturation card tint in dark mode */
  cardBgDark: string;
  sortOrder: number;
  updatedAt: string;
  deletedAt: string | null;
}

/**
 * Optional goal-oriented grouping under a single Area (Ultimate Brain "Project").
 */
export interface Project {
  id: string;
  name: string;
  areaId: string | null;
  status: ProjectStatus;
  targetDate: string | null;
  notesMd: string;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  deletedAt: string | null;
}

export interface RecurrenceExceptions {
  /** Single occurrence dates (YYYY-MM-DD, original formula date) skipped / deleted */
  excludedDates?: string[];
  /** Single occurrence reschedules: originalFormulaDate (YYYY-MM-DD) -> movedToDate (YYYY-MM-DD) */
  movedDates?: Record<string, string>;
}

export type MonthlyRuleKind = 'day_of_month' | 'nth_workday' | 'nth_restday' | 'nth_weekday';
export type RestDayShift = 'none' | 'next_workday' | 'prev_workday';

export interface FixedSolarRecurrence extends RecurrenceExceptions {
  mode: 'fixed_solar';
  freq: 'daily' | 'workdays' | 'weekly' | 'monthly' | 'yearly';
  interval: number;
  byWeekday?: number[];
  dayOfMonth?: number | 'last';
  monthOfYear?: number;
  useChineseWorkdays?: boolean;
  /** Monthly positioning mode (defaults to 'day_of_month' when omitted) */
  monthlyKind?: MonthlyRuleKind;
  /** Positive (1..31 = "第 N 个") or negative (-1..-31 = "倒数第 N 个", -1 = 最后一个) */
  monthlyNth?: number;
  /** ISO weekday 1 (Mon) .. 7 (Sun) when monthlyKind === 'nth_weekday' */
  monthlyWeekday?: number;
  /** Optional shift when target lands on a rest day (for 'day_of_month' & 'nth_weekday') */
  shiftIfRestDay?: RestDayShift;
}

export interface AfterCompletionRecurrence extends RecurrenceExceptions {
  mode: 'after_completion';
  unit: 'day' | 'week' | 'month';
  interval: number;
}

export type LunarLeapStrategy = 'regular_only' | 'include_leap' | 'prefer_leap';

export interface FixedLunarRecurrence extends RecurrenceExceptions {
  mode: 'fixed_lunar';
  freq: 'monthly' | 'yearly';
  lunarMonth?: number;
  lunarDay: number;
  leapStrategy?: LunarLeapStrategy;
}

export type RecurrenceRule =
  | FixedSolarRecurrence
  | AfterCompletionRecurrence
  | FixedLunarRecurrence;

/**
 * Core Task / Event item (single unified table).
 * Strictly belongs to at most ONE Area (`areaId`) and optionally ONE Project (`projectId`).
 */
export interface Item {
  id: string;
  title: string;
  notesMd: string;
  statusId: string;
  priority: Priority;
  /** Optional person name for delegated / follow-up tracking ("交办中 · 张三") */
  assignee: string | null;
  /** Single Area ownership (determines card background color) */
  areaId: string | null;
  /** Optional Project under an Area */
  projectId: string | null;
  /** Pure local calendar date YYYY-MM-DD (nullable) */
  startDate: string | null;
  /** Pure local calendar date YYYY-MM-DD (nullable) */
  dueDate: string | null;
  recurrence: RecurrenceRule | null;
  nextOccurrenceDate: string | null;
  completedAt: string | null;
  /** Manual vertical ordering within a day/list (smaller ranks higher; null falls back to createdAt) */
  sortOrder?: number | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  deletedAt: string | null;
}

export interface Subtask {
  id: string;
  itemId: string;
  title: string;
  isDone: boolean;
  sortOrder: number;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CompletionLog {
  id: string;
  itemId: string;
  occurrenceDate: string;
  completedAt: string;
  note: string | null;
  updatedAt: string;
  deletedAt: string | null;
}

export type AttachmentUploadState = 'local_only' | 'synced';

export interface Attachment {
  id: string;
  itemId: string;
  sha256: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  uploadState: AttachmentUploadState;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface WebhookChannel {
  id: string;
  name: string;
  type: 'wecom' | 'feishu' | 'generic';
  url: string;
  enabled: boolean;
  secret?: string;
}

export interface WebhookSettings {
  enabled: boolean;
  pushTime: string;
  timezone: string;
  channels: WebhookChannel[];
}

export type ThemeMode = 'system' | 'light' | 'terracotta' | 'mist' | 'dark' | 'midnight';

export type AiCaptureMode = 'auto' | 'server' | 'direct' | 'local';
export type AiProvider = 'openai_compat' | 'gemini';

export interface AppSettings {
  themeMode: ThemeMode;
  syncServerUrl: string;
  syncAuthToken: string;
  deviceName: string;
  quickAddShortcut: string;
  weekStartsOn: 1 | 7;
  lastServerSeq: number;
  lastSyncedAt: string | null;
  aiMode?: AiCaptureMode;
  aiProvider?: AiProvider;
  aiBaseUrl?: string;
  aiApiKey?: string;
  aiChatModel?: string;
  aiAsrModel?: string;
}

export type CaptureBucket = 'inbox' | 'dated' | 'recurring';

export interface ParsedCaptureTask {
  bucket: CaptureBucket;
  title: string;
  startDate: string | null;
  dueDate: string | null;
  recurrence: RecurrenceRule | null;
  areaId: string | null;
  projectId: string | null;
  assignee: string | null;
  priority: Priority;
  statusId: string;
  notesMd: string;
  rawTranscript: string;
  source: 'ai' | 'local';
  bucketLabel: string;
}

export interface UrgentWidgetItem {
  id: string;
  title: string;
  tagColor: string;
  subtitle: string;
  urgencyLabel: string;
  urgencyTone: 'rose' | 'amber' | 'accent' | 'muted';
  isRecurring: boolean;
  isOverdue: boolean;
  occurrenceDate: string;
}

export interface SyncChangeset {
  statuses: Status[];
  areas: Area[];
  projects: Project[];
  items: Item[];
  subtasks: Subtask[];
  completionLogs: CompletionLog[];
  attachments: Attachment[];
}

export interface SyncPushRequest {
  deviceId: string;
  changes: SyncChangeset;
}

export interface SyncPushResponse {
  latestSeq: number;
  appliedCount: number;
  conflictItemIds: string[];
  serverTime: string;
}

export interface SyncPullResponse {
  latestSeq: number;
  changes: SyncChangeset;
  serverTime: string;
}

export interface BackupBlobEntry {
  mimeType: string;
  size: number;
  base64: string;
}

export interface BackupBundle {
  version: 2 | 3;
  exportedAt: string;
  appVersion?: string;
  data: SyncChangeset;
  blobs?: Record<string, BackupBlobEntry>;
}

export interface DigestEntry {
  itemId: string;
  title: string;
  statusName: string;
  assignee: string | null;
  dueDate: string | null;
  areaName: string | null;
  projectName: string | null;
  isRecurring: boolean;
  recurrenceLabel: string | null;
  overdueDays: number;
}

export interface DailyDigest {
  dateStr: string;
  lunarSummary: string;
  overdue: DigestEntry[];
  todayDue: DigestEntry[];
  todayRecurring: DigestEntry[];
  delegatedActive: DigestEntry[];
}

export interface HeatmapDay {
  dateStr: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface ReviewSummary {
  totalActive: number;
  totalDelegated: number;
  completedLast7Days: number;
  completedLast30Days: number;
  recurringCheckinsLast30Days: number;
  currentStreakDays: number;
  areaBreakdown: Array<{ areaId: string; name: string; color: string; count: number }>;
  assigneeBreakdown: Array<{ assignee: string; activeCount: number; overdueCount: number }>;
}

/**
 * Server-side Google Calendar bidirectional sync configuration (stored on VPS SQLite).
 */
export interface GoogleCalendarSettings {
  enabled: boolean;
  /** OAuth 2.0 Web Client ID (from Google Cloud Console or VPS env) */
  clientId: string;
  /** OAuth 2.0 Web Client Secret (masked as '' when returned via public GET unless updated) */
  clientSecret: string;
  /** Public base URL of this Veriday VPS instance, e.g. https://veriday.daoyaotu.cn */
  publicBaseUrl: string;
  /** Dedicated secondary calendar ID created/owned by Veriday for pushing pending tasks */
  dedicatedCalendarId: string;
  /** Display name of the dedicated secondary calendar (default: '派序 Veriday') */
  dedicatedCalendarName: string;
  /** Additional Google Calendar IDs to pull into Veriday (e.g. ['primary']) */
  pullCalendarIds: string[];
  /** Sync mode: bidirectional (recommended) or push_only */
  syncDirection: 'bidirectional' | 'push_only';
  /** Keep only unfinished tasks in Google Calendar (completed/archived/deleted items are removed) */
  onlyPending: boolean;
  /** Rolling horizon (days ahead) for expanding recurring items into Google Calendar */
  horizonDays: number;
  /** Background pull interval in minutes */
  pollIntervalMinutes: number;
  /** IANA timezone for event date/time alignment */
  timezone: string;
  /** Connected Google account email */
  connectedEmail: string;
  /** Last successful bidirectional sync timestamp (ISO) */
  lastSyncedAt: string | null;
  /** Last error message (empty string when healthy) */
  lastError: string;
}

export interface GoogleCalendarRemoteItem {
  id: string;
  summary: string;
  primary?: boolean;
  accessRole?: string;
  backgroundColor?: string;
  timeZone?: string;
}

export interface GoogleCalendarPublicStatus {
  settings: Omit<GoogleCalendarSettings, 'clientSecret'> & {
    hasClientSecret: boolean;
    envManagedCredentials: boolean;
  };
  connected: boolean;
  redirectUri: string;
  linkedCount: number;
  syncing: boolean;
}

export interface GoogleCalendarSyncReport {
  ok: boolean;
  pushedCreated: number;
  pushedUpdated: number;
  pushedDeleted: number;
  pulledCreated: number;
  pulledUpdated: number;
  pulledDeleted: number;
  dedicatedCalendarId?: string;
  dedicatedCalendarName?: string;
  syncedAt: string;
  error?: string;
}
