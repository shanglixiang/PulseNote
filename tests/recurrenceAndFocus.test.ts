import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNextRecurringTodo,
  computeNextRecurrenceDate,
  parseNaturalRecurrence,
  recurrenceSummaryText
} from '../src/shared/recurrence';
import {
  computeElapsedFocusSeconds,
  computeRecordableFocusMinutes,
  formatDurationClock,
  formatFocusMinutes,
  summarizeFocusSessions,
  summarizeTodayFocus
} from '../src/shared/focusEngine';
import { parseQuickCapture } from '../src/shared/nlpDate';
import { mergeSnapshots } from '../src/shared/merge';
import {
  buildAIReportMessages,
  collectPeriodReportData,
  renderReportFromTemplate
} from '../src/shared/reportEngine';
import {
  FocusSession,
  normalizeWorkspaceSnapshot,
  TodoItem,
  WorkspaceSnapshot
} from '../src/shared/types';
import { dateAt, dayKey } from '../src/shared/dateHelpers';

const makeTodo = (overrides: Partial<TodoItem>): TodoItem => ({
  id: 'todo-1',
  title: '默认任务',
  notes: '',
  scope: 'daily',
  targetDate: new Date(2026, 11, 25, 0, 0, 0).toISOString(), // Friday 2026-12-25
  priority: 1,
  tags: ['工作'],
  isCompleted: false,
  createdAt: new Date(2026, 11, 25, 9, 0, 0).toISOString(),
  updatedAt: new Date(2026, 11, 25, 9, 0, 0).toISOString(),
  isPinned: false,
  isDeleted: false,
  ...overrides
});

test('computeNextRecurrenceDate handles daily, weekdays, weekly, monthly clamping, overdue jump & endDate', () => {
  // Friday 2026-12-25 -> weekdays jumps to Monday 2026-12-28
  const fri = new Date(2026, 11, 25);
  const nextWd = computeNextRecurrenceDate(fri, { frequency: 'weekdays', interval: 1 }, fri);
  assert.equal(nextWd && dayKey(nextWd), '2026-12-28');

  // Monthly end-of-month clamping: Jan 31, 2026 -> Feb 28, 2026 (non-leap)
  const jan31 = new Date(2026, 0, 31);
  const febClamped = computeNextRecurrenceDate(jan31, { frequency: 'monthly', interval: 1 }, jan31);
  assert.equal(febClamped && dayKey(febClamped), '2026-02-28');

  // Overdue daily task from 5 days ago completed today jumps cleanly to tomorrow
  const fiveDaysAgo = new Date(2026, 11, 20);
  const today = new Date(2026, 11, 25);
  const nextOverdue = computeNextRecurrenceDate(
    fiveDaysAgo,
    { frequency: 'daily', interval: 1 },
    today
  );
  assert.equal(nextOverdue && dayKey(nextOverdue), '2026-12-26');

  // Bi-weekly with endDate cutoff returns null after endDate
  const capped = computeNextRecurrenceDate(
    fri,
    { frequency: 'weekly', interval: 2, endDate: '2027-01-01' },
    fri
  );
  assert.equal(capped, null);
});

test('buildNextRecurringTodo shifts dueDate & reminder cleanly and resets subtasks & focus counters', () => {
  const fri = new Date(2026, 11, 25);
  const item = makeTodo({
    id: 'orig-1',
    title: '每周发布核对',
    targetDate: fri.toISOString(),
    dueDate: dateAt(17, 30, fri).toISOString(),
    reminder: {
      isEnabled: false, // turned off when completed
      remindAt: dateAt(16, 0, fri).toISOString(),
      repeatRule: 'none',
      useStrongAlert: true,
      snoozedUntil: null,
      lastTriggeredAt: fri.toISOString()
    },
    recurrence: { frequency: 'weekly', interval: 1 },
    subtasks: [
      { id: 's1', title: '跑自动化测试', isCompleted: true },
      { id: 's2', title: '发布变更说明', isCompleted: true }
    ],
    focusMinutes: 50,
    pomodoroCount: 2
  });

  const next = buildNextRecurringTodo(item, fri);
  assert.ok(next);
  assert.notEqual(next.id, item.id);
  assert.equal(dayKey(new Date(next.targetDate)), '2027-01-01');
  assert.equal(next.dueDate && dayKey(new Date(next.dueDate)), '2027-01-01');
  assert.equal(next.dueDate && new Date(next.dueDate).getHours(), 17);
  assert.equal(next.dueDate && new Date(next.dueDate).getMinutes(), 30);
  assert.equal(next.reminder?.isEnabled, true);
  assert.equal(next.reminder && dayKey(new Date(next.reminder.remindAt)), '2027-01-01');
  assert.equal(next.reminder && new Date(next.reminder.remindAt).getHours(), 16);
  assert.equal(next.recurrence?.seriesId, 'orig-1');
  assert.equal(next.subtasks?.length, 2);
  assert.equal(next.subtasks?.every((st) => st.isCompleted === false), true);
  assert.equal(next.focusMinutes, undefined);
  assert.equal(next.pomodoroCount, undefined);
  assert.equal(recurrenceSummaryText(next.recurrence), '每周');
});

