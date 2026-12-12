import fs from 'node:fs';
import path from 'node:path';
import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  globalShortcut,
  ipcMain,
  nativeImage,
  screen,
} from 'electron';
import { DesktopLocalStore } from './db';
import { buildVeridayIconPng } from './trayIcon';

let mainWindow: BrowserWindow | null = null;
let quickAddWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let store: DesktopLocalStore | null = null;
let isQuitting = false;
let currentShortcut = 'Alt+Shift+Space';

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
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.setMenuBarVisibility(false);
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
  const popupW = 580;
  const popupH = 220;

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
  const menu = Menu.buildFromTemplate([
    { label: '打开 派序 veriday', click: () => showMainWindow() },
    { label: `快速速记 (${currentShortcut})`, click: () => toggleQuickAddWindow() },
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
  const icon = nativeImage.createFromBuffer(buildVeridayIconPng(32, 'emblem'));
  tray = new Tray(icon);
  tray.setToolTip('派序 veriday · 维瑞派个人轻手账');
  tray.on('click', () => {
    if (mainWindow && mainWindow.isVisible()) {
      mainWindow.focus();
    } else {
      showMainWindow();
    }
  });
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
    ) => {
      store!.saveRemoteBatch(changes, clearDirtyKeys);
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

  ipcMain.on('daybook:closeQuickAdd', () => {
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

  app.whenReady().then(() => {
    store = new DesktopLocalStore(app.getPath('userData'));
    setupIpc();
    mainWindow = createMainWindow();
    setupTray();

    const savedSettings = store.getSettings();
    const shortcut =
      typeof savedSettings.quickAddShortcut === 'string'
        ? savedSettings.quickAddShortcut
        : 'Alt+Shift+Space';
    registerQuickShortcut(shortcut);
  });

  app.on('before-quit', () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
    store?.close();
  });

  app.on('window-all-closed', () => {
    // Keep resident in Windows system tray until explicitly quit
  });
}
