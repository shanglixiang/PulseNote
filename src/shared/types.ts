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

export type RecurrenceFrequency = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';

export interface TaskRecurrence {
  frequency: Exclude<RecurrenceFrequency, 'none'>;
  /** Repeat every N days / weeks / months (default 1, clamped 1..30). */
  interval: number;
  /** Optional end date (YYYY-MM-DD or ISO-8601) after which no new instances spawn. */
  endDate?: string | null;
  /** Shared series identifier across spawned instances of the same recurring task. */
  seriesId?: string | null;
}

export interface TodoSubtask {
  id: string;
  title: string;
  isCompleted: boolean;
}

export type FocusSessionMode = 'pomodoro' | 'stopwatch';

export interface FocusSession {
  id: string;
  todoId?: string | null;
  todoTitle: string;
  tags: string[];
  startedAt: string; // ISO-8601
  endedAt: string; // ISO-8601
  durationMinutes: number;
  mode: FocusSessionMode;
  completed: boolean;
  note?: string;
  isDeleted?: boolean;
}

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
  recurrence?: TaskRecurrence | null;
  recurrenceNextId?: string | null;
  subtasks?: TodoSubtask[];
  focusMinutes?: number;
  pomodoroCount?: number;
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
export type WebDAVProxyMode = 'auto' | 'system' | 'direct' | 'custom';
export type CalendarViewMode = 'month' | 'week' | 'day';
export type WeeklyTabMode = 'todos' | 'summary' | 'split';
export type SidebarModuleId =
  | 'calendar'
  | 'today'
  | 'weekly'
  | 'reminders'
  | 'archive'
  | 'notes'
  | 'achievements';
export type RowTintMode = 'tag' | 'priority' | 'none';
export type AIProviderPreset =
  | 'deepseek'
  | 'qwen'
  | 'moonshot'
  | 'zhipu'
  | 'openai'
  | 'ollama'
  | 'custom';
export type AIReportStyle = 'polish' | 'boss' | 'star' | 'okr';
export type ReportTemplateId = 'standard' | 'concise' | 'star' | 'byTag' | 'yearEnd' | 'custom';

export interface GitRepoConfig {
  id: string;
  name: string;
  path: string;
  enabled: boolean;
  defaultTag?: string;
}

export const AI_PROVIDER_PRESETS: Array<{
  id: AIProviderPreset;
  title: string;
  defaultBaseURL: string;
  defaultModel: string;
  suggestedModels: string[];
  requiresApiKey: boolean;
  hint: string;
}> = [
  {
    id: 'deepseek',
    title: 'DeepSeek（深度求索）',
    defaultBaseURL: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    requiresApiKey: true,
    hint: '中文周报与述职润色性价比极高，API Key 可在 platform.deepseek.com 创建'
  },
  {
    id: 'qwen',
    title: '通义千问（阿里云 DashScope）',
    defaultBaseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    suggestedModels: ['qwen-plus', 'qwen-turbo', 'qwen-max'],
    requiresApiKey: true,
    hint: '国内直连极快，兼容 OpenAI 协议，Key 可在阿里云百炼控制台获取'
  },
  {
    id: 'moonshot',
    title: 'Kimi（月之暗面）',
    defaultBaseURL: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
    suggestedModels: ['moonshot-v1-8k', 'moonshot-v1-32k'],
    requiresApiKey: true,
    hint: '长文本总结能力强，适合季度述职与全年度工作总结'
  },
  {
    id: 'zhipu',
    title: '智谱 GLM',
    defaultBaseURL: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
    suggestedModels: ['glm-4-flash', 'glm-4-plus'],
    requiresApiKey: true,
    hint: 'glm-4-flash 提供免费额度，中文总结稳定快速'
  },
  {
    id: 'openai',
    title: 'OpenAI',
    defaultBaseURL: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o'],
    requiresApiKey: true,
    hint: '标准 OpenAI 接口（如在国内使用可配合上方的网络代理策略）'
  },
  {
    id: 'ollama',
    title: '本地 Ollama（完全离线 · 零上传）',
    defaultBaseURL: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:7b',
    suggestedModels: ['qwen2.5:7b', 'qwen2.5:14b', 'deepseek-r1:8b', 'llama3.1:8b'],
    requiresApiKey: false,
    hint: '无需 API Key，数据 100% 不出本机！请先在本地启动 Ollama 并拉取对应模型'
  },
  {
    id: 'custom',
    title: '自定义 OpenAI 兼容接口',
    defaultBaseURL: 'https://',
    defaultModel: '',
    suggestedModels: [],
    requiresApiKey: false,
    hint: '支持任意兼容 /v1/chat/completions 协议的企业内网模型、硅基流动、OneAPI、LM Studio 等'
  }
];

