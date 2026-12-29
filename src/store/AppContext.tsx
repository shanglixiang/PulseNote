import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AchievementCounters,
  AchievementState,
  AIReportStyle,
  AppSettings,
  ArchiveWeekInfo,
  CustomDayMark,
  DEFAULT_TAGS,
  DayActivitySummary,
  FocusSession,
  MonthActivitySummary,
  PRIORITY_META,
  PriorityLevel,
  ReminderAlertPayload,
  ReminderConfig,
  RepeatRule,
  ReportTemplateId,
  TagItem,
  TaskRecurrence,
  TaskScope,
  TodoItem,
  TodoSubtask,
  WeeklyTabMode,
  WorkNote,
  WorkspaceSnapshot,
  defaultAchievementState,
  defaultSettings
} from '../shared/types';
import {
  areFolderPathsEqual,
  sanitizeFolderPathInput
} from '../shared/settingsDraft';
import {
  AchievementDefinition,
  AchievementOverview,
  buildAchievementOverview,
  computeAchievementMetrics,
  evaluateAchievements
} from '../shared/achievements';
import { playAchievementChime, playFocusCompleteChime, playReminderChime } from '../shared/sound';
import { mergeSnapshots } from '../shared/merge';
import { buildNextRecurringTodo } from '../shared/recurrence';
import {
  computeElapsedFocusSeconds,
  computeRecordableFocusMinutes,
  formatFocusMinutes,
  summarizeTodayFocus,
  TodayFocusSummary
} from '../shared/focusEngine';
import {
  addingDays,
  dateAt,
  dayKey,
  daysOfWeek,
  getDeadlineUrgency,
  isBeforeToday,
  isSameDay,
  monthGridDays,
  parseCompactDate,
  shortDate,
  shortDateTime,
  startOfDay,
  startOfMonth,
  weekDisplayTitle,
  weekKey,
  weekRangeText
} from '../shared/dateHelpers';
import { DEADLINE_URGENCY_META } from '../shared/types';
import {
  applySnoozeToReminder,
  applySnoozeToTomorrow,
  evaluateDueReminders,
  getEffectiveReminderISO
} from '../shared/reminderEngine';
import { generateWeeklySummary } from '../shared/summary';
import {
  buildAIReportMessages,
  collectPeriodReportData,
  PeriodReportData,
  renderReportFromTemplate
} from '../shared/reportEngine';
import { AlertAction, GitCommitItem } from '../shared/ipc';
import { commitToCompletedTodo, isCommitAlreadyImported } from '../shared/gitTrace';
import { applyBackupSnapshot, summarizeBackupSnapshot } from '../shared/backup';
import { UpdateCheckResult, UpdateDownloadProgress } from '../shared/semver';
import { ConfirmDialogOptions } from '../components/ConfirmDialog';

export type SettingsTabId = 'reminders' | 'views' | 'ai' | 'sync' | 'typora' | 'appearance' | 'about';

export type FocusTimerPhase = 'idle' | 'work' | 'shortBreak' | 'longBreak' | 'stopwatch';

export interface FocusTimerState {
  phase: FocusTimerPhase;
  isRunning: boolean;
  todoId: string | null;
  todoTitle: string;
  targetSeconds: number;
  elapsedSeconds: number;
  completedPomodorosInCycle: number;
  startedAtISO: string | null;
}

export interface AchievementUnlockNotice {
  id: string;
  achievement: AchievementDefinition;
  extraCount: number;
  leveledUpTo: number | null;
}

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export type SidebarSection =
  | 'home'
  | 'calendar'
  | 'today'
  | 'weekly'
  | 'reminders'
  | 'archive'
  | 'notes'
  | 'achievements'
  | { kind: 'tag'; name: string };

interface AppContextValue {
  loaded: boolean;
  clockNow: Date;
  storageLoadError: string | null;
  dismissStorageLoadError: () => void;
  todos: TodoItem[];
  notes: WorkNote[];
  tags: TagItem[];
  customDayMarks: Record<string, CustomDayMark>;
  setCustomDayMark: (dayKeyStr: string, mark: Omit<CustomDayMark, 'updatedAt'> | null) => void;
  settings: AppSettings;
  activeDataPath: string;
  defaultDataPath: string;

  activeSection: SidebarSection;
  setActiveSection: (s: SidebarSection) => void;
  selectedTodoId: string | null;
  setSelectedTodoId: (id: string | null) => void;
  selectedNoteId: string | null;
  setSelectedNoteId: (id: string | null) => void;
  preferredWeeklyTab: WeeklyTabMode | null;
  setPreferredWeeklyTab: (tab: WeeklyTabMode | null) => void;
  openNote: (note: WorkNote) => void;
  selectedDay: Date;
  setSelectedDay: (d: Date) => void;
  selectedWeekAnchor: Date;
  setSelectedWeekAnchor: (d: Date) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  settingsInitialTab: SettingsTabId;
  openSettingsTab: (tab?: SettingsTabId) => void;
  onboardingOpen: boolean;
  setOnboardingOpen: (open: boolean) => void;
  completeOnboarding: () => Promise<void>;
  appVersion: string;
  updateInfo: UpdateCheckResult | null;
  checkingUpdate: boolean;
  updateDownload: UpdateDownloadProgress | null;
  updateBannerDismissed: boolean;
  checkForUpdates: (silent?: boolean) => Promise<UpdateCheckResult | null>;
  downloadAvailableUpdate: () => Promise<void>;
  cancelUpdateDownload: () => Promise<void>;
  installDownloadedUpdate: () => Promise<void>;
  dismissUpdateBanner: (skipVersion?: boolean) => void;
  toastMessage: string | null;
  toastAction: ToastAction | null;
  showToast: (msg: string, action?: ToastAction) => void;
  confirmDialog: ConfirmDialogOptions | null;
  requestConfirm: (options: ConfirmDialogOptions) => Promise<boolean>;
  resolveConfirm: (confirmed: boolean) => void;
  syncStatusText: string;
  isSyncing: boolean;

  activeTodos: TodoItem[];
  activeNotes: WorkNote[];
  activeTags: TagItem[];
  deletedTodos: TodoItem[];
  deletedNotes: WorkNote[];
  todoById: Map<string, TodoItem>;
  tagByName: Map<string, TagItem>;
  yesterdayUnfinishedTodos: TodoItem[];
  todayPendingCount: number;
  thisWeekPendingCount: number;
  importantPendingCount: number;
  homePendingCount: number;

  addTodo: (input: {
    title: string;
    scope: TaskScope;
    targetDate: Date;
    priority?: PriorityLevel;
    tags?: string[];
    dueDate?: Date | null;
    parentWeeklyTodoID?: string | null;
    reminder?: ReminderConfig | null;
    notes?: string;
    recurrence?: TaskRecurrence | null;
    subtasks?: TodoSubtask[];
  }) => TodoItem;
  toggleTodoCompletion: (id: string) => void;
  updateTodo: (id: string, patch: Partial<TodoItem>) => void;
  addTodoSubtask: (todoId: string, title: string) => void;
  toggleTodoSubtask: (todoId: string, subtaskId: string) => void;
  updateTodoSubtaskTitle: (todoId: string, subtaskId: string, title: string) => void;
  deleteTodoSubtask: (todoId: string, subtaskId: string) => void;
  deleteTodo: (id: string) => void;
  restoreTodo: (id: string) => void;
  permanentlyDeleteTodo: (id: string) => void;
  snoozeTodo: (id: string, minutes: number) => void;
  snoozeTodoToTomorrow: (id: string) => void;
  carryOverYesterdayTodos: () => number;
  rolloverWeekUnfinishedToNextWeek: (fromAnchor: Date) => number;
  setDueDatePreReminder: (id: string, minutesBefore: number) => void;

  dailyLogFor: (date: Date) => WorkNote | undefined;
  upsertDailyLog: (date: Date, content: string) => void;
  weeklySummaryFor: (wk: string) => WorkNote | undefined;
  upsertWeeklySummary: (wk: string, content: string) => void;
  generateSmartWeeklySummary: (anchorDate: Date, templateId?: ReportTemplateId) => string;
  polishReportWithAI: (
    data: PeriodReportData,
    draftMarkdown: string,
    style?: AIReportStyle
  ) => Promise<{ ok: boolean; content?: string; model?: string; needsConfig?: boolean; error?: string }>;
  saveReportAsQuickNote: (title: string, content: string, tags?: string[]) => WorkNote;
  addQuickNote: (title: string, tags?: string[]) => WorkNote;
  updateNote: (id: string, patch: Partial<WorkNote>) => void;
  deleteNote: (id: string) => void;
  restoreNote: (id: string) => void;
  permanentlyDeleteNote: (id: string) => void;
  emptyTrash: () => void;
  undoLastDelete: () => boolean;

  ensureTag: (name: string, colorHex?: string, group?: string) => void;
  updateTagColor: (name: string, colorHex: string) => void;
  updateTagGroup: (name: string, group?: string) => void;
  deleteTag: (name: string) => void;

  allTagGroups: string[];
  createTagGroup: (groupName: string) => void;
  renameTagGroup: (oldName: string, newName: string) => void;
  deleteTagGroup: (groupName: string) => void;
  toggleTagGroupCollapsed: (groupName: string) => void;

  updateSettings: (patch: Partial<AppSettings>) => Promise<{ ok: boolean; error?: string }>;
  switchStorageFolder: (
    nextFolder: string,
    extraSettingsPatch?: Partial<AppSettings>
  ) => Promise<{ ok: boolean; mergedFromTarget?: boolean; activeDataPath?: string; error?: string }>;
  applyTagGroupEdits: (ops: {
    renames: Array<{ from: string; to: string }>;
    deletes: string[];
    finalGroups: string[];
  }) => void;
  flushPendingSave: () => void;
  quickCaptureShortcutError: string | null;
  quitAppSafely: () => Promise<void>;
  importTyporaFromPicker: (mode: 'folder' | 'files') => Promise<void>;
  importGitCommitsAsTodos: (
    commits: GitCommitItem[],
    options?: { includeRepoPrefix?: boolean }
  ) => { added: number; skipped: number };
  exportWeekMarkdown: (anchorDate: Date) => Promise<void>;
  exportAllMarkdown: () => Promise<void>;
  exportJsonBackup: () => Promise<void>;
  importJsonBackup: (mode: 'merge' | 'replace') => Promise<void>;
  triggerWebDAVSync: (silent?: boolean) => Promise<void>;
  previewMorningBriefing: () => void;
  previewTodoAlert: (todo: TodoItem) => void;

  sortTodosForDashboard: (items: TodoItem[], ref?: Date) => TodoItem[];
  archiveWeeks: ArchiveWeekInfo[];
  dayActivityFor: (date: Date) => DayActivitySummary;
  monthActivityFor: (monthDate: Date) => MonthActivitySummary;
  weeklyProgressFor: (weeklyTodoId: string) => { completed: number; total: number; children: TodoItem[] };

  // Achievement system
  achievementState: AchievementState;
  achievementOverview: AchievementOverview;
  activeUnlockNotice: AchievementUnlockNotice | null;
  dismissUnlockNotice: () => void;
  togglePinAchievement: (id: string) => void;
  markAllAchievementsSeen: () => void;

  // Pomodoro focus timer & sessions
  focusSessions: FocusSession[];
  activeFocusSessions: FocusSession[];
  todayFocusSummary: TodayFocusSummary;
  focusTimer: FocusTimerState;
  startFocusOnTodo: (
    todo: TodoItem | null,
    options?: { mode?: 'pomodoro' | 'stopwatch'; minutes?: number }
  ) => void;
  startFocusBreak: (kind?: 'shortBreak' | 'longBreak') => void;
  pauseFocusTimer: () => void;
  resumeFocusTimer: () => void;
  completeFocusSessionNow: () => void;
  discardFocusTimer: () => void;
  bindFocusTodo: (todo: TodoItem | null) => void;
  deleteFocusSession: (sessionId: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function buildSeedSnapshot(): WorkspaceSnapshot {
  const now = new Date();
  const todayISO = startOfDay(now).toISOString();
  const nowISO = now.toISOString();
  const wk = weekKey(now);

  const weeklyGoalId = crypto.randomUUID();
  const dueSoon = new Date(now.getTime() + 90 * 60 * 1000).toISOString();
  const remindSoon = new Date(now.getTime() + 60 * 60 * 1000).toISOString();

  const todos: TodoItem[] = [
    {
      id: weeklyGoalId,
      title: '整理本周核心交付计划与周总结模板',
      notes: '可以点击右上角「智能汇总」直接聚合每日已完成项和工作记录。',
      scope: 'weekly',
      targetDate: todayISO,
      dueDate: dateAt(18, 0, addingDays(2, now)).toISOString(),
      parentWeeklyTodoID: null,
      priority: 2,
      tags: ['工作', '重要跟进'],
      isCompleted: false,
      completedAt: null,
      createdAt: nowISO,
      updatedAt: nowISO,
      reminder: null,
      isPinned: true,
      isDeleted: false
    },
    {
      id: crypto.randomUUID(),
      title: '欢迎使用轻笺 PulseNote：点击左侧圆圈直接勾选完成',
      notes: '支持 Windows & macOS 跨平台数据同步，点击设置可配置坚果云 WebDAV 或导入历史 Typora 目录。',
      scope: 'daily',
      targetDate: todayISO,
      dueDate: dueSoon,
      parentWeeklyTodoID: weeklyGoalId,
      priority: 2,
      tags: ['工作'],
      isCompleted: false,
      completedAt: null,
      createdAt: nowISO,
      updatedAt: nowISO,
      reminder: {
        isEnabled: true,
        remindAt: remindSoon,
        repeatRule: 'none',
        useStrongAlert: true,
        snoozedUntil: null,
        lastTriggeredAt: null
      },
      isPinned: false,
      isDeleted: false
    }
  ];

  const notes: WorkNote[] = [
    {
      id: crypto.randomUUID(),
      kind: 'weeklySummary',
      title: `${wk} 周总结`,
      content: `# ${wk} 周总结\n\n- 开始使用 **轻笺 PulseNote** 管理本周重点与每日待办\n- 支持一键导入历史 Typora 周待办 / 周总结 Markdown 文件\n`,
      dateKey: wk,
      tags: ['工作'],
      isPinned: false,
      createdAt: nowISO,
      updatedAt: nowISO,
      isDeleted: false
    }
  ];

  return {
    schemaVersion: 1,
    todos,
    notes,
    tags: DEFAULT_TAGS,
    achievements: defaultAchievementState(true),
    updatedAt: nowISO
  };
}

export const AppProvider: React.FC<{ isSecondaryWindow?: boolean; children: React.ReactNode }> = ({
  isSecondaryWindow = false,
  children
}) => {
  const [loaded, setLoaded] = useState(false);
  const [clockNow, setClockNow] = useState<Date>(() => new Date());
  const [storageLoadError, setStorageLoadError] = useState<string | null>(null);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [notes, setNotes] = useState<WorkNote[]>([]);
  const [tags, setTags] = useState<TagItem[]>(DEFAULT_TAGS);
  const [customDayMarks, setCustomDayMarks] = useState<Record<string, CustomDayMark>>({});
  const [achievements, setAchievements] = useState<AchievementState>(() =>
    defaultAchievementState(false)
  );
  const [focusSessions, setFocusSessions] = useState<FocusSession[]>([]);
  const [purgedTodoIds, setPurgedTodoIds] = useState<Record<string, string>>({});
  const [purgedNoteIds, setPurgedNoteIds] = useState<Record<string, string>>({});
  const [unlockQueue, setUnlockQueue] = useState<AchievementUnlockNotice[]>([]);
  const [settings, setSettings] = useState<AppSettings>(defaultSettings());
  const [activeDataPath, setActiveDataPath] = useState('');
  const [defaultDataPath, setDefaultDataPath] = useState('');
  const defaultDataPathRef = useRef('');
  defaultDataPathRef.current = defaultDataPath;

  const [activeSection, setActiveSectionRaw] = useState<SidebarSection>('home');
  const [selectedTodoId, setSelectedTodoId] = useState<string | null>(null);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [preferredWeeklyTab, setPreferredWeeklyTab] = useState<WeeklyTabMode | null>(null);

  // Automatically close TodoInspector whenever navigating to a different sidebar section
  const setActiveSection = useCallback((next: SidebarSection) => {
    setActiveSectionRaw(next);
    setSelectedTodoId(null);
  }, []);
  const [selectedDay, setSelectedDay] = useState<Date>(() => startOfDay(new Date()));
  const [selectedWeekAnchor, setSelectedWeekAnchor] = useState<Date>(() => startOfDay(new Date()));
  const [searchQuery, setSearchQuery] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTabId>('reminders');
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [appVersion, setAppVersion] = useState('1.0.0');
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateDownload, setUpdateDownload] = useState<UpdateDownloadProgress | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastAction, setToastAction] = useState<ToastAction | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogOptions | null>(null);
  const confirmResolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const [syncStatusText, setSyncStatusText] = useState('未同步');
  const [isSyncing, setIsSyncing] = useState(false);
  const [quickCaptureShortcutError, setQuickCaptureShortcutError] = useState<string | null>(null);
  const autoCheckedUpdateRef = useRef(false);
  const storageProtectedRef = useRef(false);
  const syncInFlightRef = useRef(false);
  const hasPendingSaveRef = useRef(false);
  const lastDeletedRef = useRef<{ kind: 'todo' | 'note'; id: string; title: string } | null>(null);
  const activeSectionRef = useRef<SidebarSection>(activeSection);
  activeSectionRef.current = activeSection;

