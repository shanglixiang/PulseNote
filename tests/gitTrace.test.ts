import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGitScanDateBounds,
  commitMarker,
  commitToCompletedTodo,
  formatCommitsAsMarkdown,
  isCommitAlreadyImported,
  mergeDiscoveredRepos,
  parseConventionalCommit
} from '../src/shared/gitTrace';
import { GitCommitItem, GitRepoInfo } from '../src/shared/ipc';
import { defaultSettings, normalizeSettings } from '../src/shared/types';
import {
  EDITABLE_SETTINGS_KEYS,
  hasSettingsKeysChanged,
  sanitizeSettingsDraft
} from '../src/shared/settingsDraft';

const SAMPLE_COMMIT: GitCommitItem = {
  hash: 'abcdef1234567890abcdef1234567890abcdef12',
  shortHash: 'abcdef1',
  repoName: 'PulseNote',
  repoPath: '/Users/dev/PulseNote',
  authorName: 'Alice',
  authorEmail: 'alice@example.com',
  committedAt: '2026-12-26T14:20:00+08:00',
  subject: 'feat(git): add local repository commit scanner',
  defaultTag: 'PulseNote'
};

test('parseConventionalCommit parses conventional commits, Chinese free-form text, and noise commits', () => {
  const feat = parseConventionalCommit('feat(auth)!: support SSO login');
  assert.equal(feat.category, 'feat');
  assert.equal(feat.label, '新功能');
  assert.equal(feat.scope, 'auth');
  assert.equal(feat.summary, 'support SSO login');
  assert.equal(feat.isNoise, false);

  const zhFix = parseConventionalCommit('修复 Windows 下 WebDAV 同步偶发超时的问题');
  assert.equal(zhFix.category, 'fix');
  assert.equal(zhFix.label, '修复');
  assert.equal(zhFix.isNoise, false);

  const wip = parseConventionalCommit('WIP: temp debug logging');
  assert.equal(wip.isNoise, true);

  const merge = parseConventionalCommit("Merge branch 'main' into feature/git");
  assert.equal(merge.isNoise, true);

  const releaseBump = parseConventionalCommit('chore(release): bump version to 1.7.0');
  assert.equal(releaseBump.category, 'chore');
  assert.equal(releaseBump.isNoise, true);
});

test('commitToCompletedTodo and isCommitAlreadyImported deduplicate reliably', () => {
  const todo = commitToCompletedTodo(SAMPLE_COMMIT, { includeRepoPrefix: true });
  assert.equal(todo.isCompleted, true);
  assert.equal(todo.scope, 'daily');
  assert.equal(todo.title, '[PulseNote] git：add local repository commit scanner');
  assert.ok(todo.notes.includes(commitMarker('abcdef1')));
  assert.deepEqual(todo.tags, ['开发', 'PulseNote']);
  assert.equal(todo.priority, 1);

  assert.equal(isCommitAlreadyImported(SAMPLE_COMMIT, [todo]), true);

  // Deleted todos should not block re-importing
  assert.equal(isCommitAlreadyImported(SAMPLE_COMMIT, [{ ...todo, isDeleted: true }]), false);

  // Different commit with same day and different subject should not collide
  const otherCommit: GitCommitItem = {
    ...SAMPLE_COMMIT,
    hash: '9999999999999999999999999999999999999999',
    shortHash: '9999999',
    subject: 'fix: handle empty repository gracefully'
  };
  assert.equal(isCommitAlreadyImported(otherCommit, [todo]), false);
});

test('formatCommitsAsMarkdown renders grouped repo and day sections cleanly', () => {
  const secondCommit: GitCommitItem = {
    ...SAMPLE_COMMIT,
    hash: '11223344556677889900aabbccddeeff00112233',
    shortHash: '1122334',
    repoName: 'BackendAPI',
    committedAt: '2026-12-25T18:05:00+08:00',
    subject: 'fix(sync): retry conditional PUT on ETag mismatch'
  };

  const byRepo = formatCommitsAsMarkdown([SAMPLE_COMMIT, secondCommit], { groupBy: 'repo' });
  assert.ok(byRepo.includes('#### PulseNote（1）'));
  assert.ok(byRepo.includes('#### BackendAPI（1）'));
  assert.ok(byRepo.includes('- [新功能] **git**：add local repository commit scanner (`abcdef1`)'));
  assert.ok(byRepo.includes('- [修复] **sync**：retry conditional PUT on ETag mismatch (`1122334`)'));

  const byDay = formatCommitsAsMarkdown([SAMPLE_COMMIT, secondCommit], {
    groupBy: 'day',
    includeHash: false
  });
  assert.ok(byDay.includes('#### 2026-12-26（1）'));
  assert.ok(byDay.includes('#### 2026-12-25（1）'));
  assert.ok(byDay.includes('[PulseNote]'));
  assert.ok(!byDay.includes('abcdef1'));
});

