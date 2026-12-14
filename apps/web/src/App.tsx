import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  BarChart3,
  CalendarDays,
  Cloud,
  CloudOff,
  Columns3,
  GripVertical,
  ListTodo,
  Mic,
  MoreHorizontal,
  Palette,
  PanelLeftOpen,
  Pin,
  PinOff,
  RefreshCw,
  Repeat,
  Settings,
  Sun,
  Trash2,
  UserRoundCheck,
  X,
} from 'lucide-react';
import { APP_ENGLISH_NAME, APP_NAME, APP_VERSION, type ThemeMode } from '@daybook/core';
import { BrandMark } from './components/BrandMark';
import { CardContextMenu } from './components/CardContextMenu';
import { ItemDetailDrawer } from './components/ItemDetailDrawer';
import { SettingsModal } from './components/SettingsModal';
import { ShareAttachSheet } from './components/ShareAttachSheet';
import { ToastBar } from './components/ToastBar';
import { VoiceCaptureModal } from './components/VoiceCaptureModal';
import { DayBookProvider, useDayBook } from './store/DayBookContext';
import { ArchiveView } from './views/ArchiveView';
import { CalendarView } from './views/CalendarView';
import { DelegatedBoardView } from './views/DelegatedBoardView';
import { QuickAddPopupView } from './views/QuickAddPopupView';
import { RecurringView } from './views/RecurringView';
import { ReviewView } from './views/ReviewView';
import { StatusBoardView } from './views/StatusBoardView';
import { TodayView } from './views/TodayView';
import { TodoListView } from './views/TodoListView';
import { TrashView } from './views/TrashView';

type NavTab =
  | 'calendar'
  | 'today'
  | 'todo'
  | 'board'
  | 'delegated'
  | 'recurring'
  | 'review'
  | 'archive'
  | 'trash';

interface NavMeta {
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
  tone?: 'default' | 'sage' | 'rose';
}

const DEFAULT_NAV_ITEMS: NavMeta[] = [
  { id: 'calendar', label: '日历日程', shortLabel: '日历', icon: CalendarDays },
  { id: 'today', label: '今日聚焦', shortLabel: '今日', icon: Sun },
  { id: 'todo', label: '待办项目', shortLabel: '待办', icon: ListTodo },
  { id: 'board', label: '状态看板', shortLabel: '看板', icon: Columns3 },
  { id: 'delegated', label: '交办看板', shortLabel: '交办', icon: UserRoundCheck },
  { id: 'recurring', label: '周期管理', shortLabel: '周期', icon: Repeat },
  { id: 'review', label: '复盘印记', shortLabel: '复盘', icon: BarChart3 },
  { id: 'archive', label: '归档资料', shortLabel: '归档', icon: Archive, tone: 'sage' },
  { id: 'trash', label: '近期删除', shortLabel: '回收', icon: Trash2, tone: 'rose' },
];

const THEME_CYCLE: ThemeMode[] = ['light', 'terracotta', 'mist', 'dark', 'midnight'];
const THEME_LABELS: Record<ThemeMode, string> = {
  system: '跟随系统',
  light: '森系手账',
  terracotta: '暖陶赤霞',
  mist: '晴岚蓝瓷',
  dark: '深林夜读',
  midnight: '星夜琥珀',
};

const NAV_META_MAP = new Map<NavTab, NavMeta>(DEFAULT_NAV_ITEMS.map((item) => [item.id, item]));
const DEFAULT_NAV_ORDER: NavTab[] = DEFAULT_NAV_ITEMS.map((item) => item.id);
const MOBILE_PRIMARY_TABS: NavTab[] = ['today', 'todo', 'calendar'];

const STORAGE_KEY_NAV_ORDER = 'veriday_sidebar_nav_order_v1';
const STORAGE_KEY_SIDEBAR_PINNED = 'veriday_sidebar_pinned_v1';

