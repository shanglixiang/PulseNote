export type PriorityLevel = 0 | 1 | 2 | 3;

export const PRIORITY_META: Record<
  PriorityLevel,
  { title: string; shortBadge: string; colorHex: string; isImportant: boolean }
> = {
  0: { title: '普通', shortBadge: 'P3', colorHex: '#8E96A4', isImportant: false },
  1: { title: '关注', shortBadge: 'P2', colorHex: '#3B82F6', isImportant: false },
  2: { title: '重要', shortBadge: 'P1', colorHex: '#F59E0B', isImportant: true },
  3: { title: '紧急', shortBadge: 'P0', colorHex: '#EF4444', isImportant: true }
};

export type TaskScope = 'daily' | 'weekly';

export type RepeatRule =
  | 'none'
  | 'hourly:1'
  | 'hourly:2'
  | 'daily'
  | 'weekdays'
  | 'weekly';

export const REPEAT_RULE_PRESETS: Array<{ value: RepeatRule; title: string }> = [
  { value: 'none', title: '仅提醒一次' },
  { value: 'hourly:1', title: '每小时提醒' },
  { value: 'hourly:2', title: '每 2 小时提醒' },
  { value: 'daily', title: '每天重复' },
  { value: 'weekdays', title: '工作日重复' },
  { value: 'weekly', title: '每周重复' }
];

export function repeatRuleTitle(rule: RepeatRule): string {
  return REPEAT_RULE_PRESETS.find((p) => p.value === rule)?.title ?? '仅提醒一次';
}

/**
 * Normalizes RepeatRule from either string representation or Swift Codable JSON format
 * (e.g., { none: {} }, { hourly: { _0: 2 } }, { daily: {} }).
 */
export function normalizeRepeatRule(raw: unknown): RepeatRule {
  if (typeof raw === 'string') {
    if (
      raw === 'none' ||
      raw === 'hourly:1' ||
      raw === 'hourly:2' ||
      raw === 'daily' ||
      raw === 'weekdays' ||
      raw === 'weekly'
    ) {
      return raw;
    }
    return 'none';
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if ('hourly' in obj) {
      const inner = obj.hourly as Record<string, unknown> | undefined;
      const hrs = Number(inner?._0 ?? 1);
      return hrs >= 2 ? 'hourly:2' : 'hourly:1';
    }
    if ('daily' in obj) return 'daily';
    if ('weekdays' in obj) return 'weekdays';
    if ('weekly' in obj) return 'weekly';
  }
  return 'none';
}

export interface ReminderConfig {
  isEnabled: boolean;
  remindAt: string; // ISO-8601
  repeatRule: RepeatRule;
  useStrongAlert: boolean;
  snoozedUntil?: string | null;
  lastTriggeredAt?: string | null;
}

export type DeadlineUrgency = 'overdue' | 'imminent' | 'dueToday' | 'dueSoon' | 'upcoming';

export const DEADLINE_URGENCY_META: Record<
  DeadlineUrgency,
  { label: string; colorHex: string; weight: number }
> = {
  overdue: { label: '已逾期', colorHex: '#DC2626', weight: 4 },
  imminent: { label: '即将到期', colorHex: '#EF4444', weight: 3 },
  dueToday: { label: '今日截止', colorHex: '#F59E0B', weight: 2 },
  dueSoon: { label: '近期截止', colorHex: '#0EA5E9', weight: 1 },
  upcoming: { label: '计划截止', colorHex: '#64748B', weight: 0 }
};

export interface TodoItem {
  id: string;
  title: string;
  notes: string;
  scope: TaskScope;
  targetDate: string; // ISO-8601
  dueDate?: string | null; // ISO-8601
  parentWeeklyTodoID?: string | null;
  priority: PriorityLevel;
  tags: string[];
  isCompleted: boolean;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  reminder?: ReminderConfig | null;
  isPinned: boolean;
  isDeleted: boolean;
}

export type NoteKind = 'dailyLog' | 'weeklySummary' | 'quickNote';

export interface WorkNote {
  id: string;
  kind: NoteKind;
  title: string;
  content: string;
  dateKey: string; // YYYY-MM-DD for dailyLog/quickNote, YYYYMMDD (Friday) for weeklySummary
  tags: string[];
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
  isDeleted: boolean;
}

export interface TagItem {
  name: string;
  colorHex: string;
  icon: string;
  group?: string;
  updatedAt: string;
  isDeleted: boolean;
}

export const DEFAULT_TAG_GROUP = '默认分组';

