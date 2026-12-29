import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  AICompletionResult,
  AlertAction,
  GitRepoInfo,
  GitScanRequest,
  GitScanResponse,
  PulseNoteAPI
} from '../shared/ipc';
import {
  AppSettings,
  TodoItem,
  WorkNote,
  WorkspaceSnapshot,
  defaultSettings,
  normalizeSettings,
  normalizeWorkspaceSnapshot
} from '../shared/types';
import {
  TyporaImportResult,
  parseSingleTyporaMarkdown,
  renderDailyMarkdown,
  renderWeeklyTodosMarkdown
} from '../shared/typoraParser';
import { dayKey, weekKey } from '../shared/dateHelpers';
import { buildBackupFileName } from '../shared/backup';
import { sanitizeFolderPathInput } from '../shared/settingsDraft';
import { syncSnapshotWithRemote } from '../shared/webdavSync';
import {
  GITHUB_LATEST_RELEASE_API,
  GITHUB_RELEASES_URL,
  ReleaseAssetInfo,
  UpdateCheckResult,
  UpdateDownloadProgress,
  applyMirrorPrefix,
  compareSemver,
  selectPlatformReleaseAsset
} from '../shared/semver';

function detectPlatform(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'darwin';
  if (/Windows/i.test(ua)) return 'win32';
  return 'linux';
}

function createTauriListener<T>(eventName: string, cb: (payload: T) => void): () => void {
  let disposed = false;
  let unlisten: (() => void) | null = null;
  void listen<T>(eventName, (event) => {
    if (!disposed) cb(event.payload);
  }).then((fn) => {
    if (disposed) {
      fn();
    } else {
      unlisten = fn;
    }
  });
  return () => {
    disposed = true;
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
  };
}

function createWindowListener<T>(eventName: string, cb: (payload: T) => void): () => void {
  let disposed = false;
  let unlisten: (() => void) | null = null;
  void getCurrentWindow()
    .listen<T>(eventName, (event) => {
      if (!disposed) cb(event.payload);
    })
    .then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });
  return () => {
    disposed = true;
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
  };
}

function encodeBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim() || '未命名便签';
}

function buildAllMarkdownFiles(snapshot: WorkspaceSnapshot): Array<{ relPath: string; content: string }> {
  const files: Array<{ relPath: string; content: string }> = [];
  const activeTodos = snapshot.todos.filter((t) => !t.isDeleted);
  const activeNotes = snapshot.notes.filter((n) => !n.isDeleted);

  const weeklyGroups = new Map<string, TodoItem[]>();
  for (const t of activeTodos) {
    if (t.scope !== 'weekly') continue;
    const wk = weekKey(new Date(t.targetDate));
    const arr = weeklyGroups.get(wk) ?? [];
    arr.push(t);
    weeklyGroups.set(wk, arr);
  }
  for (const [wk, list] of weeklyGroups.entries()) {
    files.push({ relPath: `${wk}周待办.md`, content: renderWeeklyTodosMarkdown(wk, list) });
  }

  for (const note of activeNotes) {
    if (note.kind === 'weeklySummary' && note.content.trim()) {
      files.push({ relPath: `${note.dateKey}周总结.md`, content: note.content });
    }
  }

  const dailyTodoMap = new Map<string, TodoItem[]>();
  const dailyLogMap = new Map<string, WorkNote>();
  const allDayKeys = new Set<string>();
  for (const t of activeTodos) {
    if (t.scope !== 'daily') continue;
    const dk = dayKey(new Date(t.targetDate));
    allDayKeys.add(dk);
    const arr = dailyTodoMap.get(dk) ?? [];
    arr.push(t);
    dailyTodoMap.set(dk, arr);
  }
  for (const n of activeNotes) {
    if (n.kind === 'dailyLog' && n.content.trim()) {
      allDayKeys.add(n.dateKey);
      dailyLogMap.set(n.dateKey, n);
    }
  }
  for (const dk of allDayKeys) {
    files.push({
      relPath: `daily/${dk}日工作记录.md`,
      content: renderDailyMarkdown(dk, dailyTodoMap.get(dk) ?? [], dailyLogMap.get(dk))
    });
  }

  for (const note of activeNotes) {
    if (note.kind === 'quickNote' && note.content.trim()) {
      files.push({
        relPath: `notes/${sanitizeFileName(note.title)}.md`,
        content: note.content
      });
    }
  }

  return files;
}

