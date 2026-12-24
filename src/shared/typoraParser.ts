import { PriorityLevel, TaskScope, TodoItem, WorkNote } from './types';
import { dayKey, parseCompactDate, parseDayKey, shortDateTime, startOfDay, weekKey } from './dateHelpers';

export interface TyporaImportResult {
  importedTodos: TodoItem[];
  importedNotes: WorkNote[];
  discoveredTags: string[];
  processedFiles: number;
  skippedFiles: number;
}

export function extractInlineTags(text: string): string[] {
  const regex = /(?:^|\s)#([\u4e00-\u9fa5A-Za-z0-9_-]{1,16})/g;
  const seen = new Set<string>();
  const ordered: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const tag = match[1];
    if (!seen.has(tag)) {
      seen.add(tag);
      ordered.push(tag);
    }
  }
  return ordered;
}

function parseTodoDecorations(raw: string): { title: string; priority: PriorityLevel; tags: string[] } {
  let text = raw.trim();
  let priority: PriorityLevel = 1;

  if (text.includes('[紧急]') || text.includes('[P0]') || text.includes('🔥') || text.includes('!!!')) {
    priority = 3;
    for (const token of ['[紧急]', '[P0]', '🔥', '!!!']) text = text.split(token).join('');
  } else if (text.includes('[重要]') || text.includes('[P1]') || text.includes('❗️') || text.includes('!!')) {
    priority = 2;
    for (const token of ['[重要]', '[P1]', '❗️', '!!']) text = text.split(token).join('');
  } else if (text.includes('[普通]') || text.includes('[P3]')) {
    priority = 0;
    for (const token of ['[普通]', '[P3]']) text = text.split(token).join('');
  }

  const tags = extractInlineTags(text);
  for (const tag of tags) {
    text = text.split(`#${tag}`).join('');
  }

  const title = text.replace(/\s{2,}/g, ' ').trim();
  return { title, priority, tags };
}

export function extractTodosFromMarkdown(markdown: string, scope: TaskScope, targetDate: Date): TodoItem[] {
  const items: TodoItem[] = [];
  let currentSectionTag: string | null = null;
  const targetISO = startOfDay(targetDate).toISOString();
  const nowISO = new Date().toISOString();

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#')) {
      const heading = line.replace(/^#+\s*/, '').trim();
      if (
        heading &&
        heading.length <= 12 &&
        !heading.includes('待办') &&
        !heading.includes('代办') &&
        !heading.includes('总结')
      ) {
        currentSectionTag = heading;
      } else {
        currentSectionTag = null;
      }
      continue;
    }

    let isCompleted = false;
    let body = '';
    const checkMatch = /^[-*+]\s+\[([ xX✓√])\]\s+(.+)$/.exec(line);
    const bulletMatch = /^[-*+]\s+(.+)$/.exec(line);
    const numberedMatch = /^\d+[.)、]\s*(.+)$/.exec(line);

    if (checkMatch) {
      isCompleted = checkMatch[1].trim().length > 0;
      body = checkMatch[2];
    } else if (bulletMatch) {
      body = bulletMatch[1];
    } else if (numberedMatch) {
      body = numberedMatch[1];
    } else {
      continue;
    }

    const { title, priority, tags } = parseTodoDecorations(body);
    if (!title) continue;
    if (currentSectionTag && !tags.includes(currentSectionTag)) {
      tags.push(currentSectionTag);
    }

    items.push({
      id: crypto.randomUUID(),
      title,
      notes: '',
      scope,
      targetDate: targetISO,
      dueDate: null,
      parentWeeklyTodoID: null,
      priority,
      tags,
      isCompleted,
      completedAt: isCompleted ? targetISO : null,
      createdAt: targetISO,
      updatedAt: nowISO,
      reminder: null,
      isPinned: false,
      isDeleted: false
    });
  }

  return items;
}

