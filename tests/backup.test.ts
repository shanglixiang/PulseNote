import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBackupSnapshot,
  buildBackupFileName,
  summarizeBackupSnapshot
} from '../src/shared/backup';
import { DEFAULT_TAGS, WorkspaceSnapshot, normalizeSettings } from '../src/shared/types';

function makeSnapshot(overrides: Partial<WorkspaceSnapshot> = {}): WorkspaceSnapshot {
  return {
    schemaVersion: 1,
    todos: [],
    notes: [],
    tags: DEFAULT_TAGS,
    updatedAt: '2026-12-26T10:00:00.000Z',
    ...overrides
  };
}

test('buildBackupFileName produces timestamped JSON backup filename', () => {
  const dt = new Date(2026, 11, 26, 9, 5, 0);
  assert.equal(buildBackupFileName(dt), 'PulseNote_backup_20261226_0905.json');
});

test('summarizeBackupSnapshot counts only non-deleted items accurately', () => {
  const snap = makeSnapshot({
    todos: [
      {
        id: 't1',
        title: 'Done task',
        notes: '',
        scope: 'daily',
        targetDate: '2026-12-26T00:00:00.000Z',
        priority: 1,
        tags: ['工作'],
        isCompleted: true,
        completedAt: '2026-12-26T08:00:00.000Z',
        createdAt: '2026-12-26T01:00:00.000Z',
        updatedAt: '2026-12-26T08:00:00.000Z',
        isPinned: false,
        isDeleted: false
      },
      {
        id: 't2',
        title: 'Deleted task',
        notes: '',
        scope: 'daily',
        targetDate: '2026-12-26T00:00:00.000Z',
        priority: 1,
        tags: [],
        isCompleted: false,
        createdAt: '2026-12-26T01:00:00.000Z',
        updatedAt: '2026-12-26T02:00:00.000Z',
        isPinned: false,
        isDeleted: true
      }
    ],
    notes: [
      {
        id: 'n1',
        kind: 'dailyLog',
        title: '今日日志',
        content: 'hello',
        dateKey: '2026-12-26',
        tags: [],
        isPinned: false,
        createdAt: '2026-12-26T01:00:00.000Z',
        updatedAt: '2026-12-26T02:00:00.000Z',
        isDeleted: false
      }
    ],
    focusSessions: [
      {
        id: 'f1',
        todoTitle: 'Focus work',
        tags: ['工作'],
        startedAt: '2026-12-26T02:00:00.000Z',
        endedAt: '2026-12-26T02:25:00.000Z',
        durationMinutes: 25,
        mode: 'pomodoro',
        completed: true
      }
    ]
  });

  const summary = summarizeBackupSnapshot(snap);
  assert.equal(summary.todoCount, 1);
  assert.equal(summary.completedCount, 1);
  assert.equal(summary.noteCount, 1);
  assert.equal(summary.focusCount, 1);
  assert.equal(summary.tagCount, DEFAULT_TAGS.length);
});

test('applyBackupSnapshot supports both lossless merge and clean replace modes', () => {
  const current = makeSnapshot({
    todos: [
      {
        id: 'local-only',
        title: 'Current task',
        notes: '',
        scope: 'daily',
        targetDate: '2026-12-26T00:00:00.000Z',
        priority: 1,
        tags: [],
        isCompleted: false,
        createdAt: '2026-12-26T01:00:00.000Z',
        updatedAt: '2026-12-26T01:00:00.000Z',
        isPinned: false,
        isDeleted: false
      }
    ]
  });

  const incoming = makeSnapshot({
    todos: [
      {
        id: 'backup-only',
        title: 'Restored task',
        notes: '',
        scope: 'weekly',
        targetDate: '2026-12-26T00:00:00.000Z',
        priority: 2,
        tags: ['工作'],
        isCompleted: true,
        completedAt: '2026-12-25T10:00:00.000Z',
        createdAt: '2026-12-25T01:00:00.000Z',
        updatedAt: '2026-12-25T10:00:00.000Z',
        isPinned: false,
        isDeleted: false
      }
    ]
  });

  const merged = applyBackupSnapshot(current, incoming, 'merge', new Date('2026-12-26T12:00:00.000Z'));
  assert.equal(merged.todos.length, 2);
  assert.ok(merged.todos.some((t) => t.id === 'local-only'));
  assert.ok(merged.todos.some((t) => t.id === 'backup-only'));

  const replaced = applyBackupSnapshot(current, incoming, 'replace', new Date('2026-12-26T12:00:00.000Z'));
  assert.equal(replaced.todos.length, 1);
  assert.equal(replaced.todos[0].id, 'backup-only');
  assert.equal(replaced.updatedAt, '2026-12-26T12:00:00.000Z');
});

test('normalizeSettings keeps onboardingCompleted backward-compatible', () => {
  assert.equal(normalizeSettings({}).onboardingCompleted, false);
  assert.equal(normalizeSettings({ onboardingCompleted: true }).onboardingCompleted, true);
});