interface HttpResponsePayload {
  status: number;
  body: string;
  error?: string | null;
  usedDirectFallback?: boolean;
  etag?: string | null;
}

function buildWebDAVPaths(settings: AppSettings): {
  baseUrl: string;
  folderSegments: string[];
  folderUrl: string;
  fileUrl: string;
} {
  let baseUrl = settings.webDAVServerURL.trim();
  if (!baseUrl) {
    throw new Error('请先填写 WebDAV 服务器地址（坚果云默认 https://dav.jianguoyun.com/dav/）');
  }
  if (!baseUrl.endsWith('/')) baseUrl += '/';

  const folderSegments = (settings.webDAVRemoteFolder || 'PulseNote')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  let folderUrl = baseUrl;
  for (const seg of folderSegments) {
    folderUrl += `${encodeURIComponent(seg)}/`;
  }
  return { baseUrl, folderSegments, folderUrl, fileUrl: `${folderUrl}workspace.json` };
}

function friendlyHttpError(status: number, url: string): string {
  if (status === 401 || status === 403) {
    return '认证失败（401/403）：请检查账号与密码。若使用坚果云，请在坚果云网页版「安全选项 → 第三方应用管理」生成专用应用密码，切勿直接使用登录密码。';
  }
  if (status === 404) {
    return `远端路径不存在（404）：${url}`;
  }
  if (status === 507) {
    return '云端存储空间不足（507）';
  }
  return `WebDAV 请求失败（HTTP ${status}）`;
}

async function webdavFetch(
  method: string,
  url: string,
  headers: Record<string, string>,
  settings: AppSettings,
  body?: string
): Promise<HttpResponsePayload> {
  const res = await invoke<HttpResponsePayload>('webdav_request', {
    method,
    url,
    headers,
    body: body ?? null,
    proxyMode: settings.webDAVProxyMode || 'auto',
    proxyUrl: settings.webDAVProxyURL?.trim() || null
  });
  if (res.error) {
    throw new Error(res.error);
  }
  return res;
}

async function ensureRemoteWebDAVFolder(
  baseUrl: string,
  folderSegments: string[],
  headers: Record<string, string>,
  settings: AppSettings
): Promise<boolean> {
  let usedDirectFallback = false;
  let current = baseUrl;
  for (const seg of folderSegments) {
    current += `${encodeURIComponent(seg)}/`;
    const check = await webdavFetch('PROPFIND', current, { ...headers, Depth: '0' }, settings);
    if (check.usedDirectFallback) usedDirectFallback = true;
    if ([200, 204, 207].includes(check.status)) continue;
    if (check.status === 404 || check.status === 409) {
      const mk = await webdavFetch('MKCOL', current, headers, settings);
      if (mk.usedDirectFallback) usedDirectFallback = true;
      if (![200, 201, 204, 405].includes(mk.status)) {
        throw new Error(`创建远端目录失败：${friendlyHttpError(mk.status, current)}`);
      }
    } else {
      throw new Error(friendlyHttpError(check.status, current));
    }
  }
  return usedDirectFallback;
}