test('parseNaturalRecurrence & parseQuickCapture extract Chinese recurrence + time together', () => {
  // Saturday 2026-12-26 10:00
  const now = new Date(2026, 11, 26, 10, 0, 0);

  const r1 = parseQuickCapture('每周五 下午4点 提交周报 #工作 !重要', 1, { now });
  assert.equal(r1.title, '提交周报');
  assert.equal(r1.priority, 2);
  assert.deepEqual(r1.tags, ['工作']);
  assert.deepEqual(r1.recurrence, { frequency: 'weekly', interval: 1 });
  assert.equal(r1.dateResult?.date && dayKey(r1.dateResult.date), '2027-01-01');
  assert.deepEqual(r1.dateResult?.time, { hour: 16, minute: 0 });

  const r2 = parseNaturalRecurrence('每个工作日 写日报', now);
  assert.equal(r2.text, '写日报');
  assert.deepEqual(r2.recurrence, { frequency: 'weekdays', interval: 1 });
  // Saturday -> initial workday should be Monday 2026-12-28
  assert.equal(r2.initialDate && dayKey(r2.initialDate), '2026-12-28');

  const r3 = parseNaturalRecurrence('每月15号 核对发票', now);
  assert.equal(r3.text, '核对发票');
  assert.deepEqual(r3.recurrence, { frequency: 'monthly', interval: 1 });
  // Past Dec 15 -> Jan 15, 2027
  assert.equal(r3.initialDate && dayKey(r3.initialDate), '2027-01-15');
});

test('focusEngine formats clocks/durations and aggregates sessions accurately', () => {
  assert.equal(formatDurationClock(1500), '25:00');
  assert.equal(formatDurationClock(3665), '1:01:05');
  assert.equal(formatFocusMinutes(0), '0 分钟');
  assert.equal(formatFocusMinutes(45), '45 分钟');
  assert.equal(formatFocusMinutes(135), '2 小时 15 分钟');
  assert.equal(formatFocusMinutes(135, true), '2h 15m');
  assert.equal(computeRecordableFocusMinutes(59), 0);
  assert.equal(computeRecordableFocusMinutes(60), 1);
  assert.equal(computeElapsedFocusSeconds(10_000, 5_000, 25_000), 20);

  const day = new Date(2026, 11, 26, 10, 0, 0);
  const sessions: FocusSession[] = [
    {
      id: 'fs-1',
      todoId: 't1',
      todoTitle: '开发焦点引擎',
      tags: ['开发'],
      startedAt: new Date(2026, 11, 26, 9, 0, 0).toISOString(),
      endedAt: new Date(2026, 11, 26, 9, 25, 0).toISOString(),
      durationMinutes: 25,
      mode: 'pomodoro',
      completed: true
    },
    {
      id: 'fs-2',
      todoId: 't2',
      todoTitle: '需求评审',
      tags: ['沟通'],
      startedAt: new Date(2026, 11, 26, 10, 0, 0).toISOString(),
      endedAt: new Date(2026, 11, 26, 10, 35, 0).toISOString(),
      durationMinutes: 35,
      mode: 'stopwatch',
      completed: true
    },
    {
      id: 'fs-deleted',
      todoId: null,
      todoTitle: '误点记录',
      tags: [],
      startedAt: new Date(2026, 11, 26, 11, 0, 0).toISOString(),
      endedAt: new Date(2026, 11, 26, 11, 10, 0).toISOString(),
      durationMinutes: 10,
      mode: 'pomodoro',
      completed: true,
      isDeleted: true
    }
  ];

  const todaySummary = summarizeTodayFocus(sessions, day);
  assert.equal(todaySummary.totalMinutes, 60);
  assert.equal(todaySummary.pomodoroCount, 1);
  assert.equal(todaySummary.sessionCount, 2);

  const period = summarizeFocusSessions(
    sessions,
    new Date(2026, 11, 1).getTime(),
    new Date(2026, 11, 31, 23, 59, 59).getTime()
  );
  assert.equal(period.totalMinutes, 60);
  assert.equal(period.byTag[0].name, '沟通');
  assert.equal(period.byTag[0].minutes, 35);
  assert.equal(period.byTag[1].name, '开发');
  assert.equal(period.byTag[1].minutes, 25);
});

