import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dateAt,
  getDeadlineSummaryText,
  getDeadlineUrgency,
  monthGridDays,
  nextAnchoredRepeatDate,
  weekKey,
  weekNumber
} from '../src/shared/dateHelpers';
import {
  parseQuickInput,
  parseSingleTyporaMarkdown,
  renderWeeklyTodosMarkdown,
  stripInlineTags
} from '../src/shared/typoraParser';
import {
  defaultAchievementState,
  defaultSettings,
  normalizeRepeatRule,
  normalizeSettings,
  normalizeWorkspaceSnapshot,
  TagItem,
  TodoItem,
  WorkNote,
  WorkspaceSnapshot
} from '../src/shared/types';
import {
  ACHIEVEMENT_CATALOG,
  buildAchievementOverview,
  buildActivityHeatmapWeeks,
  computeAchievementMetrics,
  computeWorkdayStreaks,
  evaluateAchievements,
  resolveLevelInfo
} from '../src/shared/achievements';
import { resolveTodoTintColor } from '../src/shared/tint';
import { filterTrayPendingTodos, resolveTrayQuickAddDefaults } from '../src/shared/trayFilter';
import { getDayScheduleInfo } from '../src/shared/chineseCalendar';
import {
  applyMirrorPrefix,
  compareSemver,
  selectPlatformReleaseAsset
} from '../src/shared/semver';
import {
  applySnoozeToReminder,
  applySnoozeToTomorrow,
  evaluateDueReminders,
  getEffectiveReminderISO
} from '../src/shared/reminderEngine';
import { mergeSnapshots } from '../src/shared/merge';
import { generateWeeklySummary } from '../src/shared/summary';
import {
  areFolderPathsEqual,
  EDITABLE_SETTINGS_KEYS,
  hasSettingsKeysChanged,
  sanitizeFolderPathInput,
  sanitizeSettingsDraft,
  SYNC_SETTINGS_KEYS
} from '../src/shared/settingsDraft';

test('Friday weekKey calculation matches Typora naming convention', () => {
  // 2026-12-24 is Thursday -> Friday is 2026-12-25
  assert.equal(weekKey(new Date(2026, 11, 24)), '20261225');
  // 2026-10-23 is Friday -> 20261023
  assert.equal(weekKey(new Date(2026, 9, 23)), '20261023');
  // 2026-12-27 is Sunday of that same ISO week -> 20261225
  assert.equal(weekKey(new Date(2026, 11, 27)), '20261225');
});

test('monthGridDays generates Monday-aligned 35 or 42 day grid', () => {
  const days = monthGridDays(new Date(2026, 11, 15));
  assert.ok(days.length === 35 || days.length === 42);
  assert.equal(days[0].getDay(), 1); // Monday
  assert.equal(days[days.length - 1].getDay(), 0); // Sunday
});

test('Typora parser imports both 周代办 typo and 周总结 files accurately', () => {
  const mdTodos = `
# 20261030 周代办
## 核心开发
- [ ] [紧急] 修复认证接口返回异常 #开发 #重要跟进
- [x] [重要] 梳理上线 checklist #工作
`;
  const parsedTodos = parseSingleTyporaMarkdown('20261030周代办', mdTodos);
  assert.equal(parsedTodos.matched, true);
  assert.equal(parsedTodos.todos.length, 2);
  assert.equal(parsedTodos.todos[0].scope, 'weekly');
  assert.equal(parsedTodos.todos[0].priority, 3);
  assert.equal(parsedTodos.todos[0].isCompleted, false);
  assert.ok(parsedTodos.todos[0].tags.includes('开发'));
  assert.ok(parsedTodos.todos[0].tags.includes('核心开发'));
  assert.equal(parsedTodos.todos[1].isCompleted, true);
  assert.equal(parsedTodos.todos[1].priority, 2);

  const parsedSummary = parseSingleTyporaMarkdown(
    '20261030周总结',
    '# 20261030 周总结\n\n完成了网关升级 #架构'
  );
  assert.equal(parsedSummary.matched, true);
  assert.equal(parsedSummary.notes.length, 1);
  assert.equal(parsedSummary.notes[0].kind, 'weeklySummary');
  assert.equal(parsedSummary.notes[0].dateKey, '20261030');
});

test('Swift Codable snapshot compatibility normalizes RepeatRule objects cleanly', () => {
  assert.equal(normalizeRepeatRule({ none: {} }), 'none');
  assert.equal(normalizeRepeatRule({ hourly: { _0: 2 } }), 'hourly:2');
  assert.equal(normalizeRepeatRule({ hourly: { _0: 1 } }), 'hourly:1');
  assert.equal(normalizeRepeatRule({ daily: {} }), 'daily');
  assert.equal(normalizeRepeatRule({ weekdays: {} }), 'weekdays');
  assert.equal(normalizeRepeatRule({ weekly: {} }), 'weekly');

  const swiftRaw = {
    schemaVersion: 1,
    updatedAt: '2026-12-24T04:00:00Z',
    todos: [
      {
        id: 'swift-id-1',
        title: '来自旧版 macOS 的待办',
        notes: '保留全部数据',
        scope: 'weekly',
        targetDate: '2026-12-24T00:00:00Z',
        priority: 2,
        tags: ['工作'],
        isCompleted: false,
        createdAt: '2026-12-24T01:00:00Z',
        updatedAt: '2026-12-24T02:00:00Z',
        isPinned: true,
        isDeleted: false,
        reminder: {
          isEnabled: true,
          remindAt: '2026-12-25T09:00:00Z',
          repeatRule: { hourly: { _0: 2 } },
          useStrongAlert: true
        }
      }
    ],
    notes: [],
    tags: []
  };

  const normalized = normalizeWorkspaceSnapshot(swiftRaw);
  assert.ok(normalized);
  assert.equal(normalized.todos.length, 1);
  assert.equal(normalized.todos[0].reminder?.repeatRule, 'hourly:2');
  assert.equal(normalized.todos[0].priority, 2);
});

test('Deadline urgency tiers cover all 5 levels accurately', () => {
  const ref = new Date(2026, 11, 24, 10, 0, 0);
  const makeTodo = (dueDate: Date): TodoItem => ({
    id: 't',
    title: 'test',
    notes: '',
    scope: 'daily',
    targetDate: ref.toISOString(),
    dueDate: dueDate.toISOString(),
    priority: 1,
    tags: [],
    isCompleted: false,
    createdAt: ref.toISOString(),
    updatedAt: ref.toISOString(),
    isPinned: false,
    isDeleted: false
  });

  // 1. Overdue (-30 min)
  const overdueItem = makeTodo(new Date(ref.getTime() - 30 * 60_000));
  assert.equal(getDeadlineUrgency(overdueItem, ref), 'overdue');
  assert.ok(getDeadlineSummaryText(overdueItem, ref)?.includes('已逾期'));

  // 2. Imminent (+45 min <= 2h)
  const imminentItem = makeTodo(new Date(ref.getTime() + 45 * 60_000));
  assert.equal(getDeadlineUrgency(imminentItem, ref), 'imminent');
  assert.ok(getDeadlineSummaryText(imminentItem, ref)?.includes('分钟后截止'));

  // 3. Due Today (+6h, same day)
  const dueTodayItem = makeTodo(new Date(ref.getTime() + 6 * 3600_000));
  assert.equal(getDeadlineUrgency(dueTodayItem, ref), 'dueToday');

  // 4. Due Soon (+30h <= 48h, tomorrow)
  const dueSoonItem = makeTodo(new Date(ref.getTime() + 30 * 3600_000));
  assert.equal(getDeadlineUrgency(dueSoonItem, ref), 'dueSoon');

  // 5. Upcoming (+5 days)
  const upcomingItem = makeTodo(new Date(ref.getTime() + 5 * 86400_000));
  assert.equal(getDeadlineUrgency(upcomingItem, ref), 'upcoming');
});

