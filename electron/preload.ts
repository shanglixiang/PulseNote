import { contextBridge, ipcRenderer } from 'electron';
import { AlertAction, PulseNoteAPI } from '../src/shared/ipc';
import { UpdateDownloadProgress } from '../src/shared/semver';

const api: PulseNoteAPI = {
  platform: process.platform,

  loadWorkspace: () => ipcRenderer.invoke('storage:load'),
  saveWorkspace: (snapshot) => ipcRenderer.invoke('storage:saveWorkspace', snapshot),
  saveSettings: (settings) => ipcRenderer.invoke('storage:saveSettings', settings),
  revealDataFolder: () => ipcRenderer.invoke('storage:revealFolder'),
  pickFolder: (title) => ipcRenderer.invoke('dialog:pickFolder', title),
  pickFiles: (options) => ipcRenderer.invoke('dialog:pickFiles', options),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),

  importTyporaPaths: (paths) => ipcRenderer.invoke('typora:import', paths),
  exportTyporaWeek: (payload) => ipcRenderer.invoke('typora:exportWeek', payload),
  exportAllMarkdown: (payload) => ipcRenderer.invoke('typora:exportAll', payload),

  webdavTest: (settings) => ipcRenderer.invoke('webdav:test', settings),
  webdavSync: (payload) => ipcRenderer.invoke('webdav:sync', payload),

  showNotification: (payload) => ipcRenderer.invoke('notify:show', payload),
  showFloatingAlert: (payload) => ipcRenderer.invoke('alert:show', payload),
  dismissFloatingAlert: (id) => ipcRenderer.invoke('alert:dismiss', id),
  getPendingAlert: (id) => ipcRenderer.invoke('alert:get', id),
  sendAlertAction: (action) => ipcRenderer.invoke('alert:action', action),
  onAlertAction: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, action: AlertAction) => cb(action);
    ipcRenderer.on('alert:actionFromHud', listener);
    return () => ipcRenderer.removeListener('alert:actionFromHud', listener);
  },

  updateTrayBadge: (payload) => ipcRenderer.invoke('tray:badge', payload),
  broadcastState: (payload) => ipcRenderer.invoke('sync:broadcast', payload),
  onStateBroadcast: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: any) => cb(payload);
    ipcRenderer.on('sync:stateUpdate', listener);
    return () => ipcRenderer.removeListener('sync:stateUpdate', listener);
  },
  showMainWindow: (payload) => ipcRenderer.invoke('window:showMain', payload),
  onNavigateMain: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: any) => cb(payload);
    ipcRenderer.on('window:navigateMain', listener);
    return () => ipcRenderer.removeListener('window:navigateMain', listener);
  },
  onTriggerMorningBriefing: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('app:triggerMorningBriefing', listener);
    return () => ipcRenderer.removeListener('app:triggerMorningBriefing', listener);
  },
  hideTrayWindow: () => ipcRenderer.invoke('window:hideTray'),
  setLaunchAtLogin: (enabled) => ipcRenderer.invoke('app:setLaunchAtLogin', enabled),
  quitApp: () => ipcRenderer.invoke('app:quit'),

  getAppVersion: () => ipcRenderer.invoke('app:getVersion'),
  checkForUpdates: (mirrorPrefix) => ipcRenderer.invoke('updater:check', mirrorPrefix),
  downloadUpdate: (payload) => ipcRenderer.invoke('updater:download', payload),
  cancelUpdateDownload: () => ipcRenderer.invoke('updater:cancel'),
  installUpdate: (filePath) => ipcRenderer.invoke('updater:install', filePath),
  onUpdateDownloadProgress: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, progress: UpdateDownloadProgress) => cb(progress);
    ipcRenderer.on('updater:progress', listener);
    return () => ipcRenderer.removeListener('updater:progress', listener);
  },
  onOpenUpdateCheck: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('app:openUpdateCheck', listener);
    return () => ipcRenderer.removeListener('app:openUpdateCheck', listener);
  }
};

contextBridge.exposeInMainWorld('pulseNote', api);