export const AI_REPORT_STYLES: Array<{ id: AIReportStyle; title: string; desc: string }> = [
  { id: 'polish', title: '专业润色', desc: '合并同类项、书面化提炼，保留全部真实细节' },
  { id: 'boss', title: '汇报老板', desc: '结论先行、突出核心交付与业务价值，30秒速览' },
  { id: 'star', title: 'STAR 述职', desc: '按背景-行动-结果结构化提炼重点项目亮点' },
  { id: 'okr', title: 'OKR 对齐', desc: '围绕核心目标进展、关键成果与下阶段重点组织' }
];

export const REPORT_TEMPLATES: Array<{ id: ReportTemplateId; title: string; desc: string }> = [
  { id: 'standard', title: '标准周报 / 总结', desc: '重点成果、每日完成、日志摘录、下阶段计划与复盘' },
  { id: 'concise', title: '极简要点版', desc: '精炼三段式（核心完成 / 进行中与延续 / 重点关注）' },
  { id: 'byTag', title: '按项目 / 标签归类', desc: '按 #标签自动分组统计各方向投入占比与交付清单' },
  { id: 'star', title: 'STAR 述职复盘', desc: '突出高优重点交付、量化指标与经验反思框架' },
  { id: 'yearEnd', title: '年终 / 阶段述职盘点', desc: '总览仪表盘 + 月度趋势 + 里程碑 + 成长规划' },
  { id: 'custom', title: '自定义模板', desc: '使用你在「偏好设置 → AI 与报告模板」中编辑的模板' }
];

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
  webDAVProxyMode: WebDAVProxyMode;
  webDAVProxyURL: string;

  appearanceMode: AppearanceMode;
  accentTheme: AccentTheme;
  launchAtLogin: boolean;
  showMenuBarCount: boolean;
  globalQuickCaptureEnabled: boolean;
  globalQuickCaptureShortcut: string;

  // Custom views, tag groups & todo card background tinting
  enabledCalendarViews: CalendarViewMode[];
  defaultCalendarView: CalendarViewMode;
  enabledWeeklyTabs: WeeklyTabMode[];
  hiddenSidebarModules: SidebarModuleId[];
  tagGroups: string[];
  collapsedTagGroups: string[];
  todoRowTintMode: RowTintMode;

  // Achievements & motivation settings
  achievementToastsEnabled: boolean;
  showHomeAchievementStrip: boolean;

  // Remote GitHub Releases update settings
  autoCheckUpdates: boolean;
  updateMirrorPrefix: string;
  skippedUpdateVersion: string;

  // AI assistant & customizable report templates
  aiEnabled: boolean;
  aiProviderPreset: AIProviderPreset;
  aiBaseURL: string;
  aiModel: string;
  aiApiKey: string;
  aiDefaultStyle: AIReportStyle;
  aiCustomPrompt: string;
  defaultReportTemplate: ReportTemplateId;
  customReportTemplate: string;

  // Pomodoro focus timer defaults
  pomodoroWorkMinutes: number;
  pomodoroShortBreakMinutes: number;
  pomodoroLongBreakMinutes: number;
  pomodoroLongBreakInterval: number;
  pomodoroAutoStartBreak: boolean;

  // Local Git work trace collector
  gitTraceRepos: GitRepoConfig[];
  gitTraceAuthorFilter: string;
  gitTraceOnlyMine: boolean;
  gitTraceIncludeMerges: boolean;

  // First-run onboarding guide
  onboardingCompleted: boolean;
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
    webDAVProxyMode: 'auto',
    webDAVProxyURL: '',

    appearanceMode: 'system',
    accentTheme: 'indigo',
    launchAtLogin: false,
    showMenuBarCount: true,
    globalQuickCaptureEnabled: true,
    globalQuickCaptureShortcut: '',

    enabledCalendarViews: ['month', 'week', 'day'],
    defaultCalendarView: 'month',
    enabledWeeklyTabs: ['todos', 'summary', 'split'],
    hiddenSidebarModules: [],
    tagGroups: ['优先级', '工作项目', '个人'],
    collapsedTagGroups: [],
    todoRowTintMode: 'tag',

    achievementToastsEnabled: true,
    showHomeAchievementStrip: true,

    autoCheckUpdates: true,
    updateMirrorPrefix: '',
    skippedUpdateVersion: '',

    aiEnabled: false,
    aiProviderPreset: 'deepseek',
    aiBaseURL: 'https://api.deepseek.com/v1',
    aiModel: 'deepseek-chat',
    aiApiKey: '',
    aiDefaultStyle: 'polish',
    aiCustomPrompt: '',
    defaultReportTemplate: 'standard',
    customReportTemplate: '',

    pomodoroWorkMinutes: 25,
    pomodoroShortBreakMinutes: 5,
    pomodoroLongBreakMinutes: 15,
    pomodoroLongBreakInterval: 4,
    pomodoroAutoStartBreak: false,

    gitTraceRepos: [],
    gitTraceAuthorFilter: '',
    gitTraceOnlyMine: true,
    gitTraceIncludeMerges: false,

    onboardingCompleted: false
  };
}

