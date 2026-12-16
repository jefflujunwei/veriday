import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('daybookDesktop', {
  isDesktop: true,
  loadSnapshot: () => ipcRenderer.invoke('daybook:loadSnapshot'),
  saveRecord: (table: string, record: unknown, markDirty: boolean) =>
    ipcRenderer.invoke('daybook:saveRecord', table, record, markDirty),
  deleteRecordHard: (table: string, id: string) =>
    ipcRenderer.invoke('daybook:deleteRecordHard', table, id),
  saveRemoteBatch: (
    changes: unknown,
    clearDirtyKeys: string[],
    pushedUpdatedAt?: Record<string, string>,
  ) => ipcRenderer.invoke('daybook:saveRemoteBatch', changes, clearDirtyKeys, pushedUpdatedAt),
  replaceAllData: (data: unknown, markAllDirty: boolean) =>
    ipcRenderer.invoke('daybook:replaceAllData', data, markAllDirty),
  saveSettings: (settings: unknown) => ipcRenderer.invoke('daybook:saveSettings', settings),
  markSeeded: () => ipcRenderer.invoke('daybook:markSeeded'),
  putBlob: (sha256: string, bytes: Uint8Array) =>
    ipcRenderer.invoke('daybook:putBlob', sha256, bytes),
  getBlob: (sha256: string) => ipcRenderer.invoke('daybook:getBlob', sha256),
  hasBlob: (sha256: string) => ipcRenderer.invoke('daybook:hasBlob', sha256),
  updateShortcut: (shortcut: string) => ipcRenderer.invoke('daybook:updateShortcut', shortcut),
  getLanSyncStatus: () => ipcRenderer.invoke('daybook:getLanSyncStatus'),
  configureLanSync: (opts: { enabled: boolean; port?: number; regenerateSecret?: boolean }) =>
    ipcRenderer.invoke('daybook:configureLanSync', opts),
  getDataDir: () => ipcRenderer.invoke('daybook:getDataDir'),
  openDataDir: () => ipcRenderer.invoke('daybook:openDataDir'),
  openFolder: (dirPath: string) => ipcRenderer.invoke('daybook:openFolder', dirPath),
  pickBackupDir: () => ipcRenderer.invoke('daybook:pickBackupDir'),
  getAutoBackupConfig: () => ipcRenderer.invoke('daybook:getAutoBackupConfig'),
  updateAutoBackupConfig: (patch: Record<string, unknown>) =>
    ipcRenderer.invoke('daybook:updateAutoBackupConfig', patch),
  runAutoBackupNow: () => ipcRenderer.invoke('daybook:runAutoBackupNow'),
  exportBackupDialog: (includeBlobs = true) =>
    ipcRenderer.invoke('daybook:exportBackupDialog', includeBlobs),
  importBackupDialog: () => ipcRenderer.invoke('daybook:importBackupDialog'),
  setQuickAddKeepOpen: (keepOpen: boolean) =>
    ipcRenderer.send('daybook:setQuickAddKeepOpen', keepOpen),
  closeQuickAdd: () => ipcRenderer.send('daybook:closeQuickAdd'),
  notifyQuickAddSaved: () => ipcRenderer.send('daybook:notifyQuickAddSaved'),
  onExternalChange: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('daybook:external-change', handler);
    return () => ipcRenderer.removeListener('daybook:external-change', handler);
  },
});
