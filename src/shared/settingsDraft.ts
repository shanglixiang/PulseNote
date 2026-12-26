import { AppSettings, GitRepoConfig } from './types';

export const EDITABLE_SETTINGS_KEYS = [
  'dailyMorningReminderEnabled',
  'dailyReminderHour',
  'dailyReminderMinute',
  'dailyReminderIncludeYesterdayUnfinished',
  'dailyReminderUseStrongAlert',
  'weeklySummaryReminderEnabled',
  'weeklySummaryWeekday',
  'weeklySummaryHour',
  'weeklySummaryMinute',
  'playSoundOnReminder',
  'customStorageFolderPath',
  'autoExportMarkdownMirror',
  'markdownMirrorFolderPath',
  'webDAVEnabled',
  'cloudPreset',
  'webDAVServerURL',
  'webDAVUsername',
  'webDAVPassword',
  'webDAVRemoteFolder',
  'webDAVAutoSyncMinutes',
  'webDAVProxyMode',
  'webDAVProxyURL',
  'appearanceMode',
  'accentTheme',
  'launchAtLogin',
  'showMenuBarCount',
  'globalQuickCaptureEnabled',
  'globalQuickCaptureShortcut',
  'enabledCalendarViews',
  'defaultCalendarView',
  'enabledWeeklyTabs',
  'hiddenSidebarModules',
  'todoRowTintMode',
  'achievementToastsEnabled',
  'showHomeAchievementStrip',
  'autoCheckUpdates',
  'updateMirrorPrefix',
  'aiEnabled',
  'aiProviderPreset',
  'aiBaseURL',
  'aiModel',
  'aiApiKey',
  'aiDefaultStyle',
  'aiCustomPrompt',
  'defaultReportTemplate',
  'customReportTemplate',
  'pomodoroWorkMinutes',
  'pomodoroShortBreakMinutes',
  'pomodoroLongBreakMinutes',
  'pomodoroLongBreakInterval',
  'pomodoroAutoStartBreak',
  'gitTraceRepos',
  'gitTraceAuthorFilter',
  'gitTraceOnlyMine',
  'gitTraceIncludeMerges'
] as const satisfies ReadonlyArray<keyof AppSettings>;

export const SYNC_SETTINGS_KEYS = [
  'customStorageFolderPath',
  'webDAVEnabled',
  'cloudPreset',
  'webDAVServerURL',
  'webDAVUsername',
  'webDAVPassword',
  'webDAVRemoteFolder',
  'webDAVAutoSyncMinutes',
  'webDAVProxyMode',
  'webDAVProxyURL'
] as const satisfies ReadonlyArray<keyof AppSettings>;

function sanitizeGitRepos(raw: unknown): GitRepoConfig[] {
  if (!Array.isArray(raw)) return [];
  const out: GitRepoConfig[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<GitRepoConfig>;
    const path = typeof r.path === 'string' ? r.path.trim() : '';
    if (!path) continue;
    const name =
      (typeof r.name === 'string' ? r.name.trim() : '') ||
      path.split(/[\\/]/).filter(Boolean).pop() ||
      path;
    const defaultTag = typeof r.defaultTag === 'string' ? r.defaultTag.trim() : '';
    out.push({
      id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : path,
      name,
      path,
      enabled: r.enabled !== false,
      ...(defaultTag ? { defaultTag } : {})
    });
  }
  return out;
}

function normalizeValueForCompare(key: keyof AppSettings, value: unknown): unknown {
  if (
    key === 'customStorageFolderPath' ||
    key === 'markdownMirrorFolderPath' ||
    key === 'webDAVServerURL' ||
    key === 'webDAVUsername' ||
    key === 'webDAVPassword' ||
    key === 'webDAVProxyURL' ||
    key === 'globalQuickCaptureShortcut' ||
    key === 'updateMirrorPrefix' ||
    key === 'aiBaseURL' ||
    key === 'aiModel' ||
    key === 'aiApiKey' ||
    key === 'gitTraceAuthorFilter'
  ) {
    return typeof value === 'string' ? value.trim() : '';
  }
  if (key === 'gitTraceRepos') {
    return sanitizeGitRepos(value);
  }
  if (key === 'webDAVRemoteFolder') {
    return (typeof value === 'string' ? value.trim() : '') || 'PulseNote';
  }
  return value;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => valuesEqual(v, b[i]));
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const aObj = a as Record<string, unknown>;
    const bObj = b as Record<string, unknown>;
    const aKeys = Object.keys(aObj).filter((k) => aObj[k] !== undefined);
    const bKeys = Object.keys(bObj).filter((k) => bObj[k] !== undefined);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((k) => valuesEqual(aObj[k], bObj[k]));
  }
  return false;
}

export function hasSettingsKeysChanged(
  saved: AppSettings,
  draft: AppSettings,
  keys: ReadonlyArray<keyof AppSettings> = EDITABLE_SETTINGS_KEYS
): boolean {
  return keys.some((key) => {
    const sv = normalizeValueForCompare(key, saved[key]);
    const dv = normalizeValueForCompare(key, draft[key]);
    return !valuesEqual(sv, dv);
  });
}

export function sanitizeSettingsDraft(draft: AppSettings): Partial<AppSettings> {
  const patch: Partial<AppSettings> = {};
  for (const key of EDITABLE_SETTINGS_KEYS) {
    const raw = draft[key];
    if (
      key === 'customStorageFolderPath' ||
      key === 'markdownMirrorFolderPath' ||
      key === 'webDAVServerURL' ||
      key === 'webDAVUsername' ||
      key === 'webDAVPassword' ||
      key === 'webDAVProxyURL' ||
      key === 'globalQuickCaptureShortcut' ||
      key === 'updateMirrorPrefix' ||
      key === 'aiBaseURL' ||
      key === 'aiModel' ||
      key === 'aiApiKey' ||
      key === 'gitTraceAuthorFilter'
    ) {
      patch[key] = (typeof raw === 'string' ? raw.trim() : '') as never;
    } else if (key === 'gitTraceRepos') {
      patch[key] = sanitizeGitRepos(raw) as never;
    } else if (key === 'webDAVRemoteFolder') {
      patch[key] = ((typeof raw === 'string' ? raw.trim() : '') || 'PulseNote') as never;
    } else if (key === 'webDAVAutoSyncMinutes') {
      const n = Number(raw);
      patch[key] = (Number.isFinite(n) ? Math.min(120, Math.max(0, Math.round(n))) : 0) as never;
    } else if (key === 'pomodoroWorkMinutes') {
      const n = Number(raw);
      patch[key] = (Number.isFinite(n) ? Math.min(90, Math.max(5, Math.round(n))) : 25) as never;
    } else if (key === 'pomodoroShortBreakMinutes') {
      const n = Number(raw);
      patch[key] = (Number.isFinite(n) ? Math.min(30, Math.max(1, Math.round(n))) : 5) as never;
    } else if (key === 'pomodoroLongBreakMinutes') {
      const n = Number(raw);
      patch[key] = (Number.isFinite(n) ? Math.min(60, Math.max(5, Math.round(n))) : 15) as never;
    } else if (key === 'pomodoroLongBreakInterval') {
      const n = Number(raw);
      patch[key] = (Number.isFinite(n) ? Math.min(8, Math.max(2, Math.round(n))) : 4) as never;
    } else {
      patch[key] = raw as never;
    }
  }
  return patch;
}