test('workspace normalization, WebDAV snapshot merge, and reportEngine preserve subtasks & focusSessions', () => {
  const s1: FocusSession = {
    id: 'f1',
    todoId: 't1',
    todoTitle: '核心架构重构',
    tags: ['开发'],
    startedAt: new Date(2026, 11, 24, 14, 0, 0).toISOString(),
    endedAt: new Date(2026, 11, 24, 14, 50, 0).toISOString(),
    durationMinutes: 50,
    mode: 'pomodoro',
    completed: true
  };
  const s2: FocusSession = {
    id: 'f2',
    todoId: 't1',
    todoTitle: '核心架构重构',
    tags: ['开发'],
    startedAt: new Date(2026, 11, 25, 10, 0, 0).toISOString(),
    endedAt: new Date(2026, 11, 25, 10, 25, 0).toISOString(),
    durationMinutes: 25,
    mode: 'pomodoro',
    completed: true
  };

  const t1 = makeTodo({
    id: 't1',
    title: '核心架构重构',
    scope: 'weekly',
    isCompleted: true,
    completedAt: new Date(2026, 11, 25, 11, 0, 0).toISOString(),
    tags: ['开发'],
    recurrence: { frequency: 'weekly', interval: 1 },
    subtasks: [{ id: 'st1', title: '完成数据层迁移', isCompleted: true }],
    focusMinutes: 75,
    pomodoroCount: 2
  });

  const localSnap: WorkspaceSnapshot = {
    schemaVersion: 1,
    todos: [t1],
    notes: [],
    tags: [],
    focusSessions: [s1],
    updatedAt: '2026-12-25T11:00:00Z'
  };
  const remoteSnap: WorkspaceSnapshot = {
    schemaVersion: 1,
    todos: [],
    notes: [],
    tags: [],
    focusSessions: [s2],
    updatedAt: '2026-12-25T11:05:00Z'
  };

  const merged = mergeSnapshots(localSnap, remoteSnap);
  assert.equal(merged.focusSessions?.length, 2);

  const normalized = normalizeWorkspaceSnapshot(merged);
  assert.ok(normalized);
  assert.equal(normalized.todos[0].subtasks?.length, 1);
  assert.equal(normalized.todos[0].recurrence?.frequency, 'weekly');
  assert.equal(normalized.todos[0].focusMinutes, 75);
  assert.equal(normalized.focusSessions?.length, 2);

  // Report engine surfaces focus time in stats, templates, and AI prompts
  const reportData = collectPeriodReportData(
    { kind: 'monthly', year: 2026, month: 12 },
    normalized.todos,
    normalized.notes,
    normalized.focusSessions
  );
  assert.equal(reportData.stats.focusTotalMinutes, 75);
  assert.equal(reportData.stats.focusPomodoroCount, 2);

  const yearEndMd = renderReportFromTemplate(reportData, 'yearEnd');
  assert.match(yearEndMd, /深度专注投入/);
  assert.match(yearEndMd, /1 小时 15 分钟/);

  const customMd = renderReportFromTemplate(
    reportData,
    'custom',
    '专注总计：{{focusTotal}}\n明细：{{focusStats}}'
  );
  assert.match(customMd, /专注总计：1 小时 15 分钟/);
  assert.match(customMd, /开发 1h 15m\(100%\)/);

  const aiMsgs = buildAIReportMessages(reportData, yearEndMd, 'boss');
  assert.match(aiMsgs.user, /专注投入：累计深度专注 1 小时 15 分钟/);
});
