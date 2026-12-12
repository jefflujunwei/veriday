import React, { useState } from 'react';
import {
  Archive,
  BarChart3,
  BookOpen,
  CalendarDays,
  Cloud,
  CloudOff,
  Columns3,
  FolderKanban,
  ListTodo,
  Moon,
  MoreHorizontal,
  RefreshCw,
  Repeat,
  Settings,
  Sun,
  SunMedium,
  Trash2,
  UserRoundCheck,
  X,
} from 'lucide-react';
import { APP_ENGLISH_NAME, APP_NAME, APP_VERSION } from '@daybook/core';
import { CardContextMenu } from './components/CardContextMenu';
import { ItemDetailDrawer } from './components/ItemDetailDrawer';
import { SettingsModal } from './components/SettingsModal';
import { ToastBar } from './components/ToastBar';
import { DayBookProvider, useDayBook } from './store/DayBookContext';
import { ArchiveView } from './views/ArchiveView';
import { AreasProjectsView } from './views/AreasProjectsView';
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
  | 'projects'
  | 'recurring'
  | 'review'
  | 'archive'
  | 'trash';

const PRIMARY_NAV: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'calendar', label: '日历日程', shortLabel: '日历', icon: CalendarDays },
  { id: 'today', label: '今日聚焦', shortLabel: '今日', icon: Sun },
  { id: 'todo', label: '待办清单', shortLabel: '待办', icon: ListTodo },
  { id: 'board', label: '状态看板', shortLabel: '看板', icon: Columns3 },
  { id: 'delegated', label: '交办看板', shortLabel: '交办', icon: UserRoundCheck },
  { id: 'projects', label: '领域与项目', shortLabel: '项目', icon: FolderKanban },
  { id: 'recurring', label: '周期管理', shortLabel: '周期', icon: Repeat },
  { id: 'review', label: '轻复盘', shortLabel: '复盘', icon: BarChart3 },
];

const MOBILE_PRIMARY_TABS: NavTab[] = ['calendar', 'board', 'delegated', 'today'];

