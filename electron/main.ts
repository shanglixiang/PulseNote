import path from 'path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  screen,
  shell,
  Tray
} from 'electron';
import { AlertAction } from '../src/shared/ipc';
import { AppSettings, ReminderAlertPayload, TodoItem, WorkNote, WorkspaceSnapshot } from '../src/shared/types';
import {
  getActiveDataDir,
  loadSettings,
  loadWorkspaceData,
  saveSettings,
  saveWorkspaceData
} from './services/storage';
import { exportAllMarkdownToFolder, exportWeekMarkdownToFolder, importTyporaFromPaths } from './services/typora';
import { syncWithWebDAV, testWebDAVConnection } from './services/webdav';
import {
  cancelUpdateDownload,
  checkForGitHubUpdates,
  downloadReleaseAsset,
  installDownloadedUpdate
} from './services/updater';
import { ReleaseAssetInfo } from '../src/shared/semver';

// Required on Windows 10/11 for native toast notifications & taskbar icon grouping
app.setAppUserModelId('com.pulsenote.desktop');

let mainWindow: BrowserWindow | null = null;
let trayWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let currentSettings: AppSettings = loadSettings();

const pendingAlerts = new Map<string, ReminderAlertPayload>();
const alertWindows = new Map<string, BrowserWindow>();

function assetPath(name: string): string {
  return path.join(__dirname, '..', '..', 'build', name);
}

function preloadPath(): string {
  return path.join(__dirname, 'preload.js');
}

function loadRenderer(win: BrowserWindow, hash = ''): void {
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(hash ? `${devUrl}#${hash}` : devUrl);
  } else {
    const indexHtml = path.join(__dirname, '..', '..', 'dist-web', 'index.html');
    void win.loadFile(indexHtml, hash ? { hash } : undefined);
  }
}

function appIconImage(): Electron.NativeImage {
  const iconFile = process.platform === 'win32' ? assetPath('icon.ico') : assetPath('icon.png');
  return nativeImage.createFromPath(iconFile);
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 960,
    minHeight: 620,
    title: '轻笺 PulseNote',
    icon: appIconImage(),
    show: false,
    backgroundColor: '#11141B',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 16, y: 16 } : undefined,
    autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  if (process.platform !== 'darwin') {
    win.setMenu(null);
    win.setMenuBarVisibility(false);
  }

  loadRenderer(win);

  win.once('ready-to-show', () => {
    win.show();
    win.focus();
  });

  // Hide to system tray instead of quitting so reminders keep running reliably
  win.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  mainWindow = win;
  return win;
}

function showOrCreateMainWindow(navigate?: { section?: string; todoId?: string }): void {
  if (process.platform === 'darwin') {
    app.setActivationPolicy?.('regular');
    void app.dock?.show();
  }
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
  }
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (navigate && (navigate.section || navigate.todoId)) {
    const send = () => mainWindow?.webContents.send('window:navigateMain', navigate);
    if (mainWindow.webContents.isLoading()) {
      mainWindow.webContents.once('did-finish-load', send);
    } else {
      send();
    }
  }
}

