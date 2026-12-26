import {
  AIReportStyle,
  FocusSession,
  PRIORITY_META,
  ReportTemplateId,
  TodoItem,
  WorkNote
} from './types';
import {
  FocusTagBreakdown,
  formatFocusMinutes,
  summarizeFocusSessions
} from './focusEngine';
import {
  chineseFullDate,
  dayKey,
  endOfWeek,
  parseCompactDate,
  parseDayKey,
  startOfDay,
  startOfWeek,
  weekDisplayTitle,
  weekKey,
  weekRangeText
} from './dateHelpers';

export type ReportPeriodKind = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export type ReportPeriodSpec =
  | { kind: 'weekly'; anchorDate: Date }
  | { kind: 'monthly'; year: number; month: number } // month: 1..12
  | { kind: 'quarterly'; year: number; quarter: 1 | 2 | 3 | 4 }
  | { kind: 'yearly'; year: number };

export interface PeriodTagStat {
  name: string;
  count: number;
  percent: number;
}

export interface MonthlyOutputBucket {
  month: number; // 1..12
  label: string;
  completed: number;
}

export interface PeriodReportStats {
  totalCompleted: number;
  weeklyCompleted: number;
  weeklyTotal: number;
  weeklyCompletionRate: number;
  dailyCompleted: number;
  unfinishedCount: number;
  highPriorityCompleted: number;
  onTimeCompleted: number;
  activeDays: number;
  loggedDays: number;
  weeklySummaryCount: number;
  tagBreakdown: PeriodTagStat[];
  monthlyCounts: MonthlyOutputBucket[];
  focusTotalMinutes: number;
  focusSessionCount: number;
  focusPomodoroCount: number;
  focusByTag: FocusTagBreakdown[];
}

export interface PeriodReportData {
  kind: ReportPeriodKind;
  title: string;
  shortLabel: string;
  rangeText: string;
  filePrefix: string;
  startDate: Date;
  endDate: Date;
  completedWeekly: TodoItem[];
  completedDaily: TodoItem[];
  unfinished: TodoItem[];
  dailyLogs: WorkNote[];
  weeklySummaries: WorkNote[];
  stats: PeriodReportStats;
}

export const DEFAULT_CUSTOM_REPORT_TEMPLATE = `# {{title}}（{{range}}）

> {{stats}}

## 一、核心成果与里程碑
{{weeklyCompleted}}

## 二、按项目 / 标签汇总
{{byTag}}

## 三、关键工作记录
{{dailyLogs}}

## 四、待跟进与下阶段计划
{{unfinished}}

## 五、个人复盘与思考
- 本阶段收获与亮点：
- 风险点与改进方向：
`;

export const CUSTOM_TEMPLATE_PLACEHOLDERS: Array<{ token: string; desc: string }> = [
  { token: '{{title}}', desc: '报告标题（如 2026年12月 工作月报）' },
  { token: '{{range}}', desc: '日期范围（如 2026-12-01 ~ 2026-12-31）' },
  { token: '{{stats}}', desc: '一句话核心统计概览' },
  { token: '{{totalCompleted}}', desc: '累计完成任务总数' },
  { token: '{{weeklyRate}}', desc: '周重点达成率（如 85%）' },
  { token: '{{activeDays}}', desc: '活跃工作日天数' },
  { token: '{{tagSummary}}', desc: '投入占比 Top 标签摘要' },
  { token: '{{weeklyCompleted}}', desc: '已完成的周重点列表' },
  { token: '{{dailyCompleted}}', desc: '按日期分组的已完成日待办' },
  { token: '{{byTag}}', desc: '按 #标签分组的全部已完成事项' },
  { token: '{{dailyLogs}}', desc: '周期内每日工作日志摘录' },
  { token: '{{weeklySummaries}}', desc: '周期内已撰写的周总结摘要' },
  { token: '{{unfinished}}', desc: '未完成 / 待延续事项列表' },
  { token: '{{focusTotal}}', desc: '周期累计深度专注时长（如 6 小时 15 分钟）' },
  { token: '{{focusStats}}', desc: '专注投入与按标签耗时分布摘要' }
];

