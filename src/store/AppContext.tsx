import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppSettings,
  ArchiveWeekInfo,
  CustomDayMark,
  DEFAULT_TAGS,
  DayActivitySummary,
  MonthActivitySummary,
  PRIORITY_META,
  PriorityLevel,
  ReminderAlertPayload,
  ReminderConfig,
  RepeatRule,
  TagItem,
  TaskScope,
  TodoItem,
  WorkNote,
  WorkspaceSnapshot,
  defaultSettings
} from '../shared/types';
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
  startOfDay,
  startOfMonth,
  tomorrowMorning,
  weekDisplayTitle,
  weekKey,
  weekRangeText
} from '../shared/dateHelpers';
import { DEADLINE_URGENCY_META } from '../shared/types';
import { evaluateDueReminders } from '../shared/reminderEngine';
import { generateWeeklySummary } from '../shared/summary';
import { AlertAction } from '../shared/ipc';
import { UpdateCheckResult, UpdateDownloadProgress } from '../shared/semver';

export type SettingsTabId = 'reminders' | 'views' | 'sync' | 'typora' | 'appearance' | 'about';

export type SidebarSection =
  | 'home'
  | 'calendar'
  | 'today'
  | 'weekly'
  | 'reminders'
  | 'archive'
  | 'notes'
  | { kind: 'tag'; name: string };

interface AppContextValue {
  loaded: boolean;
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
  showToast: (msg: string) => void;
  syncStatusText: string;
  isSyncing: boolean;

  activeTodos: TodoItem[];
  activeNotes: WorkNote[];
  activeTags: TagItem[];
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
  }) => TodoItem;
  toggleTodoCompletion: (id: string) => void;
  updateTodo: (id: string, patch: Partial<TodoItem>) => void;
  deleteTodo: (id: string) => void;
  snoozeTodo: (id: string, minutes: number) => void;
  snoozeTodoToTomorrow: (id: string) => void;
  carryOverYesterdayTodos: () => number;
  rolloverWeekUnfinishedToNextWeek: (fromAnchor: Date) => number;
  setDueDatePreReminder: (id: string, minutesBefore: number) => void;

  dailyLogFor: (date: Date) => WorkNote | undefined;
  upsertDailyLog: (date: Date, content: string) => void;
  weeklySummaryFor: (wk: string) => WorkNote | undefined;
  upsertWeeklySummary: (wk: string, content: string) => void;
  generateSmartWeeklySummary: (anchorDate: Date) => string;
  addQuickNote: (title: string, tags?: string[]) => WorkNote;
  updateNote: (id: string, patch: Partial<WorkNote>) => void;
  deleteNote: (id: string) => void;

  ensureTag: (name: string, colorHex?: string, group?: string) => void;
  updateTagColor: (name: string, colorHex: string) => void;
  updateTagGroup: (name: string, group?: string) => void;
  deleteTag: (name: string) => void;

  allTagGroups: string[];
  createTagGroup: (groupName: string) => void;
  renameTagGroup: (oldName: string, newName: string) => void;
  deleteTagGroup: (groupName: string) => void;
  toggleTagGroupCollapsed: (groupName: string) => void;

  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  importTyporaFromPicker: (mode: 'folder' | 'files') => Promise<void>;
  exportWeekMarkdown: (anchorDate: Date) => Promise<void>;
  exportAllMarkdown: () => Promise<void>;
  triggerWebDAVSync: (silent?: boolean) => Promise<void>;
  previewMorningBriefing: () => void;
  previewTodoAlert: (todo: TodoItem) => void;

  sortTodosForDashboard: (items: TodoItem[], ref?: Date) => TodoItem[];
  archiveWeeks: ArchiveWeekInfo[];
  dayActivityFor: (date: Date) => DayActivitySummary;
  monthActivityFor: (monthDate: Date) => MonthActivitySummary;
  weeklyProgressFor: (weeklyTodoId: string) => { completed: number; total: number; children: TodoItem[] };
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
    updatedAt: nowISO
  };
}