export function parseSingleTyporaMarkdown(
  fileName: string,
  content: string
): { todos: TodoItem[]; notes: WorkNote[]; tags: string[]; matched: boolean } {
  const trimmed = content.trim();
  if (!trimmed) return { todos: [], notes: [], tags: [], matched: false };

  let parsedDate: Date | null = null;
  const isoMatch = /(\d{4}-\d{2}-\d{2})/.exec(fileName);
  const compactMatch = /(\d{8})/.exec(fileName);
  if (isoMatch) parsedDate = parseDayKey(isoMatch[1]);
  else if (compactMatch) parsedDate = parseCompactDate(compactMatch[1]);

  const targetDate = parsedDate ?? startOfDay(new Date());
  const nowISO = new Date().toISOString();
  const tagSet = new Set<string>();

  if (fileName.includes('周待办') || fileName.includes('周代办')) {
    const todos = extractTodosFromMarkdown(trimmed, 'weekly', targetDate);
    todos.forEach((t) => t.tags.forEach((g) => tagSet.add(g)));
    return { todos, notes: [], tags: [...tagSet], matched: todos.length > 0 };
  }

  if (fileName.includes('周总结') || fileName.includes('周报')) {
    const wk = weekKey(targetDate);
    const tags = extractInlineTags(trimmed);
    tags.forEach((g) => tagSet.add(g));
    const note: WorkNote = {
      id: crypto.randomUUID(),
      kind: 'weeklySummary',
      title: `${wk} 周总结`,
      content: trimmed,
      dateKey: wk,
      tags,
      isPinned: false,
      createdAt: targetDate.toISOString(),
      updatedAt: nowISO,
      isDeleted: false
    };
    return { todos: [], notes: [note], tags: [...tagSet], matched: true };
  }

  if (fileName.includes('日待办') || fileName.includes('日代办')) {
    const todos = extractTodosFromMarkdown(trimmed, 'daily', targetDate);
    todos.forEach((t) => t.tags.forEach((g) => tagSet.add(g)));
    return { todos, notes: [], tags: [...tagSet], matched: todos.length > 0 };
  }

  if (fileName.includes('日总结') || fileName.includes('工作记录') || fileName.includes('日报')) {
    const dk = dayKey(targetDate);
    const todos = extractTodosFromMarkdown(trimmed, 'daily', targetDate);
    todos.forEach((t) => t.tags.forEach((g) => tagSet.add(g)));
    const tags = extractInlineTags(trimmed);
    tags.forEach((g) => tagSet.add(g));
    const note: WorkNote = {
      id: crypto.randomUUID(),
      kind: 'dailyLog',
      title: `${dk} 每日工作记录`,
      content: trimmed,
      dateKey: dk,
      tags,
      isPinned: false,
      createdAt: targetDate.toISOString(),
      updatedAt: nowISO,
      isDeleted: false
    };
    return { todos, notes: [note], tags: [...tagSet], matched: true };
  }

  const tags = extractInlineTags(trimmed);
  tags.forEach((g) => tagSet.add(g));
  const note: WorkNote = {
    id: crypto.randomUUID(),
    kind: 'quickNote',
    title: fileName,
    content: trimmed,
    dateKey: dayKey(targetDate),
    tags,
    isPinned: false,
    createdAt: targetDate.toISOString(),
    updatedAt: nowISO,
    isDeleted: false
  };
  return { todos: [], notes: [note], tags: [...tagSet], matched: true };
}

function formatTodoLine(item: TodoItem): string {
  const check = item.isCompleted ? 'x' : ' ';
  const pTag = item.priority === 3 ? '[紧急] ' : item.priority === 2 ? '[重要] ' : '';
  const duePart = item.dueDate ? ` (截止 ${shortDateTime(new Date(item.dueDate))})` : '';
  const tagsPart = item.tags.length > 0 ? ' ' + item.tags.map((t) => `#${t}`).join(' ') : '';
  let line = `- [${check}] ${pTag}${item.title}${duePart}${tagsPart}`;
  if (item.notes.trim()) {
    line += `\n  > ${item.notes.replace(/\r?\n/g, ' ')}`;
  }
  return line;
}

export function renderWeeklyTodosMarkdown(wk: string, todos: TodoItem[]): string {
  const sorted = [...todos].sort((a, b) => {
    if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
    if (a.priority !== b.priority) return b.priority - a.priority;
    return a.createdAt.localeCompare(b.createdAt);
  });

  const pending = sorted.filter((t) => !t.isCompleted);
  const completed = sorted.filter((t) => t.isCompleted);
  const lines: string[] = [`# ${wk} 周待办`, ''];

  if (pending.length > 0) {
    lines.push('## 待处理', '');
    pending.forEach((t) => lines.push(formatTodoLine(t)));
    lines.push('');
  }
  if (completed.length > 0) {
    lines.push('## 已完成', '');
    completed.forEach((t) => lines.push(formatTodoLine(t)));
    lines.push('');
  }
  return lines.join('\n');
}

export function renderDailyMarkdown(dk: string, todos: TodoItem[], dailyLog?: WorkNote): string {
  const lines: string[] = [`# ${dk} 每日工作与待办`, ''];
  if (todos.length > 0) {
    lines.push('## 今日待办', '');
    [...todos]
      .sort((a, b) => b.priority - a.priority)
      .forEach((t) => lines.push(formatTodoLine(t)));
    lines.push('');
  }
  if (dailyLog && dailyLog.content.trim()) {
    lines.push('## 完成工作与记录', '', dailyLog.content.trim(), '');
  }
  return lines.join('\n');
}
