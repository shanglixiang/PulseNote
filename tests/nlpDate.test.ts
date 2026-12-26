import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describeQuickSchedule,
  parseNaturalDate,
  parseQuickCapture,
  parseSmallNumber,
  resolveQuickSchedule
} from '../src/shared/nlpDate';
import { dayKey } from '../src/shared/dateHelpers';

// Fixed anchor: Saturday, 2026-12-26 10:00 local time
const NOW = new Date(2026, 11, 26, 10, 0, 0, 0);

test('parseSmallNumber handles Arabic and simple Chinese numerals', () => {
  assert.equal(parseSmallNumber('3'), 3);
  assert.equal(parseSmallNumber('15'), 15);
  assert.equal(parseSmallNumber('三'), 3);
  assert.equal(parseSmallNumber('两'), 2);
  assert.equal(parseSmallNumber('十'), 10);
  assert.equal(parseSmallNumber('十二'), 12);
  assert.equal(parseSmallNumber('二十三'), 23);
  assert.equal(parseSmallNumber(''), null);
});

test('parses relative day + afternoon time 「明天下午3点 跟进合同」', () => {
  const res = parseNaturalDate('明天下午3点 跟进合同', NOW);
  assert.equal(res.text, '跟进合同');
  assert.equal(res.date && dayKey(res.date), '2026-12-27');
  assert.deepEqual(res.time, { hour: 15, minute: 0 });
  assert.equal(res.isDeadline, false);
  assert.equal(res.isRelativeTime, false);

  const sched = resolveQuickSchedule(res, NOW);
  assert.equal(dayKey(sched.targetDate), '2026-12-27');
  assert.equal(sched.dueDate?.getHours(), 15);
  assert.equal(sched.dueDate?.getMinutes(), 0);
  assert.match(describeQuickSchedule(res, NOW), /明天 12\/27 周日 · 15:00 截止/);
});

test('parses deadline phrases 「周五前 提交周报」 and keeps context day', () => {
  // NOW is Sat 2026-12-26 → upcoming Friday is 2027-01-01
  const res = parseNaturalDate('周五前 提交周报', NOW);
  assert.equal(res.text, '提交周报');
  assert.equal(res.date && dayKey(res.date), '2027-01-01');
  assert.equal(res.time, null);
  assert.equal(res.isDeadline, true);

  const sched = resolveQuickSchedule(res, NOW);
  assert.equal(dayKey(sched.targetDate), '2026-12-26');
  assert.equal(sched.dueDate && dayKey(sched.dueDate), '2027-01-01');
  assert.equal(sched.dueDate?.getHours(), 18);
});

test('parses weekday + HH:MM 「下周一 10:30 评审」 and explicit dates 「12月31日 年终总结」', () => {
  // Sat 2026-12-26 → next Monday is 2026-12-28
  const r1 = parseNaturalDate('下周一 10:30 需求评审', NOW);
  assert.equal(r1.text, '需求评审');
  assert.equal(r1.date && dayKey(r1.date), '2026-12-28');
  assert.deepEqual(r1.time, { hour: 10, minute: 30 });

  const r2 = parseNaturalDate('12月31日 年终总结', NOW);
  assert.equal(r2.text, '年终总结');
  assert.equal(r2.date && dayKey(r2.date), '2026-12-31');

  // Past month/day rolls to next year
  const r3 = parseNaturalDate('1月5号 季度计划', NOW);
  assert.equal(r3.date && dayKey(r3.date), '2027-01-05');

  // Standalone MM-DD
  const r4 = parseNaturalDate('12-30 财务报销', NOW);
  assert.equal(r4.text, '财务报销');
  assert.equal(r4.date && dayKey(r4.date), '2026-12-30');
});

test('handles 明早 / 今晚 period hints accurately', () => {
  const rMorning = parseNaturalDate('明早6点 赶高铁', NOW);
  assert.equal(rMorning.text, '赶高铁');
  assert.equal(rMorning.date && dayKey(rMorning.date), '2026-12-27');
  assert.deepEqual(rMorning.time, { hour: 6, minute: 0 });

  const rEvening = parseNaturalDate('今晚8点半 复盘', NOW);
  assert.equal(rEvening.text, '复盘');
  assert.equal(rEvening.date && dayKey(rEvening.date), '2026-12-26');
  assert.deepEqual(rEvening.time, { hour: 20, minute: 30 });
});

test('parses relative time & day offsets 「30分钟后」「2小时后」「3天后」', () => {
  const rMin = parseNaturalDate('30分钟后 回电话', NOW);
  assert.equal(rMin.text, '回电话');
  assert.equal(rMin.isRelativeTime, true);
  assert.deepEqual(rMin.time, { hour: 10, minute: 30 });
  const sMin = resolveQuickSchedule(rMin, NOW);
  assert.equal(sMin.exactRemindAt?.getHours(), 10);
  assert.equal(sMin.exactRemindAt?.getMinutes(), 30);

  const rHr = parseNaturalDate('2小时后 检查构建状态', NOW);
  assert.equal(rHr.text, '检查构建状态');
  assert.equal(rHr.isRelativeTime, true);
  assert.deepEqual(rHr.time, { hour: 12, minute: 0 });

  const rHalf = parseNaturalDate('半小时后 发版', NOW);
  assert.equal(rHalf.text, '发版');
  assert.deepEqual(rHalf.time, { hour: 10, minute: 30 });

  const rDays = parseNaturalDate('3天后 客户回访', NOW);
  assert.equal(rDays.text, '客户回访');
  assert.equal(rDays.date && dayKey(rDays.date), '2026-12-29');
  assert.equal(rDays.isRelativeTime, false);
});

test('does NOT misparse common Chinese work phrases or recurring text', () => {
  const falsePositives = [
    '整理两点原因',
    '汇报3点进展',
    '修改一点细节',
    '跟进前端性能优化',
    '每周一 团队站会',
    '3号楼开会',
    '准备周报和月报'
  ];
  for (const sample of falsePositives) {
    const res = parseNaturalDate(sample, NOW);
    assert.equal(res.matches.length, 0, `unexpected match on "${sample}": ${res.matches.join(',')}`);
    assert.equal(res.text, sample);
  }
});

test('parseQuickCapture combines tags, priority, and natural-language date without breaking bare dates', () => {
  const p1 = parseQuickCapture('明天下午3点 跟进合同 #沟通 #客户 !紧急', 1, { now: NOW });
  assert.equal(p1.title, '跟进合同');
  assert.equal(p1.priority, 3);
  assert.deepEqual(p1.tags, ['沟通', '客户']);
  assert.equal(p1.hasSchedule, true);
  assert.equal(p1.dateResult?.date && dayKey(p1.dateResult.date), '2026-12-27');
  assert.deepEqual(p1.dateResult?.time, { hour: 15, minute: 0 });

  // Input containing only a date falls back to keeping raw text as title
  const p2 = parseQuickCapture('明天', 1, { now: NOW });
  assert.equal(p2.title, '明天');
  assert.equal(p2.hasSchedule, false);
  assert.ok(p2.dateResult);

  // Disabling date parsing preserves the literal date phrase
  const p3 = parseQuickCapture('明天下午3点 跟进合同 #沟通', 1, { now: NOW, disableDate: true });
  assert.equal(p3.title, '明天下午3点 跟进合同');
  assert.equal(p3.hasSchedule, false);
  assert.deepEqual(p3.tags, ['沟通']);
});
