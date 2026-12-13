import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('daybookDesktop', {
  isDesktop: true,
  loadSnapshot: () => ipcRenderer.invoke('daybook:loadSnapshot'),
  saveRecord: (table: string, record: unknown, markDirty: boolean) =>
    ipcRenderer.invoke('daybook:saveRecord', table, record, markDirty),
  deleteRecordHard: (table: string, id: string) =>
    ipcRenderer.invoke('daybook:deleteRecordHard', table, id),
  saveRemoteBatch: (changes: unknown, clearDirtyKeys: string[]) =>
    ipcRenderer.invoke('daybook:saveRemoteBatch', changes, clearDirtyKeys),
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