export interface CustomDayMark {
  kind: 'compOff' | 'leave' | 'holiday' | 'work';
  label?: string;
  updatedAt: string;
  isDeleted?: boolean;
}

export interface AchievementUnlockRecord {
  unlockedAt: string; // ISO-8601
  seen: boolean;
}

export interface AchievementCounters {
  smartSummariesGenerated: number;
  typoraImportsCompleted: number;
  carryOversCompleted: number;
}

export interface AchievementState {
  initialized: boolean;
  unlocked: Record<string, AchievementUnlockRecord>;
  pinnedIds: string[];
  counters: AchievementCounters;
  bestWorkdayStreak: number;
  updatedAt: string;
}

export function defaultAchievementState(initialized = false): AchievementState {
  return {
    initialized,
    unlocked: {},
    pinnedIds: [],
    counters: {
      smartSummariesGenerated: 0,
      typoraImportsCompleted: 0,
      carryOversCompleted: 0
    },
    bestWorkdayStreak: 0,
    updatedAt: new Date().toISOString()
  };
}

export function normalizeAchievementState(raw: unknown): AchievementState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const unlocked: Record<string, AchievementUnlockRecord> = {};
  if (obj.unlocked && typeof obj.unlocked === 'object') {
    for (const [id, rec] of Object.entries(obj.unlocked as Record<string, unknown>)) {
      if (!id || !rec || typeof rec !== 'object') continue;
      const r = rec as Record<string, unknown>;
      unlocked[id] = {
        unlockedAt: String(r.unlockedAt ?? new Date().toISOString()),
        seen: Boolean(r.seen)
      };
    }
  }

  const rawCounters =
    obj.counters && typeof obj.counters === 'object'
      ? (obj.counters as Record<string, unknown>)
      : {};
  const safeCount = (v: unknown) => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  };

  const pinnedIds = Array.isArray(obj.pinnedIds)
    ? [...new Set(obj.pinnedIds.map(String).filter((id) => Boolean(unlocked[id])))].slice(0, 3)
    : [];

  return {
    initialized: Boolean(obj.initialized),
    unlocked,
    pinnedIds,
    counters: {
      smartSummariesGenerated: safeCount(rawCounters.smartSummariesGenerated),
      typoraImportsCompleted: safeCount(rawCounters.typoraImportsCompleted),
      carryOversCompleted: safeCount(rawCounters.carryOversCompleted)
    },
    bestWorkdayStreak: safeCount(obj.bestWorkdayStreak),
    updatedAt: String(obj.updatedAt ?? new Date().toISOString())
  };
}

export interface WorkspaceSnapshot {
  schemaVersion: number;
  todos: TodoItem[];
  notes: WorkNote[];
  tags: TagItem[];
  customDayMarks?: Record<string, CustomDayMark>;
  achievements?: AchievementState;
  focusSessions?: FocusSession[];
  purgedTodoIds?: Record<string, string>;
  purgedNoteIds?: Record<string, string>;
  updatedAt: string;
}

