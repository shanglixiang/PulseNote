import { GitCommitItem, GitRepoInfo } from './ipc';
import { GitRepoConfig, TodoItem } from './types';
import { dayKey, startOfDay } from './dateHelpers';

export type CommitCategory =
  | 'feat'
  | 'fix'
  | 'perf'
  | 'refactor'
  | 'docs'
  | 'test'
  | 'chore'
  | 'other';

export interface ParsedCommitSubject {
  category: CommitCategory;
  label: string;
  scope?: string;
  summary: string;
  colorHex: string;
  isNoise: boolean;
}

const CATEGORY_META: Record<CommitCategory, { label: string; colorHex: string }> = {
  feat: { label: '新功能', colorHex: '#10b981' },
  fix: { label: '修复', colorHex: '#ef4444' },
  perf: { label: '优化', colorHex: '#0ea5e9' },
  refactor: { label: '重构', colorHex: '#8b5cf6' },
  docs: { label: '文档', colorHex: '#6366f1' },
  test: { label: '测试', colorHex: '#f59e0b' },
  chore: { label: '工程', colorHex: '#64748b' },
  other: { label: '提交', colorHex: '#4f6df5' }
};

const CONVENTIONAL_RE =
  /^(feat|fix|perf|refactor|docs|test|tests|chore|build|ci|style|revert)(?:\(([^)]+)\))?!?:\s*(.+)$/i;

const NOISE_PATTERNS = [
  /^merge\s+(branch|pull request|remote-tracking|tag)\b/i,
  /^wip\b[\s:：-]*/i,
  /^bump\s+version\b/i,
  /^release\s+v?\d+\.\d+/i,
  /^chore(?:\(release\))?:\s*(bump|release|prepare release|v?\d+\.\d+)/i,
  /^(tmp|temp|autosave|auto-save|format|lint|typo)\b/i,
  /^合并分支/
];

function mapRawTypeToCategory(rawType: string): CommitCategory {
  const t = rawType.toLowerCase();
  if (t === 'feat') return 'feat';
  if (t === 'fix' || t === 'revert') return 'fix';
  if (t === 'perf') return 'perf';
  if (t === 'refactor') return 'refactor';
  if (t === 'docs') return 'docs';
  if (t === 'test' || t === 'tests') return 'test';
  if (t === 'chore' || t === 'build' || t === 'ci' || t === 'style') return 'chore';
  return 'other';
}

/**
 * Parses a Git commit subject (Conventional Commits or free-form Chinese/English)
 * into a human-friendly category, optional scope, cleaned summary, and noise flag.
 */
export function parseConventionalCommit(subject: string): ParsedCommitSubject {
  const clean = subject.replace(/\s+/g, ' ').trim();
  const isNoise = NOISE_PATTERNS.some((re) => re.test(clean));

  const m = CONVENTIONAL_RE.exec(clean);
  if (m) {
    const category = mapRawTypeToCategory(m[1]);
    const scope = m[2]?.trim() || undefined;
    const summary = m[3].trim() || clean;
    const meta = CATEGORY_META[category];
    return {
      category,
      label: meta.label,
      ...(scope ? { scope } : {}),
      summary,
      colorHex: meta.colorHex,
      isNoise: isNoise || (category === 'chore' && /^bump\b|^v?\d+\.\d+/i.test(summary))
    };
  }

  let inferred: CommitCategory = 'other';
  if (/^(修复|解决|fix\b|bugfix\b|hotfix\b)/i.test(clean)) {
    inferred = 'fix';
  } else if (/^(新增|实现|支持|添加|开发|add\b|implement\b)/i.test(clean)) {
    inferred = 'feat';
  } else if (/^(优化|提升|改进|optimi[sz]e\b|improve\b)/i.test(clean)) {
    inferred = 'perf';
  } else if (/^(重构|调整结构|refactor\b)/i.test(clean)) {
    inferred = 'refactor';
  } else if (/^(文档|更新\s*readme|readme\b|doc\b)/i.test(clean)) {
    inferred = 'docs';
  } else if (/^(单测|测试|补测|test\b)/i.test(clean)) {
    inferred = 'test';
  }

  const meta = CATEGORY_META[inferred];
  return {
    category: inferred,
    label: meta.label,
    summary: clean,
    colorHex: meta.colorHex,
    isNoise
  };
}

export function commitMarker(shortHash: string): string {
  return `[git:${shortHash.trim().toLowerCase()}]`;
}

export function formatCommitTaskTitle(
  commit: Pick<GitCommitItem, 'repoName' | 'subject'>,
  options?: { includeRepoPrefix?: boolean }
): string {
  const parsed = parseConventionalCommit(commit.subject);
  const core = parsed.scope ? `${parsed.scope}：${parsed.summary}` : parsed.summary;
  return options?.includeRepoPrefix && commit.repoName.trim()
    ? `[${commit.repoName.trim()}] ${core}`
    : core;
}

export function isCommitAlreadyImported(commit: GitCommitItem, todos: TodoItem[]): boolean {
  const shortTag = commitMarker(commit.shortHash);
  const fullTag = `[git:${commit.hash.trim().toLowerCase()}]`;
  const commitDate = new Date(commit.committedAt);
  const commitDay = Number.isNaN(commitDate.getTime()) ? '' : dayKey(commitDate);
  const plainTitle = formatCommitTaskTitle(commit, { includeRepoPrefix: false }).toLowerCase();
  const prefixedTitle = formatCommitTaskTitle(commit, { includeRepoPrefix: true }).toLowerCase();

  return todos.some((t) => {
    if (t.isDeleted) return false;
    const notesLower = (t.notes || '').toLowerCase();
    if (notesLower.includes(shortTag) || notesLower.includes(fullTag)) {
      return true;
    }
    if (commitDay) {
      const refDate = new Date(t.completedAt || t.targetDate);
      if (!Number.isNaN(refDate.getTime()) && dayKey(refDate) === commitDay) {
        const titleLower = t.title.trim().toLowerCase();
        if (titleLower === plainTitle || titleLower === prefixedTitle) {
          return true;
        }
      }
    }
    return false;
  });
}

