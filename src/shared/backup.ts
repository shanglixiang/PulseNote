import { mergeSnapshots } from './merge';
import { DEFAULT_TAGS, WorkspaceSnapshot } from './types';

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/**
 * Generates a timestamped filename for manual full JSON workspace backups.
 */
export function buildBackupFileName(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  return `PulseNote_backup_${y}${m}${d}_${hh}${mm}.json`;
}

export interface BackupSnapshotSummary {
  todoCount: number;
  completedCount: number;
  noteCount: number;
  tagCount: number;
  focusCount: number;
  updatedAt: string;
}

export function summarizeBackupSnapshot(snapshot: WorkspaceSnapshot): BackupSnapshotSummary {
  const activeTodos = snapshot.todos.filter((t) => !t.isDeleted);
  const completedCount = activeTodos.filter((t) => t.isCompleted).length;
  const activeNotes = snapshot.notes.filter((n) => !n.isDeleted);
  const activeTags = snapshot.tags.filter((g) => !g.isDeleted);
  const activeFocus = (snapshot.focusSessions ?? []).filter((s) => !s.isDeleted);
  return {
    todoCount: activeTodos.length,
    completedCount,
    noteCount: activeNotes.length,
    tagCount: activeTags.length,
    focusCount: activeFocus.length,
    updatedAt: snapshot.updatedAt
  };
}

/**
 * Reconciles an imported JSON backup snapshot with the current workspace.
 * - `'merge'`: lossless bidirectional merge keeping both current and backup entries (recommended).
 * - `'replace'`: restores the backup snapshot directly as the active workspace.
 */
export function applyBackupSnapshot(
  current: WorkspaceSnapshot,
  incoming: WorkspaceSnapshot,
  mode: 'merge' | 'replace',
  now: Date = new Date()
): WorkspaceSnapshot {
  if (mode === 'merge') {
    const merged = mergeSnapshots(current, incoming);
    return {
      ...merged,
      tags: merged.tags.length > 0 ? merged.tags : DEFAULT_TAGS,
      updatedAt: now.toISOString()
    };
  }

  return {
    ...incoming,
    tags: incoming.tags.length > 0 ? incoming.tags : DEFAULT_TAGS,
    updatedAt: now.toISOString()
  };
}