export const AppProvider: React.FC<{ isSecondaryWindow?: boolean; children: React.ReactNode }> = ({
  isSecondaryWindow = false,
  children
}) => {
  const [loaded, setLoaded] = useState(false);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [notes, setNotes] = useState<WorkNote[]>([]);
  const [tags, setTags] = useState<TagItem[]>(DEFAULT_TAGS);
  const [customDayMarks, setCustomDayMarks] = useState<Record<string, CustomDayMark>>({});
  const [settings, setSettings] = useState<AppSettings>(defaultSettings());
  const [activeDataPath, setActiveDataPath] = useState('');
  const [defaultDataPath, setDefaultDataPath] = useState('');

  const [activeSection, setActiveSectionRaw] = useState<SidebarSection>('home');
  const [selectedTodoId, setSelectedTodoId] = useState<string | null>(null);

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
  const [appVersion, setAppVersion] = useState('1.0.0');
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateDownload, setUpdateDownload] = useState<UpdateDownloadProgress | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [syncStatusText, setSyncStatusText] = useState('未同步');
  const [isSyncing, setIsSyncing] = useState(false);
  const autoCheckedUpdateRef = useRef(false);

  const openSettingsTab = useCallback((tab: SettingsTabId = 'reminders') => {
    setSettingsInitialTab(tab);
    setSettingsOpen(true);
  }, []);

  const toastTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const skipNextSaveRef = useRef(true);
  const stateRef = useRef({ todos, notes, tags, customDayMarks, settings });
  stateRef.current = { todos, notes, tags, customDayMarks, settings };

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 3200);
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

  // Initial load from Electron storage
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await window.pulseNote.loadWorkspace();
        if (!mounted) return;
        setSettings(res.settings);
        setActiveDataPath(res.activeDataPath);
        setDefaultDataPath(res.defaultDataPath);

        if (res.snapshot) {
          setTodos(res.snapshot.todos);
          setNotes(res.snapshot.notes);
          setTags(res.snapshot.tags.length > 0 ? res.snapshot.tags : DEFAULT_TAGS);
          setCustomDayMarks(res.snapshot.customDayMarks ?? {});
          skipNextSaveRef.current = true;
        } else if (res.isFirstRun) {
          const seed = buildSeedSnapshot();
          setTodos(seed.todos);
          setNotes(seed.notes);
          setTags(seed.tags);
          skipNextSaveRef.current = false;
        } else {
          setTodos([]);
          setNotes([]);
          setTags(DEFAULT_TAGS);
          skipNextSaveRef.current = true;
        }
        setLoaded(true);
      } catch (err) {
        console.error('[PulseNote] loadWorkspace failed:', err);
        setLoaded(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Debounced persist + broadcast to sibling windows (main <-> tray)
  useEffect(() => {
    if (!loaded) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }

    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      const snapshot: WorkspaceSnapshot = {
        schemaVersion: 1,
        todos: stateRef.current.todos,
        notes: stateRef.current.notes,
        tags: stateRef.current.tags,
        customDayMarks: stateRef.current.customDayMarks,
        updatedAt: new Date().toISOString()
      };
      void window.pulseNote.saveWorkspace(snapshot);
      void window.pulseNote.broadcastState({ snapshot, settings: stateRef.current.settings });
    }, 320);
  }, [todos, notes, tags, customDayMarks, loaded]);

  // Receive broadcasts from other windows (e.g., Tray -> Main or Main -> Tray)
  useEffect(() => {
    return window.pulseNote.onStateBroadcast(({ snapshot, settings: remoteSettings }) => {
      skipNextSaveRef.current = true;
      setTodos(snapshot.todos);
      setNotes(snapshot.notes);
      setTags(snapshot.tags);
      setCustomDayMarks(snapshot.customDayMarks ?? {});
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

  // Derived active lists
  const activeTodos = useMemo(() => todos.filter((t) => !t.isDeleted), [todos]);
  const activeNotes = useMemo(() => notes.filter((n) => !n.isDeleted), [notes]);
  const activeTags = useMemo(() => tags.filter((g) => !g.isDeleted), [tags]);

  const todayKeyStr = dayKey(new Date());
  const thisWeekKeyStr = weekKey(new Date());

  const yesterdayUnfinishedTodos = useMemo(
    () =>
      activeTodos.filter(
        (t) => t.scope === 'daily' && !t.isCompleted && isBeforeToday(new Date(t.targetDate))
      ),
    [activeTodos]
  );

  const todayPendingCount = useMemo(
    () =>
      activeTodos.filter(
        (t) =>
          t.scope === 'daily' &&
          !t.isCompleted &&
          (dayKey(new Date(t.targetDate)) === todayKeyStr || isBeforeToday(new Date(t.targetDate)))
      ).length,
    [activeTodos, todayKeyStr]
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
        isDeleted: false
      };

      setTodos((prev) => [item, ...prev]);
      return item;
    },
    [ensureTag]
  );

  const toggleTodoCompletion = useCallback((id: string) => {
    const nowISO = new Date().toISOString();
    setTodos((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        const nextCompleted = !t.isCompleted;
        return {
          ...t,
          isCompleted: nextCompleted,
          completedAt: nextCompleted ? nowISO : null,
          reminder:
            nextCompleted && t.reminder
              ? { ...t.reminder, isEnabled: false, snoozedUntil: null }
              : t.reminder,
          updatedAt: nowISO
        };
      })
    );
  }, []);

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

  const deleteTodo = useCallback((id: string) => {
    const nowISO = new Date().toISOString();
    setTodos((prev) =>
      prev.map((t) => (t.id === id ? { ...t, isDeleted: true, updatedAt: nowISO } : t))
    );
    setSelectedTodoId((curr) => (curr === id ? null : curr));
  }, []);

  const snoozeTodo = useCallback((id: string, minutes: number) => {
    const now = new Date();
    const snoozeUntil = new Date(now.getTime() + minutes * 60_000).toISOString();
    const nowISO = now.toISOString();
    setTodos((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        const baseRem: ReminderConfig = t.reminder ?? {
          isEnabled: true,
          remindAt: snoozeUntil,
          repeatRule: 'none',
          useStrongAlert: true
        };
        return {
          ...t,
          reminder: { ...baseRem, isEnabled: true, snoozedUntil: snoozeUntil },
          updatedAt: nowISO
        };
      })
    );
    showToast(`已推迟 ${minutes} 分钟后再次提醒`);
  }, [showToast]);

  const snoozeTodoToTomorrow = useCallback((id: string) => {
    const s = stateRef.current.settings;
    const nextMorning = tomorrowMorning(s.dailyReminderHour, s.dailyReminderMinute).toISOString();
    const nowISO = new Date().toISOString();
    setTodos((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        const baseRem: ReminderConfig = t.reminder ?? {
          isEnabled: true,
          remindAt: nextMorning,
          repeatRule: 'none',
          useStrongAlert: true
        };
        return {
          ...t,
          reminder: { ...baseRem, isEnabled: true, remindAt: nextMorning, snoozedUntil: null },
          updatedAt: nowISO
        };
      })
    );
    showToast('已顺延至明早提醒');
  }, [showToast]);

  const carryOverYesterdayTodos = useCallback(() => {
    const todayISO = startOfDay(new Date()).toISOString();
    const nowISO = new Date().toISOString();
    let moved = 0;
    setTodos((prev) =>
      prev.map((t) => {
        if (!t.isDeleted && t.scope === 'daily' && !t.isCompleted && isBeforeToday(new Date(t.targetDate))) {
          moved += 1;
          return { ...t, targetDate: todayISO, updatedAt: nowISO };
        }
        return t;
      })
    );
    if (moved > 0) showToast(`已将 ${moved} 条往日未完成待办顺延至今日`);
    return moved;
  }, [showToast]);

  const rolloverWeekUnfinishedToNextWeek = useCallback(
    (fromAnchor: Date) => {
      const fromWk = weekKey(fromAnchor);
      const nextWeekISO = startOfDay(addingDays(7, fromAnchor)).toISOString();
      const nowISO = new Date().toISOString();
      let moved = 0;
      setTodos((prev) =>
        prev.map((t) => {
          if (
            !t.isDeleted &&
            t.scope === 'weekly' &&
            !t.isCompleted &&
            weekKey(new Date(t.targetDate)) === fromWk
          ) {
            moved += 1;
            return { ...t, targetDate: nextWeekISO, updatedAt: nowISO };
          }
          return t;
        })
      );
      showToast(moved > 0 ? `已将 ${moved} 条未完成周待办顺延至下周` : '本周没有未完成的周待办');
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
    setNotes((prev) => {
      const idx = prev.findIndex((n) => !n.isDeleted && n.kind === 'dailyLog' && n.dateKey === dk);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], content, updatedAt: nowISO };
        return copy;
      }
      return [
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
    });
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
    (anchorDate: Date) => {
      const wk = weekKey(anchorDate);
      const md = generateWeeklySummary(anchorDate, stateRef.current.todos, stateRef.current.notes);
      upsertWeeklySummary(wk, md);
      showToast(`已生成 ${wk} 智能周总结`);
      return md;
    },
    [upsertWeeklySummary, showToast]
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

  const deleteNote = useCallback((id: string) => {
    const nowISO = new Date().toISOString();
    setNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isDeleted: true, updatedAt: nowISO } : n))
    );
  }, []);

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

  const deleteTag = useCallback((name: string) => {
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
    setActiveSection('home');
  }, []);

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
        const next = { ...prev };
        if (!mark) {
          delete next[dayKeyStr];
        } else {
          next[dayKeyStr] = { ...mark, updatedAt: nowISO };
        }
        return next;
      });
    },
    []
  );

  // Settings
  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const merged: AppSettings = { ...stateRef.current.settings, ...patch };
    setSettings(merged);
    if ('launchAtLogin' in patch) {
      await window.pulseNote.setLaunchAtLogin(Boolean(patch.launchAtLogin));
    }
    const res = await window.pulseNote.saveSettings(merged);
    if (res.activeDataPath) setActiveDataPath(res.activeDataPath);
    const snapshot: WorkspaceSnapshot = {
      schemaVersion: 1,
      todos: stateRef.current.todos,
      notes: stateRef.current.notes,
      tags: stateRef.current.tags,
      customDayMarks: stateRef.current.customDayMarks,
      updatedAt: new Date().toISOString()
    };
    void window.pulseNote.broadcastState({ snapshot, settings: merged });
  }, []);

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
    const yesterday = curTodos.filter(
      (t) => t.scope === 'daily' && !t.isCompleted && isBeforeToday(new Date(t.targetDate), now)
    );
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
  useEffect(() => {
    if (!loaded || isSecondaryWindow) return;
    const tick = () => {
      const { todos: curTodos, settings: curSettings } = stateRef.current;
      const result = evaluateDueReminders(curTodos, curSettings, new Date());
      if (result.didMutate) {
        setTodos(result.updatedTodos);
        if (
          result.updatedSettings.lastMorningBriefingDayKey !== curSettings.lastMorningBriefingDayKey ||
          result.updatedSettings.lastWeeklyReminderWeekKey !== curSettings.lastWeeklyReminderWeekKey
        ) {
          void updateSettings({
            lastMorningBriefingDayKey: result.updatedSettings.lastMorningBriefingDayKey,
            lastWeeklyReminderWeekKey: result.updatedSettings.lastWeeklyReminderWeekKey
          });
        }
      }
      for (const alert of result.triggered) {
        dispatchAlert(alert, curSettings);
      }
    };
    const timer = window.setInterval(tick, 15_000);
    const bootTimer = window.setTimeout(tick, 3_500);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(bootTimer);
    };
  }, [loaded, isSecondaryWindow, dispatchAlert, updateSettings]);

  // Listen to HUD actions & navigation events (main window only)
  useEffect(() => {
    if (isSecondaryWindow) return;
    const unsubAlert = window.pulseNote.onAlertAction((action: AlertAction) => {
      if (action.kind === 'completeTodo') {
        toggleTodoCompletion(action.todoId);
        showToast('已完成该待办');
      } else if (action.kind === 'snoozeTodo') {
        snoozeTodo(action.todoId, action.minutes);
      } else if (action.kind === 'snoozeTodoTomorrow') {
        snoozeTodoToTomorrow(action.todoId);
      } else if (action.kind === 'carryOverYesterday') {
        carryOverYesterdayTodos();
      } else if (action.kind === 'generateWeeklySummary') {
        generateSmartWeeklySummary(new Date());
        setActiveSection('weekly');
        void window.pulseNote.showMainWindow({ section: 'weekly' });
      }
    });

    const unsubNav = window.pulseNote.onNavigateMain((payload) => {
      if (payload.section) {
        const valid = ['home', 'calendar', 'today', 'weekly', 'reminders', 'archive', 'notes'];
        if (valid.includes(payload.section)) {
          setActiveSectionRaw(payload.section as SidebarSection);
        }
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
      setTodos((prev) => {
        const existingKeys = new Set(
          prev
            .filter((t) => !t.isDeleted)
            .map((t) => `${t.scope}::${t.scope === 'weekly' ? weekKey(new Date(t.targetDate)) : dayKey(new Date(t.targetDate))}::${t.title}`)
        );
        const fresh = res.importedTodos.filter((t) => {
          const key = `${t.scope}::${t.scope === 'weekly' ? weekKey(new Date(t.targetDate)) : dayKey(new Date(t.targetDate))}::${t.title}`;
          if (existingKeys.has(key)) return false;
          existingKeys.add(key);
          return true;
        });
        return [...fresh, ...prev];
      });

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

      showToast(
        `已解析 ${res.processedFiles} 个文件：导入 ${res.importedTodos.length} 条待办、${res.importedNotes.length} 篇总结/笔记`
      );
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
      updatedAt: new Date().toISOString()
    };
    const res = await window.pulseNote.exportAllMarkdown({ snapshot });
    if (res.ok) {
      showToast(`已全量导出 ${res.count ?? 0} 个 Markdown 文件`);
    } else if (res.error && res.error !== '已取消导出') {
      showToast(`导出失败：${res.error}`);
    }
  }, [showToast]);

  // WebDAV Sync
  const triggerWebDAVSync = useCallback(
    async (silent = false) => {
      const curSettings = stateRef.current.settings;
      if (!curSettings.webDAVEnabled) {
        if (!silent) showToast('请先在设置中启用并配置坚果云 WebDAV 同步');
        return;
      }
      setIsSyncing(true);
      setSyncStatusText('正在同步...');
      try {
        const snapshot: WorkspaceSnapshot = {
          schemaVersion: 1,
          todos: stateRef.current.todos,
          notes: stateRef.current.notes,
          tags: stateRef.current.tags,
          customDayMarks: stateRef.current.customDayMarks,
          updatedAt: new Date().toISOString()
        };
        const res = await window.pulseNote.webdavSync({ snapshot, settings: curSettings });
        if (res.ok && res.merged) {
          setTodos(res.merged.todos);
          setNotes(res.merged.notes);
          setTags(res.merged.tags.length > 0 ? res.merged.tags : DEFAULT_TAGS);
          setCustomDayMarks(res.merged.customDayMarks ?? {});
          const hhmm = new Date().toTimeString().slice(0, 5);
          setSyncStatusText(`上次同步 ${hhmm}`);
          if (!silent) showToast(res.message);
        } else {
          setSyncStatusText('同步失败');
          if (!silent) showToast(res.message);
        }
      } finally {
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
    const weekSet = new Set<string>([weekKey(new Date())]);
    for (const t of activeTodos) weekSet.add(weekKey(new Date(t.targetDate)));
    for (const n of activeNotes) {
      if (n.kind === 'weeklySummary' && /^\d{8}$/.test(n.dateKey)) weekSet.add(n.dateKey);
    }

    return [...weekSet]
      .sort((a, b) => b.localeCompare(a))
      .map((wk) => {
        const anchor = parseCompactDate(wk) ?? new Date();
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
  }, [activeTodos, activeNotes]);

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

  const weeklyProgressFor = useCallback(
    (weeklyTodoId: string) => {
      const children = activeTodos.filter((t) => t.parentWeeklyTodoID === weeklyTodoId);
      const completed = children.filter((t) => t.isCompleted).length;
      return { completed, total: children.length, children };
    },
    [activeTodos]
  );

  const value: AppContextValue = {
    loaded,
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
    showToast,
    syncStatusText,
    isSyncing,
    activeTodos,
    activeNotes,
    activeTags,
    yesterdayUnfinishedTodos,
    todayPendingCount,
    thisWeekPendingCount,
    importantPendingCount,
    homePendingCount,
    addTodo,
    toggleTodoCompletion,
    updateTodo,
    deleteTodo,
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
    addQuickNote,
    updateNote,
    deleteNote,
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
    importTyporaFromPicker,
    exportWeekMarkdown,
    exportAllMarkdown,
    triggerWebDAVSync,
    previewMorningBriefing,
    previewTodoAlert,
    sortTodosForDashboard,
    archiveWeeks,
    dayActivityFor,
    monthActivityFor,
    weeklyProgressFor
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