test('Reminder engine fires daily morning briefing once and advances repeating reminders', () => {
  const now = dateAt(9, 5, new Date(2026, 11, 25)); // Friday 09:05
  const yesterday = new Date(2026, 11, 24, 0, 0, 0);
  const settings = defaultSettings();

  const todos: TodoItem[] = [
    {
      id: 'y1',
      title: '昨日遗留事项',
      notes: '',
      scope: 'daily',
      targetDate: yesterday.toISOString(),
      priority: 2,
      tags: [],
      isCompleted: false,
      createdAt: yesterday.toISOString(),
      updatedAt: yesterday.toISOString(),
      isPinned: false,
      isDeleted: false
    },
    {
      id: 'r1',
      title: '每2小时巡检线上告警',
      notes: '',
      scope: 'daily',
      targetDate: now.toISOString(),
      priority: 3,
      tags: [],
      isCompleted: false,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      isPinned: false,
      isDeleted: false,
      reminder: {
        isEnabled: true,
        remindAt: dateAt(9, 0, now).toISOString(),
        repeatRule: 'hourly:2',
        useStrongAlert: true
      }
    }
  ];

  const first = evaluateDueReminders(todos, settings, now);
  assert.equal(first.triggered.length, 2);
  const briefing = first.triggered.find((a) => a.type === 'morningBriefing');
  assert.ok(briefing && briefing.type === 'morningBriefing');
  assert.equal(briefing.yesterdayUnfinished.length, 1);

  const advancedTodo = first.updatedTodos.find((t) => t.id === 'r1');
  assert.equal(advancedTodo?.reminder?.isEnabled, true);
  assert.ok(Date.parse(advancedTodo!.reminder!.remindAt) > now.getTime());

  // Second run 1 minute later should NOT re-fire morning briefing or hourly reminder
  const second = evaluateDueReminders(
    first.updatedTodos,
    first.updatedSettings,
    new Date(now.getTime() + 60_000)
  );
  assert.equal(second.triggered.length, 0);
});

test('Bidirectional WebDAV merge keeps latest updatedAt and deduplicates singleton notes', () => {
  const older = '2026-12-24T08:00:00Z';
  const newer = '2026-12-24T10:00:00Z';

  const baseTodo: TodoItem = {
    id: 'todo-1',
    title: '旧标题',
    notes: '',
    scope: 'weekly',
    targetDate: older,
    priority: 1,
    tags: [],
    isCompleted: false,
    createdAt: older,
    updatedAt: older,
    isPinned: false,
    isDeleted: false
  };

  const local: WorkspaceSnapshot = {
    schemaVersion: 1,
    updatedAt: older,
    todos: [baseTodo],
    notes: [
      {
        id: 'n-local',
        kind: 'weeklySummary',
        title: '20261225 周总结',
        content: '旧版总结',
        dateKey: '20261225',
        tags: [],
        isPinned: false,
        createdAt: older,
        updatedAt: older,
        isDeleted: false
      }
    ],
    tags: []
  };

  const remote: WorkspaceSnapshot = {
    schemaVersion: 1,
    updatedAt: newer,
    todos: [{ ...baseTodo, title: '远端最新标题', isCompleted: true, updatedAt: newer }],
    notes: [
      {
        id: 'n-remote',
        kind: 'weeklySummary',
        title: '20261225 周总结',
        content: '远端最新总结',
        dateKey: '20261225',
        tags: [],
        isPinned: false,
        createdAt: older,
        updatedAt: newer,
        isDeleted: false
      }
    ],
    tags: []
  };

  const merged = mergeSnapshots(local, remote);
  assert.equal(merged.todos.length, 1);
  assert.equal(merged.todos[0].title, '远端最新标题');
  assert.equal(merged.todos[0].isCompleted, true);
  assert.equal(merged.notes.length, 1);
  assert.equal(merged.notes[0].content, '远端最新总结');
});

test('Weekly summary generator compiles completed weekly, daily, and pending items', () => {
  const anchor = new Date(2026, 11, 24);
  const todos: TodoItem[] = [
    {
      id: 'w1',
      title: '完成权限重构',
      notes: '已提测',
      scope: 'weekly',
      targetDate: anchor.toISOString(),
      priority: 2,
      tags: ['开发'],
      isCompleted: true,
      completedAt: anchor.toISOString(),
      createdAt: anchor.toISOString(),
      updatedAt: anchor.toISOString(),
      isPinned: false,
      isDeleted: false
    },
    {
      id: 'w2',
      title: '补充压测脚本',
      notes: '',
      scope: 'weekly',
      targetDate: anchor.toISOString(),
      priority: 1,
      tags: [],
      isCompleted: false,
      createdAt: anchor.toISOString(),
      updatedAt: anchor.toISOString(),
      isPinned: false,
      isDeleted: false
    }
  ];
  const notes: WorkNote[] = [];
  const md = generateWeeklySummary(anchor, todos, notes);
  assert.ok(md.includes('20261225 周工作总结'));
  assert.ok(md.includes('完成权限重构'));
  assert.ok(md.includes('补充压测脚本'));
});

test('Tag-based row background tinting highlights red/important tags and respects settings', () => {
  const nowISO = new Date().toISOString();
  const tags: TagItem[] = [
    { name: '工作', colorHex: '#3B82F6', icon: 'tag', group: '工作项目', updatedAt: nowISO, isDeleted: false },
    { name: '重要紧急', colorHex: '#EF4444', icon: 'flame', group: '优先级', updatedAt: nowISO, isDeleted: false }
  ];
  const baseTodo: TodoItem = {
    id: 'tint-1',
    title: '核心发版检查',
    notes: '',
    scope: 'weekly',
    targetDate: nowISO,
    priority: 1,
    tags: ['工作', '重要紧急'],
    isCompleted: false,
    createdAt: nowISO,
    updatedAt: nowISO,
    isPinned: false,
    isDeleted: false
  };

  // Red tag takes precedence over blue tag when both are attached
  assert.equal(resolveTodoTintColor(baseTodo, tags, 'tag'), '#EF4444');
  // Blue-only tag tints blue
  assert.equal(resolveTodoTintColor({ ...baseTodo, tags: ['工作'] }, tags, 'tag'), '#3B82F6');
  // Untagged P0 urgent falls back to red
  assert.equal(resolveTodoTintColor({ ...baseTodo, tags: [], priority: 3 }, tags, 'tag'), '#EF4444');
  // Completed items drop bright tint
  assert.equal(resolveTodoTintColor({ ...baseTodo, isCompleted: true }, tags, 'tag'), null);
  // Disabled tint mode returns null
  assert.equal(resolveTodoTintColor(baseTodo, tags, 'none'), null);
});

test('normalizeSettings upgrades legacy config and preserves non-empty custom calendar views', () => {
  const legacy = normalizeSettings({ dailyReminderHour: 8 });
  assert.equal(legacy.dailyReminderHour, 8);
  assert.deepEqual(legacy.enabledCalendarViews, ['month', 'week', 'day']);
  assert.equal(legacy.todoRowTintMode, 'tag');

  const custom = normalizeSettings({
    enabledCalendarViews: ['month', 'day'],
    defaultCalendarView: 'week'
  });
  assert.deepEqual(custom.enabledCalendarViews, ['month', 'day']);
  // Default calendar view auto-falls back to first enabled view if 'week' was disabled
  assert.equal(custom.defaultCalendarView, 'month');
});

