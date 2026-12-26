import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAIReportMessages,
  collectPeriodReportData,
  formatReportForIM,
  renderReportFromTemplate
} from '../src/shared/reportEngine';
import { TodoItem, WorkNote } from '../src/shared/types';

function makeTodo(overrides: Partial<TodoItem>): TodoItem {
  return {
    id: overrides.id ?? 't1',
    title: overrides.title ?? '默认任务',
    notes: overrides.notes ?? '',
    scope: overrides.scope ?? 'daily',
    targetDate: overrides.targetDate ?? '2026-12-10T00:00:00.000Z',
    dueDate: overrides.dueDate ?? null,
    parentWeeklyTodoID: null,
    priority: overrides.priority ?? 1,
    tags: overrides.tags ?? [],
    isCompleted: overrides.isCompleted ?? true,
    completedAt: overrides.completedAt ?? '2026-12-10T09:00:00.000Z',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-10T09:00:00.000Z',
    reminder: null,
    isPinned: false,
    isDeleted: false
  };
}

function makeNote(overrides: Partial<WorkNote>): WorkNote {
  return {
    id: overrides.id ?? 'n1',
    kind: overrides.kind ?? 'dailyLog',
    title: overrides.title ?? '日志',
    content: overrides.content ?? '- 完成架构设计',
    dateKey: overrides.dateKey ?? '2026-12-10',
    tags: [],
    isPinned: false,
    createdAt: '2026-12-10T08:00:00.000Z',
    updatedAt: '2026-12-10T08:00:00.000Z',
    isDeleted: false
  };
}

const SAMPLE_TODOS: TodoItem[] = [
  makeTodo({
    id: 'w1',
    title: '完成 PulseNote 1.4 同步与速记改造',
    scope: 'weekly',
    priority: 3,
    tags: ['开发', '重要紧急'],
    targetDate: '2026-12-11T00:00:00.000Z',
    completedAt: '2026-12-12T10:00:00.000Z'
  }),
  makeTodo({
    id: 'w2',
    title: 'Q4 性能优化方案落地',
    scope: 'weekly',
    priority: 2,
    tags: ['开发'],
    targetDate: '2026-11-15T00:00:00.000Z',
    completedAt: '2026-11-18T10:00:00.000Z'
  }),
  makeTodo({
    id: 'd1',
    title: '实现 ETag 防覆盖同步',
    scope: 'daily',
    priority: 2,
    tags: ['开发'],
    targetDate: '2026-12-10T00:00:00.000Z',
    completedAt: '2026-12-10T10:00:00.000Z'
  }),
  makeTodo({
    id: 'd2',
    title: '对齐客户需求清单',
    scope: 'daily',
    priority: 1,
    tags: ['沟通'],
    targetDate: '2026-12-14T00:00:00.000Z',
    completedAt: '2026-12-14T10:00:00.000Z'
  }),
  makeTodo({
    id: 'u1',
    title: '申请 Apple 签名证书',
    scope: 'weekly',
    priority: 2,
    tags: ['工作'],
    targetDate: '2026-12-20T00:00:00.000Z',
    isCompleted: false,
    completedAt: null
  }),
  makeTodo({
    id: 'old',
    title: '2025年旧任务',
    scope: 'daily',
    targetDate: '2025-12-01T00:00:00.000Z',
    completedAt: '2025-12-01T00:00:00.000Z'
  })
];

const SAMPLE_NOTES: WorkNote[] = [
  makeNote({ id: 'log1', kind: 'dailyLog', dateKey: '2026-12-10', content: '- 完成 ETag 逻辑与测试' }),
  makeNote({
    id: 'ws1',
    kind: 'weeklySummary',
    dateKey: '20261211',
    content: '# 20261211 周总结\n- 交付全局快捷键与同步优化'
  })
];

