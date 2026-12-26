import { PRIORITY_META, TodoItem, WorkNote } from './types';
import { chineseFullDate, dayKey, daysOfWeek, parseDayKey, weekDisplayTitle, weekKey, weekRangeText } from './dateHelpers';

export function generateWeeklySummary(anchorDate: Date, todos: TodoItem[], notes: WorkNote[]): string {
  const wk = weekKey(anchorDate);
  const rangeText = weekRangeText(anchorDate);
  const weekTitle = weekDisplayTitle(anchorDate);

  const activeTodos = todos.filter((t) => !t.isDeleted);
  const effectiveDoneDate = (t: TodoItem): Date =>
    t.completedAt && !Number.isNaN(Date.parse(t.completedAt))
      ? new Date(t.completedAt)
      : new Date(t.targetDate);

  const completedWeekly = activeTodos
    .filter((t) => t.scope === 'weekly' && t.isCompleted && weekKey(effectiveDoneDate(t)) === wk)
    .sort((a, b) => b.priority - a.priority);
  const completedDaily = activeTodos
    .filter((t) => t.scope === 'daily' && t.isCompleted && weekKey(effectiveDoneDate(t)) === wk)
    .sort((a, b) => effectiveDoneDate(a).getTime() - effectiveDoneDate(b).getTime());
  const unfinished = activeTodos
    .filter((t) => !t.isCompleted && weekKey(new Date(t.targetDate)) === wk)
    .sort((a, b) => b.priority - a.priority);

  const weekDayKeys = new Set(daysOfWeek(anchorDate).map((d) => dayKey(d)));
  const dailyLogs = notes
    .filter((n) => !n.isDeleted && n.kind === 'dailyLog' && weekDayKeys.has(n.dateKey) && n.content.trim().length > 0)
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  const lines: string[] = [
    `# ${wk} 周工作总结（${weekTitle} · ${rangeText}）`,
    '',
    `> 本周累计完成 **${completedWeekly.length + completedDaily.length}** 项任务（周重点 ${completedWeekly.length} 项，日待办 ${completedDaily.length} 项），待延续 **${unfinished.length}** 项。`,
    '',
    '## 一、本周重点完成',
    ''
  ];

  if (completedWeekly.length === 0) {
    lines.push('- （暂无已完成的周重点待办）');
  } else {
    for (const item of completedWeekly) {
      const tagStr = item.tags.length > 0 ? ' `' + item.tags.join('` `') + '`' : '';
      lines.push(`- [x] **${item.title}**${tagStr}`);
      if (item.notes.trim()) {
        lines.push(`  - ${item.notes.replace(/\r?\n/g, ' ')}`);
      }
    }
  }
  lines.push('');

  if (completedDaily.length > 0) {
    lines.push('## 二、每日完成事项', '');
    const grouped = new Map<string, TodoItem[]>();
    for (const item of completedDaily) {
      const dk = dayKey(effectiveDoneDate(item));
      const arr = grouped.get(dk) ?? [];
      arr.push(item);
      grouped.set(dk, arr);
    }
    for (const dk of [...grouped.keys()].sort()) {
      const d = parseDayKey(dk);
      lines.push(`### ${d ? chineseFullDate(d) : dk}`);
      for (const item of (grouped.get(dk) ?? []).sort((a, b) => b.priority - a.priority)) {
        const meta = PRIORITY_META[item.priority];
        const badge = meta.isImportant ? `[${meta.title}] ` : '';
        const tags = item.tags.length > 0 ? ' ' + item.tags.map((t) => `#${t}`).join(' ') : '';
        lines.push(`- [x] ${badge}${item.title}${tags}`);
      }
      lines.push('');
    }
  }

  if (dailyLogs.length > 0) {
    lines.push('## 三、每日工作记录摘录', '');
    for (const log of dailyLogs) {
      lines.push(`### ${log.dateKey}`, log.content.trim(), '');
    }
  }

  lines.push('## 四、遗留事项与下周计划', '');
  if (unfinished.length === 0) {
    lines.push('- 本周所有计划均已完成，下周可开启新目标！');
  } else {
    for (const item of unfinished) {
      const meta = PRIORITY_META[item.priority];
      const badge = meta.isImportant ? `[${meta.title}] ` : '';
      lines.push(`- [ ] ${badge}${item.title}`);
    }
  }
  lines.push('', '## 五、复盘与思考', '', '- 本周做得好的地方：', '- 下周需要改进或关注的风险：', '');

  return lines.join('\n');
}

export function generateDailyWorkSummary(day: Date, completedTodos: TodoItem[]): string {
  const lines: string[] = [`### ${chineseFullDate(day)} 完成记录`, ''];
  if (completedTodos.length === 0) {
    lines.push('- 今日暂无已勾选的待办事项');
  } else {
    for (const item of [...completedTodos].sort((a, b) => b.priority - a.priority)) {
      const tags = item.tags.length > 0 ? ' ' + item.tags.map((t) => `#${t}`).join(' ') : '';
      lines.push(`- [x] ${item.title}${tags}`);
    }
  }
  return lines.join('\n');
}