test('Chinese holiday calendar distinguishes statutory holidays, makeup workdays, weekends, and custom comp-off/leave marks', () => {
  // 2026 statutory holiday: Jan 1 (元旦) & Oct 1 (国庆)
  const newYear = getDayScheduleInfo(new Date(2026, 0, 1));
  assert.equal(newYear.kind, 'statutoryHoliday');
  assert.equal(newYear.badge, '休');
  assert.equal(newYear.label, '元旦');
  assert.equal(newYear.isOffDay, true);

  const nationalDay = getDayScheduleInfo(new Date(2026, 9, 1));
  assert.equal(nationalDay.kind, 'statutoryHoliday');
  assert.equal(nationalDay.badge, '休');
  assert.equal(nationalDay.label, '国庆');

  // 2026 statutory makeup workday: Jan 4 (Sunday -> 调休补班) & Feb 14 (Saturday -> 春节调休)
  const makeup1 = getDayScheduleInfo(new Date(2026, 0, 4));
  assert.equal(makeup1.kind, 'makeupWorkday');
  assert.equal(makeup1.badge, '班');
  assert.equal(makeup1.isOffDay, false);

  const makeup2 = getDayScheduleInfo(new Date(2026, 1, 14));
  assert.equal(makeup2.kind, 'makeupWorkday');
  assert.equal(makeup2.badge, '班');

  // Normal weekend: 2026-12-26 (Saturday)
  const weekend = getDayScheduleInfo(new Date(2026, 11, 26));
  assert.equal(weekend.kind, 'weekend');
  assert.equal(weekend.badge, '休');
  assert.equal(weekend.isOffDay, true);

  // Normal workday: 2026-12-24 (Thursday)
  const workday = getDayScheduleInfo(new Date(2026, 11, 24));
  assert.equal(workday.kind, 'workday');
  assert.equal(workday.badge, null);
  assert.equal(workday.isOffDay, false);

  // Personal overrides: compOff (补休), leave (假), custom work (班)
  const customMarks = {
    '2026-12-24': { kind: 'compOff' as const, label: '周末值班补休', updatedAt: '2026-12-24T01:00:00Z' },
    '2026-12-25': { kind: 'leave' as const, label: '年假', updatedAt: '2026-12-24T01:00:00Z' },
    '2026-12-26': { kind: 'work' as const, label: '上线加班', updatedAt: '2026-12-24T01:00:00Z' }
  };

  const compOff = getDayScheduleInfo(new Date(2026, 11, 24), customMarks);
  assert.equal(compOff.kind, 'compOff');
  assert.equal(compOff.badge, '补休');
  assert.equal(compOff.label, '周末值班补休');
  assert.equal(compOff.isOffDay, true);
  assert.equal(compOff.isCustom, true);

  const leave = getDayScheduleInfo(new Date(2026, 11, 25), customMarks);
  assert.equal(leave.kind, 'leave');
  assert.equal(leave.badge, '假');
  assert.equal(leave.label, '年假');
  assert.equal(leave.isOffDay, true);

  const overtime = getDayScheduleInfo(new Date(2026, 11, 26), customMarks);
  assert.equal(overtime.kind, 'customWork');
  assert.equal(overtime.badge, '班');
  assert.equal(overtime.label, '上线加班');
  assert.equal(overtime.isOffDay, false);
});

test('mergeSnapshots merges customDayMarks by latest updatedAt', () => {
  const older = '2026-12-24T08:00:00Z';
  const newer = '2026-12-24T10:00:00Z';

  const local: WorkspaceSnapshot = {
    schemaVersion: 1,
    updatedAt: older,
    todos: [],
    notes: [],
    tags: [],
    customDayMarks: {
      '2026-12-24': { kind: 'compOff', label: '旧补休', updatedAt: older },
      '2026-12-25': { kind: 'leave', label: '年假', updatedAt: older }
    }
  };

  const remote: WorkspaceSnapshot = {
    schemaVersion: 1,
    updatedAt: newer,
    todos: [],
    notes: [],
    tags: [],
    customDayMarks: {
      '2026-12-24': { kind: 'holiday', label: '公司福利假', updatedAt: newer }
    }
  };

  const merged = mergeSnapshots(local, remote);
  assert.equal(merged.customDayMarks?.['2026-12-24']?.kind, 'holiday');
  assert.equal(merged.customDayMarks?.['2026-12-24']?.label, '公司福利假');
  assert.equal(merged.customDayMarks?.['2026-12-25']?.kind, 'leave');
});