export const DEFAULT_TAGS: TagItem[] = [
  { name: '重要紧急', colorHex: '#EF4444', icon: 'flame', group: '优先级', updatedAt: new Date().toISOString(), isDeleted: false },
  { name: '重要跟进', colorHex: '#F59E0B', icon: 'star', group: '优先级', updatedAt: new Date().toISOString(), isDeleted: false },
  { name: '工作', colorHex: '#3B82F6', icon: 'briefcase', group: '工作项目', updatedAt: new Date().toISOString(), isDeleted: false },
  { name: '开发', colorHex: '#8B5CF6', icon: 'code', group: '工作项目', updatedAt: new Date().toISOString(), isDeleted: false },
  { name: '沟通', colorHex: '#10B981', icon: 'message', group: '工作项目', updatedAt: new Date().toISOString(), isDeleted: false },
  { name: '个人', colorHex: '#EC4899', icon: 'user', group: '个人', updatedAt: new Date().toISOString(), isDeleted: false }
];

export type AppearanceMode = 'system' | 'light' | 'dark';
export type AccentTheme = 'indigo' | 'ocean' | 'emerald' | 'amber' | 'rose';
export type CloudPreset = 'jianguoyun' | 'nextcloud' | 'custom';
export type CalendarViewMode = 'month' | 'week' | 'day';
export type WeeklyTabMode = 'todos' | 'summary' | 'split';
export type SidebarModuleId = 'calendar' | 'today' | 'weekly' | 'reminders' | 'archive' | 'notes';
export type RowTintMode = 'tag' | 'priority' | 'none';

export const ACCENT_THEMES: Array<{ id: AccentTheme; title: string; colorHex: string }> = [
  { id: 'indigo', title: '静谧靛蓝', colorHex: '#4F6DF5' },
  { id: 'ocean', title: '晴空海蓝', colorHex: '#0EA5E9' },
  { id: 'emerald', title: '森野翠绿', colorHex: '#10B981' },
  { id: 'amber', title: '暖阳琥珀', colorHex: '#F59E0B' },
  { id: 'rose', title: '绯樱玫瑰', colorHex: '#F43F5E' }
];

export const CLOUD_PRESETS: Array<{ id: CloudPreset; title: string; defaultURL: string }> = [
  { id: 'jianguoyun', title: '坚果云 (WebDAV)', defaultURL: 'https://dav.jianguoyun.com/dav/' },
  { id: 'nextcloud', title: 'Nextcloud / OwnCloud', defaultURL: 'https://your-server.com/remote.php/dav/files/username/' },
  { id: 'custom', title: '自定义 WebDAV', defaultURL: 'https://' }
];

export interface AppSettings {
  dailyMorningReminderEnabled: boolean;
  dailyReminderHour: number;
  dailyReminderMinute: number;
  dailyReminderIncludeYesterdayUnfinished: boolean;
  dailyReminderUseStrongAlert: boolean;
  autoHighlightYesterdayUnfinished: boolean;
  lastMorningBriefingDayKey: string;

  weeklySummaryReminderEnabled: boolean;
  weeklySummaryWeekday: number; // 1=Sun ... 6=Fri
  weeklySummaryHour: number;
  weeklySummaryMinute: number;
  lastWeeklyReminderWeekKey: string;

  importantDefaultStrongAlert: boolean;
  playSoundOnReminder: boolean;

  customStorageFolderPath: string;
  autoExportMarkdownMirror: boolean;
  markdownMirrorFolderPath: string;

  webDAVEnabled: boolean;
  cloudPreset: CloudPreset;
  webDAVServerURL: string;
  webDAVUsername: string;
  webDAVPassword: string;
  webDAVRemoteFolder: string;
  webDAVAutoSyncMinutes: number;

  appearanceMode: AppearanceMode;
  accentTheme: AccentTheme;
  launchAtLogin: boolean;
  showMenuBarCount: boolean;

  // Custom views, tag groups & todo card background tinting
  enabledCalendarViews: CalendarViewMode[];
  defaultCalendarView: CalendarViewMode;
  enabledWeeklyTabs: WeeklyTabMode[];
  hiddenSidebarModules: SidebarModuleId[];
  tagGroups: string[];
  collapsedTagGroups: string[];
  todoRowTintMode: RowTintMode;

  // Remote GitHub Releases update settings
  autoCheckUpdates: boolean;
  updateMirrorPrefix: string;
  skippedUpdateVersion: string;
}