  const openSettingsTab = useCallback((tab: SettingsTabId = 'reminders') => {
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
  }, []);

  const toastTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const skipNextSaveRef = useRef(true);
  const stateRef = useRef({
    todos,
    notes,
    tags,
    customDayMarks,
    achievements,
    focusSessions,
    purgedTodoIds,
    purgedNoteIds,
    settings
  });
  stateRef.current = {
    todos,
    notes,
    tags,
    customDayMarks,
    achievements,
    focusSessions,
    purgedTodoIds,
    purgedNoteIds,
    settings
  };

  const showToast = useCallback((msg: string, action?: ToastAction) => {
    setToastMessage(msg);
    setToastAction(action ?? null);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(
      () => {
        setToastMessage(null);
        setToastAction(null);
      },
      action ? 5200 : 3200
    );
  }, []);

  const requestConfirm = useCallback((options: ConfirmDialogOptions): Promise<boolean> => {
    if (confirmResolverRef.current) {
      confirmResolverRef.current(false);
      confirmResolverRef.current = null;
    }
    return new Promise<boolean>((resolve) => {
      confirmResolverRef.current = resolve;
      setConfirmDialog(options);
    });
  }, []);

  const resolveConfirm = useCallback((confirmed: boolean) => {
    const resolver = confirmResolverRef.current;
    confirmResolverRef.current = null;
    setConfirmDialog(null);
    resolver?.(confirmed);
  }, []);

  const dismissStorageLoadError = useCallback(() => {
    storageProtectedRef.current = false;
    setStorageLoadError(null);
    showToast('已解除只读保护，后续修改将写入本地工作区');
  }, [showToast]);

  // Live minute clock + automatic midnight day/week rollover
  const prevTodayKeyRef = useRef(dayKey(new Date()));
  const prevWeekKeyRef = useRef(weekKey(new Date()));

