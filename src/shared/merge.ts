import {
  AchievementState,
  AchievementUnlockRecord,
  FocusSession,
  TagItem,
  TodoItem,
  WorkNote,
  WorkspaceSnapshot
} from './types';

function ts(iso: string): number {
  const n = Date.parse(iso);
  return Number.isNaN(n) ? 0 : n;
}

function mergeAchievementStates(
  local?: AchievementState,
  remote?: AchievementState
): AchievementState | undefined {
  if (!local && !remote) return undefined;
  if (!local) return remote;
  if (!remote) return local;

  const unlocked: Record<string, AchievementUnlockRecord> = { ...local.unlocked };
  for (const [id, rRec] of Object.entries(remote.unlocked)) {
    const lRec = unlocked[id];
    if (!lRec) {
      unlocked[id] = rRec;
    } else {
      const lTs = ts(lRec.unlockedAt);
      const rTs = ts(rRec.unlockedAt);
      unlocked[id] = {
        unlockedAt:
          lTs > 0 && rTs > 0
            ? lTs <= rTs
              ? lRec.unlockedAt
              : rRec.unlockedAt
            : lRec.unlockedAt || rRec.unlockedAt,
        seen: Boolean(lRec.seen || rRec.seen)
      };
    }
  }

  const localNewer = ts(local.updatedAt) >= ts(remote.updatedAt);
  const preferredPinned = localNewer ? local.pinnedIds : remote.pinnedIds;
  const pinnedIds = [...new Set(preferredPinned.filter((id) => Boolean(unlocked[id])))].slice(0, 3);

  return {
    initialized: Boolean(local.initialized || remote.initialized),
    unlocked,
    pinnedIds,
    counters: {
      smartSummariesGenerated: Math.max(
        local.counters.smartSummariesGenerated,
        remote.counters.smartSummariesGenerated
      ),
      typoraImportsCompleted: Math.max(
        local.counters.typoraImportsCompleted,
        remote.counters.typoraImportsCompleted
      ),
      carryOversCompleted: Math.max(
        local.counters.carryOversCompleted,
        remote.counters.carryOversCompleted
      )
    },
    bestWorkdayStreak: Math.max(local.bestWorkdayStreak, remote.bestWorkdayStreak),
    updatedAt: localNewer ? local.updatedAt : remote.updatedAt
  };
}

function mergePurgeMaps(
  local?: Record<string, string>,
  remote?: Record<string, string>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const src of [local, remote]) {
    if (!src) continue;
    for (const [id, purgedAt] of Object.entries(src)) {
      const cleanId = id.trim();
      if (!cleanId || !purgedAt) continue;
      const existing = out[cleanId];
      if (!existing || ts(purgedAt) > ts(existing)) {
        out[cleanId] = purgedAt;
      }
    }
  }
  return out;
}

function shouldDropPurgedItem(
  item: { isDeleted: boolean; updatedAt: string },
  purgedAt?: string
): boolean {
  if (!purgedAt) return false;
  if (item.isDeleted) return true;
  return ts(purgedAt) >= ts(item.updatedAt);
}

/**
 * Pure bidirectional snapshot merge used by WebDAV (Jianguoyun / Nextcloud) sync.
 * Latest `updatedAt` wins per ID, preserving soft-delete (`isDeleted === true`) and
 * permanent-purge (`purgedTodoIds` / `purgedNoteIds`) tombstones.
 */
export function mergeSnapshots(local: WorkspaceSnapshot, remote: WorkspaceSnapshot): WorkspaceSnapshot {
  const mergedPurgedTodoIds = mergePurgeMaps(local.purgedTodoIds, remote.purgedTodoIds);
  const mergedPurgedNoteIds = mergePurgeMaps(local.purgedNoteIds, remote.purgedNoteIds);

  const todoMap = new Map<string, TodoItem>();
  for (const item of local.todos) todoMap.set(item.id, item);
  for (const remoteItem of remote.todos) {
    const existing = todoMap.get(remoteItem.id);
    if (!existing || ts(remoteItem.updatedAt) > ts(existing.updatedAt)) {
      todoMap.set(remoteItem.id, remoteItem);
    }
  }
  for (const [id, item] of todoMap.entries()) {
    const purgedAt = mergedPurgedTodoIds[id];
    if (!purgedAt) continue;
    if (shouldDropPurgedItem(item, purgedAt)) {
      todoMap.delete(id);
    } else {
      // Explicitly restored or edited strictly after purge timestamp: keep item and clear tombstone
      delete mergedPurgedTodoIds[id];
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
  for (const [id, note] of noteMap.entries()) {
    const purgedAt = mergedPurgedNoteIds[id];
    if (!purgedAt) continue;
    if (shouldDropPurgedItem(note, purgedAt)) {
      noteMap.delete(id);
    } else {
      delete mergedPurgedNoteIds[id];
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

  const mergedAchievements = mergeAchievementStates(local.achievements, remote.achievements);

  const sessionMap = new Map<string, FocusSession>();
  for (const s of local.focusSessions ?? []) sessionMap.set(s.id, s);
  for (const rs of remote.focusSessions ?? []) {
    const existing = sessionMap.get(rs.id);
    if (
      !existing ||
      ts(rs.endedAt) > ts(existing.endedAt) ||
      (ts(rs.endedAt) === ts(existing.endedAt) && Boolean(rs.isDeleted) && !existing.isDeleted)
    ) {
      sessionMap.set(rs.id, rs);
    }
  }
  const mergedSessions = [...sessionMap.values()].sort((a, b) =>
    b.startedAt.localeCompare(a.startedAt)
  );

  return {
    schemaVersion: Math.max(local.schemaVersion, remote.schemaVersion),
    todos: [...todoMap.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    notes: dedupedNotes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    tags: [...tagMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    customDayMarks: mergedDayMarks,
    ...(mergedAchievements ? { achievements: mergedAchievements } : {}),
    ...(mergedSessions.length > 0 ? { focusSessions: mergedSessions } : {}),
    ...(Object.keys(mergedPurgedTodoIds).length > 0
      ? { purgedTodoIds: mergedPurgedTodoIds }
      : {}),
    ...(Object.keys(mergedPurgedNoteIds).length > 0
      ? { purgedNoteIds: mergedPurgedNoteIds }
      : {}),
    updatedAt: ts(local.updatedAt) >= ts(remote.updatedAt) ? local.updatedAt : remote.updatedAt
  };
}