function effectiveDoneDate(t: TodoItem): Date {
  return t.completedAt && !Number.isNaN(Date.parse(t.completedAt))
    ? new Date(t.completedAt)
    : new Date(t.targetDate);
}

function resolvePeriodBounds(spec: ReportPeriodSpec): {
  startDate: Date;
  endDate: Date;
  title: string;
  shortLabel: string;
  rangeText: string;
  filePrefix: string;
} {
  if (spec.kind === 'weekly') {
    const start = startOfWeek(spec.anchorDate);
    const end = endOfWeek(spec.anchorDate);
    const wk = weekKey(spec.anchorDate);
    return {
      startDate: start,
      endDate: end,
      title: `${wk} 周工作总结`,
      shortLabel: `${weekDisplayTitle(spec.anchorDate)} · ${wk}`,
      rangeText: weekRangeText(spec.anchorDate),
      filePrefix: `${wk}周总结`
    };
  }
  if (spec.kind === 'monthly') {
    const m = Math.min(12, Math.max(1, Math.floor(spec.month)));
    const start = new Date(spec.year, m - 1, 1, 0, 0, 0, 0);
    const end = new Date(spec.year, m, 0, 23, 59, 59, 999);
    const mm = String(m).padStart(2, '0');
    return {
      startDate: start,
      endDate: end,
      title: `${spec.year}年${m}月 工作月报`,
      shortLabel: `${spec.year}年${m}月`,
      rangeText: `${dayKey(start)} ~ ${dayKey(end)}`,
      filePrefix: `${spec.year}${mm}月工作月报`
    };
  }
  if (spec.kind === 'quarterly') {
    const startMonth = (spec.quarter - 1) * 3; // 0, 3, 6, 9
    const start = new Date(spec.year, startMonth, 1, 0, 0, 0, 0);
    const end = new Date(spec.year, startMonth + 3, 0, 23, 59, 59, 999);
    return {
      startDate: start,
      endDate: end,
      title: `${spec.year}年 Q${spec.quarter} 季度工作述职`,
      shortLabel: `${spec.year} Q${spec.quarter}`,
      rangeText: `${dayKey(start)} ~ ${dayKey(end)}`,
      filePrefix: `${spec.year}Q${spec.quarter}季度述职`
    };
  }
  const start = new Date(spec.year, 0, 1, 0, 0, 0, 0);
  const end = new Date(spec.year, 11, 31, 23, 59, 59, 999);
  return {
    startDate: start,
    endDate: end,
    title: `${spec.year}年度 工作总结与复盘`,
    shortLabel: `${spec.year} 全年`,
    rangeText: `${spec.year}-01-01 ~ ${spec.year}-12-31`,
    filePrefix: `${spec.year}年终工作总结`
  };
}

function inRange(d: Date, startMs: number, endMs: number): boolean {
  const t = d.getTime();
  return !Number.isNaN(t) && t >= startMs && t <= endMs;
}

