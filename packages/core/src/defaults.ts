import type {
  AiProvider,
  AppSettings,
  Area,
  GoogleCalendarSettings,
  Status,
  WebhookSettings,
} from './types.js';

export const APP_NAME = '派序';
export const APP_ENGLISH_NAME = 'veriday';
export const APP_DISPLAY_NAME = '派序 veriday';
export const APP_VERSION = '0.5.9';

const SEED_EPOCH = '2026-01-01T00:00:00.000Z';

export const STATUS_IDS = {
  TODO: 'status_todo',
  DOING: 'status_doing',
  DELEGATED: 'status_delegated',
  DONE: 'status_done',
  CANCELLED: 'status_cancelled',
} as const;

export const DEFAULT_STATUSES: Status[] = [
  {
    id: STATUS_IDS.TODO,
    name: '待办',
    groupType: 'todo',
    color: '#D9383A',
    sortOrder: 0,
    isSystem: true,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: STATUS_IDS.DOING,
    name: '进行中',
    groupType: 'active',
    color: '#2563EB',
    sortOrder: 1,
    isSystem: true,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: STATUS_IDS.DELEGATED,
    name: '交办中',
    groupType: 'active',
    color: '#C25E00',
    sortOrder: 2,
    isSystem: true,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: STATUS_IDS.DONE,
    name: '已完成',
    groupType: 'done',
    color: '#059669',
    sortOrder: 3,
    isSystem: true,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: STATUS_IDS.CANCELLED,
    name: '已取消',
    groupType: 'done',
    color: '#64748B',
    sortOrder: 4,
    isSystem: true,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
];

/**
 * Distinct high-contrast color presets for Status pills (ordered by perceptual separation
 * so custom statuses never collide visually with system statuses).
 */
export const STATUS_COLOR_PRESETS: Array<{ name: string; color: string }> = [
  { name: '鲜红（待办）', color: '#D9383A' },
  { name: '亮蓝（进行中）', color: '#2563EB' },
  { name: '琥珀橙（交办）', color: '#C25E00' },
  { name: '翡翠绿（完成）', color: '#059669' },
  { name: '冷灰（取消）', color: '#64748B' },
  { name: '紫罗兰（挂起）', color: '#7C3AED' },
  { name: '青碧（等待）', color: '#0891B2' },
  { name: '玫红（加急）', color: '#DB2777' },
  { name: '靛蓝（评审）', color: '#4F46E5' },
  { name: '橄榄金（复核）', color: '#A16207' },
];

export interface AreaColorPreset {
  name: string;
  color: string;
  cardBgLight: string;
  cardBgDark: string;
}

export const AREA_COLOR_PRESETS: AreaColorPreset[] = [
  { name: '钴蓝', color: '#1D4ED8', cardBgLight: '#DBEAFE', cardBgDark: '#172A4A' },
  { name: '翠绿', color: '#047857', cardBgLight: '#D1FAE5', cardBgDark: '#123328' },
  { name: '明阳黄', color: '#A16207', cardBgLight: '#FEF08A', cardBgDark: '#393010' },
  { name: '朱砂红', color: '#BE123C', cardBgLight: '#FECDD3', cardBgDark: '#3E1722' },
  { name: '紫罗兰', color: '#6D28D9', cardBgLight: '#E9D5FF', cardBgDark: '#2C1B47' },
  { name: '湖青蓝', color: '#0E7490', cardBgLight: '#CFFAFE', cardBgDark: '#11333D' },
  { name: '活力橙', color: '#C2410C', cardBgLight: '#FED7AA', cardBgDark: '#3D2012' },
  { name: '玫红粉', color: '#BE185D', cardBgLight: '#FBCFE8', cardBgDark: '#3D182E' },
  { name: '靛青蓝', color: '#4338CA', cardBgLight: '#E0E7FF', cardBgDark: '#1F214A' },
  { name: '青柠绿', color: '#4D7C0F', cardBgLight: '#D9F99D', cardBgDark: '#233312' },
  { name: '碧玉青', color: '#0F766E', cardBgLight: '#CCFBF1', cardBgDark: '#113430' },
  { name: '琥珀金', color: '#B45309', cardBgLight: '#FDE68A', cardBgDark: '#3A2A10' },
  { name: '赤陶红', color: '#B91C1C', cardBgLight: '#FECACA', cardBgDark: '#3D1818' },
  { name: '洋红紫', color: '#A21CAF', cardBgLight: '#F5D0FE', cardBgDark: '#38183E' },
  { name: '焦糖棕', color: '#92400E', cardBgLight: '#F5DEC9', cardBgDark: '#362417' },
  { name: '石墨灰', color: '#334155', cardBgLight: '#E2E8F0', cardBgDark: '#232B36' },
];

function clampChannel(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function toHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => clampChannel(v).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Derive a high-contrast Area color triple (accent + light card bg + dark card bg)
 * from any user-picked hex color.
 */
export function deriveAreaPaletteFromHex(hex: string): {
  color: string;
  cardBgLight: string;
  cardBgDark: string;
} {
  const clean = hex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    const fb = AREA_COLOR_PRESETS[0];
    return { color: fb.color, cardBgLight: fb.cardBgLight, cardBgDark: fb.cardBgDark };
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);

  // Ensure accent text remains legible on light card surfaces
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const accentScale = lum > 0.7 ? 0.62 : lum > 0.58 ? 0.78 : 1;
  const color = toHex(r * accentScale, g * accentScale, b * accentScale);

  // Clearly visible light surface (~22% chroma tint) & rich dark surface (~26% chroma tint)
  const cardBgLight = toHex(r * 0.22 + 255 * 0.78, g * 0.22 + 255 * 0.78, b * 0.22 + 255 * 0.78);
  const cardBgDark = toHex(r * 0.26 + 20 * 0.74, g * 0.26 + 24 * 0.74, b * 0.26 + 28 * 0.74);

  return { color, cardBgLight, cardBgDark };
}

export const DEFAULT_AREAS: Area[] = [
  {
    id: 'area_work',
    name: '工作',
    color: '#1D4ED8',
    cardBgLight: '#DBEAFE',
    cardBgDark: '#172A4A',
    sortOrder: 0,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: 'area_life',
    name: '生活',
    color: '#047857',
    cardBgLight: '#D1FAE5',
    cardBgDark: '#123328',
    sortOrder: 1,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: 'area_study',
    name: '学习',
    color: '#A16207',
    cardBgLight: '#FEF08A',
    cardBgDark: '#393010',
    sortOrder: 2,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: 'area_health',
    name: '健康',
    color: '#BE123C',
    cardBgLight: '#FECDD3',
    cardBgDark: '#3E1722',
    sortOrder: 3,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: 'area_finance',
    name: '财务',
    color: '#6D28D9',
    cardBgLight: '#E9D5FF',
    cardBgDark: '#2C1B47',
    sortOrder: 4,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: 'area_family',
    name: '家庭',
    color: '#0E7490',
    cardBgLight: '#CFFAFE',
    cardBgDark: '#11333D',
    sortOrder: 5,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
];

export interface AiProviderPreset {
  id: string;
  name: string;
  provider: AiProvider;
  baseUrl: string;
  chatModel: string;
  asrModel: string;
  note: string;
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'siliconflow',
    name: '硅基流动 SiliconFlow（国内推荐）',
    provider: 'openai_compat',
    baseUrl: 'https://api.siliconflow.cn/v1',
    chatModel: 'Qwen/Qwen2.5-7B-Instruct',
    asrModel: 'FunAudioLLM/SenseVoiceSmall',
    note: '国内直连、内置免费中文语音转写 SenseVoice + 轻量 Qwen 解析',
  },
  {
    id: 'dashscope',
    name: '阿里云百炼 / 通义千问',
    provider: 'openai_compat',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    chatModel: 'qwen-plus',
    asrModel: '',
    note: '适合文字解析或配合服务端统一语音转写',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    provider: 'openai_compat',
    baseUrl: 'https://api.deepseek.com/v1',
    chatModel: 'deepseek-chat',
    asrModel: '',
    note: '超高性价比中文语义理解（文本/输入法语音直解）',
  },
  {
    id: 'gemini',
    name: 'Google Gemini（原生音频一步直解）',
    provider: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    chatModel: 'gemini-2.5-flash',
    asrModel: '',
    note: '单次多模态请求直接完成语音听写 + 三类待办拆解',
  },
  {
    id: 'custom',
    name: '自定义 OpenAI 兼容接口',
    provider: 'openai_compat',
    baseUrl: '',
    chatModel: '',
    asrModel: '',
    note: '兼容 OneAPI / NewAPI / OpenRouter / 自建中转',
  },
];

export const DEFAULT_SETTINGS: AppSettings = {
  themeMode: 'system',
  syncServerUrl: '',
  syncAuthToken: '',
  deviceName: '我的设备',
  quickAddShortcut: 'Alt+Shift+Space',
  weekStartsOn: 7, // Sunday-first matches user's Notion screenshot (周日..周六), configurable to Monday
  lastServerSeq: 0,
  lastSyncedAt: null,
  aiMode: 'auto',
  aiProvider: 'openai_compat',
  aiBaseUrl: '',
  aiApiKey: '',
  aiChatModel: '',
  aiAsrModel: '',
};

export const DEFAULT_WEBHOOK_SETTINGS: WebhookSettings = {
  enabled: false,
  pushTime: '08:30',
  timezone: 'Asia/Shanghai',
  channels: [],
};

export const DEFAULT_GOOGLE_CALENDAR_SETTINGS: GoogleCalendarSettings = {
  enabled: true,
  clientId: '',
  clientSecret: '',
  publicBaseUrl: '',
  dedicatedCalendarId: '',
  dedicatedCalendarName: '派序 Veriday',
  pullCalendarIds: [],
  syncDirection: 'bidirectional',
  onlyPending: true,
  horizonDays: 60,
  pollIntervalMinutes: 2,
  timezone: 'Asia/Shanghai',
  connectedEmail: '',
  lastSyncedAt: null,
  lastError: '',
};