export function defaultSettings(): AppSettings {
  return {
    dailyMorningReminderEnabled: true,
    dailyReminderHour: 9,
    dailyReminderMinute: 0,
    dailyReminderIncludeYesterdayUnfinished: true,
    dailyReminderUseStrongAlert: true,
    autoHighlightYesterdayUnfinished: true,
    lastMorningBriefingDayKey: '',

    weeklySummaryReminderEnabled: true,
    weeklySummaryWeekday: 6,
    weeklySummaryHour: 17,
    weeklySummaryMinute: 0,
    lastWeeklyReminderWeekKey: '',

    importantDefaultStrongAlert: true,
    playSoundOnReminder: true,

    customStorageFolderPath: '',
    autoExportMarkdownMirror: false,
    markdownMirrorFolderPath: '',

    webDAVEnabled: false,
    cloudPreset: 'jianguoyun',
    webDAVServerURL: 'https://dav.jianguoyun.com/dav/',
    webDAVUsername: '',
    webDAVPassword: '',
    webDAVRemoteFolder: 'PulseNote',
    webDAVAutoSyncMinutes: 5,

    appearanceMode: 'system',
    accentTheme: 'indigo',
    launchAtLogin: false,
    showMenuBarCount: true,

    enabledCalendarViews: ['month', 'week', 'day'],
    defaultCalendarView: 'month',
    enabledWeeklyTabs: ['todos', 'summary', 'split'],
    hiddenSidebarModules: [],
    tagGroups: ['优先级', '工作项目', '个人'],
    collapsedTagGroups: [],
    todoRowTintMode: 'tag',

    autoCheckUpdates: true,
    updateMirrorPrefix: '',
    skippedUpdateVersion: ''
  };
}

export interface CustomDayMark {
  kind: 'compOff' | 'leave' | 'holiday' | 'work';
  label?: string;
  updatedAt: string;
}

export interface WorkspaceSnapshot {
  schemaVersion: number;
  todos: TodoItem[];
  notes: WorkNote[];
  tags: TagItem[];
  customDayMarks?: Record<string, CustomDayMark>;
  updatedAt: string;
}

export type ReminderAlertPayload =
  | {
      id: string;
      type: 'todo';
      todo: TodoItem;
      triggeredAt: string;
    }
  | {
      id: string;
      type: 'morningBriefing';
      yesterdayUnfinished: TodoItem[];
      todayTodos: TodoItem[];
      importantCount: number;
      triggeredAt: string;
    }
  | {
      id: string;
      type: 'weeklySummaryPrompt';
      weekKey: string;
      completedCount: number;
      triggeredAt: string;
    };

export interface ArchiveWeekInfo {
  weekKey: string;
  anchorDate: string;
  weekTitle: string;
  rangeText: string;
  weeklyTodoTotal: number;
  weeklyTodoCompleted: number;
  dailyTodoTotal: number;
  dailyTodoCompleted: number;
  hasSummary: boolean;
  summaryPreview: string;
}

export interface DayActivitySummary {
  date: Date;
  dayKey: string;
  completedTodos: TodoItem[];
  pendingTodos: TodoItem[];
  dueTodos: TodoItem[];
  dailyLog?: WorkNote;
  hasLogContent: boolean;
  hasAnyActivity: boolean;
}

export interface MonthActivitySummary {
  monthStart: Date;
  totalCompletedCount: number;
  totalPendingCount: number;
  loggedDaysCount: number;
  weeklySummariesCount: number;
  daySummaries: Record<string, DayActivitySummary>;
}

/**
 * Losslessly normalizes snapshots saved by either the Swift macOS app or the Electron desktop app.
 */