export function collectPeriodReportData(
  spec: ReportPeriodSpec,
  todos: TodoItem[],
  notes: WorkNote[],
  focusSessions: FocusSession[] = []
): PeriodReportData {
  const bounds = resolvePeriodBounds(spec);
  const startMs = startOfDay(bounds.startDate).getTime();
  const endDay = new Date(
    bounds.endDate.getFullYear(),
    bounds.endDate.getMonth(),
    bounds.endDate.getDate(),
    23,
    59,
    59,
    999
  );
  const endMs = endDay.getTime();

  const activeTodos = todos.filter((t) => !t.isDeleted);
  const activeNotes = notes.filter((n) => !n.isDeleted);

  const completedWeekly = activeTodos
    .filter((t) => t.scope === 'weekly' && t.isCompleted && inRange(effectiveDoneDate(t), startMs, endMs))
    .sort((a, b) => b.priority - a.priority || effectiveDoneDate(a).getTime() - effectiveDoneDate(b).getTime());

  const completedDaily = activeTodos
    .filter((t) => t.scope === 'daily' && t.isCompleted && inRange(effectiveDoneDate(t), startMs, endMs))
    .sort((a, b) => effectiveDoneDate(a).getTime() - effectiveDoneDate(b).getTime() || b.priority - a.priority);

  const unfinished = activeTodos
    .filter((t) => !t.isCompleted && inRange(new Date(t.targetDate), startMs, endMs))
    .sort((a, b) => b.priority - a.priority || a.targetDate.localeCompare(b.targetDate));

  const unfinishedWeeklyCount = unfinished.filter((t) => t.scope === 'weekly').length;
  const weeklyTotal = completedWeekly.length + unfinishedWeeklyCount;
  const weeklyCompletionRate =
    weeklyTotal > 0 ? Math.round((completedWeekly.length / weeklyTotal) * 100) : 0;

  const dailyLogs = activeNotes
    .filter((n) => {
      if (n.kind !== 'dailyLog' || !n.content.trim()) return false;
      const d = parseDayKey(n.dateKey);
      return d ? inRange(d, startMs, endMs) : false;
    })
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  const weeklySummaries = activeNotes
    .filter((n) => {
      if (n.kind !== 'weeklySummary' || !n.content.trim()) return false;
      const d = parseCompactDate(n.dateKey);
      return d ? inRange(d, startMs, endMs) : false;
    })
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  const allCompleted = [...completedWeekly, ...completedDaily];
  const highPriorityCompleted = allCompleted.filter((t) => t.priority >= 2).length;
  const onTimeCompleted = allCompleted.filter((t) => {
    if (!t.dueDate || !t.completedAt) return false;
    const dueMs = Date.parse(t.dueDate);
    const doneMs = Date.parse(t.completedAt);
    return !Number.isNaN(dueMs) && !Number.isNaN(doneMs) && doneMs <= dueMs;
  }).length;

  const activeDaySet = new Set<string>();
  for (const t of allCompleted) {
    activeDaySet.add(dayKey(effectiveDoneDate(t)));
  }
  for (const log of dailyLogs) {
    activeDaySet.add(log.dateKey);
  }

  // Tag breakdown across all completed items (untagged counted as 「其他」 only when needed)
  const tagCounts = new Map<string, number>();
  for (const t of allCompleted) {
    if (t.tags.length === 0) {
      tagCounts.set('未分类', (tagCounts.get('未分类') ?? 0) + 1);
    } else {
      for (const tag of t.tags) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
    }
  }
  const totalTagMentions = [...tagCounts.values()].reduce((acc, n) => acc + n, 0);
  const tagBreakdown: PeriodTagStat[] = [...tagCounts.entries()]
    .sort((a, b) => {
      if (a[0] === '未分类' && b[0] !== '未分类') return 1;
      if (b[0] === '未分类' && a[0] !== '未分类') return -1;
      return b[1] - a[1] || a[0].localeCompare(b[0]);
    })
    .map(([name, count]) => ({
      name,
      count,
      percent: totalTagMentions > 0 ? Math.round((count / totalTagMentions) * 100) : 0
    }));

  // Monthly distribution buckets (useful for quarterly / yearly reports)
  const monthStartIdx = bounds.startDate.getMonth();
  const monthEndIdx = bounds.endDate.getMonth();
  const monthlyCounts: MonthlyOutputBucket[] = [];
  if (spec.kind === 'quarterly' || spec.kind === 'yearly') {
    for (let m = monthStartIdx; m <= monthEndIdx; m += 1) {
      monthlyCounts.push({ month: m + 1, label: `${m + 1}月`, completed: 0 });
    }
    for (const t of allCompleted) {
      const m = effectiveDoneDate(t).getMonth() + 1;
      const bucket = monthlyCounts.find((b) => b.month === m);
      if (bucket) bucket.completed += 1;
    }
  }

  const focusSummary = summarizeFocusSessions(focusSessions, startMs, endMs);

  return {
    kind: spec.kind,
    title: bounds.title,
    shortLabel: bounds.shortLabel,
    rangeText: bounds.rangeText,
    filePrefix: bounds.filePrefix,
    startDate: bounds.startDate,
    endDate: bounds.endDate,
    completedWeekly,
    completedDaily,
    unfinished,
    dailyLogs,
    weeklySummaries,
    stats: {
      totalCompleted: allCompleted.length,
      weeklyCompleted: completedWeekly.length,
      weeklyTotal,
      weeklyCompletionRate,
      dailyCompleted: completedDaily.length,
      unfinishedCount: unfinished.length,
      highPriorityCompleted,
      onTimeCompleted,
      activeDays: activeDaySet.size,
      loggedDays: dailyLogs.length,
      weeklySummaryCount: weeklySummaries.length,
      tagBreakdown,
      monthlyCounts,
      focusTotalMinutes: focusSummary.totalMinutes,
      focusSessionCount: focusSummary.sessionCount,
      focusPomodoroCount: focusSummary.pomodoroCount,
      focusByTag: focusSummary.byTag
    }
  };
}

