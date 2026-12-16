import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  screen,
  shell,
} from 'electron';
import { DesktopLocalStore, type AutoBackupConfig } from './db';
import { DesktopLanSyncHost } from './lanSyncHost';
import { buildVeridayIconPng } from './trayIcon';

const isMac = process.platform === 'darwin';
let mainWindow: BrowserWindow | null = null;
let quickAddWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let store: DesktopLocalStore | null = null;
let lanSyncHost: DesktopLanSyncHost | null = null;
let autoBackupTimer: NodeJS.Timeout | null = null;
let isQuitting = false;
let quickAddKeepOpen = false;
let currentShortcut = 'Alt+Shift+Space';

function maybeRunScheduledBackup(minElapsedMs?: number): void {
  if (!store) return;
  const cfg = store.getAutoBackupConfig();
  if (!cfg.enabled || !cfg.dirPath.trim()) return;
  const thresholdMs = minElapsedMs ?? Math.max(1, cfg.intervalHours) * 3600_000;
  const lastMs = cfg.lastBackupAt ? Date.parse(cfg.lastBackupAt) : 0;
  if (!lastMs || !Number.isFinite(lastMs) || Date.now() - lastMs >= thresholdMs) {
    store.runAutoBackup(app.getVersion());
  }
}

function setupMacAppMenu(): void {
  if (!isMac) return;
  const menu = Menu.buildFromTemplate([
    {
      label: '派序 veriday',
      submenu: [
        { role: 'about', label: '关于 派序 veriday' },
        { type: 'separator' },
        { label: `快速速记 (${currentShortcut})`, click: () => toggleQuickAddWindow() },
        { type: 'separator' },
        { role: 'hide', label: '隐藏 派序' },
        { role: 'hideOthers', label: '隐藏其他' },
        { role: 'unhide', label: '显示全部' },
        { type: 'separator' },
        {
          label: '退出 派序',
          accelerator: 'Command+Q',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'pasteAndMatchStyle', label: '粘贴并匹配样式' },
        { role: 'delete', label: '删除' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        { role: 'close', label: '关闭窗口' },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);
}

function resolveWebEntry(): { devUrl?: string; indexPath?: string } {
  if (process.env.DAYBOOK_DEV_URL) {
    return { devUrl: process.env.DAYBOOK_DEV_URL };
  }
  const packagedPath = path.join(process.resourcesPath, 'web', 'index.html');
  if (app.isPackaged && fs.existsSync(packagedPath)) {
    return { indexPath: packagedPath };
  }
  return { indexPath: path.resolve(__dirname, '../../web/dist/index.html') };
}

function loadRoute(win: BrowserWindow, hash = ''): void {
  const entry = resolveWebEntry();
  if (entry.devUrl) {
    const url = hash ? `${entry.devUrl.replace(/\/$/, '')}/${hash}` : entry.devUrl;
    void win.loadURL(url);
  } else if (entry.indexPath) {
    void win.loadFile(entry.indexPath, hash ? { hash: hash.replace(/^#/, '') } : undefined);
  }
}

function createMainWindow(): BrowserWindow {
  const icon = nativeImage.createFromBuffer(buildVeridayIconPng(64, 'tile'));
  const win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 760,
    minHeight: 540,
    title: '派序 veriday',
    icon,
    backgroundColor: '#FAF7F2',
    autoHideMenuBar: !isMac,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (!isMac) {
    win.setMenuBarVisibility(false);
  }
  loadRoute(win);

  win.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      win.hide();
    }
  });

  return win;
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow();
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function toggleQuickAddWindow(): void {
  if (quickAddWindow && !quickAddWindow.isDestroyed() && quickAddWindow.isVisible()) {
    quickAddWindow.hide();
    return;
  }

  const cursorPoint = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursorPoint);
  const { x, y, width, height } = display.workArea;
  const popupW = 620;
  const popupH = 290;

  if (!quickAddWindow || quickAddWindow.isDestroyed()) {
    quickAddWindow = new BrowserWindow({
      width: popupW,
      height: popupH,
      frame: false,
      resizable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      backgroundColor: '#FAF7F2',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    loadRoute(quickAddWindow, '#/quick-add');
    quickAddWindow.on('blur', () => {
      if (quickAddKeepOpen) return;
      if (quickAddWindow && !quickAddWindow.isDestroyed()) {
        quickAddWindow.hide();
      }
    });
  }

  quickAddWindow.setBounds({
    x: Math.round(x + (width - popupW) / 2),
    y: Math.round(y + height * 0.24),
    width: popupW,
    height: popupH,
  });
  quickAddWindow.show();
  quickAddWindow.focus();
}

function registerQuickShortcut(accelerator: string): { ok: boolean; error?: string } {
  globalShortcut.unregisterAll();
  const clean = accelerator.trim() || 'Alt+Shift+Space';
  try {
    const ok = globalShortcut.register(clean, () => {
      toggleQuickAddWindow();
    });
    if (ok) {
      currentShortcut = clean;
      rebuildTrayMenu();
      return { ok: true };
    }
    return { ok: false, error: `快捷键 ${clean} 可能被其他程序占用` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const lanStatus = lanSyncHost?.getStatus();
  const lanLabel = lanStatus?.running
    ? `局域网同步主机：运行中 (:${lanStatus.port})`
    : '局域网同步主机：未开启';
  const menu = Menu.buildFromTemplate([
    { label: '打开 派序 veriday', click: () => showMainWindow() },
    { label: `快速速记 (${currentShortcut})`, click: () => toggleQuickAddWindow() },
    { label: lanLabel, enabled: false },
    { type: 'separator' },
    {
      label: '退出程序',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function setupTray(): void {
  const rawIcon = nativeImage.createFromBuffer(
    buildVeridayIconPng(isMac ? 36 : 32, 'emblem'),
  );
  const icon = isMac ? rawIcon.resize({ width: 18, height: 18 }) : rawIcon;
  tray = new Tray(icon);
  tray.setToolTip('派序 veriday · 维瑞派个人轻手账');
  if (!isMac) {
    tray.on('click', () => {
      if (mainWindow && mainWindow.isVisible()) {
        mainWindow.focus();
      } else {
        showMainWindow();
      }
    });
  }
  rebuildTrayMenu();
}

function setupIpc(): void {
  ipcMain.handle('daybook:loadSnapshot', () => store!.loadSnapshot());
  ipcMain.handle(
    'daybook:saveRecord',
    (_e, table: string, record: Record<string, unknown> & { id: string }, markDirty: boolean) => {
      store!.saveRecord(table, record, markDirty);
    },
  );
  ipcMain.handle('daybook:deleteRecordHard', (_e, table: string, id: string) => {
    store!.deleteRecordHard(table, id);
  });
  ipcMain.handle(
    'daybook:saveRemoteBatch',
    (
      _e,
      changes: Record<string, Array<Record<string, unknown> & { id: string }>>,
      clearDirtyKeys: string[],
      pushedUpdatedAt?: Record<string, string>,
    ) => {
      store!.saveRemoteBatch(changes, clearDirtyKeys, pushedUpdatedAt);
    },
  );
  ipcMain.handle(
    'daybook:replaceAllData',
    (
      _e,
      data: Record<string, Array<Record<string, unknown> & { id: string }>>,
      markAllDirty: boolean,
    ) => {
      store!.replaceAllData(data, markAllDirty);
    },
  );
  ipcMain.handle('daybook:saveSettings', (_e, settings: Record<string, unknown>) => {
    store!.saveSettings(settings);
  });
  ipcMain.handle('daybook:markSeeded', () => {
    store!.markSeeded();
  });
  ipcMain.handle('daybook:putBlob', (_e, sha256: string, bytes: Uint8Array) => {
    store!.putBlob(sha256, bytes);
  });
  ipcMain.handle('daybook:getBlob', (_e, sha256: string) => store!.getBlob(sha256));
  ipcMain.handle('daybook:hasBlob', (_e, sha256: string) => store!.hasBlob(sha256));
  ipcMain.handle('daybook:updateShortcut', (_e, shortcut: string) =>
    registerQuickShortcut(shortcut),
  );
  ipcMain.handle('daybook:getLanSyncStatus', () => lanSyncHost!.getStatus());
  ipcMain.handle(
    'daybook:configureLanSync',
    async (
      _e,
      opts: { enabled: boolean; port?: number; regenerateSecret?: boolean },
    ) => {
      const nextSecret = opts.regenerateSecret
        ? crypto.randomBytes(12).toString('hex')
        : undefined;
      const saved = store!.saveLanHostConfig({
        enabled: opts.enabled,
        port: opts.port,
        secret: nextSecret,
      });
      if (saved.enabled) {
        const st = await lanSyncHost!.start(saved.port, saved.secret);
        rebuildTrayMenu();
        return st;
      }
      await lanSyncHost!.stop();
      rebuildTrayMenu();
      return lanSyncHost!.getStatus();
    },
  );

  // Local data folder & scheduled auto-backup IPC
  ipcMain.handle('daybook:getDataDir', () => store!.getDataDir());
  ipcMain.handle('daybook:openDataDir', async () => {
    const err = await shell.openPath(store!.getDataDir());
    return { ok: !err, error: err || undefined };
  });
  ipcMain.handle('daybook:openFolder', async (_e, dirPath: string) => {
    if (!dirPath || !fs.existsSync(dirPath)) {
      return { ok: false, error: '目录不存在' };
    }
    const err = await shell.openPath(dirPath);
    return { ok: !err, error: err || undefined };
  });
  ipcMain.handle('daybook:pickBackupDir', async () => {
    const owner = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const opts = {
      title: '选择自动备份目录（推荐 OneDrive / iCloud / 坚果云等同步盘目录）',
      properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>,
    };
    const res = owner
      ? await dialog.showOpenDialog(owner, opts)
      : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true, dirPath: '' };
    }
    return { canceled: false, dirPath: res.filePaths[0] };
  });
  ipcMain.handle('daybook:getAutoBackupConfig', () => store!.getAutoBackupConfig());
  ipcMain.handle(
    'daybook:updateAutoBackupConfig',
    (_e, patch: Partial<AutoBackupConfig>) => store!.saveAutoBackupConfig(patch),
  );
  ipcMain.handle('daybook:runAutoBackupNow', () => {
    const result = store!.runAutoBackup(app.getVersion());
    return { result, config: store!.getAutoBackupConfig() };
  });
  ipcMain.handle('daybook:exportBackupDialog', async (_e, includeBlobs = true) => {
    const owner = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const stamp = new Date().toISOString().slice(0, 10);
    const defaultName = `veriday-backup-${stamp}-${includeBlobs ? 'full' : 'lite'}.json`;
    const saveOpts = {
      title: includeBlobs ? '导出完整备份包（含全部图片与语音）' : '导出轻量文字备份（JSON）',
      defaultPath: path.join(app.getPath('downloads'), defaultName),
      filters: [{ name: '派序备份文件 (*.json)', extensions: ['json'] }],
    };
    const res = owner
      ? await dialog.showSaveDialog(owner, saveOpts)
      : await dialog.showSaveDialog(saveOpts);
    if (res.canceled || !res.filePath) {
      return { canceled: true, ok: false };
    }
    const writeRes = store!.exportBackupToFile(res.filePath, Boolean(includeBlobs), app.getVersion());
    return { canceled: false, ...writeRes };
  });
  ipcMain.handle('daybook:importBackupDialog', async () => {
    const owner = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const openOpts = {
      title: '选择派序备份文件恢复数据',
      properties: ['openFile'] as Array<'openFile'>,
      filters: [{ name: '派序备份文件 (*.json)', extensions: ['json'] }],
    };
    const res = owner
      ? await dialog.showOpenDialog(owner, openOpts)
      : await dialog.showOpenDialog(openOpts);
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true, ok: false };
    }
    try {
      const summary = store!.importBackupFromFile(res.filePaths[0]);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('daybook:external-change');
      }
      return { canceled: false, ok: true, ...summary };
    } catch (err) {
      return {
        canceled: false,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });

  ipcMain.on('daybook:setQuickAddKeepOpen', (_e, keepOpen: boolean) => {
    quickAddKeepOpen = Boolean(keepOpen);
  });
  ipcMain.on('daybook:closeQuickAdd', () => {
    quickAddKeepOpen = false;
    if (quickAddWindow && !quickAddWindow.isDestroyed()) {
      quickAddWindow.hide();
    }
  });
  ipcMain.on('daybook:notifyQuickAddSaved', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('daybook:external-change');
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(async () => {
    store = new DesktopLocalStore(app.getPath('userData'));
    lanSyncHost = new DesktopLanSyncHost(
      store,
      () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('daybook:external-change');
        }
      },
      app.getVersion(),
    );
    setupIpc();
    setupMacAppMenu();
    if (isMac && app.dock) {
      app.dock.setIcon(nativeImage.createFromBuffer(buildVeridayIconPng(256, 'tile')));
    }
    mainWindow = createMainWindow();
    setupTray();

    const lanCfg = store.getLanHostConfig();
    if (lanCfg.enabled) {
      await lanSyncHost.start(lanCfg.port, lanCfg.secret);
      rebuildTrayMenu();
    }

    const savedSettings = store.getSettings();
    const shortcut =
      typeof savedSettings.quickAddShortcut === 'string'
        ? savedSettings.quickAddShortcut
        : 'Alt+Shift+Space';
    registerQuickShortcut(shortcut);

    // Periodic silent auto-backup scheduler (20s post-boot check + every 30m check)
    setTimeout(() => maybeRunScheduledBackup(), 20_000);
    autoBackupTimer = setInterval(() => maybeRunScheduledBackup(), 30 * 60_000);
  });

  app.on('activate', () => {
    showMainWindow();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (autoBackupTimer) {
      clearInterval(autoBackupTimer);
      autoBackupTimer = null;
    }
    maybeRunScheduledBackup(60 * 60_000);
    globalShortcut.unregisterAll();
    void lanSyncHost?.stop();
    store?.close();
  });

  app.on('window-all-closed', () => {
    // Keep resident in Windows system tray until explicitly quit
  });
}
