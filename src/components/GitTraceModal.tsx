import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FilePlus2,
  FolderGit2,
  FolderSearch,
  GitCommitHorizontal,
  ListChecks,
  Loader2,
  RefreshCw,
  Settings2,
  X
} from 'lucide-react';
import { GitCommitItem, GitRepoScanStatus } from '../shared/ipc';
import {
  addingDays,
  dayKey,
  endOfWeek,
  parseDayKey,
  startOfDay,
  startOfMonth,
  startOfWeek,
  timeOnly
} from '../shared/dateHelpers';
import {
  buildGitScanDateBounds,
  formatCommitsAsMarkdown,
  isCommitAlreadyImported,
  mergeDiscoveredRepos,
  parseConventionalCommit
} from '../shared/gitTrace';
import { useApp } from '../store/AppContext';

export interface GitTraceModalProps {
  open: boolean;
  onClose: () => void;
  initialSince: Date;
  initialUntil: Date;
  destinationLabel?: string;
  onAppendMarkdown?: (markdown: string, commits: GitCommitItem[]) => void;
}

export const GitTraceModal: React.FC<GitTraceModalProps> = ({
  open,
  onClose,
  initialSince,
  initialUntil,
  destinationLabel,
  onAppendMarkdown
}) => {
  const {
    settings,
    updateSettings,
    activeTodos,
    importGitCommitsAsTodos,
    openSettingsTab,
    showToast
  } = useApp();

  const [sinceKey, setSinceKey] = useState<string>(() => dayKey(initialSince));
  const [untilKey, setUntilKey] = useState<string>(() => dayKey(initialUntil));
  const [onlyMine, setOnlyMine] = useState<boolean>(settings.gitTraceOnlyMine);
  const [includeMerges, setIncludeMerges] = useState<boolean>(settings.gitTraceIncludeMerges);
  const [hideNoise, setHideNoise] = useState<boolean>(true);
  const [hideImported, setHideImported] = useState<boolean>(false);
  const [repoFilter, setRepoFilter] = useState<string>('all');
  const [groupBy, setGroupBy] = useState<'repo' | 'day'>('repo');
  const [includeRepoPrefix, setIncludeRepoPrefix] = useState<boolean>(
    settings.gitTraceRepos.filter((r) => r.enabled).length > 1
  );

  const [scanning, setScanning] = useState<boolean>(false);
  const [discovering, setDiscovering] = useState<boolean>(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [commits, setCommits] = useState<GitCommitItem[]>([]);
  const [repoStatuses, setRepoStatuses] = useState<GitRepoScanStatus[]>([]);
  const [detectedAuthors, setDetectedAuthors] = useState<string[]>([]);
  const [selectedHashes, setSelectedHashes] = useState<Set<string>>(new Set());
  const [copiedMd, setCopiedMd] = useState<boolean>(false);

  const enabledRepos = useMemo(
    () => settings.gitTraceRepos.filter((r) => r.enabled && r.path.trim().length > 0),
    [settings.gitTraceRepos]
  );

  // Sync defaults each time modal opens
  useEffect(() => {
    if (!open) return;
    setSinceKey(dayKey(initialSince));
    setUntilKey(dayKey(initialUntil));
    setOnlyMine(settings.gitTraceOnlyMine);
    setIncludeMerges(settings.gitTraceIncludeMerges);
    setHideNoise(true);
    setHideImported(false);
    setRepoFilter('all');
    setIncludeRepoPrefix(settings.gitTraceRepos.filter((r) => r.enabled).length > 1);
    setCopiedMd(false);
  }, [
    open,
    initialSince,
    initialUntil,
    settings.gitTraceOnlyMine,
    settings.gitTraceIncludeMerges,
    settings.gitTraceRepos
  ]);

  // Escape closes modal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const runScan = useCallback(async () => {
    if (enabledRepos.length === 0) {
      setCommits([]);
      setRepoStatuses([]);
      setDetectedAuthors([]);
      setSelectedHashes(new Set());
      setScanError(null);
      return;
    }

    const sinceDate = parseDayKey(sinceKey) ?? startOfDay(new Date());
    const untilDate = parseDayKey(untilKey) ?? sinceDate;
    const bounds = buildGitScanDateBounds(sinceDate, untilDate);

    setScanning(true);
    setScanError(null);
    try {
      const res = await window.pulseNote.scanGitCommits({
        repos: enabledRepos.map((r) => ({
          name: r.name,
          path: r.path,
          defaultTag: r.defaultTag || null
        })),
        since: bounds.since,
        until: bounds.until,
        authorFilter: settings.gitTraceAuthorFilter.trim() || null,
        onlyMine,
        includeMerges,
        maxCommitsPerRepo: 200
      });

      if (!res.ok) {
        setScanError(res.error || '扫描 Git 仓库失败');
        setCommits([]);
        setRepoStatuses(res.repoStatuses ?? []);
        setDetectedAuthors(res.detectedAuthors ?? []);
        setSelectedHashes(new Set());
        return;
      }

      setCommits(res.commits);
      setRepoStatuses(res.repoStatuses);
      setDetectedAuthors(res.detectedAuthors);

      // Auto-select all unimported, non-noise commits so user can act in one click
      const initialSelected = new Set<string>();
      for (const c of res.commits) {
        const parsed = parseConventionalCommit(c.subject);
        const imported = isCommitAlreadyImported(c, activeTodos);
        if (!imported && !parsed.isNoise) {
          initialSelected.add(c.hash);
        }
      }
      setSelectedHashes(initialSelected);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : String(err));
    } finally {
      setScanning(false);
    }
  }, [enabledRepos, sinceKey, untilKey, settings.gitTraceAuthorFilter, onlyMine, includeMerges, activeTodos]);

  useEffect(() => {
    if (!open) return;
    if (enabledRepos.length === 0) {
      setCommits([]);
      setRepoStatuses([]);
      setSelectedHashes(new Set());
      return;
    }
    void runScan();
  }, [open, enabledRepos, sinceKey, untilKey, onlyMine, includeMerges, runScan]);

  const handleQuickAddFolder = async () => {
    setDiscovering(true);
    try {
      const picked = await window.pulseNote.pickFolder(
        '选择本地 Git 仓库或代码工作区目录（自动发现子目录中的 Git 仓库）'
      );
      if (!picked) return;
      const discovered = await window.pulseNote.detectGitRepos(picked);
      if (discovered.length === 0) {
        showToast('所选目录及其两级子目录中未发现 Git 仓库（缺少 .git 目录）');
        return;
      }
      const { nextRepos, addedCount } = mergeDiscoveredRepos(settings.gitTraceRepos, discovered);
      if (addedCount === 0) {
        showToast(`检测到的 ${discovered.length} 个仓库均已在列表中`);
        return;
      }
      const res = await updateSettings({ gitTraceRepos: nextRepos });
      if (res.ok) {
        showToast(`已自动发现并添加 ${addedCount} 个本地 Git 仓库`);
      } else {
        showToast(res.error || '保存仓库列表失败');
      }
    } catch (err) {
      showToast(`扫描仓库失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDiscovering(false);
    }
  };

  const handleEnableAllRepos = async () => {
    const nextRepos = settings.gitTraceRepos.map((r) => ({ ...r, enabled: true }));
    await updateSettings({ gitTraceRepos: nextRepos });
  };

  const importedHashSet = useMemo(() => {
    const set = new Set<string>();
    for (const c of commits) {
      if (isCommitAlreadyImported(c, activeTodos)) {
        set.add(c.hash);
      }
    }
    return set;
  }, [commits, activeTodos]);

  const enrichedCommits = useMemo(
    () =>
      commits.map((commit) => ({
        commit,
        parsed: parseConventionalCommit(commit.subject),
        imported: importedHashSet.has(commit.hash)
      })),
    [commits, importedHashSet]
  );

  const visibleEntries = useMemo(() => {
    return enrichedCommits.filter(({ commit, parsed, imported }) => {
      if (repoFilter !== 'all' && commit.repoName !== repoFilter) return false;
      if (hideNoise && parsed.isNoise) return false;
      if (hideImported && imported) return false;
      return true;
    });
  }, [enrichedCommits, repoFilter, hideNoise, hideImported]);

  const selectedCommits = useMemo(
    () => visibleEntries.filter((e) => selectedHashes.has(e.commit.hash)).map((e) => e.commit),
    [visibleEntries, selectedHashes]
  );

  const groupedVisible = useMemo(() => {
    const map = new Map<string, typeof visibleEntries>();
    for (const entry of visibleEntries) {
      const key =
        groupBy === 'day'
          ? (() => {
              const d = new Date(entry.commit.committedAt);
              return Number.isNaN(d.getTime()) ? '未知日期' : dayKey(d);
            })()
          : entry.commit.repoName;
      const bucket = map.get(key) ?? [];
      bucket.push(entry);
      map.set(key, bucket);
    }
    return [...map.entries()];
  }, [visibleEntries, groupBy]);

  const toggleHash = (hash: string) => {
    setSelectedHashes((prev) => {
      const next = new Set(prev);
      if (next.has(hash)) next.delete(hash);
      else next.add(hash);
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    setSelectedHashes(new Set(visibleEntries.map((e) => e.commit.hash)));
  };

  const handleSelectUnimported = () => {
    setSelectedHashes(
      new Set(visibleEntries.filter((e) => !e.imported).map((e) => e.commit.hash))
    );
  };

  const handleClearSelection = () => {
    setSelectedHashes(new Set());
  };

  const handleCopyMarkdown = async () => {
    if (selectedCommits.length === 0) return;
    const md = formatCommitsAsMarkdown(selectedCommits, { groupBy, includeHash: true });
    try {
      await navigator.clipboard.writeText(md);
      setCopiedMd(true);
      showToast(`已复制 ${selectedCommits.length} 条提交的 Markdown`);
      window.setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      showToast('复制失败，请重试');
    }
  };

  const handleAppendMarkdown = () => {
    if (!onAppendMarkdown || selectedCommits.length === 0) return;
    const md = formatCommitsAsMarkdown(selectedCommits, { groupBy, includeHash: true });
    onAppendMarkdown(md, selectedCommits);
    onClose();
  };

  const handleImportTodos = () => {
    if (selectedCommits.length === 0) return;
    const { added } = importGitCommitsAsTodos(selectedCommits, { includeRepoPrefix });
    if (added > 0) {
      // Remove newly imported items from selection
      setSelectedHashes((prev) => {
        const next = new Set(prev);
        selectedCommits.forEach((c) => next.delete(c.hash));
        return next;
      });
    }
  };

  const applyPresetRange = (preset: 'today' | 'week' | 'last7' | 'month') => {
    const today = startOfDay(new Date());
    if (preset === 'today') {
      const dk = dayKey(today);
      setSinceKey(dk);
      setUntilKey(dk);
    } else if (preset === 'week') {
      setSinceKey(dayKey(startOfWeek(today)));
      setUntilKey(dayKey(endOfWeek(today)));
    } else if (preset === 'last7') {
      setSinceKey(dayKey(addingDays(-6, today)));
      setUntilKey(dayKey(today));
    } else {
      setSinceKey(dayKey(startOfMonth(today)));
      setUntilKey(dayKey(today));
    }
  };

  if (!open) return null;

  const repoNames = [...new Set(enabledRepos.map((r) => r.name))];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-window git-trace-modal"
        style={{ width: 'min(860px, 94vw)', height: 'min(680px, 88vh)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <GitCommitHorizontal size={18} color="#8b5cf6" />
            <div>
              <strong style={{ fontSize: 14.5 }}>Git 工作痕迹自动采集</strong>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)', marginLeft: 8 }}>
                本地离线扫描 · 无需 Token · 一键汇入日报/周报/待办
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={discovering}
              onClick={() => void handleQuickAddFolder()}
              title="选择本地单个 Git 仓库或代码父目录，自动发现所有子仓库"
            >
              {discovering ? (
                <Loader2 size={13} className="spin" />
              ) : (
                <FolderSearch size={13} />
              )}
              添加仓库
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                onClose();
                openSettingsTab('typora');
              }}
            >
              <Settings2 size={13} /> 管理仓库
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={onClose}
              aria-label="关闭"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        {settings.gitTraceRepos.length === 0 ? (
          <div className="git-trace-empty">
            <div className="git-trace-empty-icon">
              <FolderGit2 size={30} color="#8b5cf6" />
            </div>
            <h3 style={{ margin: 0, fontSize: 16 }}>还没有关联本地 Git 仓库</h3>
            <p
              style={{
                margin: 0,
                fontSize: 13,
                color: 'var(--text-secondary)',
                maxWidth: 460,
                textAlign: 'center',
                lineHeight: 1.65
              }}
            >
              选择一个具体项目仓库，或者直接选择你的代码工作区父目录（如 <code>~/github</code>、
              <code>D:\workspace</code>），轻笺将自动发现其中的 Git 仓库并按时间范围提取你的真实提交痕迹。
            </p>
            <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={discovering}
                onClick={() => void handleQuickAddFolder()}
              >
                {discovering ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <FolderSearch size={14} />
                )}
                选择本地仓库 / 代码工作区
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  onClose();
                  openSettingsTab('typora');
                }}
              >
                前往设置配置
              </button>
            </div>
          </div>
        ) : enabledRepos.length === 0 ? (
          <div className="git-trace-empty">
            <FolderGit2 size={28} color="var(--text-muted)" />
            <h3 style={{ margin: 0, fontSize: 15 }}>已配置的 {settings.gitTraceRepos.length} 个仓库均处于停用状态</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleEnableAllRepos()}
              >
                全部启用并扫描
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  onClose();
                  openSettingsTab('typora');
                }}
              >
                管理仓库
              </button>
            </div>
          </div>
        ) : (
          <div className="git-trace-body">
            {/* Toolbar */}
            <div className="git-trace-toolbar">
              <div className="git-trace-toolbar-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => applyPresetRange('today')}
                  >
                    今日
                  </button>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => applyPresetRange('week')}
                  >
                    本周
                  </button>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => applyPresetRange('last7')}
                  >
                    近 7 天
                  </button>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => applyPresetRange('month')}
                  >
                    本月
                  </button>
                  <input
                    type="date"
                    className="git-date-input"
                    value={sinceKey}
                    onChange={(e) => e.target.value && setSinceKey(e.target.value)}
                  />
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>至</span>
                  <input
                    type="date"
                    className="git-date-input"
                    value={untilKey}
                    onChange={(e) => e.target.value && setUntilKey(e.target.value)}
                  />
                </div>

                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={scanning}
                  onClick={() => void runScan()}
                >
                  {scanning ? (
                    <Loader2 size={13} className="spin" />
                  ) : (
                    <RefreshCw size={13} />
                  )}
                  重新扫描
                </button>
              </div>

              <div className="git-trace-toolbar-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`chip-btn${onlyMine ? ' active' : ''}`}
                    onClick={() => setOnlyMine((v) => !v)}
                    title={
                      settings.gitTraceAuthorFilter
                        ? `按自定义作者过滤：${settings.gitTraceAuthorFilter}`
                        : detectedAuthors.length > 0
                        ? `自动匹配本地 git config 作者：${detectedAuthors.join(' / ')}`
                        : '仅显示本机 Git 配置作者的提交'
                    }
                  >
                    仅我的提交
                  </button>
                  <button
                    type="button"
                    className={`chip-btn${hideNoise ? ' active' : ''}`}
                    onClick={() => setHideNoise((v) => !v)}
                    title="过滤 WIP、Merge、bump version 等过程噪音提交"
                  >
                    隐藏噪音提交
                  </button>
                  <button
                    type="button"
                    className={`chip-btn${hideImported ? ' active' : ''}`}
                    onClick={() => setHideImported((v) => !v)}
                  >
                    隐藏已导入
                  </button>
                  <button
                    type="button"
                    className={`chip-btn${includeMerges ? ' active' : ''}`}
                    onClick={() => setIncludeMerges((v) => !v)}
                  >
                    含 Merge
                  </button>

                  {repoNames.length > 1 && (
                    <select
                      className="chip-select"
                      value={repoFilter}
                      onChange={(e) => setRepoFilter(e.target.value)}
                    >
                      <option value="all">全部仓库（{repoNames.length}）</option>
                      {repoNames.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    className="chip-select"
                    value={groupBy}
                    onChange={(e) => setGroupBy(e.target.value as 'repo' | 'day')}
                    title="预览与导出 Markdown 的分组方式"
                  >
                    <option value="repo">按仓库分组</option>
                    <option value="day">按日期分组</option>
                  </select>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={handleSelectAllVisible}>
                    全选
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={handleSelectUnimported}>
                    仅选未导入
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={handleClearSelection}>
                    清空
                  </button>
                </div>
              </div>

              {/* Repo status & detected author bar */}
              <div className="git-trace-status-bar">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {repoStatuses.map((st) => (
                    <span
                      key={st.repoPath}
                      className={`git-repo-status-chip${st.ok ? '' : ' error'}`}
                      title={st.error ? `${st.repoPath}：${st.error}` : st.repoPath}
                    >
                      {st.ok ? (
                        <CheckCircle2 size={11} color="#10b981" />
                      ) : (
                        <AlertCircle size={11} color="#ef4444" />
                      )}
                      <span>{st.repoName}</span>
                      <span style={{ opacity: 0.7 }}>
                        {st.ok ? `${st.commitCount} 条` : '异常'}
                      </span>
                    </span>
                  ))}
                </div>
                {onlyMine && (settings.gitTraceAuthorFilter || detectedAuthors.length > 0) && (
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    作者过滤：
                    {settings.gitTraceAuthorFilter || detectedAuthors.slice(0, 2).join(' / ')}
                  </span>
                )}
              </div>
            </div>

            {scanError && (
              <div
                style={{
                  margin: '8px 16px 0',
                  padding: '8px 12px',
                  borderRadius: 8,
                  fontSize: 12.5,
                  background: 'rgba(239, 68, 68, 0.12)',
                  color: '#ef4444'
                }}
              >
                {scanError}
              </div>
            )}

            {/* Commit list */}
            <div className="git-trace-list-scroll">
              {scanning ? (
                <div className="empty-state" style={{ padding: 48 }}>
                  <Loader2 size={20} className="spin" color="var(--accent)" />
                  <span style={{ marginTop: 8 }}>正在扫描本地 Git 提交记录...</span>
                </div>
              ) : visibleEntries.length === 0 ? (
                <div className="empty-state" style={{ padding: 48 }}>
                  <div>该时间范围内暂无匹配的 Git 提交记录</div>
                  {commits.length > 0 && (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
                      已扫描到 {commits.length} 条提交，但被当前筛选项隐藏，可尝试关闭「隐藏噪音提交」或「隐藏已导入」
                    </div>
                  )}
                  {commits.length === 0 && onlyMine && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ marginTop: 10 }}
                      onClick={() => setOnlyMine(false)}
                    >
                      查看全部作者的提交
                    </button>
                  )}
                </div>
              ) : (
                groupedVisible.map(([groupName, entries]) => (
                  <div key={groupName} className="git-commit-group">
                    <div className="git-commit-group-header">
                      <span>{groupName}</span>
                      <span className="nav-badge">{entries.length}</span>
                    </div>
                    <div className="git-commit-rows">
                      {entries.map(({ commit, parsed, imported }) => {
                        const checked = selectedHashes.has(commit.hash);
                        const dt = new Date(commit.committedAt);
                        const timeLabel = Number.isNaN(dt.getTime())
                          ? ''
                          : `${dt.getMonth() + 1}-${dt.getDate()} ${timeOnly(dt)}`;
                        return (
                          <label
                            key={commit.hash}
                            className={`git-commit-row${checked ? ' selected' : ''}${
                              imported ? ' imported' : ''
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleHash(commit.hash)}
                              style={{ marginTop: 2, accentColor: 'var(--accent)' }}
                            />
                            <div className="git-commit-row-main">
                              <div className="git-commit-row-top">
                                <span
                                  className="git-category-pill"
                                  style={{
                                    background: `${parsed.colorHex}20`,
                                    color: parsed.colorHex
                                  }}
                                >
                                  {parsed.label}
                                </span>
                                {parsed.scope && (
                                  <span className="git-scope-pill">{parsed.scope}</span>
                                )}
                                <span className="git-commit-summary">{parsed.summary}</span>
                                {imported && (
                                  <span className="git-imported-pill">已导入</span>
                                )}
                              </div>
                              <div className="git-commit-row-meta">
                                <code>{commit.shortHash}</code>
                                {groupBy === 'day' && <span>{commit.repoName}</span>}
                                <span>{commit.authorName}</span>
                                {timeLabel && <span>{timeLabel}</span>}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            <div className="modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                  cursor: 'pointer'
                }}
              >
                <input
                  type="checkbox"
                  checked={includeRepoPrefix}
                  onChange={(e) => setIncludeRepoPrefix(e.target.checked)}
                  style={{ accentColor: 'var(--accent)' }}
                />
                导入待办时保留 [仓库名] 前缀
              </label>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  已选 <strong>{selectedCommits.length}</strong> / {visibleEntries.length} 条
                </span>

                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={selectedCommits.length === 0}
                  onClick={() => void handleCopyMarkdown()}
                >
                  {copiedMd ? <Check size={13} color="#10b981" /> : <ClipboardCopy size={13} />}
                  {copiedMd ? '已复制 MD' : '复制 Markdown'}
                </button>

                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={selectedCommits.length === 0}
                  onClick={handleImportTodos}
                  title="将选中的 Git 提交导入为对应日期的已完成待办（自动按 Commit Hash 去重）"
                >
                  <ListChecks size={13} /> 导入为已完成待办（{selectedCommits.length}）
                </button>

                {onAppendMarkdown && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={selectedCommits.length === 0}
                    onClick={handleAppendMarkdown}
                  >
                    <FilePlus2 size={13} /> 追加到{destinationLabel || '当前文档'}（
                    {selectedCommits.length}）
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