function formatTodoLine(item: TodoItem, boldTitle = false): string {
  const meta = PRIORITY_META[item.priority];
  const badge = meta.isImportant ? `[${meta.title}] ` : '';
  const tags = item.tags.length > 0 ? ' ' + item.tags.map((t) => `#${t}`).join(' ') : '';
  const focusHint =
    (item.focusMinutes ?? 0) > 0 ? `（专注 ${formatFocusMinutes(item.focusMinutes!, true)}）` : '';
  const titleText = boldTitle ? `**${item.title}**` : item.title;
  const noteLine = item.notes.trim() ? `\n  - ${item.notes.trim().replace(/\r?\n/g, ' ')}` : '';
  return `- [x] ${badge}${titleText}${tags}${focusHint}${noteLine}`;
}

function renderWeeklyCompletedBlock(data: PeriodReportData): string {
  if (data.completedWeekly.length === 0) {
    return '- （本周期暂无已完成的周重点任务）';
  }
  return data.completedWeekly.map((item) => formatTodoLine(item, true)).join('\n');
}

function renderDailyCompletedBlock(data: PeriodReportData): string {
  if (data.completedDaily.length === 0) {
    return '- （本周期暂无已完成的日常待办）';
  }
  const grouped = new Map<string, TodoItem[]>();
  for (const item of data.completedDaily) {
    const dk = dayKey(effectiveDoneDate(item));
    const arr = grouped.get(dk) ?? [];
    arr.push(item);
    grouped.set(dk, arr);
  }
  const lines: string[] = [];
  for (const dk of [...grouped.keys()].sort()) {
    const d = parseDayKey(dk);
    lines.push(`### ${d ? chineseFullDate(d) : dk}`);
    for (const item of (grouped.get(dk) ?? []).sort((a, b) => b.priority - a.priority)) {
      lines.push(formatTodoLine(item, false));
    }
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

function renderByTagBlock(data: PeriodReportData): string {
  const allCompleted = [...data.completedWeekly, ...data.completedDaily];
  if (allCompleted.length === 0) {
    return '- （本周期暂无已完成事项）';
  }
  const grouped = new Map<string, TodoItem[]>();
  for (const item of allCompleted) {
    const primaryTag = item.tags[0] ?? '其他事项';
    const arr = grouped.get(primaryTag) ?? [];
    arr.push(item);
    grouped.set(primaryTag, arr);
  }
  const keys = [...grouped.keys()].sort((a, b) => {
    if (a === '其他事项') return 1;
    if (b === '其他事项') return -1;
    return (grouped.get(b)?.length ?? 0) - (grouped.get(a)?.length ?? 0);
  });

  const lines: string[] = [];
  for (const tag of keys) {
    const items = grouped.get(tag) ?? [];
    const pct = Math.round((items.length / allCompleted.length) * 100);
    lines.push(`### ${tag}（${items.length} 项 · 占比 ${pct}%）`);
    for (const item of items.sort((a, b) => b.priority - a.priority)) {
      const scopeHint = item.scope === 'weekly' ? '【重点】' : '';
      const meta = PRIORITY_META[item.priority];
      const badge = meta.isImportant ? `[${meta.title}] ` : '';
      lines.push(`- [x] ${scopeHint}${badge}${item.title}`);
      if (item.notes.trim()) {
        lines.push(`  - ${item.notes.trim().replace(/\r?\n/g, ' ')}`);
      }
    }
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

function renderDailyLogsBlock(data: PeriodReportData, maxEntries = 20): string {
  if (data.dailyLogs.length === 0) {
    return '- （本周期暂无每日工作日志）';
  }
  const slice = data.dailyLogs.slice(-maxEntries);
  const lines: string[] = [];
  if (data.dailyLogs.length > maxEntries) {
    lines.push(`> 仅摘录最近 ${maxEntries} 篇日志（周期内共 ${data.dailyLogs.length} 篇）`, '');
  }
  for (const log of slice) {
    lines.push(`### ${log.dateKey}`, log.content.trim(), '');
  }
  return lines.join('\n').trimEnd();
}

function renderWeeklySummariesBlock(data: PeriodReportData): string {
  if (data.weeklySummaries.length === 0) {
    return '- （本周期暂无已撰写的周总结）';
  }
  const lines: string[] = [];
  for (const s of data.weeklySummaries) {
    const previewLines = s.content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .slice(0, 6);
    lines.push(`### ${s.dateKey} 周总结`);
    lines.push(...(previewLines.length > 0 ? previewLines : ['- （无正文）']));
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

function renderUnfinishedBlock(data: PeriodReportData): string {
  if (data.unfinished.length === 0) {
    return '- 本周期所有计划均已完成，无遗留事项！';
  }
  return data.unfinished
    .map((item) => {
      const meta = PRIORITY_META[item.priority];
      const badge = meta.isImportant ? `[${meta.title}] ` : '';
      return `- [ ] ${badge}${item.title}`;
    })
    .join('\n');
}

function renderStatsLine(data: PeriodReportData): string {
  const s = data.stats;
  const parts = [
    `累计完成 **${s.totalCompleted}** 项任务（周重点 ${s.weeklyCompleted} 项，日待办 ${s.dailyCompleted} 项）`
  ];
  if (s.weeklyTotal > 0) parts.push(`周重点达成率 **${s.weeklyCompletionRate}%**`);
  if (s.highPriorityCompleted > 0) parts.push(`高优先级交付 **${s.highPriorityCompleted}** 项`);
  if (s.focusTotalMinutes > 0) {
    const pomSuffix = s.focusPomodoroCount > 0 ? `/${s.focusPomodoroCount} 番茄` : '';
    parts.push(`深度专注 **${formatFocusMinutes(s.focusTotalMinutes)}**${pomSuffix}`);
  }
  parts.push(`活跃 **${s.activeDays}** 天`);
  if (s.unfinishedCount > 0) parts.push(`待延续 **${s.unfinishedCount}** 项`);
  return parts.join(' · ');
}

function renderFocusStatsText(data: PeriodReportData): string {
  const s = data.stats;
  if (s.focusTotalMinutes <= 0) return '本周期暂无专注计时记录';
  const base = `累计深度专注 **${formatFocusMinutes(s.focusTotalMinutes)}**（${s.focusPomodoroCount} 个番茄，共 ${s.focusSessionCount} 次）`;
  const topTags = s.focusByTag.slice(0, 4);
  if (topTags.length === 0) return base;
  const dist = topTags
    .map((t) => `${t.name} ${formatFocusMinutes(t.minutes, true)}(${t.percent}%)`)
    .join('、');
  return `${base}；按方向分布：${dist}`;
}

function renderTagSummaryText(data: PeriodReportData): string {
  const top = data.stats.tagBreakdown.slice(0, 5);
  if (top.length === 0) return '暂无标签统计';
  return top.map((t) => `${t.name} ${t.count}项(${t.percent}%)`).join('、');
}

export function renderReportFromTemplate(
  data: PeriodReportData,
  templateId: ReportTemplateId,
  customTemplate?: string
): string {
  if (templateId === 'custom') {
    const rawTpl = customTemplate && customTemplate.trim() ? customTemplate : DEFAULT_CUSTOM_REPORT_TEMPLATE;
    const vars: Record<string, string> = {
      '{{title}}': data.title,
      '{{range}}': data.rangeText,
      '{{stats}}': renderStatsLine(data),
      '{{totalCompleted}}': String(data.stats.totalCompleted),
      '{{weeklyCompletedCount}}': String(data.stats.weeklyCompleted),
      '{{dailyCompletedCount}}': String(data.stats.dailyCompleted),
      '{{unfinishedCount}}': String(data.stats.unfinishedCount),
      '{{activeDays}}': String(data.stats.activeDays),
      '{{weeklyRate}}': `${data.stats.weeklyCompletionRate}%`,
      '{{tagSummary}}': renderTagSummaryText(data),
      '{{weeklyCompleted}}': renderWeeklyCompletedBlock(data),
      '{{dailyCompleted}}': renderDailyCompletedBlock(data),
      '{{byTag}}': renderByTagBlock(data),
      '{{dailyLogs}}': renderDailyLogsBlock(data),
      '{{weeklySummaries}}': renderWeeklySummariesBlock(data),
      '{{unfinished}}': renderUnfinishedBlock(data),
      '{{focusTotal}}': formatFocusMinutes(data.stats.focusTotalMinutes),
      '{{focusStats}}': renderFocusStatsText(data)
    };
    let rendered = rawTpl;
    for (const [token, val] of Object.entries(vars)) {
      rendered = rendered.split(token).join(val);
    }
    return rendered.trim() + '\n';
  }

  if (templateId === 'concise') {
    const highlights = [
      ...data.completedWeekly,
      ...data.completedDaily.filter((t) => t.priority >= 2)
    ];
    const others = data.completedDaily.filter((t) => t.priority < 2);
    const lines: string[] = [
      `# ${data.title}（${data.rangeText}）`,
      '',
      `> ${renderStatsLine(data)}`,
      '',
      '## 核心交付',
      ''
    ];
    if (highlights.length === 0 && others.length === 0) {
      lines.push('- （本周期暂无已完成事项）');
    } else {
      for (const item of highlights) lines.push(formatTodoLine(item, item.scope === 'weekly'));
      if (others.length > 0) {
        lines.push('', '## 日常推进', '');
        for (const item of others) lines.push(formatTodoLine(item, false));
      }
    }
    lines.push('', '## 下阶段计划与风险', '', renderUnfinishedBlock(data), '');
    return lines.join('\n');
  }

  if (templateId === 'byTag') {
    const lines: string[] = [
      `# ${data.title}（${data.rangeText}）`,
      '',
      `> ${renderStatsLine(data)}`,
      `> 主要投入分布：${renderTagSummaryText(data)}`,
      '',
      '## 一、分项目 / 标签交付清单',
      '',
      renderByTagBlock(data),
      '',
      '## 二、待跟进与延续事项',
      '',
      renderUnfinishedBlock(data),
      ''
    ];
    if (data.dailyLogs.length > 0) {
      lines.push('## 三、工作日志摘录', '', renderDailyLogsBlock(data, 10), '');
    }
    return lines.join('\n');
  }

  if (templateId === 'star') {
    const keyItems = [...data.completedWeekly, ...data.completedDaily.filter((t) => t.priority >= 2)];
    const lines: string[] = [
      `# ${data.title} · STAR 述职复盘（${data.rangeText}）`,
      '',
      `> ${renderStatsLine(data)}`,
      `> 核心投入方向：${renderTagSummaryText(data)}`,
      '',
      '## 一、核心项目与关键交付（建议按 STAR 展开）',
      ''
    ];
    if (keyItems.length === 0) {
      lines.push('- （本周期暂无标记为周重点或高优先级的完成事项）');
    } else {
      for (const item of keyItems.slice(0, 12)) {
        lines.push(`### ${item.title}`);
        lines.push(`- **背景与行动**：${item.notes.trim() || '（补充关键行动与推进难点）'}`);
        lines.push('- **量化结果**：已完成交付');
        lines.push('');
      }
    }
    lines.push('## 二、分方向完整交付明细', '', renderByTagBlock(data), '');
    lines.push('## 三、不足、风险与下阶段改进', '', renderUnfinishedBlock(data), '');
    return lines.join('\n');
  }

  if (templateId === 'yearEnd') {
    const s = data.stats;
    const lines: string[] = [
      `# ${data.title}（${data.rangeText}）`,
      '',
      '## 一、数据总览',
      '',
      `| 核心指标 | 统计数据 |`,
      `| --- | --- |`,
      `| 累计完成任务 | **${s.totalCompleted}** 项（周重点 ${s.weeklyCompleted} 项 · 日待办 ${s.dailyCompleted} 项） |`,
      `| 周重点达成率 | **${s.weeklyTotal > 0 ? `${s.weeklyCompletionRate}%` : '—'}** |`,
      `| 高优先级交付（P0/P1） | **${s.highPriorityCompleted}** 项 |`,
      `| 活跃记录天数 | **${s.activeDays}** 天（工作日志 ${s.loggedDays} 篇 · 周报 ${s.weeklySummaryCount} 篇） |`,
      ...(s.focusTotalMinutes > 0
        ? [
            `| 深度专注投入 | **${formatFocusMinutes(s.focusTotalMinutes)}**（${s.focusPomodoroCount} 个番茄 · 共 ${s.focusSessionCount} 次） |`
          ]
        : []),
      `| 主要精力分布 | ${renderTagSummaryText(data)} |`,
      ''
    ];

    if (s.monthlyCounts.length > 0) {
      lines.push('## 二、月度产出节奏', '');
      for (const m of s.monthlyCounts) {
        const bar = '█'.repeat(Math.min(20, Math.max(0, Math.round(m.completed / 2))));
        lines.push(`- **${m.label}**：完成 ${m.completed} 项 ${bar}`);
      }
      lines.push('');
    }

    lines.push('## 三、核心里程碑交付', '', renderWeeklyCompletedBlock(data), '');
    lines.push('## 四、按项目 / 领域成果盘点', '', renderByTagBlock(data), '');

    if (data.weeklySummaries.length > 0) {
      lines.push('## 五、历史周报关键脉络', '', renderWeeklySummariesBlock(data), '');
    }

    lines.push(
      '## 六、个人成长与下一阶段规划',
      '',
      '- **核心亮点与突破**：',
      '- **复盘与待改进项**：',
      '- **下一阶段重点目标**：',
      ''
    );
    if (data.unfinished.length > 0) {
      lines.push('### 待延续事项', '', renderUnfinishedBlock(data), '');
    }
    return lines.join('\n');
  }

  // Default: 'standard'
  const lines: string[] = [
    `# ${data.title}（${data.shortLabel} · ${data.rangeText}）`,
    '',
    `> ${renderStatsLine(data)}`,
    '',
    '## 一、核心重点完成',
    '',
    renderWeeklyCompletedBlock(data),
    ''
  ];

  if (data.kind === 'weekly') {
    if (data.completedDaily.length > 0) {
      lines.push('## 二、每日完成事项', '', renderDailyCompletedBlock(data), '');
    }
  } else {
    lines.push('## 二、分方向完成汇总', '', renderByTagBlock(data), '');
  }

  if (data.dailyLogs.length > 0) {
    lines.push('## 三、工作日志摘录', '', renderDailyLogsBlock(data, data.kind === 'weekly' ? 14 : 10), '');
  } else if (data.weeklySummaries.length > 0 && data.kind !== 'weekly') {
    lines.push('## 三、周总结脉络摘录', '', renderWeeklySummariesBlock(data), '');
  }

  lines.push('## 四、遗留事项与下阶段计划', '', renderUnfinishedBlock(data), '');
  lines.push(
    '## 五、复盘与思考',
    '',
    '- 做得好的地方：',
    '- 需要改进或关注的风险：',
    ''
  );
  return lines.join('\n');
}

const STYLE_INSTRUCTIONS: Record<AIReportStyle, string> = {
  polish:
    '风格要求【专业润色】：合并零散同类事项，提炼逻辑主线，将口语化待办改写为专业书面表达，保留所有真实项目与交付内容，输出清晰规范的 Markdown。',
  boss:
    '风格要求【汇报给老板】：结论先行，开篇用 3 条以内核心亮点总结本阶段最大产出；弱化琐碎执行细节，突出结果、价值与影响；控制篇幅，便于管理者 30 秒速览。',
  star:
    '风格要求【STAR 述职复盘】：聚焦最重要的 3-5 个核心项目或重点交付，按「背景(S) / 目标(T) / 关键行动(A) / 成果(R)」提炼亮点，并补充客观的数据概览与个人思考。',
  okr:
    '风格要求【OKR 对齐】：按「核心目标进展（O）→ 关键结果交付（KR）→ 风险与阻塞 → 下阶段重点」结构组织汇报，逻辑清晰、可追踪。'
};

/**
 * Builds grounded system + user messages for OpenAI-compatible AI completion.
 * Caps source length to stay safely inside common 8K/16K context windows.
 */
export function buildAIReportMessages(
  data: PeriodReportData,
  currentDraft: string,
  style: AIReportStyle,
  customPrompt?: string
): { system: string; user: string } {
  const systemParts = [
    '你是一位资深职场效率顾问与技术/业务汇报写作专家，擅长将真实的工作待办与日志整理为高质量中文工作报告（周报、月报、季度述职、年终总结）。',
    '核心原则：',
    '1. 严格忠于用户提供的真实数据与事实，严禁编造不存在的项目、客户名称、指标数字或未完成的成果。',
    '2. 合理归类合并同类项，去除重复与冗余，突出重点交付、结果导向与清晰结构。',
    '3. 直接输出最终 Markdown 正文，不要在开头或结尾添加「好的，以下是润色后的版本」等寒暄语。',
    STYLE_INSTRUCTIONS[style]
  ];
  if (customPrompt && customPrompt.trim()) {
    systemParts.push(`用户补充偏好：${customPrompt.trim()}`);
  }

  const MAX_DRAFT_CHARS = 12_000;
  const trimmedDraft =
    currentDraft.trim().length > MAX_DRAFT_CHARS
      ? currentDraft.trim().slice(0, MAX_DRAFT_CHARS) + '\n\n...（原始记录较长，已截断尾部）'
      : currentDraft.trim();

  const factSummary = [
    `报告标题：${data.title}`,
    `统计周期：${data.rangeText}`,
    `量化事实：完成总数 ${data.stats.totalCompleted} 项（周重点 ${data.stats.weeklyCompleted}/${data.stats.weeklyTotal}，日待办 ${data.stats.dailyCompleted}，高优 ${data.stats.highPriorityCompleted}，活跃 ${data.stats.activeDays} 天，未完成 ${data.stats.unfinishedCount} 项）`,
    ...(data.stats.focusTotalMinutes > 0
      ? [`专注投入：${renderFocusStatsText(data).replace(/\*\*/g, '')}`]
      : []),
    `标签分布：${renderTagSummaryText(data)}`
  ].join('\n');

  const user = [
    '请基于以下真实工作数据与草稿，为我润色生成最终报告：',
    '',
    '### 结构化事实摘要',
    factSummary,
    '',
    '### 当前工作记录与草稿',
    trimmedDraft || renderReportFromTemplate(data, 'standard')
  ].join('\n');

  return { system: systemParts.join('\n'), user };
}

/**
 * Converts a Markdown report into clean IM-ready text for pasting into
 * Feishu (飞书), DingTalk (钉钉), or WeCom (企业微信).
 */
export function formatReportForIM(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const out: string[] = [];
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (/^\|[\s:-]+\|$/.test(trimmed)) continue; // skip markdown table separator
    let line = raw;
    if (/^#\s+/.test(trimmed)) {
      line = `【${trimmed.replace(/^#\s+/, '')}】`;
    } else if (/^##\s+/.test(trimmed)) {
      line = `\n▌${trimmed.replace(/^##\s+/, '')}`;
    } else if (/^###\s+/.test(trimmed)) {
      line = `▸ ${trimmed.replace(/^###\s+/, '')}`;
    } else if (/^>\s*/.test(trimmed)) {
      line = trimmed.replace(/^>\s*/, '');
    } else if (/^\|.*\|$/.test(trimmed)) {
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean);
      line = cells.length >= 2 ? `· ${cells[0]}：${cells.slice(1).join(' / ')}` : cells.join(' ');
    } else {
      line = line
        .replace(/^(\s*)[-*]\s+\[[xX]\]\s+/, '$1✅ ')
        .replace(/^(\s*)[-*]\s+\[\s\]\s+/, '$1⬜ ')
        .replace(/^(\s*)[-*]\s+/, '$1• ');
    }
    // Strip inline markdown formatting
    line = line
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/~~([^~]+)~~/g, '$1');
    out.push(line);
  }
  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
