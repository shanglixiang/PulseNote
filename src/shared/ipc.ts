import { AppSettings, ReminderAlertPayload, TodoItem, WorkNote, WorkspaceSnapshot } from './types';
import { TyporaImportResult } from './typoraParser';
import { ReleaseAssetInfo, UpdateCheckResult, UpdateDownloadProgress } from './semver';

export type AlertAction =
  | { alertId: string; kind: 'completeTodo'; todoId: string }
  | { alertId: string; kind: 'snoozeTodo'; todoId: string; minutes: number }
  | { alertId: string; kind: 'snoozeTodoTomorrow'; todoId: string }
  | { alertId: string; kind: 'carryOverYesterday' }
  | { alertId: string; kind: 'openMain'; section?: string; todoId?: string }
  | { alertId: string; kind: 'generateWeeklySummary' }
  | { alertId: string; kind: 'dismiss' };

export interface WorkspaceLoadResponse {
  snapshot: WorkspaceSnapshot | null;
  settings: AppSettings;
  activeDataPath: string;
  defaultDataPath: string;
  isFirstRun: boolean;
  recoveredFromBackup?: string | null;
  loadError?: string | null;
}

export interface FolderWorkspaceLoadResponse {
  snapshot: WorkspaceSnapshot | null;
  exists: boolean;
  loadError?: string | null;
}

export interface AICompletionResult {
  ok: boolean;
  content: string;
  model: string;
  promptTokens?: number | null;
  completionTokens?: number | null;
  usedDirectFallback?: boolean;
  error?: string | null;
}

export interface GitRepoInfo {
  name: string;
  path: string;
  branch: string;
  authorName: string;
  authorEmail: string;
}

export interface GitRepoInput {
  name: string;
  path: string;
  defaultTag?: string | null;
}

export interface GitScanRequest {
  repos: GitRepoInput[];
  since: string;
  until: string;
  authorFilter?: string | null;
  onlyMine: boolean;
  includeMerges: boolean;
  maxCommitsPerRepo?: number | null;
}

export interface GitCommitItem {
  hash: string;
  shortHash: string;
  repoName: string;
  repoPath: string;
  authorName: string;
  authorEmail: string;
  committedAt: string;
  subject: string;
  defaultTag?: string | null;
}

export interface GitRepoScanStatus {
  repoName: string;
  repoPath: string;
  ok: boolean;
  commitCount: number;
  error?: string | null;
}

export interface GitScanResponse {
  ok: boolean;
  commits: GitCommitItem[];
  repoStatuses: GitRepoScanStatus[];
  detectedAuthors: string[];
  error?: string | null;
}

export interface PulseNoteAPI {
  platform: string;
  loadWorkspace(): Promise<WorkspaceLoadResponse>;
  loadWorkspaceAtFolder(customFolder?: string): Promise<FolderWorkspaceLoadResponse>;
  saveWorkspace(snapshot: WorkspaceSnapshot): Promise<{ ok: boolean; error?: string }>;
  saveSettings(settings: AppSettings): Promise<{ ok: boolean; activeDataPath: string; error?: string }>;
  revealDataFolder(): Promise<void>;
  pickFolder(title?: string, initialDir?: string): Promise<string | null>;
  pickFiles(options?: {
    title?: string;
    extensions?: string[];
    multi?: boolean;
    filterName?: string;
  }): Promise<string[]>;
  openExternal(url: string): Promise<void>;

  exportWorkspaceBackup(
    snapshot: WorkspaceSnapshot
  ): Promise<{ ok: boolean; filePath?: string; cancelled?: boolean; error?: string }>;
  pickAndReadWorkspaceBackup(): Promise<{
    ok: boolean;
    snapshot?: WorkspaceSnapshot;
    filePath?: string;
    cancelled?: boolean;
    error?: string;
  }>;

  importTyporaPaths(paths: string[]): Promise<TyporaImportResult>;
  exportTyporaWeek(payload: {
    weekKey: string;
    todos: TodoItem[];
    summaryNote?: WorkNote;
    targetFolder?: string;
  }): Promise<{ ok: boolean; folder?: string; files?: string[]; error?: string }>;
  exportAllMarkdown(payload: {
    snapshot: WorkspaceSnapshot;
    targetFolder?: string;
  }): Promise<{ ok: boolean; folder?: string; count?: number; error?: string }>;

  webdavTest(settings: AppSettings): Promise<{ ok: boolean; message: string }>;
  webdavSync(payload: {
    snapshot: WorkspaceSnapshot;
    settings: AppSettings;
  }): Promise<{ ok: boolean; merged?: WorkspaceSnapshot; message: string }>;

  aiComplete(payload: {
    settings: AppSettings;
    systemPrompt: string;
    userPrompt: string;
    temperature?: number;
  }): Promise<AICompletionResult>;
  aiTestConnection(settings: AppSettings): Promise<{ ok: boolean; message: string }>;
  exportSingleMarkdown(payload: {
    defaultFileName: string;
    content: string;
  }): Promise<{ ok: boolean; filePath?: string; error?: string }>;

  detectGitRepos(folder: string): Promise<GitRepoInfo[]>;
  scanGitCommits(request: GitScanRequest): Promise<GitScanResponse>;

  showNotification(payload: { title: string; body: string; sound?: boolean }): Promise<void>;
  showFloatingAlert(payload: ReminderAlertPayload): Promise<void>;
  dismissFloatingAlert(id: string): Promise<void>;
  getPendingAlert(id: string): Promise<ReminderAlertPayload | null>;
  sendAlertAction(action: AlertAction): Promise<void>;
  onAlertAction(cb: (action: AlertAction) => void): () => void;
  onReminderTick(cb: () => void): () => void;

  updateTrayBadge(payload: { count: number; showCount: boolean }): Promise<void>;
  broadcastState(payload: { snapshot: WorkspaceSnapshot; settings: AppSettings }): Promise<void>;
  onStateBroadcast(cb: (payload: { snapshot: WorkspaceSnapshot; settings: AppSettings }) => void): () => void;
  showMainWindow(payload?: { section?: string; todoId?: string }): Promise<void>;
  onNavigateMain(cb: (payload: { section?: string; todoId?: string }) => void): () => void;
  onTriggerMorningBriefing(cb: () => void): () => void;
  hideTrayWindow(): Promise<void>;
  openQuickCapture(): Promise<void>;
  hideQuickCapture(): Promise<void>;
  onQuickCaptureOpened(cb: () => void): () => void;
  setGlobalQuickCaptureShortcut(payload: {
    enabled: boolean;
    shortcut: string;
  }): Promise<{ ok: boolean; shortcut?: string; error?: string }>;
  setLaunchAtLogin(enabled: boolean): Promise<boolean>;
  quitApp(): Promise<void>;

  getAppVersion(): Promise<string>;
  checkForUpdates(mirrorPrefix?: string): Promise<UpdateCheckResult>;
  downloadUpdate(payload: {
    asset: ReleaseAssetInfo;
    mirrorPrefix?: string;
  }): Promise<{ ok: boolean; filePath?: string; cancelled?: boolean; error?: string }>;
  cancelUpdateDownload(): Promise<void>;
  installUpdate(filePath: string): Promise<{ ok: boolean; error?: string }>;
  onUpdateDownloadProgress(cb: (progress: UpdateDownloadProgress) => void): () => void;
  onOpenUpdateCheck(cb: () => void): () => void;
}