test('SemVer comparison, platform release asset matching, and mirror prefix work reliably', () => {
  assert.equal(compareSemver('v1.0.1', '1.0.0'), 1);
  assert.equal(compareSemver('1.2.0', 'v1.10.0'), -1);
  assert.equal(compareSemver('v1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('1.0.1', '1.0.1-beta.1'), 1);

  const assets = [
    { name: 'PulseNote-Setup-1.0.1.exe.blockmap', downloadUrl: 'https://github.com/a/b/r/bm', size: 100 },
    { name: 'PulseNote-Setup-1.0.1.exe', downloadUrl: 'https://github.com/a/b/r/setup.exe', size: 80_000_000 },
    { name: 'PulseNote-1.0.1-arm64.dmg', downloadUrl: 'https://github.com/a/b/r/arm64.dmg', size: 99_000_000 }
  ];

  assert.equal(selectPlatformReleaseAsset(assets, 'win32', 'x64')?.name, 'PulseNote-Setup-1.0.1.exe');
  assert.equal(selectPlatformReleaseAsset(assets, 'darwin', 'arm64')?.name, 'PulseNote-1.0.1-arm64.dmg');

  const tauriAssets = [
    { name: 'PulseNote_1.0.3_x64-setup.exe', downloadUrl: 'https://github.com/a/b/r/w.exe', size: 6_000_000 },
    { name: 'PulseNote_1.0.3_aarch64.dmg', downloadUrl: 'https://github.com/a/b/r/m.dmg', size: 7_000_000 }
  ];
  assert.equal(selectPlatformReleaseAsset(tauriAssets, 'win32', 'x64')?.name, 'PulseNote_1.0.3_x64-setup.exe');
  assert.equal(selectPlatformReleaseAsset(tauriAssets, 'darwin', 'arm64')?.name, 'PulseNote_1.0.3_aarch64.dmg');

  assert.equal(
    applyMirrorPrefix('https://github.com/shanglixiang/PulseNote/releases/download/v1.0.1/a.dmg', ''),
    'https://github.com/shanglixiang/PulseNote/releases/download/v1.0.1/a.dmg'
  );
  assert.equal(
    applyMirrorPrefix('https://github.com/shanglixiang/PulseNote/releases/download/v1.0.1/a.dmg', 'https://gh-proxy.com'),
    'https://gh-proxy.com/https://github.com/shanglixiang/PulseNote/releases/download/v1.0.1/a.dmg'
  );
});

test('Workday streak bridges weekends, Chinese statutory holidays, and personal leave while breaking on missed makeup workdays', () => {
  // 2025-12-31 (Wed) -> 2026-01-01..03 (元旦 holiday) -> 2026-01-04 (Sun makeup workday) -> 2026-01-05 (Mon)
  const holidayBridge = computeWorkdayStreaks(
    new Set(['2025-12-31', '2026-01-04', '2026-01-05']),
    undefined,
    new Date(2026, 0, 5)
  );
  assert.equal(holidayBridge.longest, 3);
  assert.equal(holidayBridge.current, 3);

  // Missing Jan 4 (statutory makeup workday) breaks the streak
  const missedMakeup = computeWorkdayStreaks(
    new Set(['2025-12-31', '2026-01-05']),
    undefined,
    new Date(2026, 0, 5)
  );
  assert.equal(missedMakeup.longest, 1);
  assert.equal(missedMakeup.current, 1);

  // Personal leave on Monday bridges Friday -> Tuesday, and current stays alive on Wednesday before completing today
  const leaveMarks = {
    '2026-12-28': { kind: 'leave' as const, label: '年假', updatedAt: '2026-12-24T00:00:00Z' }
  };
  const leaveBridge = computeWorkdayStreaks(
    new Set(['2026-12-25', '2026-12-29']),
    leaveMarks,
    new Date(2026, 11, 30) // Wed, still ongoing today
  );
  assert.equal(leaveBridge.longest, 2);
  assert.equal(leaveBridge.current, 2);

  // Working on a weekend still increments streak
  const weekendBonus = computeWorkdayStreaks(
    new Set(['2026-12-25', '2026-12-26', '2026-12-28']),
    undefined,
    new Date(2026, 11, 28)
  );
  assert.equal(weekendBonus.longest, 3);
  assert.equal(weekendBonus.current, 3);
});

test('Achievement metrics accurately evaluate execution, decomposition, punctuality, writing, and hidden eggs', () => {
  const ref = new Date(2026, 11, 24, 15, 0, 0); // Thursday
  const mkTodo = (overrides: Partial<TodoItem>): TodoItem => ({
    id: crypto.randomUUID(),
    title: '任务',
    notes: '',
    scope: 'daily',
    targetDate: new Date(2026, 11, 24, 0, 0, 0).toISOString(),
    priority: 1,
    tags: [],
    isCompleted: true,
    completedAt: new Date(2026, 11, 24, 10, 0, 0).toISOString(),
    createdAt: new Date(2026, 11, 24, 9, 0, 0).toISOString(),
    updatedAt: new Date(2026, 11, 24, 10, 0, 0).toISOString(),
    isPinned: false,
    isDeleted: false,
    ...overrides
  });

  const weeklyParentId = 'weekly-parent-1';
  const todos: TodoItem[] = [
    // 3 completed weekly goals in same week -> perfectWeeksCount = 1
    mkTodo({
      id: weeklyParentId,
      scope: 'weekly',
      priority: 3,
      tags: ['工作', '开发'],
      dueDate: new Date(2026, 11, 25, 18, 0, 0).toISOString(),
      completedAt: new Date(2026, 11, 24, 6, 45, 0).toISOString() // early bird + on time
    }),
    mkTodo({
      scope: 'weekly',
      priority: 2,
      tags: ['架构'],
      dueDate: new Date(2026, 11, 24, 9, 0, 0).toISOString(),
      completedAt: new Date(2026, 11, 24, 11, 0, 0).toISOString() // late
    }),
    mkTodo({
      scope: 'weekly',
      priority: 1,
      tags: ['沟通']
    }),
    // 3 completed daily child todos on 2026-12-24 -> perfectDaysCount = 1 + fullyDecomposedWeeklyGoalsCount = 1
    mkTodo({
      parentWeeklyTodoID: weeklyParentId,
      tags: ['前端'],
      dueDate: new Date(2026, 11, 24, 23, 59, 0).toISOString(),
      completedAt: new Date(2026, 11, 24, 23, 10, 0).toISOString() // night owl + on time
    }),
    mkTodo({
      parentWeeklyTodoID: weeklyParentId,
      tags: ['测试'],
      completedAt: new Date(2026, 11, 26, 14, 0, 0).toISOString() // Saturday -> offDayCompletedCount = 1
    }),
    mkTodo({
      parentWeeklyTodoID: weeklyParentId
    })
  ];

  const notes: WorkNote[] = [
    // Seed placeholder summary should NOT count
    {
      id: 'seed-sum',
      kind: 'weeklySummary',
      title: '20261225 周总结',
      content: '# 20261225 周总结\n\n- 开始使用 **轻笺 PulseNote** 管理本周重点与每日待办',
      dateKey: '20261225',
      tags: [],
      isPinned: false,
      createdAt: ref.toISOString(),
      updatedAt: ref.toISOString(),
      isDeleted: false
    },
    // 4 consecutive substantive weekly summaries
    ...['20261127', '20261204', '20261211', '20261218'].map((wk) => ({
      id: `sum-${wk}`,
      kind: 'weeklySummary' as const,
      title: `${wk} 周总结`,
      content: `# ${wk} 周总结\n\n完成了核心模块交付与线上监控优化。`,
      dateKey: wk,
      tags: [],
      isPinned: false,
      createdAt: ref.toISOString(),
      updatedAt: ref.toISOString(),
      isDeleted: false
    })),
    {
      id: 'log-1',
      kind: 'dailyLog',
      title: '2026-12-24 日志',
      content: '今天完成了成就系统核心架构设计。',
      dateKey: '2026-12-24',
      tags: [],
      isPinned: false,
      createdAt: ref.toISOString(),
      updatedAt: ref.toISOString(),
      isDeleted: false
    },
    {
      id: 'qn-1',
      kind: 'quickNote',
      title: '灵感',
      content: '记录一个好点子',
      dateKey: '2026-12-24',
      tags: ['灵感'],
      isPinned: false,
      createdAt: ref.toISOString(),
      updatedAt: ref.toISOString(),
      isDeleted: false
    }
  ];

  const metrics = computeAchievementMetrics({
    todos,
    notes,
    tags: [],
    counters: { smartSummariesGenerated: 1, typoraImportsCompleted: 1, carryOversCompleted: 1 },
    referenceDate: ref
  });

  assert.equal(metrics.completedTotal, 6);
  assert.equal(metrics.weeklyCompletedCount, 3);
  assert.equal(metrics.perfectDaysCount, 1);
  assert.equal(metrics.perfectWeeksCount, 1);
  assert.equal(metrics.fullyDecomposedWeeklyGoalsCount, 1);
  assert.equal(metrics.onTimeEligibleCount, 3);
  assert.equal(metrics.onTimeCompletedCount, 2);
  assert.equal(metrics.onTimeRate, 67);
  assert.equal(metrics.importantCompletedCount, 2);
  assert.equal(metrics.urgentP0CompletedCount, 1);
  assert.equal(metrics.weeklySummariesCount, 4);
  assert.equal(metrics.longestWeeklySummaryStreak, 4);
  assert.equal(metrics.dailyLogsCount, 1);
  assert.equal(metrics.quickNotesCount, 1);
  assert.ok(metrics.usedDistinctTagsCount >= 5);
  assert.equal(metrics.earlyBirdCount, 1);
  assert.equal(metrics.nightOwlCount, 1);
  assert.equal(metrics.offDayCompletedCount, 1);

  // Bootstrap mode unlocks silently (seen: true) without level-up toast spam
  const boot = evaluateAchievements(defaultAchievementState(false), metrics, ref);
  assert.equal(boot.wasBootstrap, true);
  assert.equal(boot.nextState.initialized, true);
  assert.ok(boot.newlyUnlocked.length >= 10);
  assert.equal(boot.leveledUpTo, null);
  assert.ok(Object.values(boot.nextState.unlocked).every((r) => r.seen === true));

  // Subsequent evaluation with no new progress is idempotent
  const noop = evaluateAchievements(boot.nextState, metrics, ref);
  assert.equal(noop.didChange, false);
  assert.equal(noop.newlyUnlocked.length, 0);

  // Live evaluation triggers unseen unlock + level-up detection
  const freshState = defaultAchievementState(true);
  const minimalMetrics = computeAchievementMetrics({ todos: [], notes: [], tags: [], referenceDate: ref });
  const live = evaluateAchievements(
    freshState,
    { ...minimalMetrics, completedTotal: 10, dailyLogsCount: 1 },
    ref
  );
  assert.equal(live.wasBootstrap, false);
  assert.equal(live.newlyUnlocked.map((a) => a.id).includes('first-step'), true);
  assert.equal(live.newlyUnlocked.map((a) => a.id).includes('tasks-10'), true);
  assert.equal(live.newlyUnlocked.map((a) => a.id).includes('daily-log-1'), true);
  assert.equal(live.nextState.unlocked['first-step']?.seen, false);
  // 20 + 20 + 20 = 60 pts -> Level 1 -> Level 2
  assert.equal(live.leveledUpFrom, 1);
  assert.equal(live.leveledUpTo, 2);
  assert.equal(resolveLevelInfo(60).level, 2);

  // Overview & 12-week heatmap sanity
  const overview = buildAchievementOverview({
    state: boot.nextState,
    todos,
    notes,
    tags: [],
    referenceDate: ref
  });
  assert.equal(overview.totalCount, ACHIEVEMENT_CATALOG.length);
  assert.equal(overview.heatmapWeeks.length, 12);
  assert.ok(overview.heatmapWeeks.every((col) => col.length === 7));
  const heat = buildActivityHeatmapWeeks(todos, notes, undefined, ref, 12);
  const dec24Cell = heat.flat().find((c) => c.dayKey === '2026-12-24');
  assert.ok(dec24Cell && dec24Cell.hasDailyLog && dec24Cell.completedCount >= 4 && dec24Cell.level === 4);
});

test('mergeSnapshots merges achievements union, earliest unlock time, max counters, and latest pinned badges', () => {
  const t1 = '2026-12-20T09:00:00Z';
  const t2 = '2026-12-22T09:00:00Z';
  const t3 = '2026-12-24T12:00:00Z';

  const local: WorkspaceSnapshot = {
    schemaVersion: 1,
    updatedAt: t2,
    todos: [],
    notes: [],
    tags: [],
    achievements: {
      initialized: true,
      unlocked: {
        'first-step': { unlockedAt: t2, seen: false },
        'daily-log-1': { unlockedAt: t2, seen: true }
      },
      pinnedIds: ['daily-log-1'],
      counters: { smartSummariesGenerated: 2, typoraImportsCompleted: 0, carryOversCompleted: 1 },
      bestWorkdayStreak: 5,
      updatedAt: t2
    }
  };

  const remote: WorkspaceSnapshot = {
    schemaVersion: 1,
    updatedAt: t3,
    todos: [],
    notes: [],
    tags: [],
    achievements: {
      initialized: true,
      unlocked: {
        'first-step': { unlockedAt: t1, seen: true },
        'early-bird': { unlockedAt: t3, seen: false }
      },
      pinnedIds: ['first-step', 'early-bird'],
      counters: { smartSummariesGenerated: 1, typoraImportsCompleted: 3, carryOversCompleted: 0 },
      bestWorkdayStreak: 8,
      updatedAt: t3
    }
  };

  const merged = mergeSnapshots(local, remote);
  assert.ok(merged.achievements);
  // Union of all 3 unlocked IDs
  assert.equal(Object.keys(merged.achievements.unlocked).length, 3);
  // Earliest unlock timestamp preserved, seen = local || remote
  assert.equal(merged.achievements.unlocked['first-step'].unlockedAt, t1);
  assert.equal(merged.achievements.unlocked['first-step'].seen, true);
  assert.equal(merged.achievements.unlocked['early-bird'].seen, false);
  // Grow-only counters take Math.max
  assert.equal(merged.achievements.counters.smartSummariesGenerated, 2);
  assert.equal(merged.achievements.counters.typoraImportsCompleted, 3);
  assert.equal(merged.achievements.counters.carryOversCompleted, 1);
  assert.equal(merged.achievements.bestWorkdayStreak, 8);
  // Newer updatedAt wins pinnedIds
  assert.deepEqual(merged.achievements.pinnedIds, ['first-step', 'early-bird']);

  // Normalization strips invalid pinned IDs cleanly
  const normalized = normalizeWorkspaceSnapshot({
    ...merged,
    achievements: {
      ...merged.achievements,
      pinnedIds: ['first-step', 'non-existent-id', 'early-bird', 'daily-log-1', 'first-step']
    }
  });
  assert.deepEqual(normalized?.achievements?.pinnedIds, ['first-step', 'early-bird', 'daily-log-1']);
});

test('filterTrayPendingTodos filters by scope and priority accurately', () => {
  const ref = new Date(2026, 11, 25, 10, 0, 0); // 2026-12-25 (Fri), weekKey = 20261225
  const base = {
    notes: '',
    tags: [],
    isCompleted: false,
    createdAt: ref.toISOString(),
    updatedAt: ref.toISOString(),
    isPinned: false,
    isDeleted: false
  };

  const todos: TodoItem[] = [
    { ...base, id: 'd-today-p2', title: '今日重要', scope: 'daily', targetDate: new Date(2026, 11, 25, 9, 0).toISOString(), priority: 2 },
    { ...base, id: 'd-today-p1', title: '今日关注', scope: 'daily', targetDate: new Date(2026, 11, 25, 9, 0).toISOString(), priority: 1 },
    { ...base, id: 'd-yesterday-p3', title: '昨日紧急', scope: 'daily', targetDate: new Date(2026, 11, 24, 9, 0).toISOString(), priority: 3 },
    { ...base, id: 'd-tomorrow-p2', title: '明日待办', scope: 'daily', targetDate: new Date(2026, 11, 26, 9, 0).toISOString(), priority: 2 },
    { ...base, id: 'w-thisweek-p1', title: '本周关注', scope: 'weekly', targetDate: new Date(2026, 11, 23, 9, 0).toISOString(), priority: 1 },
    { ...base, id: 'w-thisweek-p2', title: '本周重要', scope: 'weekly', targetDate: new Date(2026, 11, 25, 9, 0).toISOString(), priority: 2 },
    { ...base, id: 'w-lastweek-p3', title: '上周紧急', scope: 'weekly', targetDate: new Date(2026, 11, 18, 9, 0).toISOString(), priority: 3 },
    { ...base, id: 'd-completed', title: '今日已完成', scope: 'daily', targetDate: new Date(2026, 11, 25, 9, 0).toISOString(), priority: 2, isCompleted: true }
  ];

  // Default: all eligible pending todos (today/overdue daily + this week's weekly)
  assert.deepEqual(
    filterTrayPendingTodos(todos, 'all', 'all', ref).map((t) => t.id),
    ['d-today-p2', 'd-today-p1', 'd-yesterday-p3', 'w-thisweek-p1', 'w-thisweek-p2']
  );

  // Filter by scope = daily
  assert.deepEqual(
    filterTrayPendingTodos(todos, 'daily', 'all', ref).map((t) => t.id),
    ['d-today-p2', 'd-today-p1', 'd-yesterday-p3']
  );

  // Filter by scope = weekly (includes non-important priority 1 too)
  assert.deepEqual(
    filterTrayPendingTodos(todos, 'weekly', 'all', ref).map((t) => t.id),
    ['w-thisweek-p1', 'w-thisweek-p2']
  );

  // Filter by priority = 1 across all scopes
  assert.deepEqual(
    filterTrayPendingTodos(todos, 'all', 1, ref).map((t) => t.id),
    ['d-today-p1', 'w-thisweek-p1']
  );

  // Combined scope = daily & priority = 1
  assert.deepEqual(
    filterTrayPendingTodos(todos, 'daily', 1, ref).map((t) => t.id),
    ['d-today-p1']
  );

  // Linked quick-add defaults
  assert.deepEqual(resolveTrayQuickAddDefaults('all', 'all'), { scope: 'daily', priority: 1 });
  assert.deepEqual(resolveTrayQuickAddDefaults('weekly', 'all'), { scope: 'weekly', priority: 1 });
  assert.deepEqual(resolveTrayQuickAddDefaults('all', 3), { scope: 'daily', priority: 3 });
  assert.deepEqual(resolveTrayQuickAddDefaults('weekly', 2), { scope: 'weekly', priority: 2 });
});

test('Snoozing one-time reminder by 1 hour updates remindAt directly and re-triggers at the new time', () => {
  const scheduled = dateAt(16, 0, new Date(2026, 11, 25)); // 16:00
  const fireNow = new Date(scheduled.getTime() + 5_000); // 16:00:05
  const settings = {
    ...defaultSettings(),
    dailyMorningReminderEnabled: false,
    weeklySummaryReminderEnabled: false
  };

  const baseTodo: TodoItem = {
    id: 'one-time-1',
    title: '发版复盘会议',
    notes: '',
    scope: 'daily',
    targetDate: scheduled.toISOString(),
    priority: 2,
    tags: [],
    isCompleted: false,
    createdAt: scheduled.toISOString(),
    updatedAt: scheduled.toISOString(),
    isPinned: false,
    isDeleted: false,
    reminder: {
      isEnabled: true,
      remindAt: scheduled.toISOString(),
      repeatRule: 'none',
      useStrongAlert: true,
      snoozedUntil: null,
      lastTriggeredAt: null
    }
  };

  // 1. Scheduled reminder fires at 16:00:05 -> disables one-time reminder
  const firstRun = evaluateDueReminders([baseTodo], settings, fireNow);
  assert.equal(firstRun.triggered.length, 1);
  assert.equal(firstRun.updatedTodos[0].reminder?.isEnabled, false);

  // 2. User clicks "1小时后" at 16:00:10 -> remindAt MUST be updated to 17:00:10
  const snoozeAt = new Date(fireNow.getTime() + 5_000);
  const expectedNextISO = new Date(snoozeAt.getTime() + 60 * 60_000).toISOString();
  const snoozedReminder = applySnoozeToReminder(firstRun.updatedTodos[0].reminder, 60, snoozeAt);
  assert.equal(snoozedReminder.isEnabled, true);
  assert.equal(snoozedReminder.remindAt, expectedNextISO);
  assert.equal(snoozedReminder.snoozedUntil, null);
  assert.equal(snoozedReminder.lastTriggeredAt, null);
  assert.equal(getEffectiveReminderISO(snoozedReminder), expectedNextISO);

  const snoozedTodo: TodoItem = { ...firstRun.updatedTodos[0], reminder: snoozedReminder };

  // 3. Should NOT fire 30 minutes later (16:30:10)
  const midCheck = evaluateDueReminders(
    [snoozedTodo],
    settings,
    new Date(snoozeAt.getTime() + 30 * 60_000)
  );
  assert.equal(midCheck.triggered.length, 0);

  // 4. SHOULD fire at 17:00:10 (+60m)
  const dueCheck = evaluateDueReminders([snoozedTodo], settings, new Date(expectedNextISO));
  assert.equal(dueCheck.triggered.length, 1);
  assert.equal(dueCheck.updatedTodos[0].reminder?.isEnabled, false);
});

test('Snoozing repeating reminder delays current occurrence while preserving future regular schedule', () => {
  const scheduled = dateAt(9, 0, new Date(2026, 11, 25)); // 09:00 daily
  const settings = {
    ...defaultSettings(),
    dailyMorningReminderEnabled: false,
    weeklySummaryReminderEnabled: false
  };

  const dailyTodo: TodoItem = {
    id: 'daily-1',
    title: '晨会同步',
    notes: '',
    scope: 'daily',
    targetDate: scheduled.toISOString(),
    priority: 2,
    tags: [],
    isCompleted: false,
    createdAt: scheduled.toISOString(),
    updatedAt: scheduled.toISOString(),
    isPinned: false,
    isDeleted: false,
    reminder: {
      isEnabled: true,
      remindAt: scheduled.toISOString(),
      repeatRule: 'daily',
      useStrongAlert: true
    }
  };

  // Fires at 09:00 -> advances regular remindAt to tomorrow 09:00
  const firstRun = evaluateDueReminders([dailyTodo], settings, scheduled);
  assert.equal(firstRun.triggered.length, 1);
  const tomorrowSlot = firstRun.updatedTodos[0].reminder!.remindAt;
  assert.equal(new Date(tomorrowSlot).getDate(), 26);
  assert.equal(new Date(tomorrowSlot).getHours(), 9);

  // User clicks "1小时后" at 09:01 -> effective reminder is today 10:01, regular slot stays tomorrow 09:00
  const snoozeAt = new Date(scheduled.getTime() + 60_000);
  const expectedSnoozeISO = new Date(snoozeAt.getTime() + 60 * 60_000).toISOString();
  const snoozedRem = applySnoozeToReminder(firstRun.updatedTodos[0].reminder, 60, snoozeAt);
  assert.equal(snoozedRem.isEnabled, true);
  assert.equal(snoozedRem.snoozedUntil, expectedSnoozeISO);
  assert.equal(snoozedRem.remindAt, tomorrowSlot);
  assert.equal(getEffectiveReminderISO(snoozedRem), expectedSnoozeISO);

  // Fires at 10:01 -> clears snoozedUntil and preserves tomorrow 09:00 instead of drifting to 10:01
  const snoozedFire = evaluateDueReminders(
    [{ ...firstRun.updatedTodos[0], reminder: snoozedRem }],
    settings,
    new Date(expectedSnoozeISO)
  );
  assert.equal(snoozedFire.triggered.length, 1);
  assert.equal(snoozedFire.updatedTodos[0].reminder?.isEnabled, true);
  assert.equal(snoozedFire.updatedTodos[0].reminder?.snoozedUntil, null);
  assert.equal(snoozedFire.updatedTodos[0].reminder?.remindAt, tomorrowSlot);

  // Deferring to tomorrow morning resets snooze and lastTriggeredAt cleanly
  const tomorrowRem = applySnoozeToTomorrow(snoozedFire.updatedTodos[0].reminder, 9, 30, snoozeAt);
  assert.equal(tomorrowRem.isEnabled, true);
  assert.equal(tomorrowRem.snoozedUntil, null);
  assert.equal(tomorrowRem.lastTriggeredAt, null);
  assert.equal(new Date(tomorrowRem.remindAt).getDate(), 26);
  assert.equal(new Date(tomorrowRem.remindAt).getHours(), 9);
  assert.equal(new Date(tomorrowRem.remindAt).getMinutes(), 30);
});

test('Repeating reminders anchor original HH:mm across wake-from-sleep without drift', () => {
  // Scheduled daily at 09:00 on Mon 2026-12-21, laptop wakes up 2 days later at 11:43 on Wed 2026-12-23
  const scheduled = dateAt(9, 0, new Date(2026, 11, 21));
  const wakeNow = dateAt(11, 43, new Date(2026, 11, 23));

  const nextDaily = nextAnchoredRepeatDate('daily', scheduled, wakeNow);
  assert.ok(nextDaily);
  assert.equal(nextDaily.getDate(), 24);
  assert.equal(nextDaily.getHours(), 9);
  assert.equal(nextDaily.getMinutes(), 0);

  // Scheduled Friday 09:00 weekdays rule, wakes Friday 14:20 -> advances to Monday 09:00 (not 14:20)
  const friScheduled = dateAt(9, 0, new Date(2026, 11, 25)); // Friday
  const friAfternoon = dateAt(14, 20, new Date(2026, 11, 25));
  const nextWeekday = nextAnchoredRepeatDate('weekdays', friScheduled, friAfternoon);
  assert.ok(nextWeekday);
  assert.equal(nextWeekday.getDay(), 1); // Monday
  assert.equal(nextWeekday.getDate(), 28);
  assert.equal(nextWeekday.getHours(), 9);
  assert.equal(nextWeekday.getMinutes(), 0);

  // Weekly rule preserves weekday & HH:mm
  const nextWeekly = nextAnchoredRepeatDate('weekly', friScheduled, dateAt(16, 15, new Date(2026, 11, 27)));
  assert.ok(nextWeekly);
  assert.equal(nextWeekly.getDay(), 5); // Friday
  assert.equal(nextWeekly.getHours(), 9);
  assert.equal(nextWeekly.getMinutes(), 0);

  // End-to-end through evaluateDueReminders
  const settings = {
    ...defaultSettings(),
    dailyMorningReminderEnabled: false,
    weeklySummaryReminderEnabled: false
  };
  const todo: TodoItem = {
    id: 'sleep-drift-1',
    title: '每日站会',
    notes: '',
    scope: 'daily',
    targetDate: scheduled.toISOString(),
    priority: 2,
    tags: [],
    isCompleted: false,
    createdAt: scheduled.toISOString(),
    updatedAt: scheduled.toISOString(),
    isPinned: false,
    isDeleted: false,
    reminder: {
      isEnabled: true,
      remindAt: scheduled.toISOString(),
      repeatRule: 'daily',
      useStrongAlert: true
    }
  };
  const res = evaluateDueReminders([todo], settings, wakeNow);
  assert.equal(res.triggered.length, 1);
  const advanced = new Date(res.updatedTodos[0].reminder!.remindAt);
  assert.equal(advanced.getDate(), 24);
  assert.equal(advanced.getHours(), 9);
  assert.equal(advanced.getMinutes(), 0);
});

test('Quick input parsing handles prefix-overlapping tags, inline priorities, code fences, and permanent export timestamps', () => {
  // Prefix tag bug: #开发 must not corrupt #开发文档
  assert.equal(stripInlineTags('整理 #开发 与 #开发文档 方案', ['开发', '开发文档']), '整理 与 方案');

  const parsedUrgent = parseQuickInput('修复支付回调超时 !紧急 #后端 #后端接口', 1);
  assert.equal(parsedUrgent.title, '修复支付回调超时');
  assert.equal(parsedUrgent.priority, 3);
  assert.deepEqual(parsedUrgent.tags, ['后端', '后端接口']);

  const parsedImportant = parseQuickInput('准备评审材料 !p1 #架构', 0);
  assert.equal(parsedImportant.title, '准备评审材料');
  assert.equal(parsedImportant.priority, 2);
  assert.deepEqual(parsedImportant.tags, ['架构']);

  // Typora parser skips checklist-like lines inside fenced code blocks
  const mdWithCode = [
    '# 20261225 周待办',
    '- [ ] 真实任务 #开发',
    '```markdown',
    '- [ ] 代码示例里的假任务 #示例',
    '```',
    '- [x] 第二个真实任务'
  ].join('\n');
  const parsedMd = parseSingleTyporaMarkdown('20261225周待办', mdWithCode);
  assert.equal(parsedMd.todos.length, 2);
  assert.equal(parsedMd.todos[0].title, '真实任务');
  assert.equal(parsedMd.todos[1].title, '第二个真实任务');

  // Export uses explicit YYYY-MM-DD HH:mm rather than ephemeral "今天"
  const due = dateAt(18, 30, new Date(2026, 11, 25));
  const exported = renderWeeklyTodosMarkdown('20261225', [
    {
      id: 'exp-1',
      title: '交付核心功能',
      notes: '',
      scope: 'weekly',
      targetDate: due.toISOString(),
      dueDate: due.toISOString(),
      priority: 2,
      tags: ['工作'],
      isCompleted: false,
      createdAt: due.toISOString(),
      updatedAt: due.toISOString(),
      isPinned: false,
      isDeleted: false
    }
  ]);
  assert.ok(exported.includes('截止 2026-12-25 18:30'));
  assert.ok(!exported.includes('今天'));
});

test('Deleted CustomDayMark tombstone survives WebDAV merge and is ignored by schedule lookup', () => {
  const t1 = '2026-12-24T08:00:00Z';
  const t2 = '2026-12-24T12:00:00Z';

  const local: WorkspaceSnapshot = {
    schemaVersion: 1,
    updatedAt: t2,
    todos: [],
    notes: [],
    tags: [],
    customDayMarks: {
      '2026-12-24': { kind: 'leave', label: '年假', updatedAt: t2, isDeleted: true }
    }
  };
  const remote: WorkspaceSnapshot = {
    schemaVersion: 1,
    updatedAt: t1,
    todos: [],
    notes: [],
    tags: [],
    customDayMarks: {
      '2026-12-24': { kind: 'leave', label: '年假', updatedAt: t1 }
    }
  };

  const merged = mergeSnapshots(local, remote);
  assert.equal(merged.customDayMarks?.['2026-12-24']?.isDeleted, true);

  const normalized = normalizeWorkspaceSnapshot(merged);
  assert.equal(normalized?.customDayMarks?.['2026-12-24']?.isDeleted, true);

  // Schedule lookup treats tombstoned day as normal workday again
  const info = getDayScheduleInfo(new Date(2026, 11, 24), normalized?.customDayMarks);
  assert.equal(info.kind, 'workday');
  assert.equal(info.isCustom, false);
});

test('Weekly summary attributes rollover tasks completed this week by completedAt', () => {
  const lastWeek = new Date(2026, 11, 16); // Week 20261218
  const thisWeek = new Date(2026, 11, 24); // Week 20261225
  const todos: TodoItem[] = [
    {
      id: 'late-done',
      title: '上周排期本周收尾任务',
      notes: '',
      scope: 'daily',
      targetDate: lastWeek.toISOString(),
      priority: 2,
      tags: ['开发'],
      isCompleted: true,
      completedAt: dateAt(15, 0, thisWeek).toISOString(),
      createdAt: lastWeek.toISOString(),
      updatedAt: thisWeek.toISOString(),
      isPinned: false,
      isDeleted: false
    }
  ];
  const md = generateWeeklySummary(thisWeek, todos, []);
  assert.ok(md.includes('上周排期本周收尾任务'));
  assert.ok(md.includes('12月24日'));
});

test('weekNumber is consistent across year boundaries and SemVer handles numeric prereleases & Intel Mac assets', () => {
  // 2028-01-03 is Monday whose Friday is 2028-01-07 -> Week 1 of 2028 (previously returned 2)
  assert.equal(weekNumber(new Date(2028, 0, 3)), 1);
  assert.equal(weekNumber(new Date(2028, 0, 10)), 2);
  // 2026-01-02 is Friday -> Week 1 of 2026
  assert.equal(weekNumber(new Date(2026, 0, 2)), 1);

  // SemVer 2.0 numeric prerelease ordering
  assert.equal(compareSemver('1.0.0-beta.10', '1.0.0-beta.2'), 1);
  assert.equal(compareSemver('1.0.0-rc.1', '1.0.0-beta.99'), 1);

  // Intel Mac (x64) must not select an aarch64 DMG
  const armOnlyAssets = [
    { name: 'PulseNote_1.0.5_aarch64.dmg', downloadUrl: 'https://github.com/a/b/r/arm.dmg', size: 7_000_000 }
  ];
  assert.equal(selectPlatformReleaseAsset(armOnlyAssets, 'darwin', 'x64'), null);
  assert.equal(
    selectPlatformReleaseAsset(armOnlyAssets, 'darwin', 'arm64')?.name,
    'PulseNote_1.0.5_aarch64.dmg'
  );
});

test('normalizeSettings validates webDAVProxyMode and trims proxy URL safely', () => {
  const defaults = normalizeSettings({});
  assert.equal(defaults.webDAVProxyMode, 'auto');
  assert.equal(defaults.webDAVProxyURL, '');

  const direct = normalizeSettings({ webDAVProxyMode: 'direct', webDAVProxyURL: '  http://127.0.0.1:7890  ' });
  assert.equal(direct.webDAVProxyMode, 'direct');
  assert.equal(direct.webDAVProxyURL, 'http://127.0.0.1:7890');

  const custom = normalizeSettings({ webDAVProxyMode: 'custom', webDAVProxyURL: 'socks5://127.0.0.1:7891' });
  assert.equal(custom.webDAVProxyMode, 'custom');
  assert.equal(custom.webDAVProxyURL, 'socks5://127.0.0.1:7891');

  const invalid = normalizeSettings({ webDAVProxyMode: 'invalid-mode' as never });
  assert.equal(invalid.webDAVProxyMode, 'auto');
});

test('settingsDraft dirty detection ignores background bookkeeping fields and sanitizes editable values', () => {
  const saved = defaultSettings();
  const withBookkeepingOnly = {
    ...saved,
    lastMorningBriefingDayKey: '2026-12-26',
    lastWeeklySummaryPromptWeekKey: '20261225',
    lastWebDAVSyncAt: '2026-12-26T08:00:00Z'
  };
  assert.equal(hasSettingsKeysChanged(saved, withBookkeepingOnly, EDITABLE_SETTINGS_KEYS), false);

  // Whitespace-only difference in paths/URLs should not mark dirty
  const withWhitespace = {
    ...saved,
    customStorageFolderPath: '   ',
    webDAVRemoteFolder: '  PulseNote  '
  };
  assert.equal(hasSettingsKeysChanged(saved, withWhitespace, EDITABLE_SETTINGS_KEYS), false);

  // Changing proxy mode marks both editable and sync settings dirty
  const changedProxy = { ...saved, webDAVProxyMode: 'direct' as const };
  assert.equal(hasSettingsKeysChanged(saved, changedProxy, EDITABLE_SETTINGS_KEYS), true);
  assert.equal(hasSettingsKeysChanged(saved, changedProxy, SYNC_SETTINGS_KEYS), true);

  // Changing appearance marks editable dirty, but NOT sync settings dirty
  const changedTheme = { ...saved, appearanceMode: 'dark' as const };
  assert.equal(hasSettingsKeysChanged(saved, changedTheme, EDITABLE_SETTINGS_KEYS), true);
  assert.equal(hasSettingsKeysChanged(saved, changedTheme, SYNC_SETTINGS_KEYS), false);

  // Sanitization trims strings, restores default remote folder, and clamps auto sync minutes
  const sanitized = sanitizeSettingsDraft({
    ...saved,
    customStorageFolderPath: '  D:\\PulseNoteData  ',
    webDAVServerURL: '  https://dav.jianguoyun.com/dav/  ',
    webDAVUsername: '  user@example.com  ',
    webDAVPassword: '  app-secret-pass  ',
    webDAVRemoteFolder: '   ',
    webDAVProxyMode: 'custom',
    webDAVProxyURL: '  http://127.0.0.1:7890  ',
    webDAVAutoSyncMinutes: 999
  });
  assert.equal(sanitized.customStorageFolderPath, 'D:\\PulseNoteData');
  assert.equal(sanitized.webDAVServerURL, 'https://dav.jianguoyun.com/dav/');
  assert.equal(sanitized.webDAVUsername, 'user@example.com');
  assert.equal(sanitized.webDAVPassword, 'app-secret-pass');
  assert.equal(sanitized.webDAVRemoteFolder, 'PulseNote');
  assert.equal(sanitized.webDAVProxyMode, 'custom');
  assert.equal(sanitized.webDAVProxyURL, 'http://127.0.0.1:7890');
  assert.equal(sanitized.webDAVAutoSyncMinutes, 120);
});

test('sanitizeFolderPathInput and areFolderPathsEqual handle Windows and POSIX paths cleanly', () => {
  assert.equal(sanitizeFolderPathInput('  "D:\\PulseNoteData"  ', 'win32'), 'D:\\PulseNoteData');
  assert.equal(sanitizeFolderPathInput("'D:\\PulseNoteData\\'", 'win32'), 'D:\\PulseNoteData');
  assert.equal(sanitizeFolderPathInput('\\\\?\\D:\\PulseNoteData\\', 'win32'), 'D:\\PulseNoteData');
  assert.equal(sanitizeFolderPathInput('\\\\?\\UNC\\nas\\share\\data\\', 'win32'), '\\\\nas\\share\\data');
  assert.equal(sanitizeFolderPathInput('D:/PulseNote/Data/', 'win32'), 'D:\\PulseNote\\Data');
  assert.equal(sanitizeFolderPathInput('D:', 'win32'), 'D:\\');
  assert.equal(sanitizeFolderPathInput('D:/', 'win32'), 'D:\\');
  assert.equal(sanitizeFolderPathInput('/Users/test/PulseNote/', 'darwin'), '/Users/test/PulseNote');
  assert.equal(sanitizeFolderPathInput('  "/Users/test/PulseNote/"  ', 'darwin'), '/Users/test/PulseNote');
  assert.equal(sanitizeFolderPathInput('/', 'darwin'), '/');

  assert.equal(areFolderPathsEqual('D:\\PulseNoteData\\', 'd:/pulsenotedata', 'win32'), true);
  assert.equal(areFolderPathsEqual('"D:\\Data"', 'D:\\Data', 'win32'), true);
  assert.equal(areFolderPathsEqual('D:\\Data', 'E:\\Data', 'win32'), false);
  assert.equal(areFolderPathsEqual('/Users/a/Data/', '/Users/a/Data', 'darwin'), true);
  assert.equal(areFolderPathsEqual('/Users/a/Data', '/Users/a/data', 'darwin'), false);
});

test('mergeSnapshots honors permanent purge tombstones without resurrecting emptied trash items', () => {
  const tOld = '2026-12-26T08:00:00.000Z';
  const tPurge = '2026-12-26T10:00:00.000Z';
  const tRestore = '2026-12-26T12:00:00.000Z';

  const makeTodo = (id: string, isDeleted: boolean, updatedAt: string): TodoItem => ({
    id,
    title: `Todo ${id}`,
    notes: '',
    scope: 'daily',
    targetDate: tOld,
    dueDate: null,
    parentWeeklyTodoID: null,
    priority: 1,
    tags: [],
    isCompleted: false,
    completedAt: null,
    createdAt: tOld,
    updatedAt,
    reminder: null,
    isPinned: false,
    isDeleted
  });

  const makeNote = (id: string, kind: WorkNote['kind'], isDeleted: boolean, updatedAt: string): WorkNote => ({
    id,
    kind,
    title: `Note ${id}`,
    content: 'content',
    dateKey: '2026-12-26',
    tags: [],
    isPinned: false,
    createdAt: tOld,
    updatedAt,
    isDeleted
  });

  // Local emptied trash (items gone, purge tombstones recorded). Remote still holds deleted copies.
  const local: WorkspaceSnapshot = {
    schemaVersion: 1,
    todos: [makeTodo('alive', false, tOld)],
    notes: [],
    tags: [],
    purgedTodoIds: {
      'trashed-todo': tPurge,
      'restored-later': tPurge
    },
    purgedNoteIds: {
      'trashed-note': tPurge,
      'trashed-daily': tPurge
    },
    updatedAt: tPurge
  };

  const remote: WorkspaceSnapshot = {
    schemaVersion: 1,
    todos: [
      makeTodo('alive', false, tOld),
      makeTodo('trashed-todo', true, tRestore), // even newer isDeleted timestamp must stay purged
      makeTodo('restored-later', false, tRestore) // explicitly restored/edited after purge -> survives!
    ],
    notes: [
      makeNote('trashed-note', 'quickNote', true, tOld),
      makeNote('trashed-daily', 'dailyLog', true, tOld)
    ],
    tags: [],
    updatedAt: tRestore
  };

  const merged = mergeSnapshots(local, remote);
  assert.deepEqual(
    merged.todos.map((t) => t.id).sort(),
    ['alive', 'restored-later']
  );
  assert.equal(merged.notes.length, 0);
  // Tombstone survives for purged items, cleared for item restored after purge
  assert.equal(merged.purgedTodoIds?.['trashed-todo'], tPurge);
  assert.equal(merged.purgedTodoIds?.['restored-later'], undefined);
  assert.equal(merged.purgedNoteIds?.['trashed-note'], tPurge);
  assert.equal(merged.purgedNoteIds?.['trashed-daily'], tPurge);

  // Normalization preserves purge maps and stays backward-compatible when omitted
  const normalized = normalizeWorkspaceSnapshot(merged);
  assert.equal(normalized?.purgedTodoIds?.['trashed-todo'], tPurge);
  assert.equal(normalized?.purgedNoteIds?.['trashed-note'], tPurge);

  const legacy = normalizeWorkspaceSnapshot({ schemaVersion: 1, todos: [], notes: [], tags: [], updatedAt: tOld });
  assert.equal(legacy?.purgedTodoIds, undefined);
  assert.equal(legacy?.purgedNoteIds, undefined);

  // Purge tombstone propagates in reverse direction too (remote purged, local still holds trashed item)
  const reverse = mergeSnapshots(
    { schemaVersion: 1, todos: [makeTodo('trashed-todo', true, tOld)], notes: [], tags: [], updatedAt: tOld },
    { schemaVersion: 1, todos: [], notes: [], tags: [], purgedTodoIds: { 'trashed-todo': tPurge }, updatedAt: tPurge }
  );
  assert.equal(reverse.todos.length, 0);
  assert.equal(reverse.purgedTodoIds?.['trashed-todo'], tPurge);
});
