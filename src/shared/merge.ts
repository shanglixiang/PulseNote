import { TagItem, TodoItem, WorkNote, WorkspaceSnapshot } from './types';

function ts(iso: string): number {
  const n = Date.parse(iso);
  return Number.isNaN(n) ? 0 : n;
}

/**
 * Pure bidirectional snapshot merge used by WebDAV (Jianguoyun / Nextcloud) sync.
 * Latest `updatedAt` wins per ID, preserving tombstones (`isDeleted === true`).
 */
export function mergeSnapshots(local: WorkspaceSnapshot, remote: WorkspaceSnapshot): WorkspaceSnapshot {
  const todoMap = new Map<string, TodoItem>();
  for (const item of local.todos) todoMap.set(item.id, item);
  for (const remoteItem of remote.todos) {
    const existing = todoMap.get(remoteItem.id);
    if (!existing || ts(remoteItem.updatedAt) > ts(existing.updatedAt)) {
      todoMap.set(remoteItem.id, remoteItem);
    }
  }

  const noteMap = new Map<string, WorkNote>();
  for (const note of local.notes) noteMap.set(note.id, note);
  for (const remoteNote of remote.notes) {
    const existing = noteMap.get(remoteNote.id);
    if (!existing || ts(remoteNote.updatedAt) > ts(existing.updatedAt)) {
      noteMap.set(remoteNote.id, remoteNote);
    }
  }

  // Deduplicate singleton dailyLog / weeklySummary by (kind, dateKey)
  const dedupedNotes: WorkNote[] = [];
  const singletonBuckets = new Map<string, WorkNote>();
  for (const note of noteMap.values()) {
    if (note.kind === 'dailyLog' || note.kind === 'weeklySummary') {
      const key = `${note.kind}::${note.dateKey}`;
      const prev = singletonBuckets.get(key);
      if (!prev || ts(note.updatedAt) > ts(prev.updatedAt)) {
        singletonBuckets.set(key, note);
      }
    } else {
      dedupedNotes.push(note);
    }
  }
  dedupedNotes.push(...singletonBuckets.values());

  const tagMap = new Map<string, TagItem>();
  for (const tag of local.tags) tagMap.set(tag.name, tag);
  for (const remoteTag of remote.tags) {
    const existing = tagMap.get(remoteTag.name);
    if (!existing || ts(remoteTag.updatedAt) > ts(existing.updatedAt)) {
      tagMap.set(remoteTag.name, remoteTag);
    }
  }

  const mergedDayMarks = { ...(local.customDayMarks ?? {}) };
  for (const [dk, remoteMark] of Object.entries(remote.customDayMarks ?? {})) {
    const existing = mergedDayMarks[dk];
    if (!existing || ts(remoteMark.updatedAt) > ts(existing.updatedAt)) {
      mergedDayMarks[dk] = remoteMark;
    }
  }

  return {
    schemaVersion: Math.max(local.schemaVersion, remote.schemaVersion),
    todos: [...todoMap.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    notes: dedupedNotes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    tags: [...tagMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    customDayMarks: mergedDayMarks,
    updatedAt: ts(local.updatedAt) >= ts(remote.updatedAt) ? local.updatedAt : remote.updatedAt
  };
}