const MainShell: React.FC = () => {
  const {
    ready,
    settings,
    syncState,
    syncMessage,
    dirtyCount,
    archivedItems,
    archivedProjects,
    deletedItems,
    deletedProjects,
    triggerSyncNow,
    updateSettings,
  } = useDayBook();

  const [activeTab, setActiveTab] = useState<NavTab>('calendar');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const isQuickAddRoute =
    typeof window !== 'undefined' && window.location.hash.startsWith('#/quick-add');

  if (!ready) {
    return (
      <div className="flex h-screen items-center justify-center paper-canvas">
        <div className="journal-card rounded-3xl px-6 py-4 text-sm text-[var(--ink-secondary)]">
          正在翻开拾光手账...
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
    const next =
      settings.themeMode === 'light'
        ? 'dark'
        : settings.themeMode === 'dark'
          ? 'system'
          : 'light';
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

  return (
    <div className="flex h-screen w-screen overflow-hidden paper-canvas">
      {/* Desktop Warm Linen Sidebar */}
      <aside className="hidden md:flex w-52 shrink-0 flex-col justify-between border-r border-[var(--border-warm)] bg-[var(--bg-sidebar)] p-3.5 overflow-y-auto">
        <div className="space-y-4">
          {/* Brand */}
          <div className="flex items-center gap-2.5 px-1.5 pt-1">
            <span className="flex h-8 w-8 items-center justify-center rounded-2xl bg-[var(--accent)] text-white shadow-xs">
              <BookOpen className="h-4 w-4" />
            </span>
            <div>
              <div className="text-sm font-bold tracking-tight text-[var(--ink-primary)]">
                {APP_NAME}
              </div>
              <div className="text-[10.5px] font-medium text-[var(--ink-muted)]">
                {APP_ENGLISH_NAME} · v{APP_VERSION}
              </div>
            </div>
          </div>

          {/* Primary Independent Columns */}
          <nav className="space-y-0.5">
            {PRIMARY_NAV.map((nav) => {
              const Icon = nav.icon;
              const active = activeTab === nav.id;
              return (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => setActiveTab(nav.id)}
                  className={`flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-[13px] font-medium transition ${
                    active
                      ? 'bg-[var(--bg-card)] text-[var(--accent)] shadow-xs border border-[var(--border-warm)]'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]/65 hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{nav.label}</span>
                </button>
              );
            })}
          </nav>

          {/* PARA Archive & Trash Independent Sections */}
          <div className="border-t border-[var(--border-warm)] pt-3 space-y-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('archive')}
              className={`flex w-full items-center justify-between rounded-2xl px-3 py-2 text-[13px] font-medium transition ${
                activeTab === 'archive'
                  ? 'bg-[var(--bg-card)] text-[var(--sage)] shadow-xs border border-[var(--border-warm)]'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]/65 hover:text-[var(--ink-primary)]'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Archive className="h-4 w-4 shrink-0" />
                <span>归档</span>
              </span>
              {archivedCount > 0 && (
                <span className="rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--ink-muted)]">
                  {archivedCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('trash')}
              className={`flex w-full items-center justify-between rounded-2xl px-3 py-2 text-[13px] font-medium transition ${
                activeTab === 'trash'
                  ? 'bg-[var(--bg-card)] text-[var(--rose)] shadow-xs border border-[var(--border-warm)]'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]/65 hover:text-[var(--ink-primary)]'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Trash2 className="h-4 w-4 shrink-0" />
                <span>已删除</span>
              </span>
              {trashCount > 0 && (
                <span className="rounded-full bg-[var(--rose-soft)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--rose)]">
                  {trashCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Footer controls */}
        <div className="mt-4 space-y-2 border-t border-[var(--border-warm)] pt-3">
          <div className="flex items-center justify-between gap-1.5">
            {renderSyncBadge()}
            <button
              type="button"
              onClick={cycleTheme}
              title={`切换主题（当前：${settings.themeMode}）`}
              className="rounded-xl border border-[var(--border-warm)] bg-[var(--bg-card)] p-1.5 text-[var(--ink-secondary)] hover:text-[var(--accent)] transition"
            >
              {settings.themeMode === 'dark' ? (
                <Moon className="h-4 w-4" />
              ) : (
                <SunMedium className="h-4 w-4" />
              )}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex w-full items-center gap-2 rounded-2xl px-2.5 py-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]/65 hover:text-[var(--ink-primary)] transition"
          >
            <Settings className="h-4 w-4" />
            <span>设置、同步与推送</span>
          </button>
        </div>
      </aside>

      {/* Main Content + Desktop Side-Peek Container */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Mobile Header */}
        <header className="flex md:hidden items-center justify-between border-b border-[var(--border-warm)] bg-[var(--bg-sidebar)]/95 px-4 py-2.5 backdrop-blur-xs">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[var(--accent)] text-white">
              <BookOpen className="h-4 w-4" />
            </span>
            <span className="text-sm font-bold text-[var(--ink-primary)]">{APP_NAME}</span>
          </div>
          <div className="flex items-center gap-2">
            {renderSyncBadge()}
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

        {/* Horizontal split container */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <main
            className={`flex-1 overflow-y-auto ${
              isFullWidthView ? 'p-3 sm:p-4' : 'px-4 py-5 sm:px-7 sm:py-6'
            }`}
          >
            {activeTab === 'calendar' && <CalendarView />}
            {activeTab === 'today' && <TodayView />}
            {activeTab === 'todo' && <TodoListView />}
            {activeTab === 'board' && <StatusBoardView />}
            {activeTab === 'delegated' && <DelegatedBoardView />}
            {activeTab === 'projects' && <AreasProjectsView />}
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
            const nav = PRIMARY_NAV.find((n) => n.id === id)!;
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
              {[
                { id: 'todo' as NavTab, label: '待办清单', icon: ListTodo },
                { id: 'projects' as NavTab, label: '领域与项目', icon: FolderKanban },
                { id: 'recurring' as NavTab, label: '周期管理', icon: Repeat },
                { id: 'review' as NavTab, label: '轻复盘', icon: BarChart3 },
                { id: 'archive' as NavTab, label: `归档 (${archivedCount})`, icon: Archive },
                { id: 'trash' as NavTab, label: `已删除 (${trashCount})`, icon: Trash2 },
              ].map((entry) => {
                const Icon = entry.icon;
                const active = activeTab === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(entry.id);
                      setMobileMoreOpen(false);
                    }}
                    className={`flex flex-col items-center gap-1.5 rounded-2xl border p-3 font-medium ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border-warm)] bg-[var(--bg-paper)] text-[var(--ink-primary)]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{entry.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <CardContextMenu />
      <ToastBar />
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
