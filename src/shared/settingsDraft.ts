import { AppSettings } from './types';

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
  'pomodoroAutoStartBreak'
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
    key === 'aiApiKey'
  ) {
    return typeof value === 'string' ? value.trim() : '';
  }
  if (key === 'webDAVRemoteFolder') {
    return (typeof value === 'string' ? value.trim() : '') || 'PulseNote';
  }
  return value;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => v === b[i]);
  }
  return a === b;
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
      key === 'aiApiKey'
    ) {
      patch[key] = (typeof raw === 'string' ? raw.trim() : '') as never;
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