function ensureTrayWindow(): BrowserWindow {
  if (trayWindow && !trayWindow.isDestroyed()) return trayWindow;

  // IMPORTANT: On macOS, passing skipTaskbar: true switches the whole app to an Accessory policy
  // which removes BOTH the Dock icon AND the macOS top application menu bar!
  const win = new BrowserWindow({
    width: 376,
    height: 500,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: process.platform !== 'darwin',
    transparent: false,
    backgroundColor: '#161A22',
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  loadRenderer(win, 'tray');

  win.on('blur', () => {
    if (!win.webContents.isDevToolsOpened()) {
      win.hide();
    }
  });

  win.on('closed', () => {
    trayWindow = null;
  });

  trayWindow = win;
  return win;
}

function toggleTrayPopover(): void {
  const win = ensureTrayWindow();
  if (win.isVisible()) {
    win.hide();
    return;
  }

  const trayBounds = tray ? tray.getBounds() : { x: 0, y: 0, width: 0, height: 0 };
  const display = screen.getDisplayMatching({
    x: trayBounds.x,
    y: trayBounds.y,
    width: Math.max(1, trayBounds.width),
    height: Math.max(1, trayBounds.height)
  });
  const workArea = display.workArea;
  const winBounds = win.getBounds();

  let x = Math.round(trayBounds.x + trayBounds.width / 2 - winBounds.width / 2);
  let y = Math.round(trayBounds.y + trayBounds.height + 6);

  if (process.platform === 'win32') {
    // Taskbar usually sits at bottom on Windows
    if (trayBounds.y > workArea.y + workArea.height / 2) {
      y = Math.round(trayBounds.y - winBounds.height - 8);
    }
  }

  x = Math.max(workArea.x + 8, Math.min(x, workArea.x + workArea.width - winBounds.width - 8));
  y = Math.max(workArea.y + 8, Math.min(y, workArea.y + workArea.height - winBounds.height - 8));

  win.setPosition(x, y, false);
  win.show();
  win.focus();
}

function resolveMonochromeTrayIcon(): Electron.NativeImage {
  if (process.platform === 'darwin') {
    // Electron automatically pairs trayTemplate.png with trayTemplate@2x.png on Retina displays
    // and renders pure monochrome adaptive to light/dark menu bar.
    const img = nativeImage.createFromPath(assetPath('trayTemplate.png'));
    img.setTemplateImage(true);
    return img;
  }
  const file = nativeTheme.shouldUseDarkColors ? 'tray-light.png' : 'tray-dark.png';
  return nativeImage.createFromPath(assetPath(file)).resize({ width: 16, height: 16 });
}

function configureAppMenu(): void {
  if (process.platform === 'darwin') {
    const template: Electron.MenuItemConstructorOptions[] = [
      {
        label: '轻笺 PulseNote',
        submenu: [
          { role: 'about', label: '关于轻笺 PulseNote' },
          {
            label: '检查更新...',
            click: () => {
              showOrCreateMainWindow();
              setTimeout(() => {
                mainWindow?.webContents.send('app:openUpdateCheck');
              }, 120);
            }
          },
          { type: 'separator' },
          { role: 'services', label: '服务' },
          { type: 'separator' },
          { role: 'hide', label: '隐藏轻笺' },
          { role: 'hideOthers', label: '隐藏其他' },
          { role: 'unhide', label: '全部显示' },
          { type: 'separator' },
          {
            label: '退出轻笺',
            accelerator: 'Command+Q',
            click: () => {
              isQuitting = true;
              app.quit();
            }
          }
        ]
      },
      {
        label: '文件',
        submenu: [
          {
            label: '打开主窗口',
            accelerator: 'Command+1',
            click: () => showOrCreateMainWindow()
          },
          { type: 'separator' },
          { role: 'close', label: '关闭窗口' }
        ]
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
          { role: 'selectAll', label: '全选' }
        ]
      },
      {
        label: '视图',
        submenu: [
          { role: 'reload', label: '重新加载' },
          { type: 'separator' },
          { role: 'resetZoom', label: '实际大小' },
          { role: 'zoomIn', label: '放大' },
          { role: 'zoomOut', label: '缩小' },
          { type: 'separator' },
          { role: 'togglefullscreen', label: '进入全屏幕' }
        ]
      },
      {
        label: '窗口',
        submenu: [
          { role: 'minimize', label: '最小化' },
          { role: 'zoom', label: '缩放' },
          { type: 'separator' },
          { role: 'front', label: '前置全部窗口' }
        ]
      }
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  } else {
    // Completely remove default File / Edit / View / Window / Help menu bar on Windows & Linux
    Menu.setApplicationMenu(null);
  }
}

function createTray(): void {
  tray = new Tray(resolveMonochromeTrayIcon());
  tray.setToolTip('轻笺 PulseNote · 点击速记与查看今日待办');

  if (process.platform !== 'darwin') {
    nativeTheme.on('updated', () => {
      tray?.setImage(resolveMonochromeTrayIcon());
    });
  }

  tray.on('click', () => {
    toggleTrayPopover();
  });

  tray.on('right-click', () => {
    const contextMenu = Menu.buildFromTemplate([
      {
        label: '打开轻笺主窗口',
        click: () => showOrCreateMainWindow()
      },
      {
        label: '立即预览早间待办简报',
        click: () => {
          mainWindow?.webContents.send('app:triggerMorningBriefing');
        }
      },
      {
        label: '检查新版本更新...',
        click: () => {
          showOrCreateMainWindow();
          setTimeout(() => {
            mainWindow?.webContents.send('app:openUpdateCheck');
          }, 120);
        }
      },
      { type: 'separator' },
      {
        label: '退出轻笺',
        click: () => {
          isQuitting = true;
          app.quit();
        }
      }
    ]);
    tray?.popUpContextMenu(contextMenu);
  });
}

function repositionAlertWindows(): void {
  const workArea = screen.getPrimaryDisplay().workArea;
  let offsetY = workArea.y + 18;
  for (const win of alertWindows.values()) {
    if (win.isDestroyed()) continue;
    const { width, height } = win.getBounds();
    const x = workArea.x + workArea.width - width - 18;
    win.setPosition(x, offsetY, true);
    offsetY += height + 10;
  }
}

function showFloatingAlertWindow(payload: ReminderAlertPayload): void {
  pendingAlerts.set(payload.id, payload);

  const height =
    payload.type === 'morningBriefing' ? 305 : payload.type === 'weeklySummaryPrompt' ? 235 : 230;

  const workArea = screen.getPrimaryDisplay().workArea;
  const win = new BrowserWindow({
    width: 416,
    height,
    x: workArea.x + workArea.width - 434,
    y: workArea.y + 18,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: process.platform !== 'darwin',
    show: false,
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  win.setAlwaysOnTop(true, 'floating');
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true
    });
  }

  alertWindows.set(payload.id, win);
  loadRenderer(win, `alert/${encodeURIComponent(payload.id)}`);

  win.once('ready-to-show', () => {
    repositionAlertWindows();
    win.showInactive();
  });

  win.on('closed', () => {
    alertWindows.delete(payload.id);
    pendingAlerts.delete(payload.id);
    repositionAlertWindows();
  });
}

function dismissAlertWindow(id: string): void {
  const win = alertWindows.get(id);
  if (win && !win.isDestroyed()) {
    win.close();
  }
  alertWindows.delete(id);
  pendingAlerts.delete(id);
}

function registerIpcHandlers(): void {
  ipcMain.handle('storage:load', () => {
    const res = loadWorkspaceData();
    currentSettings = res.settings;
    return res;
  });

  ipcMain.handle('storage:saveWorkspace', (_e, snapshot: WorkspaceSnapshot) => {
    try {
      saveWorkspaceData(snapshot, currentSettings);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('storage:saveSettings', (_e, settings: AppSettings) => {
    try {
      currentSettings = settings;
      const activeDataPath = saveSettings(settings);
      return { ok: true, activeDataPath };
    } catch (err) {
      return {
        ok: false,
        activeDataPath: getActiveDataDir(currentSettings),
        error: err instanceof Error ? err.message : String(err)
      };
    }
  });

  ipcMain.handle('storage:revealFolder', () => {
    const dir = getActiveDataDir(currentSettings);
    void shell.openPath(dir);
  });

  ipcMain.handle('dialog:pickFolder', async (_e, title?: string) => {
    const res = await dialog.showOpenDialog({
      title: title || '选择文件夹',
      properties: ['openDirectory', 'createDirectory']
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle(
    'dialog:pickFiles',
    async (_e, options?: { title?: string; extensions?: string[]; multi?: boolean }) => {
      const properties: Array<'openFile' | 'openDirectory' | 'multiSelections'> = ['openFile'];
      if (options?.multi !== false) properties.push('multiSelections');
      const res = await dialog.showOpenDialog({
        title: options?.title || '选择文件',
        properties,
        filters: options?.extensions
          ? [{ name: 'Markdown 文件', extensions: options.extensions }]
          : undefined
      });
      if (res.canceled) return [];
      return res.filePaths;
    }
  );

  ipcMain.handle('shell:openExternal', (_e, url: string) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      return shell.openExternal(url);
    }
  });

  ipcMain.handle('typora:import', (_e, paths: string[]) => {
    return importTyporaFromPaths(paths);
  });

  ipcMain.handle(
    'typora:exportWeek',
    async (
      _e,
      payload: { weekKey: string; todos: TodoItem[]; summaryNote?: WorkNote; targetFolder?: string }
    ) => {
      try {
        let folder = payload.targetFolder;
        if (!folder) {
          const picked = await dialog.showOpenDialog({
            title: `选择导出 ${payload.weekKey} 周待办与总结的目录`,
            properties: ['openDirectory', 'createDirectory']
          });
          if (picked.canceled || picked.filePaths.length === 0) {
            return { ok: false, error: '已取消导出' };
          }
          folder = picked.filePaths[0];
        }
        const files = exportWeekMarkdownToFolder(payload.weekKey, payload.todos, payload.summaryNote, folder);
        return { ok: true, folder, files };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle(
    'typora:exportAll',
    async (_e, payload: { snapshot: WorkspaceSnapshot; targetFolder?: string }) => {
      try {
        let folder = payload.targetFolder;
        if (!folder) {
          const picked = await dialog.showOpenDialog({
            title: '选择全量 Markdown 导出目录',
            properties: ['openDirectory', 'createDirectory']
          });
          if (picked.canceled || picked.filePaths.length === 0) {
            return { ok: false, error: '已取消导出' };
          }
          folder = picked.filePaths[0];
        }
        const count = exportAllMarkdownToFolder(payload.snapshot, folder);
        return { ok: true, folder, count };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle('webdav:test', (_e, settings: AppSettings) => {
    return testWebDAVConnection(settings);
  });

  ipcMain.handle(
    'webdav:sync',
    (_e, payload: { snapshot: WorkspaceSnapshot; settings: AppSettings }) => {
      return syncWithWebDAV(payload.snapshot, payload.settings);
    }
  );

  ipcMain.handle('notify:show', (_e, payload: { title: string; body: string; sound?: boolean }) => {
    if (!Notification.isSupported()) return;
    const notif = new Notification({
      title: payload.title,
      body: payload.body,
      silent: payload.sound === false,
      icon: appIconImage()
    });
    notif.on('click', () => showOrCreateMainWindow());
    notif.show();
  });

  ipcMain.handle('alert:show', (_e, payload: ReminderAlertPayload) => {
    showFloatingAlertWindow(payload);
  });

  ipcMain.handle('alert:dismiss', (_e, id: string) => {
    dismissAlertWindow(id);
  });

  ipcMain.handle('alert:get', (_e, id: string) => {
    return pendingAlerts.get(id) ?? null;
  });

  ipcMain.handle('alert:action', (_e, action: AlertAction) => {
    dismissAlertWindow(action.alertId);
    if (action.kind === 'openMain') {
      showOrCreateMainWindow({ section: action.section, todoId: action.todoId });
      return;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('alert:actionFromHud', action);
    }
  });

  ipcMain.handle('tray:badge', (_e, payload: { count: number; showCount: boolean }) => {
    if (!tray) return;
    const label = payload.showCount && payload.count > 0 ? ` ${payload.count}` : '';
    if (process.platform === 'darwin') {
      tray.setTitle(label);
    }
    tray.setToolTip(
      payload.count > 0
        ? `轻笺 PulseNote · 今日还有 ${payload.count} 项待办`
        : '轻笺 PulseNote · 今日待办已清空'
    );
  });

  ipcMain.handle('sync:broadcast', (event, payload: { snapshot: WorkspaceSnapshot; settings: AppSettings }) => {
    currentSettings = payload.settings;
    const senderId = event.sender.id;
    for (const win of [mainWindow, trayWindow]) {
      if (win && !win.isDestroyed() && win.webContents.id !== senderId) {
        win.webContents.send('sync:stateUpdate', payload);
      }
    }
  });

  ipcMain.handle('window:showMain', (_e, payload?: { section?: string; todoId?: string }) => {
    trayWindow?.hide();
    showOrCreateMainWindow(payload);
  });

  ipcMain.handle('window:hideTray', () => {
    trayWindow?.hide();
  });

  ipcMain.handle('app:setLaunchAtLogin', (_e, enabled: boolean) => {
    try {
      app.setLoginItemSettings({ openAtLogin: enabled });
      return app.getLoginItemSettings().openAtLogin;
    } catch {
      return false;
    }
  });

  ipcMain.handle('app:quit', () => {
    isQuitting = true;
    app.quit();
  });

  ipcMain.handle('app:getVersion', () => {
    return app.getVersion();
  });

  ipcMain.handle('updater:check', (_e, mirrorPrefix?: string) => {
    return checkForGitHubUpdates(app.getVersion(), mirrorPrefix ?? currentSettings.updateMirrorPrefix);
  });

  ipcMain.handle(
    'updater:download',
    (_e, payload: { asset: ReleaseAssetInfo; mirrorPrefix?: string }) => {
      return downloadReleaseAsset(
        payload.asset,
        payload.mirrorPrefix ?? currentSettings.updateMirrorPrefix,
        (progress) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('updater:progress', progress);
          }
        }
      );
    }
  );

  ipcMain.handle('updater:cancel', () => {
    cancelUpdateDownload();
  });

  ipcMain.handle('updater:install', (_e, filePath: string) => {
    return installDownloadedUpdate(filePath, () => {
      isQuitting = true;
      app.quit();
    });
  });
}

// Enforce single instance across macOS & Windows
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showOrCreateMainWindow();
  });

  app.whenReady().then(() => {
    if (process.platform === 'darwin') {
      app.setActivationPolicy?.('regular');
      void app.dock?.show();
    }
    configureAppMenu();
    registerIpcHandlers();
    createMainWindow();
    createTray();
    // Pre-warm tray window lazily
    setTimeout(() => {
      if (!trayWindow) ensureTrayWindow();
    }, 1200);
  });

  app.on('activate', () => {
    showOrCreateMainWindow();
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.on('window-all-closed', () => {
    // Stay resident in tray unless explicitly quitting
    if (isQuitting) {
      app.quit();
    }
  });
}