function loadSavedNavOrder(): NavTab[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_NAV_ORDER);
    if (!raw) return DEFAULT_NAV_ORDER;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_NAV_ORDER;
    const valid = parsed.filter((id): id is NavTab => typeof id === 'string' && NAV_META_MAP.has(id as NavTab));
    const seen = new Set<NavTab>(valid);
    for (const fallback of DEFAULT_NAV_ORDER) {
      if (!seen.has(fallback)) valid.push(fallback);
    }
    return valid;
  } catch {
    return DEFAULT_NAV_ORDER;
  }
}

function loadSavedSidebarPinned(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY_SIDEBAR_PINNED) === 'true';
  } catch {
    return false;
  }
}

const MainShell: React.FC = () => {
  const {
    ready,
    settings,
    syncState,
    syncMessage,
    dirtyCount,
    sameOriginServer,
    connectSameOriginSync,
    archivedItems,
    archivedProjects,
    deletedItems,
    deletedProjects,
    triggerSyncNow,
    updateSettings,
    voiceCaptureOpen,
    voiceCaptureAutoStart,
    openVoiceCapture,
    closeVoiceCapture,
    pendingShared,
    setPendingShared,
  } = useDayBook();

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    if (
      typeof window !== 'undefined' &&
      (window.innerWidth < 768 || Boolean(window.Capacitor?.isNativePlatform?.()))
    ) {
      return 'today';
    }
    return 'calendar';
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [cloudBannerDismissed, setCloudBannerDismissed] = useState(false);
  const [quickSyncToken, setQuickSyncToken] = useState('');
  const [quickSyncBusy, setQuickSyncBusy] = useState(false);
  const [quickSyncError, setQuickSyncError] = useState('');

  // Auto-hide floating desktop sidebar (defaults to unpinned auto-hide; user can pin anytime)
  const [sidebarPinned, setSidebarPinned] = useState<boolean>(loadSavedSidebarPinned);
  const [sidebarHoverOpen, setSidebarHoverOpen] = useState(false);
  const leaveTimerRef = useRef<number | null>(null);

  // Drag-to-reorder sidebar navigation items
  const [navOrder, setNavOrder] = useState<NavTab[]>(loadSavedNavOrder);
  const [draggingNavId, setDraggingNavId] = useState<NavTab | null>(null);
  const [dragOverNavId, setDragOverNavId] = useState<NavTab | null>(null);

  useEffect(() => {
    return () => {
      if (leaveTimerRef.current) window.clearTimeout(leaveTimerRef.current);
    };
  }, []);

  const openFloatingSidebar = () => {
    if (leaveTimerRef.current) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    setSidebarHoverOpen(true);
  };

  const scheduleCloseFloatingSidebar = () => {
    if (sidebarPinned || draggingNavId) return;
    if (leaveTimerRef.current) window.clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = window.setTimeout(() => {
      setSidebarHoverOpen(false);
    }, 220);
  };

  const toggleSidebarPinned = () => {
    setSidebarPinned((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY_SIDEBAR_PINNED, String(next));
      } catch {
        // Ignore storage write error
      }
      if (!next) setSidebarHoverOpen(false);
      return next;
    });
  };

  const handleReorderNav = (sourceId: NavTab, targetId: NavTab) => {
    if (sourceId === targetId) return;
    setNavOrder((prev) => {
      const fromIdx = prev.indexOf(sourceId);
      const toIdx = prev.indexOf(targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      try {
        window.localStorage.setItem(STORAGE_KEY_NAV_ORDER, JSON.stringify(next));
      } catch {
        // Ignore storage write error
      }
      return next;
    });
  };

  const isQuickAddRoute =
    typeof window !== 'undefined' && window.location.hash.startsWith('#/quick-add');

  if (!ready) {
    return (
      <div className="flex h-screen items-center justify-center paper-canvas">
        <div className="journal-card rounded-3xl px-6 py-4 text-sm text-[var(--ink-secondary)]">
          正在翻开派序手账...
        </div>
      </div>
    );
  }

  if (isQuickAddRoute) {
    return <QuickAddPopupView />;
  }

  const archivedCount = archivedItems.length + archivedProjects.length;
  const trashCount = deletedItems.length + deletedProjects.length;

  const cycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(settings.themeMode);
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
    void updateSettings({ themeMode: next });
  };

  const renderSyncBadge = () => {
    const Icon =
      syncState === 'syncing'
        ? RefreshCw
        : syncState === 'offline' || syncState === 'error'
          ? CloudOff
          : Cloud;
    return (
      <button
        type="button"
        onClick={() => {
          if (!settings.syncServerUrl.trim()) {
            setSettingsOpen(true);
          } else {
            void triggerSyncNow();
          }
        }}
        title={syncMessage}
        className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-warm)] px-2.5 py-1.5 text-xs text-[var(--ink-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition"
      >
        <Icon
          className={`h-3.5 w-3.5 ${
            syncState === 'syncing'
              ? 'animate-spin text-[var(--accent)]'
              : syncState === 'synced'
                ? 'text-[var(--sage)]'
                : syncState === 'error'
                  ? 'text-[var(--rose)]'
                  : 'text-[var(--ink-muted)]'
          }`}
        />
        <span className="max-w-[96px] truncate">
          {syncState === 'syncing'
            ? '同步中'
            : syncState === 'synced'
              ? '已同步'
              : !settings.syncServerUrl.trim()
                ? '本地模式'
                : dirtyCount > 0
                  ? `待同步(${dirtyCount})`
                  : '同步'}
        </span>
      </button>
    );
  };

  const isFullWidthView =
    activeTab === 'calendar' || activeTab === 'board' || activeTab === 'delegated';
  const sidebarVisible = sidebarPinned || sidebarHoverOpen;

  const getBadgeCount = (id: NavTab): number => {
    if (id === 'archive') return archivedCount;
    if (id === 'trash') return trashCount;
    return 0;
  };

  const sidebarContent = (
    <>
      <div className="space-y-3.5">
        {/* Brand + Pin / Auto-hide toggle */}
        <div className="flex items-center justify-between gap-1.5 px-1.5 pt-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark className="h-9 w-9 shrink-0 drop-shadow-xs" />
            <div className="min-w-0">
              <div className="truncate text-[15px] font-bold tracking-tight text-[var(--ink-primary)]">
                {APP_NAME}
              </div>
              <div className="truncate text-[10.5px] font-medium text-[var(--ink-muted)]">
                {APP_ENGLISH_NAME} · v{APP_VERSION}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleSidebarPinned}
            title={sidebarPinned ? '切换为自动隐藏侧栏' : '固定展开侧栏'}
            className={`rounded-xl p-1.5 transition ${
              sidebarPinned
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]'
            }`}
          >
            {sidebarPinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
          </button>
        </div>

        {/* Draggable Reorderable Navigation Menu */}
        <nav className="space-y-0.5" aria-label="主导航菜单">
          {navOrder.map((navId) => {
            const nav = NAV_META_MAP.get(navId);
            if (!nav) return null;
            const Icon = nav.icon;
            const active = activeTab === nav.id;
            const count = getBadgeCount(nav.id);
            const isDragging = draggingNavId === nav.id;
            const isDragOver = dragOverNavId === nav.id && draggingNavId !== nav.id;

            const activeToneClass =
              nav.tone === 'sage'
                ? 'bg-[var(--bg-card)] text-[var(--sage)] shadow-xs border border-[var(--border-warm)]'
                : nav.tone === 'rose'
                  ? 'bg-[var(--bg-card)] text-[var(--rose)] shadow-xs border border-[var(--border-warm)]'
                  : 'bg-[var(--bg-card)] text-[var(--accent)] shadow-xs border border-[var(--border-warm)]';

            return (
              <button
                key={nav.id}
                type="button"
                draggable
                onDragStart={(e) => {
                  setDraggingNavId(nav.id);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/veriday-nav-id', nav.id);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverNavId !== nav.id) setDragOverNavId(nav.id);
                }}
                onDragLeave={() => {
                  if (dragOverNavId === nav.id) setDragOverNavId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const sourceId = (e.dataTransfer.getData('text/veriday-nav-id') ||
                    draggingNavId) as NavTab | null;
                  setDraggingNavId(null);
                  setDragOverNavId(null);
                  if (sourceId && NAV_META_MAP.has(sourceId)) {
                    handleReorderNav(sourceId, nav.id);
                  }
                }}
                onDragEnd={() => {
                  setDraggingNavId(null);
                  setDragOverNavId(null);
                }}
                onClick={() => {
                  setActiveTab(nav.id);
                  if (!sidebarPinned) setSidebarHoverOpen(false);
                }}
                title="点击切换 · 按住拖拽可调整菜单顺序"
                className={`group flex w-full items-center justify-between rounded-2xl px-2.5 py-2 text-[13px] font-medium transition select-none ${
                  active
                    ? activeToneClass
                    : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]/65 hover:text-[var(--ink-primary)]'
                } ${isDragging ? 'opacity-45 cursor-grabbing' : 'cursor-pointer'} ${
                  isDragOver ? 'ring-2 ring-[var(--accent)] bg-[var(--accent-soft)]/50' : ''
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <GripVertical className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)] opacity-0 group-hover:opacity-65 transition cursor-grab" />
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{nav.label}</span>
                </span>
                {count > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                      nav.tone === 'rose'
                        ? 'bg-[var(--rose-soft)] text-[var(--rose)]'
                        : 'bg-[var(--bg-subtle)] text-[var(--ink-muted)]'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <p className="px-2.5 text-[10.5px] text-[var(--ink-muted)]/85">
          按住菜单项拖拽可自由调整顺序
        </p>
      </div>

      {/* Footer controls */}
      <div className="mt-4 space-y-2 border-t border-[var(--border-warm)] pt-3">
        <div className="flex items-center justify-between gap-1.5">
          {renderSyncBadge()}
          <button
            type="button"
            onClick={cycleTheme}
            title={`一键换肤（当前：${THEME_LABELS[settings.themeMode] ?? settings.themeMode}）`}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] px-2 py-1.5 text-[11px] font-medium text-[var(--ink-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition"
          >
            <Palette className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>{THEME_LABELS[settings.themeMode] ?? '换肤'}</span>
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            setSettingsOpen(true);
            if (!sidebarPinned) setSidebarHoverOpen(false);
          }}
          className="flex w-full items-center gap-2 rounded-2xl px-2.5 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]/65 hover:text-[var(--ink-primary)] transition"
        >
          <Settings className="h-4 w-4" />
          <span>设置、同步与推送</span>
        </button>
      </div>
    </>
  );

  return (
    <div className="flex h-[100dvh] w-screen overflow-hidden paper-canvas">
      {/* Desktop Left Edge Hot-Zone & Subtle Corner Trigger when Auto-Hidden */}
      {!sidebarPinned && (
        <>
          <div
            onMouseEnter={openFloatingSidebar}
            aria-hidden="true"
            className="hidden md:block fixed inset-y-0 left-0 z-30 w-3.5"
          />
          {!sidebarHoverOpen && (
            <button
              type="button"
              onMouseEnter={openFloatingSidebar}
              onClick={openFloatingSidebar}
              title="呼出侧边导航菜单（或鼠标移至屏幕最左边缘）"
              aria-label="展开导航菜单"
              className="hidden md:flex fixed top-3 left-2.5 z-30 items-center gap-1 rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)]/95 p-1.5 shadow-sm text-[var(--ink-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition"
            >
              <BrandMark className="h-5 w-5 shrink-0" />
              <PanelLeftOpen className="h-3.5 w-3.5" />
            </button>
          )}
        </>
      )}

      {/* Desktop Sidebar: Pinned in-flow OR Auto-Hide Floating Drawer */}
      {sidebarPinned ? (
        <aside className="hidden md:flex w-56 shrink-0 flex-col justify-between border-r border-[var(--border-warm)] bg-[var(--bg-sidebar)] p-3.5 overflow-y-auto">
          {sidebarContent}
        </aside>
      ) : (
        <aside
          onMouseEnter={openFloatingSidebar}
          onMouseLeave={scheduleCloseFloatingSidebar}
          className={`hidden md:flex fixed inset-y-2 left-2 z-40 w-56 flex-col justify-between rounded-3xl border border-[var(--border-warm)] bg-[var(--bg-sidebar)]/98 p-3.5 overflow-y-auto shadow-[0_18px_48px_rgba(32,48,40,0.18)] backdrop-blur-xs transition-all duration-200 ease-out ${
            sidebarVisible
              ? 'translate-x-0 opacity-100 pointer-events-auto'
              : '-translate-x-[112%] opacity-0 pointer-events-none'
          }`}
        >
          {sidebarContent}
        </aside>
      )}

      {/* Main Content + Desktop Side-Peek Container */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Mobile Header */}
        <header className="safe-top flex md:hidden items-center justify-between border-b border-[var(--border-warm)] bg-[var(--bg-sidebar)]/95 px-4 pb-2.5 backdrop-blur-xs">
          <div className="flex items-center gap-2">
            <BrandMark className="h-7 w-7 shrink-0" />
            <span className="text-sm font-bold text-[var(--ink-primary)]">{APP_NAME}</span>
            <span className="text-[11px] font-medium text-[var(--ink-muted)]">{APP_ENGLISH_NAME}</span>
          </div>
          <div className="flex items-center gap-2">
            {renderSyncBadge()}
            <button
              type="button"
              onClick={() => openVoiceCapture(true)}
              className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent)] px-2.5 py-1.5 text-xs font-semibold text-white shadow-2xs active:scale-95 transition"
              aria-label="一键语音速记"
            >
              <Mic className="h-3.5 w-3.5" />
              <span>语音</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] p-1.5 text-[var(--ink-secondary)]"
              aria-label="设置"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Auto-detected Self-Hosted VPS Sync Onboarding Banner */}
        {sameOriginServer && !settings.syncServerUrl.trim() && !cloudBannerDismissed && (
          <div className="border-b border-[var(--amber)]/35 bg-[var(--amber-soft)]/70 px-4 py-2 text-xs text-[var(--ink-primary)] md:pl-16">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!quickSyncToken.trim() || quickSyncBusy) return;
                setQuickSyncBusy(true);
                setQuickSyncError('');
                try {
                  const res = await connectSameOriginSync(quickSyncToken);
                  if (!res.ok) {
                    setQuickSyncError(res.error ?? '连接失败，请检查访问令牌（AUTH_SECRET）');
                  } else {
                    setQuickSyncToken('');
                  }
                } finally {
                  setQuickSyncBusy(false);
                }
              }}
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CloudOff className="h-4 w-4 shrink-0 text-[var(--amber)]" />
                <span className="font-medium leading-snug">
                  检测到当前站点已运行云端同步服务，但<b>尚未连接同步</b>（目前仅保存在本机浏览器）
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="password"
                  value={quickSyncToken}
                  onChange={(e) => setQuickSyncToken(e.target.value)}
                  placeholder="输入 VPS 访问令牌 (AUTH_SECRET)"
                  className="w-48 sm:w-56 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-2.5 py-1 text-xs text-[var(--ink-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!quickSyncToken.trim() || quickSyncBusy}
                  className="rounded-xl bg-[var(--accent)] px-3 py-1 font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 transition"
                >
                  {quickSyncBusy ? '连接中...' : '连接并自动同步'}
                </button>
                <button
                  type="button"
                  onClick={() => setCloudBannerDismissed(true)}
                  className="rounded-lg p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-card)]/70 hover:text-[var(--ink-primary)]"
                  title="本次暂不提示"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
            {quickSyncError && (
              <p className="mt-1 text-[11px] font-medium text-[var(--rose)]">{quickSyncError}</p>
            )}
          </div>
        )}

        {/* Horizontal split container */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <main
            className={`flex-1 overflow-y-auto ${
              isFullWidthView
                ? sidebarPinned
                  ? 'p-3 sm:p-4'
                  : 'p-3 sm:p-4 md:pl-16'
                : sidebarPinned
                  ? 'px-4 py-5 sm:px-7 sm:py-6'
                  : 'px-4 py-5 sm:px-7 sm:py-6 md:pl-16'
            }`}
          >
            {activeTab === 'calendar' && <CalendarView />}
            {activeTab === 'today' && <TodayView />}
            {activeTab === 'todo' && <TodoListView />}
            {activeTab === 'board' && <StatusBoardView />}
            {activeTab === 'delegated' && <DelegatedBoardView />}
            {activeTab === 'recurring' && <RecurringView />}
            {activeTab === 'review' && <ReviewView />}
            {activeTab === 'archive' && <ArchiveView />}
            {activeTab === 'trash' && <TrashView />}
          </main>

          <ItemDetailDrawer />
        </div>

        {/* Mobile Bottom Tab Bar */}
        <nav className="flex md:hidden items-center justify-around border-t border-[var(--border-warm)] bg-[var(--bg-card)]/95 px-1 pt-1.5 safe-bottom backdrop-blur-xs">
          {MOBILE_PRIMARY_TABS.map((id) => {
            const nav = NAV_META_MAP.get(id)!;
            const Icon = nav.icon;
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  setMobileMoreOpen(false);
                }}
                className={`flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1 text-[10.5px] font-medium transition ${
                  active ? 'text-[var(--accent)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{nav.shortLabel}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMoreOpen((v) => !v)}
            className={`flex flex-col items-center gap-0.5 rounded-xl px-2.5 py-1 text-[10.5px] font-medium transition ${
              !MOBILE_PRIMARY_TABS.includes(activeTab)
                ? 'text-[var(--accent)]'
                : 'text-[var(--ink-muted)]'
            }`}
          >
            <MoreHorizontal className="h-4 w-4" />
            <span>更多</span>
          </button>
        </nav>
      </div>

      {/* Mobile More Navigation Sheet */}
      {mobileMoreOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/30 md:hidden"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-3xl bg-[var(--bg-card)] border-t border-[var(--border-warm)] p-4 safe-bottom space-y-3"
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-[var(--ink-muted)]">全部栏目</span>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="rounded-lg p-1 text-[var(--ink-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              {navOrder
                .filter((id) => !MOBILE_PRIMARY_TABS.includes(id))
                .map((id) => {
                  const nav = NAV_META_MAP.get(id);
                  if (!nav) return null;
                  const Icon = nav.icon;
                  const active = activeTab === id;
                  const count = getBadgeCount(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setActiveTab(id);
                        setMobileMoreOpen(false);
                      }}
                      className={`flex flex-col items-center gap-1.5 rounded-2xl border p-3 font-medium ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border-warm)] bg-[var(--bg-paper)] text-[var(--ink-primary)]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{count > 0 ? `${nav.label} (${count})` : nav.label}</span>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Thumb-Friendly Floating Voice Capture Button (FAB) */}
      <button
        type="button"
        onClick={() => openVoiceCapture(true)}
        aria-label="一键语音速记"
        title="一键语音 / AI 速记"
        className="fixed bottom-[72px] right-4 z-30 flex md:hidden h-13 w-13 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-lg shadow-[var(--accent)]/35 active:scale-95 transition"
      >
        <Mic className="h-6 w-6" />
      </button>

      <CardContextMenu />
      <ToastBar />
      <VoiceCaptureModal
        open={voiceCaptureOpen}
        autoStartRecording={voiceCaptureAutoStart}
        onClose={closeVoiceCapture}
      />
      <ShareAttachSheet shared={pendingShared} onClose={() => setPendingShared(null)} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
};

export const App: React.FC = () => (
  <DayBookProvider>
    <MainShell />
  </DayBookProvider>
);

export default App;