test('collectPeriodReportData aggregates monthly, quarterly, and yearly windows accurately', () => {
  const dec = collectPeriodReportData({ kind: 'monthly', year: 2026, month: 12 }, SAMPLE_TODOS, SAMPLE_NOTES);
  assert.equal(dec.stats.totalCompleted, 3); // w1, d1, d2
  assert.equal(dec.stats.weeklyCompleted, 1);
  assert.equal(dec.stats.weeklyTotal, 2); // w1 + u1
  assert.equal(dec.stats.weeklyCompletionRate, 50);
  assert.equal(dec.stats.unfinishedCount, 1);
  assert.equal(dec.stats.loggedDays, 1);
  assert.equal(dec.stats.weeklySummaryCount, 1);
  assert.equal(dec.stats.tagBreakdown[0].name, '开发');

  const q4 = collectPeriodReportData({ kind: 'quarterly', year: 2026, quarter: 4 }, SAMPLE_TODOS, SAMPLE_NOTES);
  assert.equal(q4.stats.totalCompleted, 4); // w1, w2, d1, d2
  assert.equal(q4.stats.monthlyCounts.length, 3);
  assert.equal(q4.stats.monthlyCounts.find((m) => m.month === 11)?.completed, 1);
  assert.equal(q4.stats.monthlyCounts.find((m) => m.month === 12)?.completed, 3);

  const yr = collectPeriodReportData({ kind: 'yearly', year: 2026 }, SAMPLE_TODOS, SAMPLE_NOTES);
  assert.equal(yr.stats.totalCompleted, 4); // excludes 2025 item
  assert.equal(yr.stats.monthlyCounts.length, 12);
});

test('renderReportFromTemplate renders built-in templates and custom placeholders', () => {
  const data = collectPeriodReportData({ kind: 'yearly', year: 2026 }, SAMPLE_TODOS, SAMPLE_NOTES);

  const yearEnd = renderReportFromTemplate(data, 'yearEnd');
  assert.match(yearEnd, /2026年度 工作总结与复盘/);
  assert.match(yearEnd, /月度产出节奏/);
  assert.match(yearEnd, /完成 PulseNote 1\.4 同步与速记改造/);

  const byTag = renderReportFromTemplate(data, 'byTag');
  assert.match(byTag, /### 开发/);
  assert.match(byTag, /### 沟通/);

  const custom = renderReportFromTemplate(
    data,
    'custom',
    '标题={{title}}\n完成={{totalCompleted}}\n周达成={{weeklyRate}}\n{{weeklyCompleted}}'
  );
  assert.match(custom, /标题=2026年度 工作总结与复盘/);
  assert.match(custom, /完成=4/);
  assert.match(custom, /周达成=67%/);
});

test('buildAIReportMessages enforces grounded facts and includes style instructions', () => {
  const data = collectPeriodReportData({ kind: 'monthly', year: 2026, month: 12 }, SAMPLE_TODOS, SAMPLE_NOTES);
  const { system, user } = buildAIReportMessages(data, '原始草稿内容', 'boss', '控制在300字内');
  assert.match(system, /严禁编造/);
  assert.match(system, /汇报给老板/);
  assert.match(system, /控制在300字内/);
  assert.match(user, /完成总数 3 项/);
  assert.match(user, /原始草稿内容/);
});

test('formatReportForIM cleans markdown into Feishu/DingTalk friendly text', () => {
  const md = [
    '# 20261225 周总结',
    '## 一、本周重点',
    '- [x] **完成同步** `#开发`',
    '- [ ] 申请证书',
    '| 指标 | 数据 |',
    '| --- | --- |',
    '| 完成数 | **12** 项 |'
  ].join('\n');
  const im = formatReportForIM(md);
  assert.match(im, /【20261225 周总结】/);
  assert.match(im, /▌一、本周重点/);
  assert.match(im, /✅ 完成同步 #开发/);
  assert.match(im, /⬜ 申请证书/);
  assert.match(im, /· 完成数：12 项/);
  assert.ok(!im.includes('**'));
});
