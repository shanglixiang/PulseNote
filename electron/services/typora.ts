import fs from 'fs';
import path from 'path';
import { TodoItem, WorkNote, WorkspaceSnapshot } from '../../src/shared/types';
import { dayKey, weekKey } from '../../src/shared/dateHelpers';
import {
  TyporaImportResult,
  parseSingleTyporaMarkdown,
  renderDailyMarkdown,
  renderWeeklyTodosMarkdown
} from '../../src/shared/typoraParser';

function collectMarkdownFiles(inputPaths: string[]): string[] {
  const results: string[] = [];
  const walk = (target: string) => {
    if (!fs.existsSync(target)) return;
    const stat = fs.statSync(target);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(target)) {
        if (entry.startsWith('.')) continue;
        walk(path.join(target, entry));
      }
    } else if (stat.isFile()) {
      const ext = path.extname(target).toLowerCase();
      if (ext === '.md' || ext === '.markdown' || ext === '.txt') {
        results.push(target);
      }
    }
  };
  for (const p of inputPaths) walk(p);
  return results.sort();
}

export function importTyporaFromPaths(inputPaths: string[]): TyporaImportResult {
  const files = collectMarkdownFiles(inputPaths);
  const importedTodos: TodoItem[] = [];
  const importedNotes: WorkNote[] = [];
  const tagSet = new Set<string>();
  let processedFiles = 0;
  let skippedFiles = 0;

  for (const filePath of files) {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const baseName = path.basename(filePath, path.extname(filePath));
      const parsed = parseSingleTyporaMarkdown(baseName, content);
      if (parsed.matched) {
        processedFiles += 1;
        importedTodos.push(...parsed.todos);
        importedNotes.push(...parsed.notes);
        parsed.tags.forEach((t) => tagSet.add(t));
      } else {
        skippedFiles += 1;
      }
    } catch {
      skippedFiles += 1;
    }
  }

  return {
    importedTodos,
    importedNotes,
    discoveredTags: [...tagSet],
    processedFiles,
    skippedFiles
  };
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim() || '未命名便签';
}

export function exportWeekMarkdownToFolder(
  wk: string,
  todos: TodoItem[],
  summaryNote: WorkNote | undefined,
  targetFolder: string
): string[] {
  fs.mkdirSync(targetFolder, { recursive: true });
  const written: string[] = [];

  const todoFile = path.join(targetFolder, `${wk}周待办.md`);
  fs.writeFileSync(todoFile, renderWeeklyTodosMarkdown(wk, todos), 'utf8');
  written.push(todoFile);

  if (summaryNote && summaryNote.content.trim().length > 0) {
    const summaryFile = path.join(targetFolder, `${wk}周总结.md`);
    fs.writeFileSync(summaryFile, summaryNote.content, 'utf8');
    written.push(summaryFile);
  }

  return written;
}

export function exportAllMarkdownToFolder(snapshot: WorkspaceSnapshot, targetFolder: string): number {
  fs.mkdirSync(targetFolder, { recursive: true });
  let count = 0;

  const activeTodos = snapshot.todos.filter((t) => !t.isDeleted);
  const activeNotes = snapshot.notes.filter((n) => !n.isDeleted);

  // Weekly todos grouped by Friday weekKey -> YYYYMMDD周待办.md
  const weeklyGroups = new Map<string, TodoItem[]>();
  for (const t of activeTodos) {
    if (t.scope !== 'weekly') continue;
    const wk = weekKey(new Date(t.targetDate));
    const arr = weeklyGroups.get(wk) ?? [];
    arr.push(t);
    weeklyGroups.set(wk, arr);
  }
  for (const [wk, list] of weeklyGroups.entries()) {
    fs.writeFileSync(path.join(targetFolder, `${wk}周待办.md`), renderWeeklyTodosMarkdown(wk, list), 'utf8');
    count += 1;
  }

  // Weekly summaries -> YYYYMMDD周总结.md
  for (const note of activeNotes) {
    if (note.kind === 'weeklySummary' && note.content.trim()) {
      fs.writeFileSync(path.join(targetFolder, `${note.dateKey}周总结.md`), note.content, 'utf8');
      count += 1;
    }
  }

  // Daily todos + logs -> daily/YYYY-MM-DD日工作记录.md
  const dailyFolder = path.join(targetFolder, 'daily');
  const dailyTodoMap = new Map<string, TodoItem[]>();
  const dailyLogMap = new Map<string, WorkNote>();
  const allDayKeys = new Set<string>();

  for (const t of activeTodos) {
    if (t.scope !== 'daily') continue;
    const dk = dayKey(new Date(t.targetDate));
    allDayKeys.add(dk);
    const arr = dailyTodoMap.get(dk) ?? [];
    arr.push(t);
    dailyTodoMap.set(dk, arr);
  }
  for (const n of activeNotes) {
    if (n.kind === 'dailyLog' && n.content.trim()) {
      allDayKeys.add(n.dateKey);
      dailyLogMap.set(n.dateKey, n);
    }
  }

  if (allDayKeys.size > 0) {
    fs.mkdirSync(dailyFolder, { recursive: true });
    for (const dk of allDayKeys) {
      const content = renderDailyMarkdown(dk, dailyTodoMap.get(dk) ?? [], dailyLogMap.get(dk));
      fs.writeFileSync(path.join(dailyFolder, `${dk}日工作记录.md`), content, 'utf8');
      count += 1;
    }
  }

  // Quick notes -> notes/<title>.md
  const quickNotes = activeNotes.filter((n) => n.kind === 'quickNote' && n.content.trim());
  if (quickNotes.length > 0) {
    const notesFolder = path.join(targetFolder, 'notes');
    fs.mkdirSync(notesFolder, { recursive: true });
    for (const note of quickNotes) {
      const fileName = `${sanitizeFileName(note.title)}.md`;
      fs.writeFileSync(path.join(notesFolder, fileName), note.content, 'utf8');
      count += 1;
    }
  }

  return count;
}