export function normalizeWorkspaceSnapshot(raw: unknown): WorkspaceSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawTodos = Array.isArray(obj.todos) ? obj.todos : [];
  const rawNotes = Array.isArray(obj.notes) ? obj.notes : [];
  const rawTags = Array.isArray(obj.tags) ? obj.tags : [];

  const todos: TodoItem[] = rawTodos
    .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
    .map((t) => {
      const rem = t.reminder && typeof t.reminder === 'object' ? (t.reminder as Record<string, unknown>) : null;
      const priorityNum = Number(t.priority ?? 1);
      const safePriority: PriorityLevel =
        priorityNum === 0 || priorityNum === 1 || priorityNum === 2 || priorityNum === 3 ? priorityNum : 1;
      return {
        id: String(t.id ?? crypto.randomUUID()),
        title: String(t.title ?? ''),
        notes: String(t.notes ?? ''),
        scope: t.scope === 'weekly' ? 'weekly' : 'daily',
        targetDate: String(t.targetDate ?? new Date().toISOString()),
        dueDate: t.dueDate ? String(t.dueDate) : null,
        parentWeeklyTodoID: t.parentWeeklyTodoID ? String(t.parentWeeklyTodoID) : null,
        priority: safePriority,
        tags: Array.isArray(t.tags) ? t.tags.map(String) : [],
        isCompleted: Boolean(t.isCompleted),
        completedAt: t.completedAt ? String(t.completedAt) : null,
        createdAt: String(t.createdAt ?? new Date().toISOString()),
        updatedAt: String(t.updatedAt ?? new Date().toISOString()),
        reminder: rem
          ? {
              isEnabled: Boolean(rem.isEnabled),
              remindAt: String(rem.remindAt ?? new Date().toISOString()),
              repeatRule: normalizeRepeatRule(rem.repeatRule),
              useStrongAlert: Boolean(rem.useStrongAlert),
              snoozedUntil: rem.snoozedUntil ? String(rem.snoozedUntil) : null,
              lastTriggeredAt: rem.lastTriggeredAt ? String(rem.lastTriggeredAt) : null
            }
          : null,
        isPinned: Boolean(t.isPinned),
        isDeleted: Boolean(t.isDeleted)
      };
    });

  const notes: WorkNote[] = rawNotes
    .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === 'object'))
    .map((n) => ({
      id: String(n.id ?? crypto.randomUUID()),
      kind: n.kind === 'weeklySummary' || n.kind === 'quickNote' ? n.kind : 'dailyLog',
      title: String(n.title ?? ''),
      content: String(n.content ?? ''),
      dateKey: String(n.dateKey ?? ''),
      tags: Array.isArray(n.tags) ? n.tags.map(String) : [],
      isPinned: Boolean(n.isPinned),
      createdAt: String(n.createdAt ?? new Date().toISOString()),
      updatedAt: String(n.updatedAt ?? new Date().toISOString()),
      isDeleted: Boolean(n.isDeleted)
    }));

  const tags: TagItem[] = rawTags
    .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === 'object'))
    .map((g) => ({
      name: String(g.name ?? ''),
      colorHex: String(g.colorHex ?? '#4F6DF5'),
      icon: String(g.icon ?? 'tag'),
      group: g.group ? String(g.group) : undefined,
      updatedAt: String(g.updatedAt ?? new Date().toISOString()),
      isDeleted: Boolean(g.isDeleted)
    }))
    .filter((g) => g.name.length > 0);

  const customDayMarks: Record<string, CustomDayMark> = {};
  if (obj.customDayMarks && typeof obj.customDayMarks === 'object') {
    for (const [k, v] of Object.entries(obj.customDayMarks as Record<string, unknown>)) {
      if (!v || typeof v !== 'object') continue;
      const mv = v as Record<string, unknown>;
      const kind = mv.kind;
      if (kind === 'compOff' || kind === 'leave' || kind === 'holiday' || kind === 'work') {
        customDayMarks[k] = {
          kind,
          label: mv.label ? String(mv.label) : undefined,
          updatedAt: String(mv.updatedAt ?? new Date().toISOString())
        };
      }
    }
  }

  return {
    schemaVersion: Number(obj.schemaVersion ?? 1),
    todos,
    notes,
    tags: tags.length > 0 ? tags : DEFAULT_TAGS,
    customDayMarks,
    updatedAt: String(obj.updatedAt ?? new Date().toISOString())
  };
}

export function normalizeSettings(raw: unknown): AppSettings {
  const base = defaultSettings();
  if (!raw || typeof raw !== 'object') return base;
  const merged = { ...base, ...(raw as Partial<AppSettings>) };
  if (!Array.isArray(merged.enabledCalendarViews) || merged.enabledCalendarViews.length === 0) {
    merged.enabledCalendarViews = ['month', 'week', 'day'];
  }
  if (!merged.enabledCalendarViews.includes(merged.defaultCalendarView)) {
    merged.defaultCalendarView = merged.enabledCalendarViews[0];
  }
  if (!Array.isArray(merged.enabledWeeklyTabs) || merged.enabledWeeklyTabs.length === 0) {
    merged.enabledWeeklyTabs = ['todos', 'summary', 'split'];
  }
  if (!Array.isArray(merged.hiddenSidebarModules)) merged.hiddenSidebarModules = [];
  if (!Array.isArray(merged.tagGroups)) merged.tagGroups = base.tagGroups;
  if (!Array.isArray(merged.collapsedTagGroups)) merged.collapsedTagGroups = [];
  return merged;
}