export function commitToCompletedTodo(
  commit: GitCommitItem,
  options?: { includeRepoPrefix?: boolean; now?: Date }
): TodoItem {
  const now = options?.now ?? new Date();
  const nowISO = now.toISOString();
  const parsedCommitDate = new Date(commit.committedAt);
  const commitDate = Number.isNaN(parsedCommitDate.getTime()) ? now : parsedCommitDate;
  const commitISO = commitDate.toISOString();

  const parsed = parseConventionalCommit(commit.subject);
  const title = formatCommitTaskTitle(commit, options);

  const rawTags = ['开发', commit.defaultTag?.trim() || commit.repoName.trim()].filter(Boolean);
  const tags = [...new Set(rawTags)];

  const authorLine = commit.authorEmail
    ? `${commit.authorName} <${commit.authorEmail}>`
    : commit.authorName;

  return {
    id: crypto.randomUUID(),
    title,
    notes: `${commitMarker(commit.shortHash)} ${commit.repoName} · ${commit.subject}\n作者：${authorLine}`,
    scope: 'daily',
    targetDate: startOfDay(commitDate).toISOString(),
    dueDate: null,
    parentWeeklyTodoID: null,
    priority: parsed.category === 'feat' || parsed.category === 'fix' ? 1 : 0,
    tags,
    isCompleted: true,
    completedAt: commitISO,
    createdAt: commitISO,
    updatedAt: nowISO,
    reminder: null,
    isPinned: false,
    isDeleted: false
  };
}

export function formatCommitsAsMarkdown(
  commits: GitCommitItem[],
  options?: {
    heading?: string;
    groupBy?: 'repo' | 'day';
    includeHash?: boolean;
  }
): string {
  if (commits.length === 0) return '';
  const groupBy = options?.groupBy ?? 'repo';
  const includeHash = options?.includeHash ?? true;
  const heading = options?.heading ?? `### 💻 Git 代码提交记录（共 ${commits.length} 条）`;

  const lines: string[] = [];
  if (heading.trim()) {
    lines.push(heading.trim());
    lines.push('');
  }

  const groups = new Map<string, GitCommitItem[]>();
  for (const c of commits) {
    let key: string;
    if (groupBy === 'day') {
      const d = new Date(c.committedAt);
      key = Number.isNaN(d.getTime()) ? '未知日期' : dayKey(d);
    } else {
      key = c.repoName || '未命名仓库';
    }
    const bucket = groups.get(key) ?? [];
    bucket.push(c);
    groups.set(key, bucket);
  }

  const singleRepoWithoutDayGrouping = groupBy === 'repo' && groups.size === 1;

  for (const [groupName, items] of groups.entries()) {
    if (!singleRepoWithoutDayGrouping) {
      lines.push(`#### ${groupName}（${items.length}）`);
    }
    for (const c of items) {
      const parsed = parseConventionalCommit(c.subject);
      const scopePart = parsed.scope ? `**${parsed.scope}**：` : '';
      const repoPart = groupBy === 'day' ? `[${c.repoName}] ` : '';
      const hashPart = includeHash ? ` (\`${c.shortHash}\`)` : '';
      lines.push(`- [${parsed.label}] ${repoPart}${scopePart}${parsed.summary}${hashPart}`);
    }
    lines.push('');
  }

  return lines.join('\n').trim();
}

function normalizeRepoPathKey(rawPath: string): string {
  const unified = rawPath.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  // Windows drive-letter paths are case-insensitive; macOS/Linux APFS/HFS+ is also usually case-insensitive
  return unified.toLowerCase();
}

export function mergeDiscoveredRepos(
  existing: GitRepoConfig[],
  discovered: GitRepoInfo[]
): { nextRepos: GitRepoConfig[]; addedCount: number } {
  const seen = new Set(existing.map((r) => normalizeRepoPathKey(r.path)));
  const nextRepos = [...existing];
  let addedCount = 0;

  for (const info of discovered) {
    const cleanPath = info.path.trim();
    if (!cleanPath) continue;
    const key = normalizeRepoPathKey(cleanPath);
    if (seen.has(key)) continue;
    seen.add(key);
    const cleanName =
      info.name.trim() || cleanPath.split(/[\\/]/).filter(Boolean).pop() || cleanPath;
    nextRepos.push({
      id: crypto.randomUUID(),
      name: cleanName,
      path: cleanPath,
      enabled: true,
      defaultTag: cleanName
    });
    addedCount += 1;
  }

  return { nextRepos, addedCount };
}

/**
 * Formats local calendar day boundaries (`YYYY-MM-DD 00:00:00` .. `YYYY-MM-DD 23:59:59`)
 * so `git log --since/--until` aligns cleanly with the user's local timezone.
 */
export function buildGitScanDateBounds(sinceDate: Date, untilDate: Date): {
  since: string;
  until: string;
} {
  const a = startOfDay(sinceDate);
  const b = startOfDay(untilDate);
  const [start, end] = a.getTime() <= b.getTime() ? [a, b] : [b, a];
  return {
    since: `${dayKey(start)} 00:00:00`,
    until: `${dayKey(end)} 23:59:59`
  };
}