test('mergeDiscoveredRepos deduplicates normalized paths across slashes and casing', () => {
  const existing = [
    {
      id: 'repo-1',
      name: 'PulseNote',
      path: '/Users/dev/PulseNote/',
      enabled: true,
      defaultTag: '客户端'
    }
  ];
  const discovered: GitRepoInfo[] = [
    {
      name: 'PulseNote',
      path: '/users/dev/pulsenote',
      branch: 'main',
      authorName: 'Alice',
      authorEmail: 'alice@example.com'
    },
    {
      name: 'WebPortal',
      path: '/Users/dev/WebPortal',
      branch: 'develop',
      authorName: 'Alice',
      authorEmail: 'alice@example.com'
    }
  ];

  const { nextRepos, addedCount } = mergeDiscoveredRepos(existing, discovered);
  assert.equal(addedCount, 1);
  assert.equal(nextRepos.length, 2);
  assert.equal(nextRepos[0].defaultTag, '客户端');
  assert.equal(nextRepos[1].name, 'WebPortal');
  assert.equal(nextRepos[1].enabled, true);
});

test('buildGitScanDateBounds normalizes swapped dates to local start/end of day', () => {
  const d1 = new Date(2026, 11, 26, 15, 30);
  const d2 = new Date(2026, 11, 20, 9, 10);
  const bounds = buildGitScanDateBounds(d1, d2);
  assert.equal(bounds.since, '2026-12-20 00:00:00');
  assert.equal(bounds.until, '2026-12-26 23:59:59');
});

test('settingsDraft detects deep changes in gitTraceRepos and normalizeSettings stays backward-compatible', () => {
  const legacyNormalized = normalizeSettings({ appearanceMode: 'dark' });
  assert.deepEqual(legacyNormalized.gitTraceRepos, []);
  assert.equal(legacyNormalized.gitTraceOnlyMine, true);
  assert.equal(legacyNormalized.gitTraceIncludeMerges, false);

  const saved = {
    ...defaultSettings(),
    gitTraceRepos: [
      { id: 'r1', name: 'PulseNote', path: '/Users/dev/PulseNote', enabled: true, defaultTag: '核心' }
    ]
  };
  const sameCopy = {
    ...saved,
    gitTraceRepos: [
      { id: 'r1', name: 'PulseNote', path: '/Users/dev/PulseNote', enabled: true, defaultTag: '核心' }
    ]
  };
  assert.equal(hasSettingsKeysChanged(saved, sameCopy, EDITABLE_SETTINGS_KEYS), false);

  const toggled = {
    ...saved,
    gitTraceRepos: [{ ...saved.gitTraceRepos[0], enabled: false }]
  };
  assert.equal(hasSettingsKeysChanged(saved, toggled, EDITABLE_SETTINGS_KEYS), true);

  const sanitized = sanitizeSettingsDraft({
    ...saved,
    gitTraceAuthorFilter: '  alice, bob@corp.io  ',
    gitTraceRepos: [
      { id: 'r1', name: ' PulseNote ', path: ' /Users/dev/PulseNote ', enabled: true, defaultTag: '  ' }
    ]
  });
  assert.equal(sanitized.gitTraceAuthorFilter, 'alice, bob@corp.io');
  assert.equal(sanitized.gitTraceRepos?.[0].name, 'PulseNote');
  assert.equal(sanitized.gitTraceRepos?.[0].path, '/Users/dev/PulseNote');
  assert.equal(sanitized.gitTraceRepos?.[0].defaultTag, undefined);
});