function normalizePurgeMap(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, tsVal] of Object.entries(raw as Record<string, unknown>)) {
    const cleanId = id.trim();
    if (!cleanId) continue;
    if (typeof tsVal === 'string' && tsVal.trim()) {
      out[cleanId] = tsVal.trim();
    }
  }
  return out;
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

export function normalizeTaskRecurrence(raw: unknown): TaskRecurrence | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const freq = obj.frequency;
  if (freq !== 'daily' && freq !== 'weekdays' && freq !== 'weekly' && freq !== 'monthly') {
    return null;
  }
  const n = Number(obj.interval ?? 1);
  const interval = Number.isFinite(n) ? Math.min(30, Math.max(1, Math.round(n))) : 1;
  return {
    frequency: freq,
    interval,
    ...(obj.endDate ? { endDate: String(obj.endDate) } : {}),
    ...(obj.seriesId ? { seriesId: String(obj.seriesId) } : {})
  };
}

export function normalizeSubtasks(raw: unknown): TodoSubtask[] {
  if (!Array.isArray(raw)) return [];
  const out: TodoSubtask[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const title = String(obj.title ?? '').trim();
    if (!title) continue;
    out.push({
      id: String(obj.id ?? crypto.randomUUID()),
      title,
      isCompleted: Boolean(obj.isCompleted)
    });
  }
  return out;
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
        isDeleted: Boolean(t.isDeleted),
        ...(normalizeTaskRecurrence(t.recurrence)
          ? { recurrence: normalizeTaskRecurrence(t.recurrence) }
          : {}),
        ...(t.recurrenceNextId ? { recurrenceNextId: String(t.recurrenceNextId) } : {}),
        ...(normalizeSubtasks(t.subtasks).length > 0
          ? { subtasks: normalizeSubtasks(t.subtasks) }
          : {}),
        ...(Number(t.focusMinutes) > 0
          ? { focusMinutes: Math.max(0, Math.round(Number(t.focusMinutes))) }
          : {}),
        ...(Number(t.pomodoroCount) > 0
          ? { pomodoroCount: Math.max(0, Math.floor(Number(t.pomodoroCount))) }
          : {})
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
          updatedAt: String(mv.updatedAt ?? new Date().toISOString()),
          ...(mv.isDeleted ? { isDeleted: true } : {})
        };
      }
    }
  }

  const achievements = normalizeAchievementState(obj.achievements);

  const rawFocusSessions = Array.isArray(obj.focusSessions) ? obj.focusSessions : [];
  const focusSessions: FocusSession[] = rawFocusSessions
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .map((s) => {
      const duration = Math.max(1, Math.round(Number(s.durationMinutes ?? 1)));
      const startedAt = String(s.startedAt ?? new Date().toISOString());
      const endedAt = String(s.endedAt ?? startedAt);
      return {
        id: String(s.id ?? crypto.randomUUID()),
        todoId: s.todoId ? String(s.todoId) : null,
        todoTitle: String(s.todoTitle ?? '自由专注'),
        tags: Array.isArray(s.tags) ? s.tags.map(String).filter(Boolean) : [],
        startedAt,
        endedAt,
        durationMinutes: Number.isFinite(duration) ? duration : 1,
        mode: s.mode === 'stopwatch' ? 'stopwatch' : 'pomodoro',
        completed: Boolean(s.completed ?? true),
        ...(s.note ? { note: String(s.note) } : {}),
        ...(s.isDeleted ? { isDeleted: true } : {})
      };
    });

  const purgedTodoIds = normalizePurgeMap(obj.purgedTodoIds);
  const purgedNoteIds = normalizePurgeMap(obj.purgedNoteIds);

  return {
    schemaVersion: Number(obj.schemaVersion ?? 1),
    todos,
    notes,
    tags: tags.length > 0 ? tags : DEFAULT_TAGS,
    customDayMarks,
    ...(achievements ? { achievements } : {}),
    ...(focusSessions.length > 0 ? { focusSessions } : {}),
    ...(Object.keys(purgedTodoIds).length > 0 ? { purgedTodoIds } : {}),
    ...(Object.keys(purgedNoteIds).length > 0 ? { purgedNoteIds } : {}),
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
  if (
    merged.webDAVProxyMode !== 'auto' &&
    merged.webDAVProxyMode !== 'system' &&
    merged.webDAVProxyMode !== 'direct' &&
    merged.webDAVProxyMode !== 'custom'
  ) {
    merged.webDAVProxyMode = 'auto';
  }
  merged.webDAVProxyURL = typeof merged.webDAVProxyURL === 'string' ? merged.webDAVProxyURL.trim() : '';
  merged.globalQuickCaptureEnabled =
    typeof merged.globalQuickCaptureEnabled === 'boolean' ? merged.globalQuickCaptureEnabled : true;
  merged.globalQuickCaptureShortcut =
    typeof merged.globalQuickCaptureShortcut === 'string'
      ? merged.globalQuickCaptureShortcut.trim()
      : '';

  const validProviders: AIProviderPreset[] = [
    'deepseek',
    'qwen',
    'moonshot',
    'zhipu',
    'openai',
    'ollama',
    'custom'
  ];
  if (!validProviders.includes(merged.aiProviderPreset)) {
    merged.aiProviderPreset = 'deepseek';
  }
  const validStyles: AIReportStyle[] = ['polish', 'boss', 'star', 'okr'];
  if (!validStyles.includes(merged.aiDefaultStyle)) {
    merged.aiDefaultStyle = 'polish';
  }
  const validTemplates: ReportTemplateId[] = [
    'standard',
    'concise',
    'star',
    'byTag',
    'yearEnd',
    'custom'
  ];
  if (!validTemplates.includes(merged.defaultReportTemplate)) {
    merged.defaultReportTemplate = 'standard';
  }
  merged.aiEnabled = Boolean(merged.aiEnabled);
  merged.aiBaseURL = typeof merged.aiBaseURL === 'string' ? merged.aiBaseURL.trim() : base.aiBaseURL;
  merged.aiModel = typeof merged.aiModel === 'string' ? merged.aiModel.trim() : base.aiModel;
  merged.aiApiKey = typeof merged.aiApiKey === 'string' ? merged.aiApiKey.trim() : '';
  merged.aiCustomPrompt = typeof merged.aiCustomPrompt === 'string' ? merged.aiCustomPrompt : '';
  merged.customReportTemplate =
    typeof merged.customReportTemplate === 'string' ? merged.customReportTemplate : '';

  const clampInt = (v: unknown, fallback: number, min: number, max: number) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  merged.pomodoroWorkMinutes = clampInt(merged.pomodoroWorkMinutes, 25, 5, 90);
  merged.pomodoroShortBreakMinutes = clampInt(merged.pomodoroShortBreakMinutes, 5, 1, 30);
  merged.pomodoroLongBreakMinutes = clampInt(merged.pomodoroLongBreakMinutes, 15, 5, 60);
  merged.pomodoroLongBreakInterval = clampInt(merged.pomodoroLongBreakInterval, 4, 2, 8);
  merged.pomodoroAutoStartBreak = Boolean(merged.pomodoroAutoStartBreak);

  const rawRepos = Array.isArray(merged.gitTraceRepos) ? merged.gitTraceRepos : [];
  merged.gitTraceRepos = rawRepos
    .filter((r): r is GitRepoConfig => Boolean(r && typeof r === 'object'))
    .map((r) => {
      const repoPath = String(r.path ?? '').trim();
      const repoName = String(r.name ?? '').trim();
      const defaultTag = typeof r.defaultTag === 'string' ? r.defaultTag.trim() : '';
      return {
        id: String(r.id ?? '').trim() || crypto.randomUUID(),
        name: repoName || repoPath.split(/[\\/]/).filter(Boolean).pop() || repoPath,
        path: repoPath,
        enabled: r.enabled !== false,
        ...(defaultTag ? { defaultTag } : {})
      };
    })
    .filter((r) => r.path.length > 0);
  merged.gitTraceAuthorFilter =
    typeof merged.gitTraceAuthorFilter === 'string' ? merged.gitTraceAuthorFilter.trim() : '';
  merged.gitTraceOnlyMine =
    typeof merged.gitTraceOnlyMine === 'boolean' ? merged.gitTraceOnlyMine : true;
  merged.gitTraceIncludeMerges = Boolean(merged.gitTraceIncludeMerges);
  merged.onboardingCompleted = Boolean(merged.onboardingCompleted);
  return merged;
}
