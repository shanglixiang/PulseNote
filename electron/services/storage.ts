import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import {
  AppSettings,
  WorkspaceSnapshot,
  defaultSettings,
  normalizeSettings,
  normalizeWorkspaceSnapshot
} from '../../src/shared/types';
import { exportAllMarkdownToFolder } from './typora';

let lastBackupAt = 0;

export function getDefaultAppDataDir(): string {
  // Resolves to ~/Library/Application Support/PulseNote on macOS (100% compatible with existing data)
  // and %APPDATA%\PulseNote on Windows.
  return path.join(app.getPath('appData'), 'PulseNote');
}

export function getSettingsFilePath(): string {
  return path.join(getDefaultAppDataDir(), 'settings.json');
}

export function getActiveDataDir(settings: AppSettings): string {
  const custom = settings.customStorageFolderPath?.trim();
  if (custom && custom.length > 0) {
    return custom;
  }
  return getDefaultAppDataDir();
}

export function getWorkspaceFilePath(settings: AppSettings): string {
  return path.join(getActiveDataDir(settings), 'workspace.json');
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function atomicWriteJson(filePath: string, data: unknown, secureMode = false): void {
  const dir = path.dirname(filePath);
  ensureDir(dir);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const content = JSON.stringify(data, null, 2);
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: secureMode ? 0o600 : 0o644 });
  fs.renameSync(tmpPath, filePath);
  if (secureMode && process.platform !== 'win32') {
    try {
      fs.chmodSync(filePath, 0o600);
    } catch {
      // ignore chmod failures on restricted filesystems
    }
  }
}

export function loadSettings(): AppSettings {
  const settingsPath = getSettingsFilePath();
  if (!fs.existsSync(settingsPath)) {
    return defaultSettings();
  }
  try {
    const raw = fs.readFileSync(settingsPath, 'utf8');
    return normalizeSettings(JSON.parse(raw));
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(settings: AppSettings): string {
  const settingsPath = getSettingsFilePath();
  atomicWriteJson(settingsPath, settings, true);
  const activeDir = getActiveDataDir(settings);
  ensureDir(activeDir);
  return activeDir;
}

export function loadWorkspaceData(): {
  snapshot: WorkspaceSnapshot | null;
  settings: AppSettings;
  activeDataPath: string;
  defaultDataPath: string;
  isFirstRun: boolean;
} {
  const settings = loadSettings();
  const defaultDataPath = getDefaultAppDataDir();
  const activeDataPath = getActiveDataDir(settings);
  ensureDir(defaultDataPath);
  ensureDir(activeDataPath);

  const wsPath = getWorkspaceFilePath(settings);
  if (!fs.existsSync(wsPath)) {
    return {
      snapshot: null,
      settings,
      activeDataPath,
      defaultDataPath,
      isFirstRun: true
    };
  }

  try {
    const raw = fs.readFileSync(wsPath, 'utf8');
    const parsed = JSON.parse(raw);
    const snapshot = normalizeWorkspaceSnapshot(parsed);
    return {
      snapshot,
      settings,
      activeDataPath,
      defaultDataPath,
      isFirstRun: false
    };
  } catch (err) {
    console.error('[PulseNote] Failed to parse workspace.json:', err);
    return {
      snapshot: null,
      settings,
      activeDataPath,
      defaultDataPath,
      isFirstRun: false
    };
  }
}

function maybeWriteRollingBackup(activeDir: string, snapshot: WorkspaceSnapshot): void {
  const now = Date.now();
  if (now - lastBackupAt < 30 * 60 * 1000) return;
  lastBackupAt = now;

  try {
    const backupDir = path.join(activeDir, 'backups');
    ensureDir(backupDir);
    const d = new Date(now);
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(
      d.getMinutes()
    )}${pad(d.getSeconds())}`;
    const backupFile = path.join(backupDir, `workspace-${stamp}.json`);
    fs.writeFileSync(backupFile, JSON.stringify(snapshot, null, 2), 'utf8');

    const files = fs
      .readdirSync(backupDir)
      .filter((f) => f.startsWith('workspace-') && f.endsWith('.json'))
      .sort()
      .reverse();
    for (const stale of files.slice(12)) {
      fs.unlinkSync(path.join(backupDir, stale));
    }
  } catch (err) {
    console.warn('[PulseNote] Rolling backup failed:', err);
  }
}

export function saveWorkspaceData(snapshot: WorkspaceSnapshot, settings: AppSettings): void {
  const activeDir = getActiveDataDir(settings);
  const wsPath = getWorkspaceFilePath(settings);
  atomicWriteJson(wsPath, snapshot, false);
  maybeWriteRollingBackup(activeDir, snapshot);

  if (settings.autoExportMarkdownMirror && settings.markdownMirrorFolderPath?.trim()) {
    try {
      exportAllMarkdownToFolder(snapshot, settings.markdownMirrorFolderPath.trim());
    } catch (err) {
      console.warn('[PulseNote] Auto markdown mirror export failed:', err);
    }
  }
}
