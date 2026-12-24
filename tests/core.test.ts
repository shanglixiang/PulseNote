import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dateAt,
  getDeadlineSummaryText,
  getDeadlineUrgency,
  monthGridDays,
  weekKey
} from '../src/shared/dateHelpers';
import { parseSingleTyporaMarkdown } from '../src/shared/typoraParser';
import {
  defaultSettings,
  normalizeRepeatRule,
  normalizeSettings,
  normalizeWorkspaceSnapshot,
  TagItem,
  TodoItem,
  WorkNote,
  WorkspaceSnapshot
} from '../src/shared/types';
import { resolveTodoTintColor } from '../src/shared/tint';
import { getDayScheduleInfo } from '../src/shared/chineseCalendar';
import {
  applyMirrorPrefix,
  compareSemver,
  selectPlatformReleaseAsset
} from '../src/shared/semver';
import { evaluateDueReminders } from '../src/shared/reminderEngine';
import { mergeSnapshots } from '../src/shared/merge';
import { generateWeeklySummary } from '../src/shared/summary';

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
