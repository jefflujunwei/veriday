import type { AppSettings, Area, Status, WebhookSettings } from './types.js';

export const APP_NAME = '派序';
export const APP_ENGLISH_NAME = 'veriday';
export const APP_DISPLAY_NAME = '派序 veriday';
export const APP_VERSION = '0.3.0';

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
    color: '#C86D6D',
    sortOrder: 0,
    isSystem: true,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: STATUS_IDS.DOING,
    name: '进行中',
    groupType: 'active',
    color: '#4E7CA6',
    sortOrder: 1,
    isSystem: true,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: STATUS_IDS.DELEGATED,
    name: '交办中',
    groupType: 'active',
    color: '#C96A4B',
    sortOrder: 2,
    isSystem: true,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: STATUS_IDS.DONE,
    name: '已完成',
    groupType: 'done',
    color: '#5C8A6D',
    sortOrder: 3,
    isSystem: true,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: STATUS_IDS.CANCELLED,
    name: '已取消',
    groupType: 'done',
    color: '#9B9186',
    sortOrder: 4,
    isSystem: true,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
];

export interface AreaColorPreset {
  name: string;
  color: string;
  cardBgLight: string;
  cardBgDark: string;
}

export const AREA_COLOR_PRESETS: AreaColorPreset[] = [
  { name: '雾霾蓝', color: '#4B7296', cardBgLight: '#EEF4FA', cardBgDark: '#1F2A35' },
  { name: '鼠尾草绿', color: '#537F65', cardBgLight: '#EDF5F0', cardBgDark: '#1E2D24' },
  { name: '暖赭黄', color: '#B07B2F', cardBgLight: '#FBF4E4', cardBgDark: '#332919' },
  { name: '柔珊瑚', color: '#BA5C5C', cardBgLight: '#FBEFEF', cardBgDark: '#352222' },
  { name: '浅灰紫', color: '#786094', cardBgLight: '#F3EFF8', cardBgDark: '#2A2333' },
  { name: '暖杏橘', color: '#C46D45', cardBgLight: '#FCF1E9', cardBgDark: '#36251D' },
  { name: '青瓷蓝', color: '#4C828C', cardBgLight: '#ECF5F7', cardBgDark: '#1E2D30' },
  { name: '焦糖暖褐', color: '#8E6B4B', cardBgLight: '#F6F0E9', cardBgDark: '#2E261E' },
];

export const DEFAULT_AREAS: Area[] = [
  {
    id: 'area_work',
    name: '工作',
    color: '#4B7296',
    cardBgLight: '#EEF4FA',
    cardBgDark: '#1F2A35',
    sortOrder: 0,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: 'area_life',
    name: '生活',
    color: '#537F65',
    cardBgLight: '#EDF5F0',
    cardBgDark: '#1E2D24',
    sortOrder: 1,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: 'area_study',
    name: '学习',
    color: '#B07B2F',
    cardBgLight: '#FBF4E4',
    cardBgDark: '#332919',
    sortOrder: 2,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: 'area_health',
    name: '健康',
    color: '#BA5C5C',
    cardBgLight: '#FBEFEF',
    cardBgDark: '#352222',
    sortOrder: 3,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: 'area_finance',
    name: '财务',
    color: '#786094',
    cardBgLight: '#F3EFF8',
    cardBgDark: '#2A2333',
    sortOrder: 4,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
  },
  {
    id: 'area_family',
    name: '家庭',
    color: '#C46D45',
    cardBgLight: '#FCF1E9',
    cardBgDark: '#36251D',
    sortOrder: 5,
    updatedAt: SEED_EPOCH,
    deletedAt: null,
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
};

export const DEFAULT_WEBHOOK_SETTINGS: WebhookSettings = {
  enabled: false,
  pushTime: '08:30',
  timezone: 'Asia/Shanghai',
  channels: [],
};