  useEffect(() => {
    const refreshClock = () => {
      const now = new Date();
      setClockNow(now);
      const nextDay = dayKey(now);
      const nextWeek = weekKey(now);
      if (nextDay !== prevTodayKeyRef.current) {
        const oldDayKey = prevTodayKeyRef.current;
        prevTodayKeyRef.current = nextDay;
        setSelectedDay((curr) => (dayKey(curr) === oldDayKey ? startOfDay(now) : curr));
      }
      if (nextWeek !== prevWeekKeyRef.current) {
        const oldWeekKey = prevWeekKeyRef.current;
        prevWeekKeyRef.current = nextWeek;
        setSelectedWeekAnchor((curr) => (weekKey(curr) === oldWeekKey ? startOfDay(now) : curr));
      }
    };

    const timer = window.setInterval(refreshClock, 60_000);
    window.addEventListener('focus', refreshClock);
    document.addEventListener('visibilitychange', refreshClock);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshClock);
      document.removeEventListener('visibilitychange', refreshClock);
    };
  }, []);

  // Apply appearance & accent CSS attributes
  useEffect(() => {
    const applyTheme = () => {
      const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');
      const resolved =
        settings.appearanceMode === 'system'
          ? darkMedia.matches
            ? 'dark'
            : 'light'
          : settings.appearanceMode;
      document.documentElement.setAttribute('data-theme', resolved);
      document.documentElement.setAttribute('data-accent', settings.accentTheme || 'indigo');
    };
    applyTheme();
    const darkMedia = window.matchMedia('(prefers-color-scheme: dark)');
    darkMedia.addEventListener('change', applyTheme);
    return () => darkMedia.removeEventListener('change', applyTheme);
  }, [settings.appearanceMode, settings.accentTheme]);

  // Initial load from Tauri storage
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await window.pulseNote.loadWorkspace();
        if (!mounted) return;
        setSettings(res.settings);
        setActiveDataPath(res.activeDataPath);
        setDefaultDataPath(res.defaultDataPath);
        defaultDataPathRef.current = res.defaultDataPath;
        if (!isSecondaryWindow) {
          void window.pulseNote
            .setGlobalQuickCaptureShortcut({
              enabled: res.settings.globalQuickCaptureEnabled,
              shortcut: res.settings.globalQuickCaptureShortcut
            })
            .then((scRes) => {
              if (!mounted) return;
              setQuickCaptureShortcutError(scRes.ok ? null : scRes.error || '全局快捷键注册失败');
            })
            .catch(() => {});
        }

        if (res.snapshot) {
          storageProtectedRef.current = false;
          setStorageLoadError(null);
          setTodos(res.snapshot.todos);
          setNotes(res.snapshot.notes);
          setTags(res.snapshot.tags.length > 0 ? res.snapshot.tags : DEFAULT_TAGS);
          setCustomDayMarks(res.snapshot.customDayMarks ?? {});
          setAchievements(res.snapshot.achievements ?? defaultAchievementState(false));
          setFocusSessions(res.snapshot.focusSessions ?? []);
          setPurgedTodoIds(res.snapshot.purgedTodoIds ?? {});
          setPurgedNoteIds(res.snapshot.purgedNoteIds ?? {});
          skipNextSaveRef.current = true;
          if (res.recoveredFromBackup && !isSecondaryWindow) {
            showToast(`检测到数据文件异常，已自动从备份恢复（${res.recoveredFromBackup}）`);
          }
        } else if (res.loadError) {
          // Protect disk from being overwritten with an empty workspace on corrupt load
          storageProtectedRef.current = true;
          setStorageLoadError(res.loadError);
          setTodos([]);
          setNotes([]);
          setTags(DEFAULT_TAGS);
          setAchievements(defaultAchievementState(true));
          setFocusSessions([]);
          setPurgedTodoIds({});
          setPurgedNoteIds({});
          skipNextSaveRef.current = true;
        } else if (res.isFirstRun && !isSecondaryWindow) {
          const seed = buildSeedSnapshot();
          setTodos(seed.todos);
          setNotes(seed.notes);
          setTags(seed.tags);
          setAchievements(seed.achievements ?? defaultAchievementState(true));
          setFocusSessions([]);
          setPurgedTodoIds({});
          setPurgedNoteIds({});
          skipNextSaveRef.current = false;
          if (!res.settings.onboardingCompleted) {
            setOnboardingOpen(true);
          }
        } else {
          setTodos([]);
          setNotes([]);
          setTags(DEFAULT_TAGS);
          setAchievements(defaultAchievementState(true));
          setFocusSessions([]);
          setPurgedTodoIds({});
          setPurgedNoteIds({});
          skipNextSaveRef.current = true;
        }
        setLoaded(true);
      } catch (err) {
        console.error('[PulseNote] loadWorkspace failed:', err);
        storageProtectedRef.current = true;
        setStorageLoadError(
          `加载工作区数据失败：${err instanceof Error ? err.message : String(err)}`
        );
        setLoaded(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [isSecondaryWindow, showToast]);

  const persistSnapshotNow = useCallback(
    (overrides?: {
      todos?: TodoItem[];
      notes?: WorkNote[];
      tags?: TagItem[];
      customDayMarks?: Record<string, CustomDayMark>;
      achievements?: AchievementState;
      focusSessions?: FocusSession[];
      purgedTodoIds?: Record<string, string>;
      purgedNoteIds?: Record<string, string>;
      settings?: AppSettings;
    }) => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      hasPendingSaveRef.current = false;
      if (storageProtectedRef.current) return;

      const cur = stateRef.current;
      const nextFocusSessions = overrides?.focusSessions ?? cur.focusSessions;
      const nextPurgedTodoIds = overrides?.purgedTodoIds ?? cur.purgedTodoIds;
      const nextPurgedNoteIds = overrides?.purgedNoteIds ?? cur.purgedNoteIds;
      const snapshot: WorkspaceSnapshot = {
        schemaVersion: 1,
        todos: overrides?.todos ?? cur.todos,
        notes: overrides?.notes ?? cur.notes,
        tags: overrides?.tags ?? cur.tags,
        customDayMarks: overrides?.customDayMarks ?? cur.customDayMarks,
        achievements: overrides?.achievements ?? cur.achievements,
        ...(nextFocusSessions.length > 0 ? { focusSessions: nextFocusSessions } : {}),
        ...(Object.keys(nextPurgedTodoIds).length > 0
          ? { purgedTodoIds: nextPurgedTodoIds }
          : {}),
        ...(Object.keys(nextPurgedNoteIds).length > 0
          ? { purgedNoteIds: nextPurgedNoteIds }
          : {}),
        updatedAt: new Date().toISOString()
      };
      const nextSettings = overrides?.settings ?? cur.settings;
      void window.pulseNote.saveWorkspace(snapshot);
      void window.pulseNote.broadcastState({ snapshot, settings: nextSettings });
    },
    []
  );

  const flushPendingSave = useCallback(() => {
    if (hasPendingSaveRef.current || saveTimerRef.current) {
      persistSnapshotNow();
    }
  }, [persistSnapshotNow]);

  // Debounced persist + broadcast to sibling windows (main <-> tray)
  useEffect(() => {
    if (!loaded || storageProtectedRef.current) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }

    hasPendingSaveRef.current = true;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      persistSnapshotNow();
    }, 320);
  }, [todos, notes, tags, customDayMarks, achievements, focusSessions, purgedTodoIds, purgedNoteIds, loaded, persistSnapshotNow]);

  // Flush any pending debounced write on window unload / hide
  useEffect(() => {
    const onBeforeUnload = () => flushPendingSave();
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onBeforeUnload);
    };
  }, [flushPendingSave]);

  // Receive broadcasts from other windows (e.g., Tray -> Main or Main -> Tray)
  useEffect(() => {
    return window.pulseNote.onStateBroadcast(({ snapshot, settings: remoteSettings }) => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      hasPendingSaveRef.current = false;
      skipNextSaveRef.current = true;
      const nextTags = snapshot.tags.length > 0 ? snapshot.tags : DEFAULT_TAGS;
      const nextMarks = snapshot.customDayMarks ?? {};
      const nextAch = snapshot.achievements ?? stateRef.current.achievements;
      const nextSessions = snapshot.focusSessions ?? [];
      const nextPurgedTodos = snapshot.purgedTodoIds ?? {};
      const nextPurgedNotes = snapshot.purgedNoteIds ?? {};
      stateRef.current = {
        todos: snapshot.todos,
        notes: snapshot.notes,
        tags: nextTags,
        customDayMarks: nextMarks,
        achievements: nextAch,
        focusSessions: nextSessions,
        purgedTodoIds: nextPurgedTodos,
        purgedNoteIds: nextPurgedNotes,
        settings: remoteSettings
      };
      setTodos(snapshot.todos);
      setNotes(snapshot.notes);
      setTags(nextTags);
      setCustomDayMarks(nextMarks);
      if (snapshot.achievements) {
        setAchievements(snapshot.achievements);
      }
      setFocusSessions(nextSessions);
      setPurgedTodoIds(nextPurgedTodos);
      setPurgedNoteIds(nextPurgedNotes);
      setSettings(remoteSettings);
    });
  }, []);

  // Load app version & listen for updater progress / menu update trigger
  useEffect(() => {
    void window.pulseNote.getAppVersion().then((v) => {
      if (v) setAppVersion(v);
    });
  }, []);

  const checkForUpdates = useCallback(
    async (silent = false): Promise<UpdateCheckResult | null> => {
      setCheckingUpdate(true);
      try {
        const res = await window.pulseNote.checkForUpdates(stateRef.current.settings.updateMirrorPrefix);
        setUpdateInfo(res);
        if (res.hasUpdate) {
          setUpdateBannerDismissed(false);
        } else if (!silent) {
          if (!res.ok) {
            showToast(res.error || '检查更新失败');
          } else if (res.noReleasesYet) {
            showToast('GitHub 仓库暂未发布 Release 版本');
          } else {
            showToast(`当前已是最新版本 v${res.currentVersion}`);
          }
        }
        return res;
      } catch (err) {
        if (!silent) {
          showToast(`检查更新出错：${err instanceof Error ? err.message : String(err)}`);
        }
        return null;
      } finally {
        setCheckingUpdate(false);
      }
    },
    [showToast]
  );

  const downloadAvailableUpdate = useCallback(async () => {
    if (!updateInfo?.asset) {
      if (updateInfo?.htmlUrl) {
        await window.pulseNote.openExternal(updateInfo.htmlUrl);
      }
      return;
    }
    setUpdateDownload({
      status: 'downloading',
      percent: 0,
      transferredBytes: 0,
      totalBytes: updateInfo.asset.size
    });
    const res = await window.pulseNote.downloadUpdate({
      asset: updateInfo.asset,
      mirrorPrefix: stateRef.current.settings.updateMirrorPrefix
    });
    if (res.ok && res.filePath) {
      showToast('新版本安装包下载完成，点击按钮即可安装');
    } else if (!res.cancelled && res.error) {
      showToast(res.error);
    }
  }, [updateInfo, showToast]);

  const cancelUpdateDownload = useCallback(async () => {
    await window.pulseNote.cancelUpdateDownload();
    setUpdateDownload(null);
    showToast('已取消下载');
  }, [showToast]);

  const installDownloadedUpdate = useCallback(async () => {
    const filePath = updateDownload?.filePath;
    if (!filePath) return;
    const res = await window.pulseNote.installUpdate(filePath);
    if (!res.ok && res.error) {
      showToast(res.error);
    } else if (window.pulseNote.platform === 'darwin') {
      showToast('已打开 DMG 安装镜像，请将 PulseNote 拖入 Applications 覆盖即可');
    } else {
      showToast('正在启动安装程序并退出当前版本...');
    }
  }, [updateDownload, showToast]);

  const dismissUpdateBanner = useCallback(
    (skipVersion = false) => {
      setUpdateBannerDismissed(true);
      if (skipVersion && updateInfo?.latestVersion) {
        const next = { ...stateRef.current.settings, skippedUpdateVersion: updateInfo.latestVersion };
        setSettings(next);
        void window.pulseNote.saveSettings(next);
        showToast(`已忽略 v${updateInfo.latestVersion} 弹窗提示，仍可在设置中随时更新`);
      }
    },
    [updateInfo, showToast]
  );

  useEffect(() => {
    if (isSecondaryWindow) return;
    const offProgress = window.pulseNote.onUpdateDownloadProgress((progress) => {
      setUpdateDownload(progress);
    });
    const offOpen = window.pulseNote.onOpenUpdateCheck(() => {
      setSettingsInitialTab('about');
      setSettingsOpen(true);
      void checkForUpdates(false);
    });
    return () => {
      offProgress();
      offOpen();
    };
  }, [isSecondaryWindow, checkForUpdates]);

  // Silent startup update check (5s after load)
  useEffect(() => {
    if (!loaded || isSecondaryWindow || autoCheckedUpdateRef.current) return;
    if (!settings.autoCheckUpdates) return;
    autoCheckedUpdateRef.current = true;
    const timer = window.setTimeout(() => {
      void checkForUpdates(true);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [loaded, isSecondaryWindow, settings.autoCheckUpdates, checkForUpdates]);

  // Derived active & deleted lists + O(1) lookup maps
  const activeTodos = useMemo(() => todos.filter((t) => !t.isDeleted), [todos]);
  const activeNotes = useMemo(() => notes.filter((n) => !n.isDeleted), [notes]);
  const activeTags = useMemo(() => tags.filter((g) => !g.isDeleted), [tags]);
  const activeFocusSessions = useMemo(
    () => focusSessions.filter((s) => !s.isDeleted),
    [focusSessions]
  );
  const todayFocusSummary = useMemo(
    () => summarizeTodayFocus(activeFocusSessions, clockNow),
    [activeFocusSessions, clockNow]
  );

  const deletedTodos = useMemo(
    () =>
      todos
        .filter((t) => t.isDeleted)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [todos]
  );

  const deletedNotes = useMemo(
    () =>
      notes
        .filter((n) => n.isDeleted)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [notes]
  );

  const todoById = useMemo(() => {
    const map = new Map<string, TodoItem>();
    for (const t of activeTodos) map.set(t.id, t);
    return map;
  }, [activeTodos]);

  const tagByName = useMemo(() => {
    const map = new Map<string, TagItem>();
    for (const t of activeTags) map.set(t.name, t);
    return map;
  }, [activeTags]);

  const todayKeyStr = dayKey(clockNow);
  const thisWeekKeyStr = weekKey(clockNow);
  const todayRefDate = useMemo(() => {
    const [y, m, d] = todayKeyStr.split('-').map(Number);
    return new Date(y, m - 1, d);
  }, [todayKeyStr]);

  const yesterdayUnfinishedTodos = useMemo(
    () =>
      activeTodos.filter(
        (t) =>
          t.scope === 'daily' && !t.isCompleted && isBeforeToday(new Date(t.targetDate), todayRefDate)
      ),
    [activeTodos, todayRefDate]
  );

  const todayPendingCount = useMemo(
    () =>
      activeTodos.filter(
        (t) =>
          t.scope === 'daily' &&
          !t.isCompleted &&
          (dayKey(new Date(t.targetDate)) === todayKeyStr ||
            isBeforeToday(new Date(t.targetDate), todayRefDate))
      ).length,
    [activeTodos, todayKeyStr, todayRefDate]
  );

  const thisWeekPendingCount = useMemo(
    () =>
      activeTodos.filter(
        (t) =>
          t.scope === 'weekly' && !t.isCompleted && weekKey(new Date(t.targetDate)) === thisWeekKeyStr
      ).length,
    [activeTodos, thisWeekKeyStr]
  );

  const importantPendingCount = useMemo(
    () =>
      activeTodos.filter(
        (t) =>
          !t.isCompleted &&
          (PRIORITY_META[t.priority].isImportant || Boolean(t.reminder?.isEnabled))
      ).length,
    [activeTodos]
  );

  const homePendingCount = todayPendingCount + thisWeekPendingCount;

  // Update tray badge count whenever count or preference changes
  useEffect(() => {
    if (!loaded || isSecondaryWindow) return;
    void window.pulseNote.updateTrayBadge({
      count: todayPendingCount,
      showCount: settings.showMenuBarCount
    });
  }, [todayPendingCount, settings.showMenuBarCount, loaded, isSecondaryWindow]);

  // CRUD methods
  const ensureTag = useCallback((name: string, colorHex = '#4F6DF5', group?: string) => {
    const clean = name.trim();
    if (!clean) return;
    setTags((prev) => {
      const idx = prev.findIndex((t) => t.name === clean);
      const nowISO = new Date().toISOString();
      if (idx >= 0) {
        if (!prev[idx].isDeleted && (!group || prev[idx].group === group)) return prev;
        const copy = [...prev];
        copy[idx] = {
          ...copy[idx],
          isDeleted: false,
          group: group ?? copy[idx].group,
          updatedAt: nowISO
        };
        return copy;
      }
      return [
        ...prev,
        {
          name: clean,
          colorHex,
          icon: 'tag',
          group: group?.trim() || undefined,
          updatedAt: nowISO,
          isDeleted: false
        }
      ];
    });
  }, []);

  const addTodo: AppContextValue['addTodo'] = useCallback(
    (input) => {
      const nowISO = new Date().toISOString();
      const cleanTags = (input.tags ?? []).map((t) => t.trim()).filter(Boolean);
      cleanTags.forEach((t) => ensureTag(t));

      const item: TodoItem = {
        id: crypto.randomUUID(),
        title: input.title.trim(),
        notes: input.notes ?? '',
        scope: input.scope,
        targetDate: startOfDay(input.targetDate).toISOString(),
        dueDate: input.dueDate ? input.dueDate.toISOString() : null,
        parentWeeklyTodoID: input.scope === 'daily' ? input.parentWeeklyTodoID ?? null : null,
        priority: input.priority ?? 1,
        tags: cleanTags,
        isCompleted: false,
        completedAt: null,
        createdAt: nowISO,
        updatedAt: nowISO,
        reminder: input.reminder ?? null,
        isPinned: false,
        isDeleted: false,
        ...(input.recurrence ? { recurrence: input.recurrence } : {}),
        ...(input.subtasks && input.subtasks.length > 0 ? { subtasks: input.subtasks } : {})
      };

      const nextTodos = [item, ...stateRef.current.todos];
      stateRef.current.todos = nextTodos;
      setTodos(nextTodos);
      return item;
    },
    [ensureTag]
  );

  const toggleTodoCompletion = useCallback(
    (id: string) => {
      const now = new Date();
      const nowISO = now.toISOString();
      const curTodos = stateRef.current.todos;
      let spawnedNext: TodoItem | null = null;

      const mapped = curTodos.map((t) => {
        if (t.id !== id) return t;
        const nextCompleted = !t.isCompleted;
        let nextRecurrenceNextId = t.recurrenceNextId ?? null;

        if (nextCompleted && t.recurrence) {
          const alreadySpawned =
            nextRecurrenceNextId &&
            curTodos.some((other) => other.id === nextRecurrenceNextId && !other.isDeleted);
          if (!alreadySpawned) {
            const candidate = buildNextRecurringTodo(t, now);
            if (candidate) {
              spawnedNext = candidate;
              nextRecurrenceNextId = candidate.id;
            }
          }
        }

        return {
          ...t,
          isCompleted: nextCompleted,
          completedAt: nextCompleted ? nowISO : null,
          reminder:
            nextCompleted && t.reminder
              ? { ...t.reminder, isEnabled: false, snoozedUntil: null }
              : t.reminder,
          ...(t.recurrence ? { recurrenceNextId: nextRecurrenceNextId } : {}),
          updatedAt: nowISO
        };
      });

      const nextTodos = spawnedNext ? [spawnedNext, ...mapped] : mapped;
      stateRef.current.todos = nextTodos;
      setTodos(nextTodos);

      if (spawnedNext) {
        const nextItem = spawnedNext as TodoItem;
        showToast(
          `已完成重复待办，已自动生成下一期（${shortDate(new Date(nextItem.targetDate), now)}）`
        );
      }
    },
    [showToast]
  );

  const updateTodo = useCallback(
    (id: string, patch: Partial<TodoItem>) => {
      const nowISO = new Date().toISOString();
      if (patch.tags) patch.tags.forEach((t) => ensureTag(t));
      setTodos((prev) =>
        prev.map((t) => (t.id === id ? { ...t, ...patch, updatedAt: nowISO } : t))
      );
    },
    [ensureTag]
  );

  const addTodoSubtask = useCallback((todoId: string, title: string) => {
    const clean = title.trim();
    if (!clean) return;
    const nowISO = new Date().toISOString();
    const nextSubtask: TodoSubtask = {
      id: crypto.randomUUID(),
      title: clean,
      isCompleted: false
    };
    setTodos((prev) =>
      prev.map((t) =>
        t.id === todoId
          ? { ...t, subtasks: [...(t.subtasks ?? []), nextSubtask], updatedAt: nowISO }
          : t
      )
    );
  }, []);

  const toggleTodoSubtask = useCallback((todoId: string, subtaskId: string) => {
    const nowISO = new Date().toISOString();
    setTodos((prev) =>
      prev.map((t) => {
        if (t.id !== todoId || !t.subtasks) return t;
        return {
          ...t,
          subtasks: t.subtasks.map((st) =>
            st.id === subtaskId ? { ...st, isCompleted: !st.isCompleted } : st
          ),
          updatedAt: nowISO
        };
      })
    );
  }, []);

  const updateTodoSubtaskTitle = useCallback((todoId: string, subtaskId: string, title: string) => {
    const nowISO = new Date().toISOString();
    setTodos((prev) =>
      prev.map((t) => {
        if (t.id !== todoId || !t.subtasks) return t;
        return {
          ...t,
          subtasks: t.subtasks.map((st) => (st.id === subtaskId ? { ...st, title } : st)),
          updatedAt: nowISO
        };
      })
    );
  }, []);

  const deleteTodoSubtask = useCallback((todoId: string, subtaskId: string) => {
    const nowISO = new Date().toISOString();
    setTodos((prev) =>
      prev.map((t) => {
        if (t.id !== todoId || !t.subtasks) return t;
        const filtered = t.subtasks.filter((st) => st.id !== subtaskId);
        return {
          ...t,
          subtasks: filtered.length > 0 ? filtered : undefined,
          updatedAt: nowISO
        };
      })
    );
  }, []);

  const restoreTodo = useCallback(
    (id: string) => {
      const nowISO = new Date().toISOString();
      const target = stateRef.current.todos.find((t) => t.id === id);
      if (!target || !target.isDeleted) return;
      if (stateRef.current.purgedTodoIds[id]) {
        const nextPurged = { ...stateRef.current.purgedTodoIds };
        delete nextPurged[id];
        stateRef.current.purgedTodoIds = nextPurged;
        setPurgedTodoIds(nextPurged);
      }
      setTodos((prev) =>
        prev.map((t) => (t.id === id ? { ...t, isDeleted: false, updatedAt: nowISO } : t))
      );
      showToast(`已恢复待办「${target.title}」`);
    },
    [showToast]
  );

  const permanentlyDeleteTodo = useCallback(
    (id: string) => {
      const nowISO = new Date().toISOString();
      const nextPurged = { ...stateRef.current.purgedTodoIds, [id]: nowISO };
      stateRef.current.purgedTodoIds = nextPurged;
      setPurgedTodoIds(nextPurged);
      setTodos((prev) => prev.filter((t) => t.id !== id));
      showToast('已永久删除该待办');
    },
    [showToast]
  );

  const deleteTodo = useCallback(
    (id: string) => {
      const nowISO = new Date().toISOString();
      const target = stateRef.current.todos.find((t) => t.id === id);
      setTodos((prev) =>
        prev.map((t) => (t.id === id ? { ...t, isDeleted: true, updatedAt: nowISO } : t))
      );
      setSelectedTodoId((curr) => (curr === id ? null : curr));
      if (target) {
        lastDeletedRef.current = { kind: 'todo', id, title: target.title };
        showToast(`已将「${target.title.slice(0, 18)}${target.title.length > 18 ? '…' : ''}」移入回收站`, {
          label: '撤销',
          onClick: () => restoreTodo(id)
        });
      }
    },
    [showToast, restoreTodo]
  );

  const snoozeTodo = useCallback(
    (id: string, minutes: number) => {
      const now = new Date();
      const nowISO = now.toISOString();
      let updatedReminderISO: string | null = null;
      const nextTodos = stateRef.current.todos.map((t) => {
        if (t.id !== id) return t;
        const nextReminder = applySnoozeToReminder(t.reminder, minutes, now);
        updatedReminderISO = getEffectiveReminderISO(nextReminder);
        return {
          ...t,
          reminder: nextReminder,
          updatedAt: nowISO
        };
      });
      stateRef.current.todos = nextTodos;
      setTodos(nextTodos);
      persistSnapshotNow({ todos: nextTodos });
      const label = minutes === 60 ? '1 小时后' : `${minutes} 分钟后`;
      const timeHint = updatedReminderISO ? `（${shortDateTime(new Date(updatedReminderISO), now)}）` : '';
      showToast(`已推迟至 ${label}再次提醒${timeHint}`);
    },
    [persistSnapshotNow, showToast]
  );

  const snoozeTodoToTomorrow = useCallback(
    (id: string) => {
      const now = new Date();
      const nowISO = now.toISOString();
      const s = stateRef.current.settings;
      const nextTodos = stateRef.current.todos.map((t) => {
        if (t.id !== id) return t;
        const nextReminder = applySnoozeToTomorrow(
          t.reminder,
          s.dailyReminderHour,
          s.dailyReminderMinute,
          now
        );
        return {
          ...t,
          reminder: nextReminder,
          updatedAt: nowISO
        };
      });
      stateRef.current.todos = nextTodos;
      setTodos(nextTodos);
      persistSnapshotNow({ todos: nextTodos });
      showToast('已顺延至明早提醒');
    },
    [persistSnapshotNow, showToast]
  );

  const bumpAchievementCounter = useCallback((key: keyof AchievementCounters) => {
    const nowISO = new Date().toISOString();
    setAchievements((prev) => ({
      ...prev,
      counters: {
        ...prev.counters,
        [key]: prev.counters[key] + 1
      },
      updatedAt: nowISO
    }));
  }, []);

  const dismissUnlockNotice = useCallback(() => {
    setUnlockQueue((prev) => prev.slice(1));
  }, []);

  const togglePinAchievement = useCallback(
    (id: string) => {
      const cur = stateRef.current.achievements;
      if (!cur.unlocked[id]) return;
      const exists = cur.pinnedIds.includes(id);
      if (!exists && cur.pinnedIds.length >= 3) {
        showToast('顶部展示槽最多固定 3 枚徽章，请先取消 1 枚');
        return;
      }
      const nextPinned = exists
        ? cur.pinnedIds.filter((x) => x !== id)
        : [...cur.pinnedIds, id];
      setAchievements((prev) => ({
        ...prev,
        pinnedIds: nextPinned,
        updatedAt: new Date().toISOString()
      }));
      showToast(exists ? '已取消展示该徽章' : '已固定到成长展示槽');
    },
    [showToast]
  );

  const markAllAchievementsSeen = useCallback(() => {
    setAchievements((prev) => {
      let hasUnseen = false;
      for (const rec of Object.values(prev.unlocked)) {
        if (!rec.seen) {
          hasUnseen = true;
          break;
        }
      }
      if (!hasUnseen) return prev;
      const nextUnlocked = Object.fromEntries(
        Object.entries(prev.unlocked).map(([id, rec]) => [id, { ...rec, seen: true }])
      );
      return {
        ...prev,
        unlocked: nextUnlocked,
        updatedAt: new Date().toISOString()
      };
    });
  }, []);

  // Auto-evaluate achievements whenever workspace data changes (main window only)
  useEffect(() => {
    if (!loaded || isSecondaryWindow || storageProtectedRef.current) return;
    const metrics = computeAchievementMetrics({
      todos,
      notes,
      tags,
      customDayMarks,
      counters: achievements.counters,
      bestWorkdayStreak: achievements.bestWorkdayStreak,
      referenceDate: todayRefDate
    });
    const res = evaluateAchievements(achievements, metrics, todayRefDate);
    if (!res.didChange) return;

    setAchievements(res.nextState);

    if (res.wasBootstrap) {
      if (res.newlyUnlocked.length > 0) {
        showToast(`成就系统已就绪，已同步解锁 ${res.newlyUnlocked.length} 项历史成就`);
      }
      return;
    }

    if (res.newlyUnlocked.length > 0 && stateRef.current.settings.achievementToastsEnabled) {
      const sorted = [...res.newlyUnlocked].sort((a, b) => b.points - a.points);
      const notices: AchievementUnlockNotice[] =
        sorted.length <= 3
          ? sorted.map((ach, idx) => ({
              id: `${ach.id}-${Date.now()}-${idx}`,
              achievement: ach,
              extraCount: 0,
              leveledUpTo: idx === 0 ? res.leveledUpTo : null
            }))
          : [
              {
                id: `${sorted[0].id}-${Date.now()}`,
                achievement: sorted[0],
                extraCount: sorted.length - 1,
                leveledUpTo: res.leveledUpTo
              }
            ];
      setUnlockQueue((prev) => [...prev, ...notices]);
      if (stateRef.current.settings.playSoundOnReminder) {
        playAchievementChime();
      }
    }
  }, [loaded, isSecondaryWindow, todos, notes, tags, customDayMarks, achievements, todayRefDate, showToast]);

  // Auto-dismiss active achievement unlock celebration toast after 5.5s
  const activeUnlockNotice = unlockQueue[0] ?? null;
  useEffect(() => {
    if (!activeUnlockNotice) return;
    const timer = window.setTimeout(() => {
      setUnlockQueue((prev) => prev.slice(1));
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [activeUnlockNotice]);

  const carryOverYesterdayTodos = useCallback(() => {
    const todayISO = startOfDay(new Date()).toISOString();
    const nowISO = new Date().toISOString();
    const moved = stateRef.current.todos.filter(
      (t) => !t.isDeleted && t.scope === 'daily' && !t.isCompleted && isBeforeToday(new Date(t.targetDate))
    ).length;
    if (moved === 0) return 0;

    setTodos((prev) =>
      prev.map((t) => {
        if (!t.isDeleted && t.scope === 'daily' && !t.isCompleted && isBeforeToday(new Date(t.targetDate))) {
          return { ...t, targetDate: todayISO, updatedAt: nowISO };
        }
        return t;
      })
    );
    bumpAchievementCounter('carryOversCompleted');
    showToast(`已将 ${moved} 条往日未完成待办顺延至今日`);
    return moved;
  }, [bumpAchievementCounter, showToast]);

  const rolloverWeekUnfinishedToNextWeek = useCallback(
    (fromAnchor: Date) => {
      const fromWk = weekKey(fromAnchor);
      const nextWeekISO = startOfDay(addingDays(7, fromAnchor)).toISOString();
      const nowISO = new Date().toISOString();
      const moved = stateRef.current.todos.filter(
        (t) =>
          !t.isDeleted &&
          t.scope === 'weekly' &&
          !t.isCompleted &&
          weekKey(new Date(t.targetDate)) === fromWk
      ).length;
      if (moved === 0) {
        showToast('本周没有未完成的周待办');
        return 0;
      }
      setTodos((prev) =>
        prev.map((t) => {
          if (
            !t.isDeleted &&
            t.scope === 'weekly' &&
            !t.isCompleted &&
            weekKey(new Date(t.targetDate)) === fromWk
          ) {
            return { ...t, targetDate: nextWeekISO, updatedAt: nowISO };
          }
          return t;
        })
      );
      showToast(`已将 ${moved} 条未完成周待办顺延至下周`);
      return moved;
    },
    [showToast]
  );

  const setDueDatePreReminder = useCallback(
    (id: string, minutesBefore: number) => {
      const item = stateRef.current.todos.find((t) => t.id === id);
      if (!item?.dueDate) return;
      const dueMs = Date.parse(item.dueDate);
      if (Number.isNaN(dueMs)) return;
      const remindDate = new Date(Math.max(Date.now() + 60_000, dueMs - minutesBefore * 60_000));
      updateTodo(id, {
        reminder: {
          isEnabled: true,
          remindAt: remindDate.toISOString(),
          repeatRule: item.reminder?.repeatRule ?? 'none',
          useStrongAlert: true,
          snoozedUntil: null,
          lastTriggeredAt: null
        }
      });
      showToast(`已设置截止前 ${minutesBefore} 分钟桌面强提醒`);
    },
    [updateTodo, showToast]
  );

  // Notes helpers
  const dailyLogFor = useCallback(
    (date: Date) => {
      const dk = dayKey(date);
      return activeNotes.find((n) => n.kind === 'dailyLog' && n.dateKey === dk);
    },
    [activeNotes]
  );

  const upsertDailyLog = useCallback((date: Date, content: string) => {
    const dk = dayKey(date);
    const nowISO = new Date().toISOString();
    const prev = stateRef.current.notes;
    const idx = prev.findIndex((n) => !n.isDeleted && n.kind === 'dailyLog' && n.dateKey === dk);
    let nextNotes: WorkNote[];
    if (idx >= 0) {
      nextNotes = [...prev];
      nextNotes[idx] = { ...nextNotes[idx], content, updatedAt: nowISO };
    } else {
      nextNotes = [
        {
          id: crypto.randomUUID(),
          kind: 'dailyLog',
          title: `${dk} 每日工作记录`,
          content,
          dateKey: dk,
          tags: [],
          isPinned: false,
          createdAt: nowISO,
          updatedAt: nowISO,
          isDeleted: false
        },
        ...prev
      ];
    }
    stateRef.current.notes = nextNotes;
    setNotes(nextNotes);
  }, []);

  const weeklySummaryFor = useCallback(
    (wk: string) => activeNotes.find((n) => n.kind === 'weeklySummary' && n.dateKey === wk),
    [activeNotes]
  );

  const upsertWeeklySummary = useCallback((wk: string, content: string) => {
    const nowISO = new Date().toISOString();
    setNotes((prev) => {
      const idx = prev.findIndex((n) => !n.isDeleted && n.kind === 'weeklySummary' && n.dateKey === wk);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], content, updatedAt: nowISO };
        return copy;
      }
      return [
        {
          id: crypto.randomUUID(),
          kind: 'weeklySummary',
          title: `${wk} 周总结`,
          content,
          dateKey: wk,
          tags: [],
          isPinned: false,
          createdAt: nowISO,
          updatedAt: nowISO,
          isDeleted: false
        },
        ...prev
      ];
    });
  }, []);

  const generateSmartWeeklySummary = useCallback(
    (anchorDate: Date, templateId?: ReportTemplateId) => {
      const wk = weekKey(anchorDate);
      const effectiveTpl = templateId ?? stateRef.current.settings.defaultReportTemplate ?? 'standard';
      const periodData = collectPeriodReportData(
        { kind: 'weekly', anchorDate },
        stateRef.current.todos,
        stateRef.current.notes,
        stateRef.current.focusSessions
      );
      const md =
        effectiveTpl === 'standard' && periodData.stats.focusTotalMinutes === 0
          ? generateWeeklySummary(anchorDate, stateRef.current.todos, stateRef.current.notes)
          : renderReportFromTemplate(
              periodData,
              effectiveTpl,
              stateRef.current.settings.customReportTemplate
            );
      upsertWeeklySummary(wk, md);
      bumpAchievementCounter('smartSummariesGenerated');
      showToast(`已生成 ${wk} 智能周总结`);
      return md;
    },
    [upsertWeeklySummary, bumpAchievementCounter, showToast]
  );

  const polishReportWithAI = useCallback(
    async (
      data: PeriodReportData,
      draftMarkdown: string,
      style?: AIReportStyle
    ): Promise<{
      ok: boolean;
      content?: string;
      model?: string;
      needsConfig?: boolean;
      error?: string;
    }> => {
      const curSettings = stateRef.current.settings;
      const isLocalOrCustom =
        curSettings.aiProviderPreset === 'ollama' ||
        curSettings.aiProviderPreset === 'custom' ||
        /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(curSettings.aiBaseURL.trim());

      if (
        !curSettings.aiEnabled ||
        !curSettings.aiBaseURL.trim() ||
        !curSettings.aiModel.trim() ||
        (!isLocalOrCustom && !curSettings.aiApiKey.trim())
      ) {
        openSettingsTab('ai');
        showToast('请先配置并开启 AI 助手（支持 DeepSeek、通义千问或本地 Ollama）');
        return { ok: false, needsConfig: true, error: '尚未配置 AI 模型参数' };
      }

      const effectiveStyle = style ?? curSettings.aiDefaultStyle ?? 'polish';
      const { system, user } = buildAIReportMessages(
        data,
        draftMarkdown,
        effectiveStyle,
        curSettings.aiCustomPrompt
      );
      const res = await window.pulseNote.aiComplete({
        settings: curSettings,
        systemPrompt: system,
        userPrompt: user,
        temperature: 0.35
      });

      if (!res.ok) {
        const errMsg = res.error || 'AI 润色失败';
        showToast(`AI 润色失败：${errMsg}`);
        return { ok: false, error: errMsg };
      }

      bumpAchievementCounter('smartSummariesGenerated');
      showToast(`AI 润色完成（${res.model || curSettings.aiModel}）`);
      return { ok: true, content: res.content, model: res.model };
    },
    [openSettingsTab, showToast, bumpAchievementCounter]
  );

  const saveReportAsQuickNote = useCallback(
    (title: string, content: string, noteTags: string[] = ['报告总结']) => {
      const cleanTitle = title.trim() || '周期工作总结';
      const nowISO = new Date().toISOString();
      noteTags.forEach((t) => ensureTag(t));
      const existing = stateRef.current.notes.find(
        (n) => !n.isDeleted && n.kind === 'quickNote' && n.title === cleanTitle
      );
      if (existing) {
        const updated: WorkNote = {
          ...existing,
          content,
          tags: [...new Set([...existing.tags, ...noteTags])],
          updatedAt: nowISO
        };
        const nextNotes = stateRef.current.notes.map((n) => (n.id === existing.id ? updated : n));
        stateRef.current.notes = nextNotes;
        setNotes(nextNotes);
        showToast(`已更新便签库中的「${cleanTitle}」`);
        return updated;
      }
      const note: WorkNote = {
        id: crypto.randomUUID(),
        kind: 'quickNote',
        title: cleanTitle,
        content,
        dateKey: dayKey(new Date()),
        tags: noteTags,
        isPinned: false,
        createdAt: nowISO,
        updatedAt: nowISO,
        isDeleted: false
      };
      const nextNotes = [note, ...stateRef.current.notes];
      stateRef.current.notes = nextNotes;
      setNotes(nextNotes);
      showToast(`已保存到标签便签库：「${cleanTitle}」`);
      return note;
    },
    [ensureTag, showToast]
  );

  const addQuickNote = useCallback(
    (title: string, noteTags: string[] = []) => {
      const nowISO = new Date().toISOString();
      noteTags.forEach((t) => ensureTag(t));
      const note: WorkNote = {
        id: crypto.randomUUID(),
        kind: 'quickNote',
        title: title.trim() || '未命名便签',
        content: '',
        dateKey: dayKey(new Date()),
        tags: noteTags,
        isPinned: false,
        createdAt: nowISO,
        updatedAt: nowISO,
        isDeleted: false
      };
      setNotes((prev) => [note, ...prev]);
      return note;
    },
    [ensureTag]
  );

  const updateNote = useCallback((id: string, patch: Partial<WorkNote>) => {
    const nowISO = new Date().toISOString();
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: nowISO } : n)));
  }, []);

  const restoreNote = useCallback(
    (id: string) => {
      const nowISO = new Date().toISOString();
      const target = stateRef.current.notes.find((n) => n.id === id);
      if (!target || !target.isDeleted) return;
      if (stateRef.current.purgedNoteIds[id]) {
        const nextPurged = { ...stateRef.current.purgedNoteIds };
        delete nextPurged[id];
        stateRef.current.purgedNoteIds = nextPurged;
        setPurgedNoteIds(nextPurged);
      }
      setNotes((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isDeleted: false, updatedAt: nowISO } : n))
      );
      showToast(`已恢复笔记「${target.title}」`);
    },
    [showToast]
  );

  const permanentlyDeleteNote = useCallback(
    (id: string) => {
      const nowISO = new Date().toISOString();
      const nextPurged = { ...stateRef.current.purgedNoteIds, [id]: nowISO };
      stateRef.current.purgedNoteIds = nextPurged;
      setPurgedNoteIds(nextPurged);
      setNotes((prev) => prev.filter((n) => n.id !== id));
      showToast('已永久删除该笔记');
    },
    [showToast]
  );

  const emptyTrash = useCallback(() => {
    const deletedTodoIds = stateRef.current.todos.filter((t) => t.isDeleted).map((t) => t.id);
    const deletedNoteIds = stateRef.current.notes.filter((n) => n.isDeleted).map((n) => n.id);
    const count = deletedTodoIds.length + deletedNoteIds.length;
    if (count === 0) return;
    const nowISO = new Date().toISOString();
    if (deletedTodoIds.length > 0) {
      const nextPurgedTodos = { ...stateRef.current.purgedTodoIds };
      for (const id of deletedTodoIds) nextPurgedTodos[id] = nowISO;
      stateRef.current.purgedTodoIds = nextPurgedTodos;
      setPurgedTodoIds(nextPurgedTodos);
    }
    if (deletedNoteIds.length > 0) {
      const nextPurgedNotes = { ...stateRef.current.purgedNoteIds };
      for (const id of deletedNoteIds) nextPurgedNotes[id] = nowISO;
      stateRef.current.purgedNoteIds = nextPurgedNotes;
      setPurgedNoteIds(nextPurgedNotes);
    }
    setTodos((prev) => prev.filter((t) => !t.isDeleted));
    setNotes((prev) => prev.filter((n) => !n.isDeleted));
    lastDeletedRef.current = null;
    showToast(`已清空回收站（永久移除 ${count} 项）`);
  }, [showToast]);

  const undoLastDelete = useCallback((): boolean => {
    const last = lastDeletedRef.current;
    if (!last) return false;
    if (last.kind === 'todo') {
      const exists = stateRef.current.todos.find((t) => t.id === last.id && t.isDeleted);
      if (!exists) {
        lastDeletedRef.current = null;
        return false;
      }
      restoreTodo(last.id);
      lastDeletedRef.current = null;
      return true;
    }
    const exists = stateRef.current.notes.find((n) => n.id === last.id && n.isDeleted);
    if (!exists) {
      lastDeletedRef.current = null;
      return false;
    }
    restoreNote(last.id);
    lastDeletedRef.current = null;
    return true;
  }, [restoreTodo, restoreNote]);

  const deleteNote = useCallback(
    (id: string) => {
      const nowISO = new Date().toISOString();
      const target = stateRef.current.notes.find((n) => n.id === id);
      setNotes((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isDeleted: true, updatedAt: nowISO } : n))
      );
      setSelectedNoteId((curr) => (curr === id ? null : curr));
      if (target) {
        lastDeletedRef.current = { kind: 'note', id, title: target.title };
        showToast(`已将「${target.title.slice(0, 18)}${target.title.length > 18 ? '…' : ''}」移入回收站`, {
          label: '撤销',
          onClick: () => restoreNote(id)
        });
      }
    },
    [showToast, restoreNote]
  );

  const openNote = useCallback(
    (note: WorkNote) => {
      setSearchQuery('');
      if (note.kind === 'quickNote') {
        setSelectedNoteId(note.id);
        setActiveSection('notes');
      } else if (note.kind === 'dailyLog') {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(note.dateKey);
        if (m) {
          setSelectedDay(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
        }
        setActiveSection('today');
      } else if (note.kind === 'weeklySummary') {
        const parsed = parseCompactDate(note.dateKey);
        if (parsed) setSelectedWeekAnchor(parsed);
        setPreferredWeeklyTab('summary');
        setActiveSection('weekly');
      }
    },
    [setActiveSection]
  );

  const updateTagColor = useCallback((name: string, colorHex: string) => {
    const nowISO = new Date().toISOString();
    setTags((prev) => prev.map((t) => (t.name === name ? { ...t, colorHex, updatedAt: nowISO } : t)));
  }, []);

  const updateTagGroup = useCallback((name: string, group?: string) => {
    const cleanGroup = group?.trim() || undefined;
    const nowISO = new Date().toISOString();
    setTags((prev) =>
      prev.map((t) => (t.name === name ? { ...t, group: cleanGroup, updatedAt: nowISO } : t))
    );
  }, []);

  const deleteTag = useCallback(
    (name: string) => {
      const nowISO = new Date().toISOString();
      setTags((prev) =>
        prev.map((t) => (t.name === name ? { ...t, isDeleted: true, updatedAt: nowISO } : t))
      );
      setTodos((prev) =>
        prev.map((item) =>
          item.tags.includes(name)
            ? { ...item, tags: item.tags.filter((x) => x !== name), updatedAt: nowISO }
            : item
        )
      );
      setNotes((prev) =>
        prev.map((note) =>
          note.tags.includes(name)
            ? { ...note, tags: note.tags.filter((x) => x !== name), updatedAt: nowISO }
            : note
        )
      );
      setActiveSection('home');
    },
    [setActiveSection]
  );

  const allTagGroups = useMemo(() => {
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const g of settings.tagGroups || []) {
      const clean = g.trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        ordered.push(clean);
      }
    }
    for (const t of activeTags) {
      const clean = t.group?.trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        ordered.push(clean);
      }
    }
    return ordered;
  }, [settings.tagGroups, activeTags]);

  const setCustomDayMark = useCallback(
    (dayKeyStr: string, mark: Omit<CustomDayMark, 'updatedAt'> | null) => {
      const nowISO = new Date().toISOString();
      setCustomDayMarks((prev) => {
        if (!mark) {
          const existing = prev[dayKeyStr];
          if (!existing || existing.isDeleted) return prev;
          return {
            ...prev,
            [dayKeyStr]: { ...existing, isDeleted: true, updatedAt: nowISO }
          };
        }
        return {
          ...prev,
          [dayKeyStr]: { ...mark, isDeleted: false, updatedAt: nowISO }
        };
      });
    },
    []
  );

  // Settings
  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>): Promise<{ ok: boolean; error?: string }> => {
      const prevSettings = stateRef.current.settings;
      const merged: AppSettings = { ...prevSettings, ...patch };
      const shortcutChanged =
        'globalQuickCaptureEnabled' in patch || 'globalQuickCaptureShortcut' in patch;
      if (shortcutChanged) {
        const scRes = await window.pulseNote.setGlobalQuickCaptureShortcut({
          enabled: merged.globalQuickCaptureEnabled,
          shortcut: merged.globalQuickCaptureShortcut
        });
        if (!scRes.ok) {
          // Restore previous working shortcut on failure
          void window.pulseNote.setGlobalQuickCaptureShortcut({
            enabled: prevSettings.globalQuickCaptureEnabled,
            shortcut: prevSettings.globalQuickCaptureShortcut
          });
          const errMsg = scRes.error || '全局快捷键注册失败';
          setQuickCaptureShortcutError(errMsg);
          return { ok: false, error: errMsg };
        }
        setQuickCaptureShortcutError(null);
      }
      const res = await window.pulseNote.saveSettings(merged);
      if (!res.ok) {
        if (shortcutChanged) {
          void window.pulseNote.setGlobalQuickCaptureShortcut({
            enabled: prevSettings.globalQuickCaptureEnabled,
            shortcut: prevSettings.globalQuickCaptureShortcut
          });
        }
        const errMsg = res.error || '保存设置失败';
        showToast(`保存设置失败：${errMsg}`);
        return { ok: false, error: errMsg };
      }
      stateRef.current.settings = merged;
      setSettings(merged);
      if (res.activeDataPath) setActiveDataPath(res.activeDataPath);
      if ('launchAtLogin' in patch) {
        try {
          await window.pulseNote.setLaunchAtLogin(Boolean(patch.launchAtLogin));
        } catch {
          // Ignore autostart toggle failure so other saved settings remain intact
        }
      }
      const snapshot: WorkspaceSnapshot = {
        schemaVersion: 1,
        todos: stateRef.current.todos,
        notes: stateRef.current.notes,
        tags: stateRef.current.tags,
        customDayMarks: stateRef.current.customDayMarks,
        achievements: stateRef.current.achievements,
        ...(stateRef.current.focusSessions.length > 0
          ? { focusSessions: stateRef.current.focusSessions }
          : {}),
        ...(Object.keys(stateRef.current.purgedTodoIds).length > 0
          ? { purgedTodoIds: stateRef.current.purgedTodoIds }
          : {}),
        ...(Object.keys(stateRef.current.purgedNoteIds).length > 0
          ? { purgedNoteIds: stateRef.current.purgedNoteIds }
          : {}),
        updatedAt: new Date().toISOString()
      };
      void window.pulseNote.broadcastState({ snapshot, settings: merged });
      return { ok: true };
    },
    [showToast]
  );

  const switchStorageFolder = useCallback(
    async (
      nextFolder: string,
      extraSettingsPatch?: Partial<AppSettings>
    ): Promise<{ ok: boolean; mergedFromTarget?: boolean; activeDataPath?: string; error?: string }> => {
      const plat = window.pulseNote?.platform;
      let normalizedFolder = sanitizeFolderPathInput(nextFolder, plat);
      if (
        normalizedFolder &&
        defaultDataPathRef.current &&
        areFolderPathsEqual(normalizedFolder, defaultDataPathRef.current, plat)
      ) {
        normalizedFolder = '';
      }
      const cur = stateRef.current;

      // Flush any unsaved snapshot to the current folder first before reading/switching
      if (hasPendingSaveRef.current || saveTimerRef.current) {
        if (saveTimerRef.current) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        hasPendingSaveRef.current = false;
        if (!storageProtectedRef.current) {
          const preSnapshot: WorkspaceSnapshot = {
            schemaVersion: 1,
            todos: cur.todos,
            notes: cur.notes,
            tags: cur.tags,
            customDayMarks: cur.customDayMarks,
            achievements: cur.achievements,
            ...(cur.focusSessions.length > 0 ? { focusSessions: cur.focusSessions } : {}),
            ...(Object.keys(cur.purgedTodoIds).length > 0
              ? { purgedTodoIds: cur.purgedTodoIds }
              : {}),
            ...(Object.keys(cur.purgedNoteIds).length > 0
              ? { purgedNoteIds: cur.purgedNoteIds }
              : {}),
            updatedAt: new Date().toISOString()
          };
          await window.pulseNote.saveWorkspace(preSnapshot);
        }
      }

      let targetRead: { snapshot: WorkspaceSnapshot | null; exists: boolean; loadError?: string | null };
      try {
        targetRead = await window.pulseNote.loadWorkspaceAtFolder(normalizedFolder);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        showToast(`无法访问目标数据目录：${errMsg}`);
        return { ok: false, error: errMsg };
      }

      if (targetRead.loadError) {
        const errMsg = `目标目录数据损坏，已取消切换：${targetRead.loadError}`;
        showToast(errMsg);
        return { ok: false, error: errMsg };
      }

      const localSnapshot: WorkspaceSnapshot = {
        schemaVersion: 1,
        todos: cur.todos,
        notes: cur.notes,
        tags: cur.tags,
        customDayMarks: cur.customDayMarks,
        achievements: cur.achievements,
        ...(cur.focusSessions.length > 0 ? { focusSessions: cur.focusSessions } : {}),
        ...(Object.keys(cur.purgedTodoIds).length > 0
          ? { purgedTodoIds: cur.purgedTodoIds }
          : {}),
        ...(Object.keys(cur.purgedNoteIds).length > 0
          ? { purgedNoteIds: cur.purgedNoteIds }
          : {}),
        updatedAt: new Date().toISOString()
      };

      const finalSnapshot = targetRead.snapshot
        ? mergeSnapshots(localSnapshot, targetRead.snapshot)
        : localSnapshot;

      const prevSettings = cur.settings;
      const mergedSettings: AppSettings = {
        ...prevSettings,
        ...(extraSettingsPatch ?? {}),
        customStorageFolderPath: normalizedFolder
      };

      const saveSettingsRes = await window.pulseNote.saveSettings(mergedSettings);
      if (!saveSettingsRes.ok) {
        const errMsg = saveSettingsRes.error || '无法切换到目标存储目录';
        showToast(`更改数据目录失败：${errMsg}`);
        return { ok: false, error: errMsg };
      }
      if (normalizedFolder && saveSettingsRes.activeDataPath) {
        mergedSettings.customStorageFolderPath = saveSettingsRes.activeDataPath;
      }

      const nextTags = finalSnapshot.tags.length > 0 ? finalSnapshot.tags : DEFAULT_TAGS;
      const nextMarks = finalSnapshot.customDayMarks ?? {};
      const nextAch = finalSnapshot.achievements ?? cur.achievements;
      const nextSessions = finalSnapshot.focusSessions ?? [];
      const nextPurgedTodos = finalSnapshot.purgedTodoIds ?? {};
      const nextPurgedNotes = finalSnapshot.purgedNoteIds ?? {};
      const snapshotToPersist: WorkspaceSnapshot = {
        schemaVersion: 1,
        todos: finalSnapshot.todos,
        notes: finalSnapshot.notes,
        tags: nextTags,
        customDayMarks: nextMarks,
        achievements: nextAch,
        ...(nextSessions.length > 0 ? { focusSessions: nextSessions } : {}),
        ...(Object.keys(nextPurgedTodos).length > 0
          ? { purgedTodoIds: nextPurgedTodos }
          : {}),
        ...(Object.keys(nextPurgedNotes).length > 0
          ? { purgedNoteIds: nextPurgedNotes }
          : {}),
        updatedAt: new Date().toISOString()
      };

      const saveWsRes = await window.pulseNote.saveWorkspace(snapshotToPersist);
      if (!saveWsRes.ok) {
        // Roll back settings.json to previous folder so the app stays consistent
        await window.pulseNote.saveSettings(prevSettings);
        const errMsg = saveWsRes.error || '无法在目标目录写入工作区数据';
        showToast(`写入目标目录失败，已回滚：${errMsg}`);
        return { ok: false, error: errMsg };
      }

      storageProtectedRef.current = false;
      setStorageLoadError(null);
      skipNextSaveRef.current = true;
      stateRef.current = {
        todos: snapshotToPersist.todos,
        notes: snapshotToPersist.notes,
        tags: nextTags,
        customDayMarks: nextMarks,
        achievements: nextAch,
        focusSessions: nextSessions,
        purgedTodoIds: nextPurgedTodos,
        purgedNoteIds: nextPurgedNotes,
        settings: mergedSettings
      };
      setTodos(snapshotToPersist.todos);
      setNotes(snapshotToPersist.notes);
      setTags(nextTags);
      setCustomDayMarks(nextMarks);
      setAchievements(nextAch);
      setFocusSessions(nextSessions);
      setPurgedTodoIds(nextPurgedTodos);
      setPurgedNoteIds(nextPurgedNotes);
      setSettings(mergedSettings);
      if (saveSettingsRes.activeDataPath) setActiveDataPath(saveSettingsRes.activeDataPath);

      if (extraSettingsPatch && 'launchAtLogin' in extraSettingsPatch) {
        try {
          await window.pulseNote.setLaunchAtLogin(Boolean(extraSettingsPatch.launchAtLogin));
        } catch {
          // Ignore autostart toggle failure
        }
      }

      if (
        extraSettingsPatch &&
        ('globalQuickCaptureEnabled' in extraSettingsPatch ||
          'globalQuickCaptureShortcut' in extraSettingsPatch)
      ) {
        const scRes = await window.pulseNote.setGlobalQuickCaptureShortcut({
          enabled: mergedSettings.globalQuickCaptureEnabled,
          shortcut: mergedSettings.globalQuickCaptureShortcut
        });
        setQuickCaptureShortcutError(scRes.ok ? null : scRes.error || '全局快捷键注册失败');
      }

      void window.pulseNote.broadcastState({ snapshot: snapshotToPersist, settings: mergedSettings });
      return {
        ok: true,
        mergedFromTarget: Boolean(targetRead.snapshot),
        activeDataPath: saveSettingsRes.activeDataPath
      };
    },
    [showToast]
  );

  const applyTagGroupEdits = useCallback(
    (ops: {
      renames: Array<{ from: string; to: string }>;
      deletes: string[];
      finalGroups: string[];
    }) => {
      if (ops.renames.length === 0 && ops.deletes.length === 0) return;
      const nowISO = new Date().toISOString();
      const deleteSet = new Set(ops.deletes);
      setTags((prev) =>
        prev.map((t) => {
          if (!t.group) return t;
          let g: string | undefined = t.group;
          for (const r of ops.renames) {
            if (g === r.from) g = r.to;
          }
          if (g && deleteSet.has(g)) g = undefined;
          if (g === t.group) return t;
          return { ...t, group: g, updatedAt: nowISO };
        })
      );
    },
    []
  );

  const quitAppSafely = useCallback(async () => {
    flushPendingSave();
    await new Promise((resolve) => window.setTimeout(resolve, 80));
    await window.pulseNote.quitApp();
  }, [flushPendingSave]);

  const createTagGroup = useCallback(
    (groupName: string) => {
      const clean = groupName.trim();
      if (!clean) return;
      const existing = stateRef.current.settings.tagGroups || [];
      if (!existing.includes(clean)) {
        void updateSettings({ tagGroups: [...existing, clean] });
        showToast(`已创建标签组「${clean}」`);
      }
    },
    [updateSettings, showToast]
  );

  const renameTagGroup = useCallback(
    (oldName: string, newName: string) => {
      const clean = newName.trim();
      if (!clean || clean === oldName) return;
      const nowISO = new Date().toISOString();
      setTags((prev) =>
        prev.map((t) => (t.group === oldName ? { ...t, group: clean, updatedAt: nowISO } : t))
      );
      const nextGroups = (stateRef.current.settings.tagGroups || []).map((g) =>
        g === oldName ? clean : g
      );
      if (!nextGroups.includes(clean)) nextGroups.push(clean);
      const nextCollapsed = (stateRef.current.settings.collapsedTagGroups || []).map((g) =>
        g === oldName ? clean : g
      );
      void updateSettings({ tagGroups: [...new Set(nextGroups)], collapsedTagGroups: nextCollapsed });
      showToast(`已将标签组重命名为「${clean}」`);
    },
    [updateSettings, showToast]
  );

  const deleteTagGroup = useCallback(
    (groupName: string) => {
      const nowISO = new Date().toISOString();
      setTags((prev) =>
        prev.map((t) => (t.group === groupName ? { ...t, group: undefined, updatedAt: nowISO } : t))
      );
      const nextGroups = (stateRef.current.settings.tagGroups || []).filter((g) => g !== groupName);
      const nextCollapsed = (stateRef.current.settings.collapsedTagGroups || []).filter(
        (g) => g !== groupName
      );
      void updateSettings({ tagGroups: nextGroups, collapsedTagGroups: nextCollapsed });
      showToast(`已解散标签组「${groupName}」（组内标签保留在默认分组）`);
    },
    [updateSettings, showToast]
  );

  const toggleTagGroupCollapsed = useCallback(
    (groupName: string) => {
      const curr = stateRef.current.settings.collapsedTagGroups || [];
      const next = curr.includes(groupName)
        ? curr.filter((g) => g !== groupName)
        : [...curr, groupName];
      void updateSettings({ collapsedTagGroups: next });
    },
    [updateSettings]
  );

  // Deliver reminder alerts (desktop floating HUD + OS notification)
  const dispatchAlert = useCallback((payload: ReminderAlertPayload, s: AppSettings) => {
    if (s.playSoundOnReminder) {
      playReminderChime();
    }
    if (payload.type === 'todo') {
      const useStrong = payload.todo.reminder?.useStrongAlert ?? s.importantDefaultStrongAlert;
      void window.pulseNote.showNotification({
        title: `${PRIORITY_META[payload.todo.priority].title}提醒 · ${payload.todo.title}`,
        body: payload.todo.notes || '点击查看详情或直接标记完成',
        sound: s.playSoundOnReminder
      });
      if (useStrong) {
        void window.pulseNote.showFloatingAlert(payload);
      }
    } else if (payload.type === 'morningBriefing') {
      const yCount = payload.yesterdayUnfinished.length;
      const tCount = payload.todayTodos.length;
      void window.pulseNote.showNotification({
        title: '早安 · 轻笺每日待办简报',
        body: `昨日未完成 ${yCount} 项，今日待办 ${tCount} 项，重要待办 ${payload.importantCount} 项`,
        sound: s.playSoundOnReminder
      });
      if (s.dailyReminderUseStrongAlert) {
        void window.pulseNote.showFloatingAlert(payload);
      }
    } else if (payload.type === 'weeklySummaryPrompt') {
      void window.pulseNote.showNotification({
        title: `${payload.weekKey} 周总结提醒`,
        body: `本周已完成 ${payload.completedCount} 项任务，可一键生成周总结`,
        sound: s.playSoundOnReminder
      });
      void window.pulseNote.showFloatingAlert(payload);
    }
  }, []);

  const previewMorningBriefing = useCallback(() => {
    const now = new Date();
    const curTodos = stateRef.current.todos.filter((t) => !t.isDeleted);
    const includeYesterday = stateRef.current.settings.dailyReminderIncludeYesterdayUnfinished;
    const yesterday = includeYesterday
      ? curTodos.filter(
          (t) => t.scope === 'daily' && !t.isCompleted && isBeforeToday(new Date(t.targetDate), now)
        )
      : [];
    const today = curTodos.filter(
      (t) => t.scope === 'daily' && !t.isCompleted && dayKey(new Date(t.targetDate)) === dayKey(now)
    );
    const importantCount = curTodos.filter(
      (t) => !t.isCompleted && PRIORITY_META[t.priority].isImportant
    ).length;

    const payload: ReminderAlertPayload = {
      id: crypto.randomUUID(),
      type: 'morningBriefing',
      yesterdayUnfinished: yesterday,
      todayTodos: today,
      importantCount,
      triggeredAt: now.toISOString()
    };
    void window.pulseNote.showFloatingAlert(payload);
  }, []);

  const previewTodoAlert = useCallback((todo: TodoItem) => {
    void window.pulseNote.showFloatingAlert({
      id: crypto.randomUUID(),
      type: 'todo',
      todo,
      triggeredAt: new Date().toISOString()
    });
  }, []);

  // Reminder polling tick (main window only)
  // Driven primarily by the native Rust 5s ticker so hidden/backgrounded WebViews never miss reminders,
  // with a JS interval and focus/visibility listeners as fallback.
  useEffect(() => {
    if (!loaded || isSecondaryWindow) return;
    const tick = () => {
      const { todos: curTodos, settings: curSettings } = stateRef.current;
      const result = evaluateDueReminders(curTodos, curSettings, new Date());
      if (result.didMutate) {
        stateRef.current.todos = result.updatedTodos;
        setTodos(result.updatedTodos);
        const settingsChanged =
          result.updatedSettings.lastMorningBriefingDayKey !== curSettings.lastMorningBriefingDayKey ||
          result.updatedSettings.lastWeeklyReminderWeekKey !== curSettings.lastWeeklyReminderWeekKey;
        if (settingsChanged) {
          stateRef.current.settings = result.updatedSettings;
          void updateSettings({
            lastMorningBriefingDayKey: result.updatedSettings.lastMorningBriefingDayKey,
            lastWeeklyReminderWeekKey: result.updatedSettings.lastWeeklyReminderWeekKey
          });
        }
        persistSnapshotNow({
          todos: result.updatedTodos,
          settings: settingsChanged ? result.updatedSettings : curSettings
        });
      }
      for (const alert of result.triggered) {
        dispatchAlert(alert, curSettings);
      }
    };

    const unsubNativeTick = window.pulseNote.onReminderTick(tick);
    const onResume = () => tick();
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    const timer = window.setInterval(tick, 15_000);
    const bootTimer = window.setTimeout(tick, 3_500);
    return () => {
      unsubNativeTick();
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
      window.clearInterval(timer);
      window.clearTimeout(bootTimer);
    };
  }, [loaded, isSecondaryWindow, dispatchAlert, updateSettings, persistSnapshotNow]);

  // Listen to HUD actions & navigation events (main window only)
  useEffect(() => {
    if (isSecondaryWindow) return;
    const unsubAlert = window.pulseNote.onAlertAction((action: AlertAction) => {
      if (action.kind === 'completeTodo') {
        toggleTodoCompletion(action.todoId);
        persistSnapshotNow();
        showToast('已完成该待办');
      } else if (action.kind === 'snoozeTodo') {
        snoozeTodo(action.todoId, action.minutes);
      } else if (action.kind === 'snoozeTodoTomorrow') {
        snoozeTodoToTomorrow(action.todoId);
      } else if (action.kind === 'carryOverYesterday') {
        carryOverYesterdayTodos();
      } else if (action.kind === 'generateWeeklySummary') {
        const now = new Date();
        setSelectedWeekAnchor(startOfDay(now));
        generateSmartWeeklySummary(now);
        setPreferredWeeklyTab('summary');
        setActiveSection('weekly');
        void window.pulseNote.showMainWindow({ section: 'weekly' });
      }
    });

    const unsubNav = window.pulseNote.onNavigateMain((payload) => {
      setSearchQuery('');
      if (payload.section) {
        const valid = ['home', 'calendar', 'today', 'weekly', 'reminders', 'archive', 'notes', 'achievements'];
        if (valid.includes(payload.section)) {
          setActiveSectionRaw(payload.section as SidebarSection);
        }
      } else if (
        payload.todoId &&
        (activeSectionRef.current === 'notes' ||
          activeSectionRef.current === 'archive' ||
          activeSectionRef.current === 'achievements')
      ) {
        setActiveSectionRaw('home');
      }
      if (payload.todoId) {
        setSelectedTodoId(payload.todoId);
      } else {
        setSelectedTodoId(null);
      }
    });

    const unsubBrief = window.pulseNote.onTriggerMorningBriefing(() => {
      previewMorningBriefing();
    });

    return () => {
      unsubAlert();
      unsubNav();
      unsubBrief();
    };
  }, [
    isSecondaryWindow,
    toggleTodoCompletion,
    snoozeTodo,
    snoozeTodoToTomorrow,
    carryOverYesterdayTodos,
    generateSmartWeeklySummary,
    previewMorningBriefing,
    persistSnapshotNow,
    setActiveSection,
    showToast
  ]);

  // Typora import / export
  const importTyporaFromPicker = useCallback(
    async (mode: 'folder' | 'files') => {
      let paths: string[] = [];
      if (mode === 'folder') {
        const folder = await window.pulseNote.pickFolder('选择 Typora 周待办/周总结所在文件夹');
        if (!folder) return;
        paths = [folder];
      } else {
        paths = await window.pulseNote.pickFiles({
          title: '选择 Typora Markdown 文件',
          extensions: ['md', 'markdown', 'txt'],
          multi: true
        });
      }
      if (paths.length === 0) return;

      const res = await window.pulseNote.importTyporaPaths(paths);
      res.discoveredTags.forEach((t) => ensureTag(t));

      // Deduplicate todos by (scope, dayKey/weekKey, title)
      const existingKeys = new Set(
        stateRef.current.todos
          .filter((t) => !t.isDeleted)
          .map(
            (t) =>
              `${t.scope}::${t.scope === 'weekly' ? weekKey(new Date(t.targetDate)) : dayKey(new Date(t.targetDate))}::${t.title}`
          )
      );
      const freshTodos: TodoItem[] = [];
      let skippedDuplicates = 0;
      for (const t of res.importedTodos) {
        const key = `${t.scope}::${t.scope === 'weekly' ? weekKey(new Date(t.targetDate)) : dayKey(new Date(t.targetDate))}::${t.title}`;
        if (existingKeys.has(key)) {
          skippedDuplicates += 1;
          continue;
        }
        existingKeys.add(key);
        freshTodos.push(t);
      }

      if (freshTodos.length > 0) {
        setTodos((prev) => [...freshTodos, ...prev]);
      }

      setNotes((prev) => {
        const copy = [...prev];
        for (const incoming of res.importedNotes) {
          if (incoming.kind === 'weeklySummary' || incoming.kind === 'dailyLog') {
            const idx = copy.findIndex(
              (n) => !n.isDeleted && n.kind === incoming.kind && n.dateKey === incoming.dateKey
            );
            if (idx >= 0) {
              copy[idx] = { ...copy[idx], content: incoming.content, updatedAt: incoming.updatedAt };
              continue;
            }
          }
          copy.unshift(incoming);
        }
        return copy;
      });

      if (res.processedFiles > 0) {
        bumpAchievementCounter('typoraImportsCompleted');
      }

      const dupHint = skippedDuplicates > 0 ? `（跳过 ${skippedDuplicates} 条重复）` : '';
      showToast(
        `已解析 ${res.processedFiles} 个文件：新增 ${freshTodos.length} 条待办${dupHint}、${res.importedNotes.length} 篇总结/笔记`
      );
    },
    [ensureTag, bumpAchievementCounter, showToast]
  );

  const importGitCommitsAsTodos = useCallback(
    (commits: GitCommitItem[], options?: { includeRepoPrefix?: boolean }) => {
      if (commits.length === 0) return { added: 0, skipped: 0 };
      const existing = stateRef.current.todos;
      const freshTodos: TodoItem[] = [];
      let skipped = 0;

      for (const commit of commits) {
        if (isCommitAlreadyImported(commit, [...freshTodos, ...existing])) {
          skipped += 1;
          continue;
        }
        const todo = commitToCompletedTodo(commit, options);
        todo.tags.forEach((tag) => ensureTag(tag));
        freshTodos.push(todo);
      }

      if (freshTodos.length > 0) {
        const nextTodos = [...freshTodos, ...existing];
        stateRef.current.todos = nextTodos;
        setTodos(nextTodos);
        const dupHint = skipped > 0 ? `（跳过 ${skipped} 条重复）` : '';
        showToast(`已从 Git 导入 ${freshTodos.length} 条已完成记录${dupHint}`);
      } else if (skipped > 0) {
        showToast(`所选 ${skipped} 条 Git 提交已导入过，已自动跳过`);
      }

      return { added: freshTodos.length, skipped };
    },
    [ensureTag, showToast]
  );

  const exportWeekMarkdown = useCallback(
    async (anchorDate: Date) => {
      const wk = weekKey(anchorDate);
      const weekTodos = stateRef.current.todos.filter(
        (t) => !t.isDeleted && t.scope === 'weekly' && weekKey(new Date(t.targetDate)) === wk
      );
      const summaryNote = stateRef.current.notes.find(
        (n) => !n.isDeleted && n.kind === 'weeklySummary' && n.dateKey === wk
      );
      const res = await window.pulseNote.exportTyporaWeek({ weekKey: wk, todos: weekTodos, summaryNote });
      if (res.ok) {
        showToast(`已导出 ${wk}周待办.md${summaryNote?.content.trim() ? ` 与 ${wk}周总结.md` : ''}`);
      } else if (res.error && res.error !== '已取消导出') {
        showToast(`导出失败：${res.error}`);
      }
    },
    [showToast]
  );

  const exportAllMarkdown = useCallback(async () => {
    const snapshot: WorkspaceSnapshot = {
      schemaVersion: 1,
      todos: stateRef.current.todos,
      notes: stateRef.current.notes,
      tags: stateRef.current.tags,
      customDayMarks: stateRef.current.customDayMarks,
      achievements: stateRef.current.achievements,
      ...(stateRef.current.focusSessions.length > 0
        ? { focusSessions: stateRef.current.focusSessions }
        : {}),
      ...(Object.keys(stateRef.current.purgedTodoIds).length > 0
        ? { purgedTodoIds: stateRef.current.purgedTodoIds }
        : {}),
      ...(Object.keys(stateRef.current.purgedNoteIds).length > 0
        ? { purgedNoteIds: stateRef.current.purgedNoteIds }
        : {}),
      updatedAt: new Date().toISOString()
    };
    const res = await window.pulseNote.exportAllMarkdown({ snapshot });
    if (res.ok) {
      showToast(`已全量导出 ${res.count ?? 0} 个 Markdown 文件`);
    } else if (res.error && res.error !== '已取消导出') {
      showToast(`导出失败：${res.error}`);
    }
  }, [showToast]);

  const exportJsonBackup = useCallback(async () => {
    const cur = stateRef.current;
    const snapshot: WorkspaceSnapshot = {
      schemaVersion: 1,
      todos: cur.todos,
      notes: cur.notes,
      tags: cur.tags,
      customDayMarks: cur.customDayMarks,
      achievements: cur.achievements,
      ...(cur.focusSessions.length > 0 ? { focusSessions: cur.focusSessions } : {}),
      ...(Object.keys(cur.purgedTodoIds).length > 0
        ? { purgedTodoIds: cur.purgedTodoIds }
        : {}),
      ...(Object.keys(cur.purgedNoteIds).length > 0
        ? { purgedNoteIds: cur.purgedNoteIds }
        : {}),
      updatedAt: new Date().toISOString()
    };
    const res = await window.pulseNote.exportWorkspaceBackup(snapshot);
    if (res.ok && res.filePath) {
      showToast(`已导出完整 JSON 快照备份：${res.filePath}`);
    } else if (!res.cancelled && res.error) {
      showToast(`导出备份失败：${res.error}`);
    }
  }, [showToast]);

  const importJsonBackup = useCallback(
    async (mode: 'merge' | 'replace') => {
      const picked = await window.pulseNote.pickAndReadWorkspaceBackup();
      if (picked.cancelled) return;
      if (!picked.ok || !picked.snapshot) {
        showToast(picked.error || '读取备份文件失败');
        return;
      }

      const info = summarizeBackupSnapshot(picked.snapshot);
      const timeText = (() => {
        const d = new Date(info.updatedAt);
        return Number.isNaN(d.getTime()) ? info.updatedAt : d.toLocaleString('zh-CN');
      })();

      const isReplace = mode === 'replace';
      const confirmed = await requestConfirm({
        title: isReplace ? '确认覆盖恢复 JSON 快照？' : '确认从 JSON 快照合并恢复？',
        description: `备份包含 ${info.todoCount} 条待办（已完成 ${info.completedCount} 条）、${info.noteCount} 篇日志/周报/便签、${info.tagCount} 个标签${
          info.focusCount > 0 ? `、${info.focusCount} 条专注记录` : ''
        }（快照时间：${timeText}）。\n\n${
          isReplace
            ? '覆盖恢复将以备份快照替换当前工作区（恢复前系统会自动刷新本地备份）。'
            : '合并恢复会保留你当前全部未冲突数据，并将备份中缺失或更新的记录无损并入。'
        }`,
        confirmLabel: isReplace ? '确认覆盖恢复' : '确认合并恢复',
        danger: isReplace
      });
      if (!confirmed) return;

      const cur = stateRef.current;
      const currentSnapshot: WorkspaceSnapshot = {
        schemaVersion: 1,
        todos: cur.todos,
        notes: cur.notes,
        tags: cur.tags,
        customDayMarks: cur.customDayMarks,
        achievements: cur.achievements,
        ...(cur.focusSessions.length > 0 ? { focusSessions: cur.focusSessions } : {}),
        ...(Object.keys(cur.purgedTodoIds).length > 0
          ? { purgedTodoIds: cur.purgedTodoIds }
          : {}),
        ...(Object.keys(cur.purgedNoteIds).length > 0
          ? { purgedNoteIds: cur.purgedNoteIds }
          : {}),
        updatedAt: new Date().toISOString()
      };

      if (isReplace) {
        // Flush current workspace to disk first so rolling backup preserves pre-restore data
        persistSnapshotNow();
      }

      const nextSnapshot = applyBackupSnapshot(currentSnapshot, picked.snapshot, mode);
      const nextTags = nextSnapshot.tags.length > 0 ? nextSnapshot.tags : DEFAULT_TAGS;
      const nextMarks = nextSnapshot.customDayMarks ?? {};
      const nextAch = nextSnapshot.achievements ?? cur.achievements;
      const nextSessions = nextSnapshot.focusSessions ?? [];
      const nextPurgedTodos = nextSnapshot.purgedTodoIds ?? {};
      const nextPurgedNotes = nextSnapshot.purgedNoteIds ?? {};

      storageProtectedRef.current = false;
      setStorageLoadError(null);
      stateRef.current = {
        ...cur,
        todos: nextSnapshot.todos,
        notes: nextSnapshot.notes,
        tags: nextTags,
        customDayMarks: nextMarks,
        achievements: nextAch,
        focusSessions: nextSessions,
        purgedTodoIds: nextPurgedTodos,
        purgedNoteIds: nextPurgedNotes
      };
      setTodos(nextSnapshot.todos);
      setNotes(nextSnapshot.notes);
      setTags(nextTags);
      setCustomDayMarks(nextMarks);
      setAchievements(nextAch);
      setFocusSessions(nextSessions);
      setPurgedTodoIds(nextPurgedTodos);
      setPurgedNoteIds(nextPurgedNotes);
      persistSnapshotNow({
        todos: nextSnapshot.todos,
        notes: nextSnapshot.notes,
        tags: nextTags,
        customDayMarks: nextMarks,
        achievements: nextAch,
        focusSessions: nextSessions,
        purgedTodoIds: nextPurgedTodos,
        purgedNoteIds: nextPurgedNotes
      });

      const finalInfo = summarizeBackupSnapshot(nextSnapshot);
      showToast(
        isReplace
          ? `已覆盖恢复快照（${finalInfo.todoCount} 条待办 · ${finalInfo.noteCount} 篇笔记）`
          : `已合并恢复快照（当前共 ${finalInfo.todoCount} 条待办 · ${finalInfo.noteCount} 篇笔记）`
      );
    },
    [requestConfirm, persistSnapshotNow, showToast]
  );

  const completeOnboarding = useCallback(async () => {
    setOnboardingOpen(false);
    if (!stateRef.current.settings.onboardingCompleted) {
      await updateSettings({ onboardingCompleted: true });
    }
  }, [updateSettings]);

  // WebDAV Sync
  const triggerWebDAVSync = useCallback(
    async (silent = false) => {
      if (syncInFlightRef.current) {
        if (!silent) showToast('正在同步中，请稍候...');
        return;
      }
      const curSettings = stateRef.current.settings;
      if (!curSettings.webDAVEnabled) {
        if (!silent) showToast('请先在设置中启用并配置坚果云 WebDAV 同步');
        return;
      }
      syncInFlightRef.current = true;
      setIsSyncing(true);
      setSyncStatusText('正在同步...');
      try {
        const snapshot: WorkspaceSnapshot = {
          schemaVersion: 1,
          todos: stateRef.current.todos,
          notes: stateRef.current.notes,
          tags: stateRef.current.tags,
          customDayMarks: stateRef.current.customDayMarks,
          achievements: stateRef.current.achievements,
          ...(stateRef.current.focusSessions.length > 0
            ? { focusSessions: stateRef.current.focusSessions }
            : {}),
          ...(Object.keys(stateRef.current.purgedTodoIds).length > 0
            ? { purgedTodoIds: stateRef.current.purgedTodoIds }
            : {}),
          ...(Object.keys(stateRef.current.purgedNoteIds).length > 0
            ? { purgedNoteIds: stateRef.current.purgedNoteIds }
            : {}),
          updatedAt: new Date().toISOString()
        };
        const res = await window.pulseNote.webdavSync({ snapshot, settings: curSettings });
        if (res.ok && res.merged) {
          // Re-merge with latest in-memory state so edits made while HTTP sync was in flight are never lost
          const liveNow = stateRef.current;
          const liveSnapshot: WorkspaceSnapshot = {
            schemaVersion: 1,
            todos: liveNow.todos,
            notes: liveNow.notes,
            tags: liveNow.tags,
            customDayMarks: liveNow.customDayMarks,
            achievements: liveNow.achievements,
            ...(liveNow.focusSessions.length > 0 ? { focusSessions: liveNow.focusSessions } : {}),
            ...(Object.keys(liveNow.purgedTodoIds).length > 0
              ? { purgedTodoIds: liveNow.purgedTodoIds }
              : {}),
            ...(Object.keys(liveNow.purgedNoteIds).length > 0
              ? { purgedNoteIds: liveNow.purgedNoteIds }
              : {}),
            updatedAt: new Date().toISOString()
          };
          const reconciled = mergeSnapshots(liveSnapshot, res.merged);
          const nextPurgedTodos = reconciled.purgedTodoIds ?? {};
          const nextPurgedNotes = reconciled.purgedNoteIds ?? {};
          stateRef.current = {
            ...liveNow,
            todos: reconciled.todos,
            notes: reconciled.notes,
            tags: reconciled.tags.length > 0 ? reconciled.tags : DEFAULT_TAGS,
            customDayMarks: reconciled.customDayMarks ?? {},
            achievements: reconciled.achievements ?? liveNow.achievements,
            focusSessions: reconciled.focusSessions ?? [],
            purgedTodoIds: nextPurgedTodos,
            purgedNoteIds: nextPurgedNotes
          };
          setTodos(reconciled.todos);
          setNotes(reconciled.notes);
          setTags(reconciled.tags.length > 0 ? reconciled.tags : DEFAULT_TAGS);
          setCustomDayMarks(reconciled.customDayMarks ?? {});
          if (reconciled.achievements) {
            setAchievements(reconciled.achievements);
          }
          setFocusSessions(reconciled.focusSessions ?? []);
          setPurgedTodoIds(nextPurgedTodos);
          setPurgedNoteIds(nextPurgedNotes);
          const hhmm = new Date().toTimeString().slice(0, 5);
          setSyncStatusText(`上次同步 ${hhmm}`);
          if (!silent) showToast(res.message);
        } else {
          setSyncStatusText('同步失败');
          if (!silent) showToast(res.message);
        }
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
    },
    [showToast]
  );

  // Auto-sync interval (main window only)
  useEffect(() => {
    if (!loaded || isSecondaryWindow || !settings.webDAVEnabled || settings.webDAVAutoSyncMinutes <= 0) {
      return;
    }
    const ms = Math.max(1, settings.webDAVAutoSyncMinutes) * 60_000;
    const timer = window.setInterval(() => {
      void triggerWebDAVSync(true);
    }, ms);
    return () => window.clearInterval(timer);
  }, [loaded, isSecondaryWindow, settings.webDAVEnabled, settings.webDAVAutoSyncMinutes, triggerWebDAVSync]);

  // Sorting & Analytics helpers
  const sortTodosForDashboard = useCallback((items: TodoItem[], ref: Date = new Date()) => {
    return [...items].sort((a, b) => {
      if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
      const ua = getDeadlineUrgency(a, ref);
      const ub = getDeadlineUrgency(b, ref);
      const wa = ua ? DEADLINE_URGENCY_META[ua].weight + 1 : 0;
      const wb = ub ? DEADLINE_URGENCY_META[ub].weight + 1 : 0;
      if (wa !== wb) return wb - wa;
      if (a.priority !== b.priority) return b.priority - a.priority;
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.dueDate) return -1;
      if (b.dueDate) return 1;
      return a.createdAt.localeCompare(b.createdAt);
    });
  }, []);

  const archiveWeeks: ArchiveWeekInfo[] = useMemo(() => {
    const weekSet = new Set<string>([thisWeekKeyStr]);
    for (const t of activeTodos) weekSet.add(weekKey(new Date(t.targetDate)));
    for (const n of activeNotes) {
      if (n.kind === 'weeklySummary' && /^\d{8}$/.test(n.dateKey)) weekSet.add(n.dateKey);
    }

    return [...weekSet]
      .sort((a, b) => b.localeCompare(a))
      .map((wk) => {
        const anchor = parseCompactDate(wk) ?? todayRefDate;
        const wTodos = activeTodos.filter((t) => weekKey(new Date(t.targetDate)) === wk);
        const weeklyList = wTodos.filter((t) => t.scope === 'weekly');
        const dailyList = wTodos.filter((t) => t.scope === 'daily');
        const summary = activeNotes.find((n) => n.kind === 'weeklySummary' && n.dateKey === wk);
        const preview = (summary?.content ?? '')
          .split(/\r?\n/)
          .map((l) => l.replace(/^#+\s*/, '').trim())
          .filter(Boolean)
          .slice(0, 2)
          .join(' · ');

        return {
          weekKey: wk,
          anchorDate: anchor.toISOString(),
          weekTitle: weekDisplayTitle(anchor),
          rangeText: weekRangeText(anchor),
          weeklyTodoTotal: weeklyList.length,
          weeklyTodoCompleted: weeklyList.filter((t) => t.isCompleted).length,
          dailyTodoTotal: dailyList.length,
          dailyTodoCompleted: dailyList.filter((t) => t.isCompleted).length,
          hasSummary: Boolean(summary && summary.content.trim().length > 0),
          summaryPreview: preview
        };
      });
  }, [activeTodos, activeNotes, thisWeekKeyStr, todayRefDate]);

  const dayActivityFor = useCallback(
    (date: Date): DayActivitySummary => {
      const dk = dayKey(date);
      const completedTodos = activeTodos.filter((t) => {
        if (!t.isCompleted) return false;
        const doneDate = t.completedAt ? new Date(t.completedAt) : new Date(t.targetDate);
        return isSameDay(doneDate, date);
      });
      const pendingTodos = activeTodos.filter(
        (t) => !t.isCompleted && t.scope === 'daily' && isSameDay(new Date(t.targetDate), date)
      );
      const dueTodos = activeTodos.filter(
        (t) => !t.isCompleted && t.dueDate && isSameDay(new Date(t.dueDate), date)
      );
      const dailyLog = activeNotes.find((n) => n.kind === 'dailyLog' && n.dateKey === dk);
      const hasLogContent = Boolean(dailyLog && dailyLog.content.trim().length > 0);
      return {
        date,
        dayKey: dk,
        completedTodos,
        pendingTodos,
        dueTodos,
        dailyLog,
        hasLogContent,
        hasAnyActivity:
          completedTodos.length > 0 || pendingTodos.length > 0 || dueTodos.length > 0 || hasLogContent
      };
    },
    [activeTodos, activeNotes]
  );

  const monthActivityFor = useCallback(
    (monthDate: Date): MonthActivitySummary => {
      const mStart = startOfMonth(monthDate);
      const grid = monthGridDays(monthDate);
      const daySummaries: Record<string, DayActivitySummary> = {};
      let totalCompletedCount = 0;
      let totalPendingCount = 0;
      let loggedDaysCount = 0;
      const monthWeekKeys = new Set<string>();

      for (const d of grid) {
        const s = dayActivityFor(d);
        daySummaries[s.dayKey] = s;
        if (d.getMonth() === mStart.getMonth() && d.getFullYear() === mStart.getFullYear()) {
          totalCompletedCount += s.completedTodos.length;
          totalPendingCount += s.pendingTodos.length;
          if (s.hasLogContent) loggedDaysCount += 1;
          monthWeekKeys.add(weekKey(d));
        }
      }

      const weeklySummariesCount = activeNotes.filter(
        (n) => n.kind === 'weeklySummary' && monthWeekKeys.has(n.dateKey) && n.content.trim().length > 0
      ).length;

      return {
        monthStart: mStart,
        totalCompletedCount,
        totalPendingCount,
        loggedDaysCount,
        weeklySummariesCount,
        daySummaries
      };
    },
    [dayActivityFor, activeNotes]
  );

  const weeklyProgressMap = useMemo(() => {
    const map = new Map<string, { completed: number; total: number; children: TodoItem[] }>();
    for (const t of activeTodos) {
      const pid = t.parentWeeklyTodoID;
      if (!pid) continue;
      let bucket = map.get(pid);
      if (!bucket) {
        bucket = { completed: 0, total: 0, children: [] };
        map.set(pid, bucket);
      }
      bucket.children.push(t);
      bucket.total += 1;
      if (t.isCompleted) bucket.completed += 1;
    }
    return map;
  }, [activeTodos]);

  const weeklyProgressFor = useCallback(
    (weeklyTodoId: string) =>
      weeklyProgressMap.get(weeklyTodoId) ?? { completed: 0, total: 0, children: [] },
    [weeklyProgressMap]
  );

  const achievementOverview = useMemo(
    () =>
      buildAchievementOverview({
        state: achievements,
        todos,
        notes,
        tags,
        customDayMarks,
        referenceDate: todayRefDate
      }),
    [achievements, todos, notes, tags, customDayMarks, todayRefDate]
  );

  // ===== Pomodoro & Stopwatch Focus Timer (wall-clock accurate across window sleep) =====
  const [focusTimer, setFocusTimer] = useState<FocusTimerState>({
    phase: 'idle',
    isRunning: false,
    todoId: null,
    todoTitle: '自由专注',
    targetSeconds: 25 * 60,
    elapsedSeconds: 0,
    completedPomodorosInCycle: 0,
    startedAtISO: null
  });
  const focusTimerRef = useRef<FocusTimerState>(focusTimer);
  focusTimerRef.current = focusTimer;
  const focusRunningStartMsRef = useRef<number | null>(null);
  const focusAccumulatedMsRef = useRef<number>(0);

  const recordCompletedFocusSession = useCallback(
    (params: {
      todoId: string | null;
      todoTitle: string;
      startedAtISO: string;
      durationMinutes: number;
      mode: 'pomodoro' | 'stopwatch';
      completed: boolean;
    }) => {
      if (params.durationMinutes < 1) return;
      const nowISO = new Date().toISOString();
      const linkedTodo = params.todoId
        ? stateRef.current.todos.find((t) => t.id === params.todoId && !t.isDeleted)
        : undefined;
      const session: FocusSession = {
        id: crypto.randomUUID(),
        todoId: linkedTodo ? linkedTodo.id : null,
        todoTitle: linkedTodo ? linkedTodo.title : params.todoTitle || '自由专注',
        tags: linkedTodo ? [...linkedTodo.tags] : [],
        startedAt: params.startedAtISO,
        endedAt: nowISO,
        durationMinutes: params.durationMinutes,
        mode: params.mode,
        completed: params.completed
      };

      const nextSessions = [session, ...stateRef.current.focusSessions];
      stateRef.current.focusSessions = nextSessions;
      setFocusSessions(nextSessions);

      if (linkedTodo) {
        const nextTodos = stateRef.current.todos.map((t) => {
          if (t.id !== linkedTodo.id) return t;
          return {
            ...t,
            focusMinutes: (t.focusMinutes ?? 0) + params.durationMinutes,
            pomodoroCount:
              (t.pomodoroCount ?? 0) + (params.mode === 'pomodoro' && params.completed ? 1 : 0),
            updatedAt: nowISO
          };
        });
        stateRef.current.todos = nextTodos;
        setTodos(nextTodos);
      }
    },
    []
  );

  const startFocusBreak = useCallback(
    (kind?: 'shortBreak' | 'longBreak') => {
      const s = stateRef.current.settings;
      const prev = focusTimerRef.current;
      const resolvedKind: 'shortBreak' | 'longBreak' =
        kind ??
        (prev.completedPomodorosInCycle > 0 &&
        prev.completedPomodorosInCycle % Math.max(2, s.pomodoroLongBreakInterval) === 0
          ? 'longBreak'
          : 'shortBreak');
      const mins =
        resolvedKind === 'longBreak'
          ? s.pomodoroLongBreakMinutes
          : s.pomodoroShortBreakMinutes;
      const nowMs = Date.now();
      focusRunningStartMsRef.current = nowMs;
      focusAccumulatedMsRef.current = 0;
      setFocusTimer((curr) => ({
        ...curr,
        phase: resolvedKind,
        isRunning: true,
        targetSeconds: Math.max(60, mins * 60),
        elapsedSeconds: 0,
        startedAtISO: new Date(nowMs).toISOString()
      }));
    },
    []
  );

  const startFocusOnTodo = useCallback(
    (
      todo: TodoItem | null,
      options?: { mode?: 'pomodoro' | 'stopwatch'; minutes?: number }
    ) => {
      const s = stateRef.current.settings;
      const mode = options?.mode ?? 'pomodoro';
      const mins = options?.minutes ?? s.pomodoroWorkMinutes ?? 25;
      const nowMs = Date.now();
      focusRunningStartMsRef.current = nowMs;
      focusAccumulatedMsRef.current = 0;

      const phase: FocusTimerPhase = mode === 'stopwatch' ? 'stopwatch' : 'work';
      const nextState: FocusTimerState = {
        phase,
        isRunning: true,
        todoId: todo ? todo.id : null,
        todoTitle: todo ? todo.title : '自由专注',
        targetSeconds: phase === 'work' ? Math.max(60, Math.round(mins) * 60) : 0,
        elapsedSeconds: 0,
        completedPomodorosInCycle: focusTimerRef.current.completedPomodorosInCycle,
        startedAtISO: new Date(nowMs).toISOString()
      };
      focusTimerRef.current = nextState;
      setFocusTimer(nextState);
    },
    []
  );

  const pauseFocusTimer = useCallback(() => {
    const cur = focusTimerRef.current;
    if (!cur.isRunning || cur.phase === 'idle') return;
    const nowMs = Date.now();
    if (focusRunningStartMsRef.current !== null) {
      focusAccumulatedMsRef.current += Math.max(0, nowMs - focusRunningStartMsRef.current);
      focusRunningStartMsRef.current = null;
    }
    const elapsed = Math.floor(focusAccumulatedMsRef.current / 1000);
    setFocusTimer((prev) => ({ ...prev, isRunning: false, elapsedSeconds: elapsed }));
  }, []);

  const resumeFocusTimer = useCallback(() => {
    const cur = focusTimerRef.current;
    if (cur.isRunning || cur.phase === 'idle') return;
    focusRunningStartMsRef.current = Date.now();
    setFocusTimer((prev) => ({ ...prev, isRunning: true }));
  }, []);

  const discardFocusTimer = useCallback(() => {
    focusRunningStartMsRef.current = null;
    focusAccumulatedMsRef.current = 0;
    setFocusTimer((prev) => ({
      ...prev,
      phase: 'idle',
      isRunning: false,
      elapsedSeconds: 0,
      startedAtISO: null
    }));
  }, []);

  const completeFocusSessionNow = useCallback(() => {
    const cur = focusTimerRef.current;
    if (cur.phase === 'idle') return;
    const nowMs = Date.now();
    const elapsed = computeElapsedFocusSeconds(
      focusRunningStartMsRef.current,
      focusAccumulatedMsRef.current,
      nowMs
    );
    focusRunningStartMsRef.current = null;
    focusAccumulatedMsRef.current = 0;

    if (cur.phase === 'shortBreak' || cur.phase === 'longBreak') {
      setFocusTimer((prev) => ({
        ...prev,
        phase: 'idle',
        isRunning: false,
        elapsedSeconds: 0,
        startedAtISO: null
      }));
      showToast('已结束休息，可随时开始下一轮专注');
      return;
    }

    const recordedMinutes = computeRecordableFocusMinutes(elapsed);
    const isFullPomodoro = cur.phase === 'work' && elapsed >= cur.targetSeconds;

    if (recordedMinutes >= 1) {
      recordCompletedFocusSession({
        todoId: cur.todoId,
        todoTitle: cur.todoTitle,
        startedAtISO: cur.startedAtISO ?? new Date(nowMs - elapsed * 1000).toISOString(),
        durationMinutes: recordedMinutes,
        mode: cur.phase === 'stopwatch' ? 'stopwatch' : 'pomodoro',
        completed: cur.phase === 'stopwatch' ? true : isFullPomodoro
      });
      showToast(`已记录专注 ${formatFocusMinutes(recordedMinutes)}（${cur.todoTitle}）`);
    } else {
      showToast('本次专注不足 1 分钟，未计入统计');
    }

    setFocusTimer((prev) => ({
      ...prev,
      phase: 'idle',
      isRunning: false,
      elapsedSeconds: 0,
      startedAtISO: null,
      completedPomodorosInCycle:
        isFullPomodoro ? prev.completedPomodorosInCycle + 1 : prev.completedPomodorosInCycle
    }));
  }, [recordCompletedFocusSession, showToast]);

  const bindFocusTodo = useCallback((todo: TodoItem | null) => {
    setFocusTimer((prev) => ({
      ...prev,
      todoId: todo ? todo.id : null,
      todoTitle: todo ? todo.title : '自由专注'
    }));
  }, []);

  const deleteFocusSession = useCallback(
    (sessionId: string) => {
      const target = stateRef.current.focusSessions.find((s) => s.id === sessionId && !s.isDeleted);
      if (!target) return;
      const nowISO = new Date().toISOString();
      const nextSessions = stateRef.current.focusSessions.map((s) =>
        s.id === sessionId ? { ...s, isDeleted: true, endedAt: nowISO } : s
      );
      stateRef.current.focusSessions = nextSessions;
      setFocusSessions(nextSessions);

      if (target.todoId) {
        const nextTodos = stateRef.current.todos.map((t) => {
          if (t.id !== target.todoId) return t;
          const nextMins = Math.max(0, (t.focusMinutes ?? 0) - target.durationMinutes);
          const nextPoms = Math.max(
            0,
            (t.pomodoroCount ?? 0) - (target.mode === 'pomodoro' && target.completed ? 1 : 0)
          );
          return {
            ...t,
            focusMinutes: nextMins > 0 ? nextMins : undefined,
            pomodoroCount: nextPoms > 0 ? nextPoms : undefined,
            updatedAt: nowISO
          };
        });
        stateRef.current.todos = nextTodos;
        setTodos(nextTodos);
      }
      showToast('已删除该条专注记录');
    },
    [showToast]
  );

  // Live focus ticker (500ms interval, wall-clock drift-proof)
  useEffect(() => {
    if (!focusTimer.isRunning || focusTimer.phase === 'idle') return;

    const tick = () => {
      const cur = focusTimerRef.current;
      if (!cur.isRunning || cur.phase === 'idle') return;
      const nowMs = Date.now();
      const elapsed = computeElapsedFocusSeconds(
        focusRunningStartMsRef.current,
        focusAccumulatedMsRef.current,
        nowMs
      );

      if (cur.phase === 'stopwatch') {
        if (elapsed !== cur.elapsedSeconds) {
          setFocusTimer((prev) => ({ ...prev, elapsedSeconds: elapsed }));
        }
        return;
      }

      if (elapsed >= cur.targetSeconds) {
        focusRunningStartMsRef.current = null;
        focusAccumulatedMsRef.current = 0;
        const s = stateRef.current.settings;

        if (cur.phase === 'work') {
          const durationMinutes = Math.max(1, Math.round(cur.targetSeconds / 60));
          recordCompletedFocusSession({
            todoId: cur.todoId,
            todoTitle: cur.todoTitle,
            startedAtISO: cur.startedAtISO ?? new Date(nowMs - cur.targetSeconds * 1000).toISOString(),
            durationMinutes,
            mode: 'pomodoro',
            completed: true
          });

          const nextCycle = cur.completedPomodorosInCycle + 1;
          const isLongBreak = nextCycle % Math.max(2, s.pomodoroLongBreakInterval) === 0;
          const breakKind: 'shortBreak' | 'longBreak' = isLongBreak ? 'longBreak' : 'shortBreak';
          const breakMins = isLongBreak
            ? s.pomodoroLongBreakMinutes
            : s.pomodoroShortBreakMinutes;

          if (s.playSoundOnReminder) {
            playFocusCompleteChime();
          }
          void window.pulseNote.showNotification({
            title: `🍅 番茄专注完成（${durationMinutes} 分钟）`,
            body: `已完成「${cur.todoTitle}」一轮专注，建议休息 ${breakMins} 分钟`,
            sound: s.playSoundOnReminder
          });

          if (s.pomodoroAutoStartBreak) {
            const breakStartMs = Date.now();
            focusRunningStartMsRef.current = breakStartMs;
            focusAccumulatedMsRef.current = 0;
            const autoState: FocusTimerState = {
              ...cur,
              phase: breakKind,
              isRunning: true,
              targetSeconds: Math.max(60, breakMins * 60),
              elapsedSeconds: 0,
              completedPomodorosInCycle: nextCycle,
              startedAtISO: new Date(breakStartMs).toISOString()
            };
            focusTimerRef.current = autoState;
            setFocusTimer(autoState);
            showToast(`🍅 完成 ${durationMinutes} 分钟专注！已自动进入 ${breakMins} 分钟休息`);
          } else {
            const idleState: FocusTimerState = {
              ...cur,
              phase: 'idle',
              isRunning: false,
              elapsedSeconds: 0,
              completedPomodorosInCycle: nextCycle,
              startedAtISO: null
            };
            focusTimerRef.current = idleState;
            setFocusTimer(idleState);
            showToast(`🍅 完成 ${durationMinutes} 分钟专注（${cur.todoTitle}）`, {
              label: `开始${isLongBreak ? '长' : '短'}休 (${breakMins}m)`,
              onClick: () => startFocusBreak(breakKind)
            });
          }
        } else {
          // Break finished
          if (s.playSoundOnReminder) {
            playReminderChime();
          }
          void window.pulseNote.showNotification({
            title: '休息结束 · 准备回到节奏',
            body: '精力已恢复，点击开始下一轮番茄专注',
            sound: s.playSoundOnReminder
          });
          const idleState: FocusTimerState = {
            ...cur,
            phase: 'idle',
            isRunning: false,
            elapsedSeconds: 0,
            startedAtISO: null
          };
          focusTimerRef.current = idleState;
          setFocusTimer(idleState);
          const prevTodo = cur.todoId
            ? stateRef.current.todos.find((t) => t.id === cur.todoId && !t.isDeleted) ?? null
            : null;
          showToast('休息结束，继续保持高效节奏！', {
            label: '开始下一轮专注',
            onClick: () => startFocusOnTodo(prevTodo)
          });
        }
      } else if (elapsed !== cur.elapsedSeconds) {
        setFocusTimer((prev) => ({ ...prev, elapsedSeconds: elapsed }));
      }
    };

    const timer = window.setInterval(tick, 500);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [
    focusTimer.isRunning,
    focusTimer.phase,
    recordCompletedFocusSession,
    startFocusBreak,
    startFocusOnTodo,
    showToast
  ]);

  const value: AppContextValue = {
    loaded,
    clockNow,
    storageLoadError,
    dismissStorageLoadError,
    todos,
    notes,
    tags,
    customDayMarks,
    setCustomDayMark,
    settings,
    activeDataPath,
    defaultDataPath,
    activeSection,
    setActiveSection,
    selectedTodoId,
    setSelectedTodoId,
    selectedNoteId,
    setSelectedNoteId,
    preferredWeeklyTab,
    setPreferredWeeklyTab,
    openNote,
    selectedDay,
    setSelectedDay,
    selectedWeekAnchor,
    setSelectedWeekAnchor,
    searchQuery,
    setSearchQuery,
    settingsOpen,
    setSettingsOpen,
    settingsInitialTab,
    openSettingsTab,
    onboardingOpen,
    setOnboardingOpen,
    completeOnboarding,
    appVersion,
    updateInfo,
    checkingUpdate,
    updateDownload,
    updateBannerDismissed,
    checkForUpdates,
    downloadAvailableUpdate,
    cancelUpdateDownload,
    installDownloadedUpdate,
    dismissUpdateBanner,
    toastMessage,
    toastAction,
    showToast,
    confirmDialog,
    requestConfirm,
    resolveConfirm,
    syncStatusText,
    isSyncing,
    activeTodos,
    activeNotes,
    activeTags,
    deletedTodos,
    deletedNotes,
    todoById,
    tagByName,
    yesterdayUnfinishedTodos,
    todayPendingCount,
    thisWeekPendingCount,
    importantPendingCount,
    homePendingCount,
    addTodo,
    toggleTodoCompletion,
    updateTodo,
    addTodoSubtask,
    toggleTodoSubtask,
    updateTodoSubtaskTitle,
    deleteTodoSubtask,
    deleteTodo,
    restoreTodo,
    permanentlyDeleteTodo,
    snoozeTodo,
    snoozeTodoToTomorrow,
    carryOverYesterdayTodos,
    rolloverWeekUnfinishedToNextWeek,
    setDueDatePreReminder,
    dailyLogFor,
    upsertDailyLog,
    weeklySummaryFor,
    upsertWeeklySummary,
    generateSmartWeeklySummary,
    polishReportWithAI,
    saveReportAsQuickNote,
    addQuickNote,
    updateNote,
    deleteNote,
    restoreNote,
    permanentlyDeleteNote,
    emptyTrash,
    undoLastDelete,
    ensureTag,
    updateTagColor,
    updateTagGroup,
    deleteTag,
    allTagGroups,
    createTagGroup,
    renameTagGroup,
    deleteTagGroup,
    toggleTagGroupCollapsed,
    updateSettings,
    switchStorageFolder,
    applyTagGroupEdits,
    flushPendingSave,
    quickCaptureShortcutError,
    quitAppSafely,
    importTyporaFromPicker,
    importGitCommitsAsTodos,
    exportWeekMarkdown,
    exportAllMarkdown,
    exportJsonBackup,
    importJsonBackup,
    triggerWebDAVSync,
    previewMorningBriefing,
    previewTodoAlert,
    sortTodosForDashboard,
    archiveWeeks,
    dayActivityFor,
    monthActivityFor,
    weeklyProgressFor,
    achievementState: achievements,
    achievementOverview,
    activeUnlockNotice,
    dismissUnlockNotice,
    togglePinAchievement,
    markAllAchievementsSeen,
    focusSessions,
    activeFocusSessions,
    todayFocusSummary,
    focusTimer,
    startFocusOnTodo,
    startFocusBreak,
    pauseFocusTimer,
    resumeFocusTimer,
    completeFocusSessionNow,
    discardFocusTimer,
    bindFocusTodo,
    deleteFocusSession
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