export function installTauriBridge(): void {
  if (typeof window === 'undefined') return;
  if (window.pulseNote) return;

  let cachedSettings: AppSettings = defaultSettings();

  const api: PulseNoteAPI = {
    platform: detectPlatform(),

    async loadWorkspace() {
      const raw = await invoke<{
        rawSnapshot: unknown;
        rawSettings: unknown;
        activeDataPath: string;
        defaultDataPath: string;
        isFirstRun: boolean;
        recoveredFromBackup?: string | null;
        loadError?: string | null;
      }>('load_raw_workspace');
      const settings = normalizeSettings(raw.rawSettings);
      cachedSettings = settings;
      const snapshot = raw.rawSnapshot ? normalizeWorkspaceSnapshot(raw.rawSnapshot) : null;
      return {
        snapshot,
        settings,
        activeDataPath: raw.activeDataPath,
        defaultDataPath: raw.defaultDataPath,
        isFirstRun: raw.isFirstRun,
        recoveredFromBackup: raw.recoveredFromBackup ?? null,
        loadError: raw.loadError ?? null
      };
    },

    async loadWorkspaceAtFolder(customFolder) {
      const sanitized = customFolder
        ? sanitizeFolderPathInput(customFolder, api.platform)
        : '';
      const raw = await invoke<{
        rawSnapshot: unknown;
        exists: boolean;
        loadError?: string | null;
      }>('read_workspace_at_folder', {
        customFolder: sanitized || null
      });
      const snapshot = raw.rawSnapshot ? normalizeWorkspaceSnapshot(raw.rawSnapshot) : null;
      return {
        snapshot,
        exists: raw.exists,
        loadError: raw.loadError ?? null
      };
    },

    async saveWorkspace(snapshot) {
      try {
        const sanitizedCustom = sanitizeFolderPathInput(
          cachedSettings.customStorageFolderPath || '',
          api.platform
        );
        await invoke('save_workspace_json', {
          snapshot,
          customFolder: sanitizedCustom || null
        });
        if (
          cachedSettings.autoExportMarkdownMirror &&
          cachedSettings.markdownMirrorFolderPath?.trim()
        ) {
          try {
            const files = buildAllMarkdownFiles(snapshot);
            const mirrorDir = sanitizeFolderPathInput(
              cachedSettings.markdownMirrorFolderPath,
              api.platform
            );
            if (mirrorDir) {
              await invoke('write_text_files', {
                baseDir: mirrorDir,
                files
              });
            }
          } catch (mirrorErr) {
            console.warn('[PulseNote] markdown mirror export failed:', mirrorErr);
          }
        }
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    async saveSettings(settings) {
      try {
        const sanitizedCustom = sanitizeFolderPathInput(
          settings.customStorageFolderPath || '',
          api.platform
        );
        const normalizedSettings: AppSettings = {
          ...settings,
          customStorageFolderPath: sanitizedCustom
        };
        const activeDataPath = await invoke<string>('save_settings_json', {
          settings: normalizedSettings,
          customFolder: sanitizedCustom || null
        });
        cachedSettings = normalizedSettings;
        return { ok: true, activeDataPath };
      } catch (err) {
        return {
          ok: false,
          activeDataPath: '',
          error: err instanceof Error ? err.message : String(err)
        };
      }
    },

    async revealDataFolder() {
      const sanitizedCustom = sanitizeFolderPathInput(
        cachedSettings.customStorageFolderPath || '',
        api.platform
      );
      await invoke('reveal_data_folder', {
        customFolder: sanitizedCustom || null
      });
    },

    pickFolder: (title, initialDir) =>
      invoke<string | null>('pick_folder', {
        title: title ?? null,
        initialDir: initialDir ?? null
      }),

    pickFiles: (options) =>
      invoke<string[]>('pick_files', {
        title: options?.title ?? null,
        extensions: options?.extensions ?? null,
        multi: options?.multi ?? true,
        filterName: options?.filterName ?? null
      }),

    openExternal: (url) => invoke<void>('open_external_url', { url }),

    async exportWorkspaceBackup(snapshot) {
      try {
        const targetPath = await invoke<string | null>('save_file_dialog', {
          title: '导出轻笺 PulseNote 完整数据快照',
          defaultName: buildBackupFileName(new Date()),
          extensions: ['json'],
          filterName: 'JSON 快照备份'
        });
        if (!targetPath) return { ok: false, cancelled: true };
        const writtenPath = await invoke<string>('export_workspace_backup', {
          snapshot,
          targetPath
        });
        return { ok: true, filePath: writtenPath };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    async pickAndReadWorkspaceBackup() {
      try {
        const files = await api.pickFiles({
          title: '选择轻笺 PulseNote JSON 快照备份文件',
          extensions: ['json'],
          multi: false,
          filterName: 'JSON 快照备份'
        });
        if (files.length === 0) return { ok: false, cancelled: true };
        const filePath = files[0];
        const raw = await invoke<unknown>('read_workspace_backup_file', { filePath });
        const snapshot = normalizeWorkspaceSnapshot(raw);
        if (!snapshot) {
          return { ok: false, error: '无法解析所选快照文件，请确认文件完整有效' };
        }
        return { ok: true, snapshot, filePath };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    async importTyporaPaths(paths): Promise<TyporaImportResult> {
      const entries = await invoke<Array<{ path: string; baseName: string; content: string }>>(
        'read_markdown_files',
        { paths }
      );
      const importedTodos: TodoItem[] = [];
      const importedNotes: WorkNote[] = [];
      const tagSet = new Set<string>();
      let processedFiles = 0;
      let skippedFiles = 0;

      for (const entry of entries) {
        try {
          const parsed = parseSingleTyporaMarkdown(entry.baseName, entry.content);
          if (parsed.matched) {
            processedFiles += 1;
            importedTodos.push(...parsed.todos);
            importedNotes.push(...parsed.notes);
            parsed.tags.forEach((t) => tagSet.add(t));
          } else {
            skippedFiles += 1;
          }
        } catch {
          skippedFiles += 1;
        }
      }

      return {
        importedTodos,
        importedNotes,
        discoveredTags: [...tagSet],
        processedFiles,
        skippedFiles
      };
    },

    async exportTyporaWeek(payload) {
      try {
        let folder = payload.targetFolder;
        if (!folder) {
          const picked = await api.pickFolder(
            `选择导出 ${payload.weekKey} 周待办与总结的目录`
          );
          if (!picked) return { ok: false, error: '已取消导出' };
          folder = picked;
        }
        const files: Array<{ relPath: string; content: string }> = [
          {
            relPath: `${payload.weekKey}周待办.md`,
            content: renderWeeklyTodosMarkdown(payload.weekKey, payload.todos)
          }
        ];
        if (payload.summaryNote && payload.summaryNote.content.trim().length > 0) {
          files.push({
            relPath: `${payload.weekKey}周总结.md`,
            content: payload.summaryNote.content
          });
        }
        const written = await invoke<string[]>('write_text_files', { baseDir: folder, files });
        return { ok: true, folder, files: written };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    async exportAllMarkdown(payload) {
      try {
        let folder = payload.targetFolder;
        if (!folder) {
          const picked = await api.pickFolder('选择全量 Markdown 导出目录');
          if (!picked) return { ok: false, error: '已取消导出' };
          folder = picked;
        }
        const files = buildAllMarkdownFiles(payload.snapshot);
        const written = await invoke<string[]>('write_text_files', { baseDir: folder, files });
        return { ok: true, folder, count: written.length };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    async webdavTest(settings) {
      try {
        const user = settings.webDAVUsername.trim();
        const pass = settings.webDAVPassword.trim();
        if (!user || !pass) {
          return { ok: false, message: '请先填写 WebDAV 用户名和应用密码' };
        }
        const { baseUrl, folderSegments, folderUrl } = buildWebDAVPaths(settings);
        const headers = {
          Authorization: `Basic ${encodeBase64Utf8(`${user}:${pass}`)}`,
          'User-Agent': 'PulseNote-Desktop/1.8'
        };
        const res = await webdavFetch('PROPFIND', baseUrl, { ...headers, Depth: '0' }, settings);
        if (![200, 204, 207].includes(res.status)) {
          return { ok: false, message: friendlyHttpError(res.status, baseUrl) };
        }
        const folderFallback = await ensureRemoteWebDAVFolder(baseUrl, folderSegments, headers, settings);
        const fallbackHint =
          res.usedDirectFallback || folderFallback ? '（已自动绕过系统代理直连）' : '';
        return { ok: true, message: `连接成功！远端目录已就绪：${folderUrl}${fallbackHint}` };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : `网络请求异常：${String(err)}`
        };
      }
    },

    async webdavSync({ snapshot: localSnapshot, settings }) {
      try {
        const user = settings.webDAVUsername.trim();
        const pass = settings.webDAVPassword.trim();
        if (!user || !pass) {
          return { ok: false, message: '请先配置 WebDAV 账号与应用密码' };
        }
        const { baseUrl, folderSegments, fileUrl } = buildWebDAVPaths(settings);
        const headers = {
          Authorization: `Basic ${encodeBase64Utf8(`${user}:${pass}`)}`,
          'User-Agent': 'PulseNote-Desktop/1.8'
        };
        await ensureRemoteWebDAVFolder(baseUrl, folderSegments, headers, settings);

        const result = await syncSnapshotWithRemote(localSnapshot, (method, extraHeaders, body) =>
          webdavFetch(method, fileUrl, { ...headers, ...extraHeaders }, settings, body)
        );
        if (!result.ok) {
          return {
            ok: false,
            message:
              result.message ??
              (result.status !== undefined
                ? friendlyHttpError(result.status, fileUrl)
                : '同步失败（未知错误）')
          };
        }
        const merged = result.merged;
        const activeTodos = merged.todos.filter((t) => !t.isDeleted).length;
        const activeNotes = merged.notes.filter((n) => !n.isDeleted).length;
        return {
          ok: true,
          merged,
          message: `同步成功（${activeTodos} 条待办 · ${activeNotes} 篇记录）`
        };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : `同步异常：${String(err)}`
        };
      }
    },

    async aiComplete({ settings, systemPrompt, userPrompt, temperature }) {
      try {
        return await invoke<AICompletionResult>('ai_chat_completion', {
          baseUrl: settings.aiBaseURL.trim(),
          apiKey: settings.aiApiKey.trim(),
          model: settings.aiModel.trim(),
          systemPrompt,
          userPrompt,
          temperature: temperature ?? 0.4,
          proxyMode: settings.webDAVProxyMode || 'auto',
          proxyUrl: settings.webDAVProxyURL?.trim() || null
        });
      } catch (err) {
        return {
          ok: false,
          content: '',
          model: settings.aiModel,
          error: err instanceof Error ? err.message : String(err)
        };
      }
    },

    async aiTestConnection(settings) {
      const res = await api.aiComplete({
        settings,
        systemPrompt: '你是连接检测助手，请仅回复「连接正常」。',
        userPrompt: '测试连接',
        temperature: 0
      });
      if (!res.ok) {
        return { ok: false, message: res.error || 'AI 连接失败' };
      }
      const fallbackHint = res.usedDirectFallback ? '（已自动绕过系统代理直连）' : '';
      return {
        ok: true,
        message: `连接成功！模型：${res.model || settings.aiModel}${fallbackHint}`
      };
    },

    async exportSingleMarkdown({ defaultFileName, content }) {
      try {
        const folder = await api.pickFolder(`选择导出 ${defaultFileName} 的目录`);
        if (!folder) return { ok: false, error: '已取消导出' };
        const cleanName = sanitizeFileName(defaultFileName.replace(/\.md$/i, '')) + '.md';
        const written = await invoke<string[]>('write_text_files', {
          baseDir: folder,
          files: [{ relPath: cleanName, content }]
        });
        return { ok: true, filePath: written[0] };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    async detectGitRepos(folder) {
      return invoke<GitRepoInfo[]>('detect_git_repos', { folder });
    },

    async scanGitCommits(request: GitScanRequest) {
      try {
        return await invoke<GitScanResponse>('scan_git_commits', { request });
      } catch (err) {
        return {
          ok: false,
          commits: [],
          repoStatuses: [],
          detectedAuthors: [],
          error: err instanceof Error ? err.message : String(err)
        };
      }
    },

    showNotification: (payload) =>
      invoke<void>('show_system_notification', { title: payload.title, body: payload.body }),

    showFloatingAlert: (payload) => invoke<void>('show_floating_alert', { payload }),

    dismissFloatingAlert: (id) => invoke<void>('dismiss_floating_alert', { alertId: id }),

    getPendingAlert: (id) => invoke('get_pending_alert', { alertId: id }),

    sendAlertAction: (action) => invoke<void>('send_alert_action', { action }),

    onAlertAction: (cb) => createWindowListener<AlertAction>('alert:actionFromHud', cb),

    onReminderTick: (cb) => createWindowListener<unknown>('reminder:tick', () => cb()),

    updateTrayBadge: ({ count, showCount }) =>
      invoke<void>('update_tray_badge', { count, showCount }),

    broadcastState: (payload) => {
      cachedSettings = payload.settings;
      const senderLabel = getCurrentWindow().label;
      return invoke<void>('broadcast_state_update', { senderLabel, payload });
    },

    onStateBroadcast: (cb) =>
      createWindowListener<{ snapshot: WorkspaceSnapshot; settings: AppSettings }>(
        'sync:stateUpdate',
        (payload) => {
          cachedSettings = payload.settings;
          cb(payload);
        }
      ),

    showMainWindow: (payload) =>
      invoke<void>('show_main_window', { navigate: payload ?? null }),

    onNavigateMain: (cb) =>
      createWindowListener<{ section?: string; todoId?: string }>('window:navigateMain', cb),

    onTriggerMorningBriefing: (cb) =>
      createWindowListener<unknown>('app:triggerMorningBriefing', () => cb()),

    hideTrayWindow: () => invoke<void>('hide_tray_window'),

    openQuickCapture: () => invoke<void>('open_quick_capture'),

    hideQuickCapture: () => invoke<void>('hide_quick_capture'),

    onQuickCaptureOpened: (cb) => createWindowListener<unknown>('quick-capture:opened', () => cb()),

    async setGlobalQuickCaptureShortcut({ enabled, shortcut }) {
      try {
        const applied = await invoke<string>('set_global_quick_capture_shortcut', {
          enabled,
          shortcut
        });
        return { ok: true, shortcut: applied };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err)
        };
      }
    },

    setLaunchAtLogin: (enabled) => invoke<boolean>('set_launch_at_login', { enabled }),

    quitApp: () => invoke<void>('quit_app'),

    getAppVersion: () => invoke<string>('get_app_version'),

    async checkForUpdates(): Promise<UpdateCheckResult> {
      const raw = await invoke<{
        status: number;
        currentVersion: string;
        platform: string;
        arch: string;
        body: string;
        error?: string | null;
      }>('fetch_latest_github_release', { apiUrl: GITHUB_LATEST_RELEASE_API });

      if (raw.error) {
        return {
          ok: false,
          currentVersion: raw.currentVersion,
          hasUpdate: false,
          htmlUrl: GITHUB_RELEASES_URL,
          error: raw.error
        };
      }
      if (raw.status === 404) {
        return {
          ok: true,
          currentVersion: raw.currentVersion,
          hasUpdate: false,
          noReleasesYet: true,
          htmlUrl: GITHUB_RELEASES_URL
        };
      }
      if (raw.status < 200 || raw.status >= 300) {
        return {
          ok: false,
          currentVersion: raw.currentVersion,
          hasUpdate: false,
          htmlUrl: GITHUB_RELEASES_URL,
          error: `GitHub 返回状态码 ${raw.status}（可能是网络受限或触发频率限制）`
        };
      }

      try {
        const data = JSON.parse(raw.body) as {
          tag_name?: string;
          name?: string;
          body?: string;
          published_at?: string;
          html_url?: string;
          assets?: Array<{
            name?: string;
            browser_download_url?: string;
            size?: number;
          }>;
        };
        const latestVersion = String(data.tag_name ?? '').replace(/^v/i, '').trim();
        if (!latestVersion) {
          return {
            ok: false,
            currentVersion: raw.currentVersion,
            hasUpdate: false,
            htmlUrl: data.html_url || GITHUB_RELEASES_URL,
            error: '无法解析远端版本号'
          };
        }
        const assets: ReleaseAssetInfo[] = (Array.isArray(data.assets) ? data.assets : [])
          .filter((a) => Boolean(a?.name && a?.browser_download_url))
          .map((a) => ({
            name: String(a.name),
            downloadUrl: String(a.browser_download_url),
            size: Number(a.size ?? 0)
          }));
        const matchedAsset = selectPlatformReleaseAsset(assets, raw.platform, raw.arch);
        const hasUpdate = compareSemver(latestVersion, raw.currentVersion) > 0;
        return {
          ok: true,
          currentVersion: raw.currentVersion,
          latestVersion,
          hasUpdate,
          releaseName: data.name || `v${latestVersion}`,
          releaseNotes: data.body || '',
          publishedAt: data.published_at || '',
          htmlUrl: data.html_url || GITHUB_RELEASES_URL,
          asset: matchedAsset
        };
      } catch (err) {
        return {
          ok: false,
          currentVersion: raw.currentVersion,
          hasUpdate: false,
          htmlUrl: GITHUB_RELEASES_URL,
          error: `解析版本信息失败：${err instanceof Error ? err.message : String(err)}`
        };
      }
    },

    downloadUpdate: ({ asset, mirrorPrefix }) =>
      invoke('download_update_file', {
        downloadUrl: applyMirrorPrefix(asset.downloadUrl, mirrorPrefix ?? cachedSettings.updateMirrorPrefix),
        fileName: asset.name,
        expectedSize: asset.size || 0
      }),

    cancelUpdateDownload: () => invoke<void>('cancel_update_download'),

    async installUpdate(filePath) {
      try {
        await invoke('install_downloaded_update', { filePath });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },

    onUpdateDownloadProgress: (cb) =>
      createTauriListener<UpdateDownloadProgress>('updater:progress', cb),

    onOpenUpdateCheck: (cb) => createWindowListener<unknown>('app:openUpdateCheck', () => cb())
  };

  window.pulseNote = api;
}
