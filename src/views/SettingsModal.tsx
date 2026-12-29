import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  Bell,
  Check,
  CheckCircle2,
  Cloud,
  Compass,
  Download,
  ExternalLink,
  FileArchive,
  FileCode2,
  FolderGit2,
  FolderInput,
  FolderOpen,
  FolderSearch,
  GitCommitHorizontal,
  Keyboard,
  LayoutGrid,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
  Zap
} from 'lucide-react';
import {
  ACCENT_THEMES,
  AI_PROVIDER_PRESETS,
  AI_REPORT_STYLES,
  AIProviderPreset,
  AIReportStyle,
  AppearanceMode,
  AppSettings,
  CLOUD_PRESETS,
  CalendarViewMode,
  CloudPreset,
  REPORT_TEMPLATES,
  ReportTemplateId,
  RowTintMode,
  SidebarModuleId,
  WebDAVProxyMode,
  WeeklyTabMode
} from '../shared/types';
import {
  CUSTOM_TEMPLATE_PLACEHOLDERS,
  DEFAULT_CUSTOM_REPORT_TEMPLATE
} from '../shared/reportEngine';
import { mergeDiscoveredRepos } from '../shared/gitTrace';
import {
  EDITABLE_SETTINGS_KEYS,
  SYNC_SETTINGS_KEYS,
  areFolderPathsEqual,
  hasSettingsKeysChanged,
  sanitizeFolderPathInput,
  sanitizeSettingsDraft
} from '../shared/settingsDraft';
import {
  formatBytes,
  GITHUB_RELEASES_URL,
  GITHUB_REPO_URL
} from '../shared/semver';
import {
  defaultQuickCaptureShortcut,
  formatShortcutForDisplay,
  keyboardEventToAccelerator,
  quickCaptureShortcutPresets,
  resolveQuickCaptureShortcut
} from '../shared/shortcut';
import { SettingsTabId, useApp } from '../store/AppContext';
import { TimePicker } from '../components/DateTimePicker';

type SettingsTab = SettingsTabId;

const SIDEBAR_MODULE_META: Array<{ id: SidebarModuleId; label: string }> = [
  { id: 'calendar', label: '日历回顾' },
  { id: 'today', label: '今日待办与工作' },
  { id: 'weekly', label: '本周看板与总结' },
  { id: 'reminders', label: '重要与自定义提醒' },
  { id: 'archive', label: '历史周报归档' },
  { id: 'notes', label: '标签便签' },
  { id: 'achievements', label: '成就殿堂' }
];

const WEBDAV_PROXY_OPTIONS: Array<{ value: WebDAVProxyMode; label: string; hint: string }> = [
  {
    value: 'auto',
    label: '智能自动（推荐）',
    hint: '优先跟随系统代理，若代理导致连接失败或被拦截，自动切换直连重试'
  },
  {
    value: 'direct',
    label: '强制直连（绕过代理）',
    hint: '忽略 Windows / macOS 系统代理设置，直连坚果云等国内 WebDAV 服务'
  },
  {
    value: 'system',
    label: '仅使用系统代理',
    hint: '严格遵循系统代理与环境变量，适合公司内网必须走代理的环境'
  },
  {
    value: 'custom',
    label: '自定义代理地址',
    hint: '手动指定 HTTP / HTTPS / SOCKS5 代理地址，例如 http://127.0.0.1:7890'
  }
];

export const SettingsModal: React.FC = () => {
  const {
    settings,
    updateSettings,
    switchStorageFolder,
    applyTagGroupEdits,
    activeSection,
    setActiveSection,
    settingsOpen,
    setSettingsOpen,
    settingsInitialTab,
    setOnboardingOpen,
    appVersion,
    updateInfo,
    checkingUpdate,
    updateDownload,
    checkForUpdates,
    downloadAvailableUpdate,
    cancelUpdateDownload,
    installDownloadedUpdate,
    activeDataPath,
    defaultDataPath,
    importTyporaFromPicker,
    exportAllMarkdown,
    exportJsonBackup,
    importJsonBackup,
    triggerWebDAVSync,
    previewMorningBriefing,
    isSyncing,
    syncStatusText,
    showToast,
    requestConfirm,
    confirmDialog,
    allTagGroups,
    quickCaptureShortcutError
  } = useApp();

  const [tab, setTab] = useState<SettingsTab>(settingsInitialTab);
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [draftTagGroups, setDraftTagGroups] = useState<string[]>(allTagGroups);
  const [pendingGroupRenames, setPendingGroupRenames] = useState<Array<{ from: string; to: string }>>([]);
  const [pendingGroupDeletes, setPendingGroupDeletes] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const modalPaneRef = useRef<HTMLDivElement | null>(null);

  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingAI, setTestingAI] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [discoveringRepos, setDiscoveringRepos] = useState(false);
  const [newGroupInput, setNewGroupInput] = useState('');
  const [editingGroup, setEditingGroup] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');
  const [recordingShortcut, setRecordingShortcut] = useState(false);

  const wasOpenRef = useRef(false);

  // Initialize local draft ONLY when modal transitions from closed -> open
  useEffect(() => {
    if (settingsOpen && !wasOpenRef.current) {
      setTab(settingsInitialTab);
      setDraft({ ...settings });
      setDraftTagGroups([...allTagGroups]);
      setPendingGroupRenames([]);
      setPendingGroupDeletes([]);
      setSaveError(null);
      setFolderError(null);
      setJustSaved(false);
      setTestResult(null);
      setAiTestResult(null);
      setEditingGroup(null);
      setNewGroupInput('');
      setRecordingShortcut(false);
    }
    wasOpenRef.current = settingsOpen;
  }, [settingsOpen, settingsInitialTab, settings, allTagGroups]);

  const patchDraft = useCallback((patch: Partial<AppSettings>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setJustSaved(false);
    setSaveError(null);
    if ('customStorageFolderPath' in patch) {
      setFolderError(null);
    }
  }, []);

  useEffect(() => {
    if (saveError && modalPaneRef.current) {
      modalPaneRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [saveError]);

  const tagGroupsDirty = useMemo(() => {
    if (pendingGroupRenames.length > 0 || pendingGroupDeletes.length > 0) return true;
    if (draftTagGroups.length !== allTagGroups.length) return true;
    return draftTagGroups.some((g, idx) => g !== allTagGroups[idx]);
  }, [draftTagGroups, allTagGroups, pendingGroupRenames, pendingGroupDeletes]);

  const settingsFieldsDirty = useMemo(
    () => hasSettingsKeysChanged(settings, draft, EDITABLE_SETTINGS_KEYS),
    [settings, draft]
  );

  const isDirty = settingsFieldsDirty || tagGroupsDirty;

  const hasUnsavedSyncChanges = useMemo(
    () => hasSettingsKeysChanged(settings, draft, SYNC_SETTINGS_KEYS),
    [settings, draft]
  );

  const folderDraftChanged = useMemo(
    () =>
      !areFolderPathsEqual(
        settings.customStorageFolderPath || '',
        draft.customStorageFolderPath || '',
        window.pulseNote?.platform
      ),
    [settings.customStorageFolderPath, draft.customStorageFolderPath]
  );

  const handleResetDraft = useCallback(() => {
    setDraft({ ...settings });
    setDraftTagGroups([...allTagGroups]);
    setPendingGroupRenames([]);
    setPendingGroupDeletes([]);
    setEditingGroup(null);
    setSaveError(null);
    setFolderError(null);
    setJustSaved(false);
    showToast('已还原为上次保存的配置');
  }, [settings, allTagGroups, showToast]);

  const handleSaveSettings = useCallback(async (): Promise<boolean> => {
    if (saving) return false;
    setSaveError(null);

    if (draft.aiEnabled) {
      const base = draft.aiBaseURL.trim();
      const model = draft.aiModel.trim();
      if (!base || !/^https?:\/\//i.test(base)) {
        setTab('ai');
        setSaveError('开启 AI 润色后，请填写有效的 API Base URL（以 http:// 或 https:// 开头）');
        return false;
      }
      if (!model) {
        setTab('ai');
        setSaveError('开启 AI 润色后，请填写模型名称（如 deepseek-chat、qwen-plus 或 qwen2.5:7b）');
        return false;
      }
    }

    if (draft.webDAVProxyMode === 'custom') {
      const proxyUrl = draft.webDAVProxyURL.trim();
      if (!proxyUrl) {
        setTab('sync');
        setSaveError('选择「自定义代理地址」时，请填写代理 URL（如 http://127.0.0.1:7890）');
        return false;
      }
      if (!/^(https?|socks5h?|socks4a?):\/\//i.test(proxyUrl)) {
        setTab('sync');
        setSaveError('代理地址必须以 http://、https:// 或 socks5:// 开头');
        return false;
      }
    }

    setSaving(true);
    try {
      const sanitizedPatch = sanitizeSettingsDraft(draft);

      // Include updated tag groups & collapsed group remapping
      const finalGroups = [...new Set(draftTagGroups.map((g) => g.trim()).filter(Boolean))];
      let nextCollapsed = [...(settings.collapsedTagGroups || [])];
      for (const r of pendingGroupRenames) {
        nextCollapsed = nextCollapsed.map((g) => (g === r.from ? r.to : g));
      }
      const deletedSet = new Set(pendingGroupDeletes);
      nextCollapsed = [...new Set(nextCollapsed.filter((g) => !deletedSet.has(g)))];

      const fullPatch: Partial<AppSettings> = {
        ...sanitizedPatch,
        tagGroups: finalGroups,
        collapsedTagGroups: nextCollapsed
      };

      const prevFolder = settings.customStorageFolderPath || '';
      const nextFolder = sanitizedPatch.customStorageFolderPath || '';
      const folderChanged = !areFolderPathsEqual(
        prevFolder,
        nextFolder,
        window.pulseNote?.platform
      );

      if (folderChanged) {
        const res = await switchStorageFolder(nextFolder, fullPatch);
        if (!res.ok) {
          const msg = res.error || '切换本地数据目录失败，请确认目录路径有效且具有写入权限';
          setTab('sync');
          setSaveError(msg);
          setFolderError(msg);
          return false;
        }
        const effectiveCustomFolder = nextFolder ? res.activeDataPath || nextFolder : '';
        applyTagGroupEdits({
          renames: pendingGroupRenames,
          deletes: pendingGroupDeletes,
          finalGroups
        });
        setDraft((prev) => ({
          ...prev,
          ...fullPatch,
          customStorageFolderPath: effectiveCustomFolder
        }));
        setFolderError(null);
        setPendingGroupRenames([]);
        setPendingGroupDeletes([]);
        setJustSaved(true);
        if (
          typeof activeSection === 'string' &&
          activeSection !== 'home' &&
          (fullPatch.hiddenSidebarModules || []).includes(activeSection)
        ) {
          setActiveSection('home');
        }
        if (res.mergedFromTarget) {
          showToast('设置已保存，并已与目标目录中的原有数据完成双向合并');
        } else if (effectiveCustomFolder) {
          showToast(`设置已保存，数据目录已切换至：${effectiveCustomFolder}`);
        } else {
          showToast('设置已保存，已恢复默认本地数据目录');
        }
        return true;
      }

      const res = await updateSettings(fullPatch);
      if (!res.ok) {
        setSaveError(res.error || '保存配置失败');
        return false;
      }

      applyTagGroupEdits({
        renames: pendingGroupRenames,
        deletes: pendingGroupDeletes,
        finalGroups
      });

      setDraft((prev) => ({ ...prev, ...fullPatch }));
      setPendingGroupRenames([]);
      setPendingGroupDeletes([]);
      setJustSaved(true);
      if (
        typeof activeSection === 'string' &&
        activeSection !== 'home' &&
        (fullPatch.hiddenSidebarModules || []).includes(activeSection)
      ) {
        setActiveSection('home');
      }
      showToast('偏好设置已保存');
      return true;
    } finally {
      setSaving(false);
    }
  }, [
    saving,
    draft,
    draftTagGroups,
    pendingGroupRenames,
    pendingGroupDeletes,
    settings,
    switchStorageFolder,
    updateSettings,
    applyTagGroupEdits,
    activeSection,
    setActiveSection,
    showToast
  ]);

  const requestCloseModal = useCallback(async () => {
    if (saving) return;
    if (isDirty) {
      const discard = await requestConfirm({
        title: '有未保存的配置修改',
        description: '当前偏好设置尚未保存，关闭后将丢弃未保存的更改。确认直接关闭吗？',
        confirmLabel: '放弃更改并关闭',
        cancelLabel: '继续编辑',
        danger: true
      });
      if (!discard) return;
    }
    setSettingsOpen(false);
  }, [saving, isDirty, requestConfirm, setSettingsOpen]);

  useEffect(() => {
    if (!settingsOpen) return;
    const isMac = window.pulseNote?.platform === 'darwin';
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmDialog || recordingShortcut) return;
      const mod = isMac ? e.metaKey : e.ctrlKey;
      if (mod && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopPropagation();
        if (isDirty && !saving) {
          void handleSaveSettings();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        void requestCloseModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen, confirmDialog, recordingShortcut, isDirty, saving, handleSaveSettings, requestCloseModal]);

  if (!settingsOpen) return null;

  const handleTestAI = async () => {
    setTestingAI(true);
    setAiTestResult(null);
    try {
      const sanitized = { ...draft, ...sanitizeSettingsDraft(draft) };
      const res = await window.pulseNote.aiTestConnection(sanitized);
      setAiTestResult(res);
    } finally {
      setTestingAI(false);
    }
  };

  const handleTestWebDAV = async () => {
    setTestingConn(true);
    setTestResult(null);
    try {
      const sanitized = { ...draft, ...sanitizeSettingsDraft(draft) };
      const res = await window.pulseNote.webdavTest(sanitized);
      if (res.ok && hasUnsavedSyncChanges) {
        setTestResult({
          ok: true,
          message: `${res.message}（别忘了点击右下角「保存设置」使配置生效）`
        });
      } else {
        setTestResult(res);
      }
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : String(err)
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSyncNow = async () => {
    if (hasUnsavedSyncChanges) {
      showToast('检测到存储或同步配置尚未保存，请先点击右下角「保存设置」');
      return;
    }
    await triggerWebDAVSync(false);
  };

  const handlePickCustomDataFolder = async () => {
    try {
      const sanitizedCustom = sanitizeFolderPathInput(
        draft.customStorageFolderPath || '',
        window.pulseNote?.platform
      );
      const picked = await window.pulseNote.pickFolder(
        '选择自定义本地数据目录（可选云盘同步文件夹）',
        sanitizedCustom || undefined
      );
      if (picked) {
        const cleanPicked = sanitizeFolderPathInput(picked, window.pulseNote?.platform);
        patchDraft({ customStorageFolderPath: cleanPicked });
        setFolderError(null);
        showToast('已选择目录，请点击「应用并迁移目录」或「保存设置」生效');
      }
    } catch (err) {
      const msg = `打开文件夹选择器失败：${err instanceof Error ? err.message : String(err)}`;
      setFolderError(msg);
      showToast(msg);
    }
  };

  const handlePickMirrorFolder = async () => {
    try {
      const initial = draft.markdownMirrorFolderPath.trim() || activeDataPath || undefined;
      const picked = await window.pulseNote.pickFolder('选择 Markdown 自动镜像导出目录', initial);
      if (picked) {
        patchDraft({ markdownMirrorFolderPath: picked, autoExportMarkdownMirror: true });
      }
    } catch (err) {
      showToast(`打开文件夹选择器失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDiscoverGitRepos = async () => {
    setDiscoveringRepos(true);
    try {
      const picked = await window.pulseNote.pickFolder(
        '选择本地 Git 仓库或代码工作区父目录（自动发现 2 级子目录内的 Git 仓库）'
      );
      if (!picked) return;
      const discovered = await window.pulseNote.detectGitRepos(picked);
      if (discovered.length === 0) {
        showToast('所选目录及子目录中未检测到 Git 仓库（缺少 .git 目录）');
        return;
      }
      const { nextRepos, addedCount } = mergeDiscoveredRepos(draft.gitTraceRepos, discovered);
      if (addedCount === 0) {
        showToast(`检测到的 ${discovered.length} 个仓库均已在列表中`);
        return;
      }
      patchDraft({ gitTraceRepos: nextRepos });
      showToast(`已发现并添加 ${addedCount} 个 Git 仓库，请点击右下角「保存设置」生效`);
    } catch (err) {
      showToast(`扫描本地 Git 仓库失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDiscoveringRepos(false);
    }
  };

  const handleAddDraftGroup = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newGroupInput.trim();
    if (!clean) return;
    if (draftTagGroups.includes(clean)) {
      showToast(`标签组「${clean}」已存在`);
      return;
    }
    setDraftTagGroups((prev) => [...prev, clean]);
    setPendingGroupDeletes((prev) => prev.filter((g) => g !== clean));
    setNewGroupInput('');
    setJustSaved(false);
  };

  const handleRenameDraftGroup = (oldName: string, newName: string) => {
    const clean = newName.trim();
    if (!clean || clean === oldName) {
      setEditingGroup(null);
      return;
    }
    if (draftTagGroups.includes(clean)) {
      showToast(`标签组「${clean}」已存在`);
      return;
    }
    setDraftTagGroups((prev) => prev.map((g) => (g === oldName ? clean : g)));
    setPendingGroupRenames((prev) => [...prev, { from: oldName, to: clean }]);
    setEditingGroup(null);
    setJustSaved(false);
  };

  const handleDeleteDraftGroup = async (groupName: string) => {
    const ok = await requestConfirm({
      title: `确认解散标签组「${groupName}」？`,
      description: '解散后组内标签不会被删除，将保留在默认分组中。点击右下角「保存设置」后正式生效。',
      confirmLabel: '确认解散',
      danger: true
    });
    if (!ok) return;
    setDraftTagGroups((prev) => prev.filter((g) => g !== groupName));
    setPendingGroupDeletes((prev) => [...new Set([...prev, groupName])]);
    setJustSaved(false);
  };

  const selectedProxyMeta =
    WEBDAV_PROXY_OPTIONS.find((o) => o.value === draft.webDAVProxyMode) ?? WEBDAV_PROXY_OPTIONS[0];

  const isMac = window.pulseNote?.platform === 'darwin';

  return (
    <div className="modal-backdrop" onClick={() => void requestCloseModal()}>
      <div className="modal-window" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <strong style={{ fontSize: 15 }}>轻笺 PulseNote · 偏好设置</strong>
            {isDirty && (
              <span
                className="badge"
                style={{ background: 'rgba(245, 158, 11, 0.16)', color: '#f59e0b' }}
              >
                未保存
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => void requestCloseModal()}
            aria-label="关闭设置"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body-split">
          <nav className="modal-tabs">
            {(
              [
                ['reminders', '智能提醒与专注', Bell],
                ['views', '视图与标签组', LayoutGrid],
                ['ai', 'AI 与报告模板', Sparkles],
                ['sync', '存储与坚果云同步', Cloud],
                ['typora', '导入与 Git 采集', FileCode2],
                ['appearance', '外观与通用', Palette],
                ['about', '关于与更新', ArrowUpCircle]
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                className={`nav-item${tab === id ? ' active' : ''}`}
                onClick={() => setTab(id)}
              >
                <Icon size={15} />
                <span style={{ flex: 1, textAlign: 'left' }}>{label}</span>
                {id === 'about' && updateInfo?.hasUpdate && (
                  <span
                    className="tag-dot"
                    style={{ background: '#10b981' }}
                    title={`有新版本 v${updateInfo.latestVersion}`}
                  />
                )}
              </button>
            ))}
          </nav>

          <div className="modal-pane" ref={modalPaneRef}>
            {saveError && (
              <div
                style={{
                  fontSize: 12.5,
                  padding: '9px 12px',
                  borderRadius: 9,
                  background: 'rgba(239, 68, 68, 0.14)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  color: '#ef4444'
                }}
              >
                {saveError}
              </div>
            )}

            {/* REMINDERS TAB */}
            {tab === 'reminders' && (
              <>
                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="switch-row">
                    <div>
                      <strong>每日早间待办简报</strong>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        次日早上自动提醒处理昨日未完成与今日待办
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`switch${draft.dailyMorningReminderEnabled ? ' on' : ''}`}
                      onClick={() =>
                        patchDraft({
                          dailyMorningReminderEnabled: !draft.dailyMorningReminderEnabled
                        })
                      }
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>

                  <div className="switch-row">
                    <span style={{ fontSize: 13 }}>早间提醒时间</span>
                    <TimePicker
                      hour={draft.dailyReminderHour}
                      minute={draft.dailyReminderMinute}
                      onChange={(h, m) =>
                        patchDraft({ dailyReminderHour: h, dailyReminderMinute: m })
                      }
                    />
                  </div>

                  <div className="switch-row">
                    <span style={{ fontSize: 13 }}>早间简报自动包含「昨日未完成」事项</span>
                    <button
                      type="button"
                      className={`switch${draft.dailyReminderIncludeYesterdayUnfinished ? ' on' : ''}`}
                      onClick={() =>
                        patchDraft({
                          dailyReminderIncludeYesterdayUnfinished:
                            !draft.dailyReminderIncludeYesterdayUnfinished
                        })
                      }
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>

                  <div className="switch-row">
                    <span style={{ fontSize: 13 }}>早间简报弹出置顶桌面强提醒浮窗</span>
                    <button
                      type="button"
                      className={`switch${draft.dailyReminderUseStrongAlert ? ' on' : ''}`}
                      onClick={() =>
                        patchDraft({
                          dailyReminderUseStrongAlert: !draft.dailyReminderUseStrongAlert
                        })
                      }
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>

                  <button type="button" className="btn btn-sm" onClick={previewMorningBriefing}>
                    立即预览早间简报弹窗
                  </button>
                </div>

                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="switch-row">
                    <div>
                      <strong>每周五周总结提醒</strong>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        提醒你一键汇总本周完成事项生成周总结
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`switch${draft.weeklySummaryReminderEnabled ? ' on' : ''}`}
                      onClick={() =>
                        patchDraft({
                          weeklySummaryReminderEnabled: !draft.weeklySummaryReminderEnabled
                        })
                      }
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>

                  <div className="switch-row">
                    <span style={{ fontSize: 13 }}>提醒时间</span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <select
                        className="select"
                        style={{ width: 96 }}
                        value={draft.weeklySummaryWeekday}
                        onChange={(e) =>
                          patchDraft({ weeklySummaryWeekday: Number(e.target.value) })
                        }
                      >
                        <option value={2}>每周一</option>
                        <option value={3}>每周二</option>
                        <option value={4}>每周三</option>
                        <option value={5}>每周四</option>
                        <option value={6}>每周五</option>
                        <option value={7}>每周六</option>
                        <option value={1}>每周日</option>
                      </select>
                      <TimePicker
                        hour={draft.weeklySummaryHour}
                        minute={draft.weeklySummaryMinute}
                        onChange={(h, m) =>
                          patchDraft({ weeklySummaryHour: h, weeklySummaryMinute: m })
                        }
                      />
                    </div>
                  </div>

                  <div className="switch-row">
                    <span style={{ fontSize: 13 }}>提醒触发时播放提示音</span>
                    <button
                      type="button"
                      className={`switch${draft.playSoundOnReminder ? ' on' : ''}`}
                      onClick={() =>
                        patchDraft({ playSoundOnReminder: !draft.playSoundOnReminder })
                      }
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>
                </div>

                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div>
                    <strong>番茄专注计时器（Pomodoro）</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      专注时长会自动绑定到待办事项，并在周报 / 月报 / 年终总结中量化呈现
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div className="field-group">
                      <span className="field-label">单次专注时长（分钟）</span>
                      <input
                        type="number"
                        min={5}
                        max={90}
                        className="input"
                        value={draft.pomodoroWorkMinutes}
                        onChange={(e) =>
                          patchDraft({
                            pomodoroWorkMinutes: Math.min(90, Math.max(5, Number(e.target.value) || 25))
                          })
                        }
                      />
                    </div>
                    <div className="field-group">
                      <span className="field-label">短休息时长（分钟）</span>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        className="input"
                        value={draft.pomodoroShortBreakMinutes}
                        onChange={(e) =>
                          patchDraft({
                            pomodoroShortBreakMinutes: Math.min(
                              30,
                              Math.max(1, Number(e.target.value) || 5)
                            )
                          })
                        }
                      />
                    </div>
                    <div className="field-group">
                      <span className="field-label">长休息时长（分钟）</span>
                      <input
                        type="number"
                        min={5}
                        max={60}
                        className="input"
                        value={draft.pomodoroLongBreakMinutes}
                        onChange={(e) =>
                          patchDraft({
                            pomodoroLongBreakMinutes: Math.min(
                              60,
                              Math.max(5, Number(e.target.value) || 15)
                            )
                          })
                        }
                      />
                    </div>
                    <div className="field-group">
                      <span className="field-label">长休息间隔（每 N 个番茄）</span>
                      <input
                        type="number"
                        min={2}
                        max={8}
                        className="input"
                        value={draft.pomodoroLongBreakInterval}
                        onChange={(e) =>
                          patchDraft({
                            pomodoroLongBreakInterval: Math.min(
                              8,
                              Math.max(2, Number(e.target.value) || 4)
                            )
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="switch-row">
                    <span style={{ fontSize: 13 }}>番茄完成后自动开始休息倒计时</span>
                    <button
                      type="button"
                      className={`switch${draft.pomodoroAutoStartBreak ? ' on' : ''}`}
                      onClick={() =>
                        patchDraft({ pomodoroAutoStartBreak: !draft.pomodoroAutoStartBreak })
                      }
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* VIEWS & TAG GROUPS TAB */}
            {tab === 'views' && (
              <>
                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div>
                    <strong>日历回顾视图分类自定义</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      只保留你常用的视图（例如不需要周视图时直接取消勾选）
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {(
                      [
                        ['month', '月视图'],
                        ['week', '周视图'],
                        ['day', '日视图']
                      ] as Array<[CalendarViewMode, string]>
                    ).map(([id, label]) => {
                      const enabled = draft.enabledCalendarViews.includes(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          className={`btn btn-sm${enabled ? ' btn-primary' : ''}`}
                          onClick={() => {
                            if (enabled && draft.enabledCalendarViews.length <= 1) {
                              showToast('至少保留一个日历视图');
                              return;
                            }
                            const next = (['month', 'week', 'day'] as CalendarViewMode[]).filter(
                              (v) => (v === id ? !enabled : draft.enabledCalendarViews.includes(v))
                            );
                            const nextDef = next.includes(draft.defaultCalendarView)
                              ? draft.defaultCalendarView
                              : next[0];
                            patchDraft({
                              enabledCalendarViews: next,
                              defaultCalendarView: nextDef
                            });
                          }}
                        >
                          {enabled ? '✓ ' : ''}
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div>
                    <strong>本周看板子视图自定义</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      自定义「本周看板与总结」顶部切换栏展示的页签
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {(
                      [
                        ['todos', '周待办'],
                        ['summary', '周总结'],
                        ['split', '双栏视图']
                      ] as Array<[WeeklyTabMode, string]>
                    ).map(([id, label]) => {
                      const enabled = draft.enabledWeeklyTabs.includes(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          className={`btn btn-sm${enabled ? ' btn-primary' : ''}`}
                          onClick={() => {
                            if (enabled && draft.enabledWeeklyTabs.length <= 1) {
                              showToast('至少保留一个周看板视图');
                              return;
                            }
                            const next = (['todos', 'summary', 'split'] as WeeklyTabMode[]).filter(
                              (v) => (v === id ? !enabled : draft.enabledWeeklyTabs.includes(v))
                            );
                            patchDraft({ enabledWeeklyTabs: next });
                          }}
                        >
                          {enabled ? '✓ ' : ''}
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div>
                    <strong>左侧工作区栏目自定义</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      可隐藏不需要的左侧菜单模块（首页工作台始终保留）
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {SIDEBAR_MODULE_META.map((m) => {
                      const visible = !draft.hiddenSidebarModules.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          className={`btn btn-sm${visible ? ' btn-primary' : ''}`}
                          onClick={() => {
                            const nextHidden = visible
                              ? [...draft.hiddenSidebarModules, m.id]
                              : draft.hiddenSidebarModules.filter((x) => x !== m.id);
                            patchDraft({ hiddenSidebarModules: nextHidden });
                          }}
                        >
                          {visible ? '✓ ' : ''}
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div>
                    <strong>标签组管理</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      将大量标签归入分组，在侧边栏支持折叠与关键字即时搜索（修改后点击右下角保存）
                    </div>
                  </div>
                  <form style={{ display: 'flex', gap: 8 }} onSubmit={handleAddDraftGroup}>
                    <input
                      className="input"
                      value={newGroupInput}
                      onChange={(e) => setNewGroupInput(e.target.value)}
                      placeholder="输入新标签组名称（如：系统模块、客户项目）..."
                    />
                    <button type="submit" className="btn btn-primary btn-sm" disabled={!newGroupInput.trim()}>
                      <Plus size={13} /> 添加分组
                    </button>
                  </form>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                    {draftTagGroups.map((g) =>
                      editingGroup === g ? (
                        <form
                          key={g}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleRenameDraftGroup(g, editingGroupName);
                          }}
                        >
                          <input
                            autoFocus
                            className="input"
                            style={{ width: 120, height: 26, fontSize: 12, padding: '0 7px' }}
                            value={editingGroupName}
                            onChange={(e) => setEditingGroupName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                e.stopPropagation();
                                setEditingGroup(null);
                              }
                            }}
                          />
                          <button type="submit" className="btn btn-primary btn-icon" style={{ width: 24, height: 24 }} title="确认">
                            <Check size={12} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            style={{ width: 24, height: 24 }}
                            onClick={() => setEditingGroup(null)}
                            title="取消"
                          >
                            <X size={12} />
                          </button>
                        </form>
                      ) : (
                        <span
                          key={g}
                          className="badge"
                          style={{
                            background: 'var(--bg-input)',
                            border: '1px solid var(--border)',
                            color: 'var(--text-primary)',
                            padding: '4px 9px',
                            fontSize: 12,
                            gap: 5
                          }}
                        >
                          {g}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGroup(g);
                              setEditingGroupName(g);
                            }}
                            title="重命名分组"
                            style={{ color: 'var(--text-muted)', display: 'inline-flex' }}
                          >
                            <Pencil size={11} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteDraftGroup(g)}
                            title="解散分组（保留标签）"
                            style={{ color: '#ef4444', display: 'inline-flex' }}
                          >
                            <Trash2 size={11} />
                          </button>
                        </span>
                      )
                    )}
                  </div>
                </div>
              </>
            )}

            {/* AI & REPORT TEMPLATES TAB */}
            {tab === 'ai' && (() => {
              const selectedPreset =
                AI_PROVIDER_PRESETS.find((p) => p.id === draft.aiProviderPreset) ??
                AI_PROVIDER_PRESETS[0];
              return (
                <>
                  <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                    <div className="switch-row">
                      <div>
                        <strong>开启 AI 周报 / 月报 / 年终总结润色</strong>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          使用你自己的 API Key 或本地 Ollama 模型，基于真实工作数据自动润色总结，绝不编造内容
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`switch${draft.aiEnabled ? ' on' : ''}`}
                        onClick={() => patchDraft({ aiEnabled: !draft.aiEnabled })}
                      >
                        <span className="switch-knob" />
                      </button>
                    </div>

                    <div className="field-group">
                      <span className="field-label">模型服务商预设</span>
                      <select
                        className="select"
                        value={draft.aiProviderPreset}
                        onChange={(e) => {
                          const presetId = e.target.value as AIProviderPreset;
                          const def = AI_PROVIDER_PRESETS.find((p) => p.id === presetId);
                          patchDraft({
                            aiProviderPreset: presetId,
                            aiBaseURL: def ? def.defaultBaseURL : draft.aiBaseURL,
                            aiModel: def && def.defaultModel ? def.defaultModel : draft.aiModel
                          });
                          setAiTestResult(null);
                        }}
                      >
                        {AI_PROVIDER_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                      </select>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                        {selectedPreset.hint}
                      </div>
                    </div>

                    <div className="field-group">
                      <span className="field-label">API Base URL（OpenAI 兼容协议）</span>
                      <input
                        className="input"
                        value={draft.aiBaseURL}
                        onChange={(e) => patchDraft({ aiBaseURL: e.target.value })}
                        placeholder={selectedPreset.defaultBaseURL}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <div className="field-group">
                        <span className="field-label">模型名称</span>
                        <input
                          className="input"
                          value={draft.aiModel}
                          onChange={(e) => patchDraft({ aiModel: e.target.value })}
                          placeholder={selectedPreset.defaultModel || '如 deepseek-chat / qwen2.5:7b'}
                        />
                      </div>
                      <div className="field-group">
                        <span className="field-label">
                          API Key{!selectedPreset.requiresApiKey ? '（本地模型可留空）' : ''}
                        </span>
                        <input
                          type="password"
                          className="input"
                          value={draft.aiApiKey}
                          onChange={(e) => patchDraft({ aiApiKey: e.target.value })}
                          placeholder={
                            selectedPreset.requiresApiKey ? 'sk-...' : '本地 Ollama 无需填写'
                          }
                        />
                      </div>
                    </div>

                    {selectedPreset.suggestedModels.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>推荐模型：</span>
                        {selectedPreset.suggestedModels.map((m) => (
                          <button
                            key={m}
                            type="button"
                            className={`chip-btn${draft.aiModel.trim() === m ? ' active' : ''}`}
                            onClick={() => patchDraft({ aiModel: m })}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    )}

                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      🔒 API Key 同样由系统钥匙串（{isMac ? 'macOS Keychain' : 'Windows 凭据管理器'}）加密托管，不会以明文保存在本地配置文件中；请求直接从本机发往你指定的服务商，不经任何第三方中转。
                    </div>

                    <div className="field-group">
                      <span className="field-label">默认润色风格</span>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                        {AI_REPORT_STYLES.map((st) => {
                          const active = draft.aiDefaultStyle === st.id;
                          return (
                            <button
                              key={st.id}
                              type="button"
                              className="btn btn-sm"
                              style={{
                                height: 'auto',
                                padding: '7px 10px',
                                flexDirection: 'column',
                                alignItems: 'flex-start',
                                gap: 2,
                                textAlign: 'left',
                                borderColor: active ? 'var(--accent)' : 'var(--border)',
                                background: active ? 'var(--accent-soft)' : 'var(--bg-input)'
                              }}
                              onClick={() => patchDraft({ aiDefaultStyle: st.id as AIReportStyle })}
                            >
                              <strong style={{ fontSize: 12.5 }}>{st.title}</strong>
                              <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>
                                {st.desc}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="field-group">
                      <span className="field-label">自定义补充提示词（可选）</span>
                      <textarea
                        className="textarea"
                        rows={2}
                        value={draft.aiCustomPrompt}
                        onChange={(e) => patchDraft({ aiCustomPrompt: e.target.value })}
                        placeholder="例如：我是后端研发工程师，请突出稳定性指标、接口性能与上线交付，语气精炼客观，总字数控制在 500 字内"
                      />
                    </div>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={testingAI}
                        onClick={() => void handleTestAI()}
                      >
                        {testingAI ? '正在测试连接...' : '测试 AI 连接'}
                      </button>
                    </div>

                    {aiTestResult && (
                      <div
                        style={{
                          fontSize: 12,
                          padding: '8px 10px',
                          borderRadius: 8,
                          background: aiTestResult.ok
                            ? 'rgba(16,185,129,0.14)'
                            : 'rgba(239,68,68,0.14)',
                          color: aiTestResult.ok ? '#10b981' : '#ef4444',
                          lineHeight: 1.55
                        }}
                      >
                        {aiTestResult.message}
                      </div>
                    )}
                  </div>

                  <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div>
                      <strong>报告模板设置</strong>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        配置周报与月报的默认生成模板；选择「自定义模板」时可用下方占位符自由排版
                      </div>
                    </div>

                    <div className="field-group">
                      <span className="field-label">默认汇总模板</span>
                      <select
                        className="select"
                        value={draft.defaultReportTemplate}
                        onChange={(e) =>
                          patchDraft({ defaultReportTemplate: e.target.value as ReportTemplateId })
                        }
                      >
                        {REPORT_TEMPLATES.map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>
                            {tpl.title} — {tpl.desc}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="field-group">
                      <span className="field-label">
                        <span>自定义报告模板（Markdown）</span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ height: 22, fontSize: 11 }}
                          onClick={() =>
                            patchDraft({ customReportTemplate: DEFAULT_CUSTOM_REPORT_TEMPLATE })
                          }
                        >
                          <RotateCcw size={11} /> 填入示例模板
                        </button>
                      </span>
                      <textarea
                        className="textarea"
                        rows={8}
                        style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12 }}
                        value={draft.customReportTemplate}
                        onChange={(e) => patchDraft({ customReportTemplate: e.target.value })}
                        placeholder={DEFAULT_CUSTOM_REPORT_TEMPLATE}
                      />
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                      {CUSTOM_TEMPLATE_PLACEHOLDERS.map((ph) => (
                        <button
                          key={ph.token}
                          type="button"
                          className="chip-btn"
                          style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11 }}
                          title={`点击插入：${ph.desc}`}
                          onClick={() =>
                            patchDraft({
                              customReportTemplate:
                                (draft.customReportTemplate || DEFAULT_CUSTOM_REPORT_TEMPLATE) +
                                (draft.customReportTemplate?.endsWith('\n') ? '' : '\n') +
                                ph.token
                            })
                          }
                        >
                          {ph.token}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              );
            })()}

            {/* SYNC & STORAGE TAB */}
            {tab === 'sync' && (
              <>
                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div>
                    <strong>本地数据目录</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      支持选择文件夹或直接输入/粘贴路径（如 <code>D:\PulseNoteData</code>），点击「保存设置」后校验写入权限并自动迁移合并数据
                    </div>
                  </div>

                  <div className="field-group">
                    <span className="field-label">
                      <span>自定义数据目录（留空则使用默认路径）</span>
                      <span style={{ fontWeight: 400, wordBreak: 'break-all' }} title={activeDataPath}>
                        当前生效：{activeDataPath}
                      </span>
                    </span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        className="input"
                        value={draft.customStorageFolderPath}
                        onChange={(e) => patchDraft({ customStorageFolderPath: e.target.value })}
                        placeholder={`默认：${defaultDataPath}`}
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ height: 34, flexShrink: 0 }}
                        onClick={() => void handlePickCustomDataFolder()}
                      >
                        <FolderOpen size={13} /> 浏览目录
                      </button>
                    </div>
                  </div>

                  {folderError && (
                    <div
                      style={{
                        fontSize: 12,
                        padding: '8px 10px',
                        borderRadius: 8,
                        background: 'rgba(239, 68, 68, 0.12)',
                        border: '1px solid rgba(239, 68, 68, 0.32)',
                        color: '#ef4444',
                        wordBreak: 'break-all'
                      }}
                    >
                      {folderError}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {folderDraftChanged && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={saving}
                        onClick={() => void handleSaveSettings()}
                      >
                        <Save size={13} /> {saving ? '正在迁移...' : '应用并迁移目录'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void window.pulseNote.revealDataFolder()}
                    >
                      <FolderOpen size={13} /> 打开当前数据目录
                    </button>
                    {draft.customStorageFolderPath.trim() && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => patchDraft({ customStorageFolderPath: '' })}
                      >
                        恢复默认（{defaultDataPath.split(/[\\/]/).slice(-2).join('/')}）
                      </button>
                    )}
                  </div>
                </div>

                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div>
                    <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <FileArchive size={14} color="var(--accent)" />
                      完整 JSON 快照备份与恢复
                    </strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                      一键导出包含全部待办、子任务、日志、周总结、专注记录与成就的完整快照文件（本机同时自动在 <code>backups/</code> 滚动保留最近 12 份快照）。
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void exportJsonBackup()}
                    >
                      <Download size={13} /> 导出 JSON 快照备份
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void importJsonBackup('merge')}
                    >
                      <Upload size={13} /> 从备份合并恢复（推荐）
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: '#ef4444' }}
                      onClick={() => void importJsonBackup('replace')}
                    >
                      覆盖恢复快照
                    </button>
                  </div>
                </div>

                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                  <div className="switch-row">
                    <div>
                      <strong>云端双向同步（坚果云 / WebDAV）</strong>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Windows 与 macOS 多端无缝同步同一份工作区数据（状态：{syncStatusText}）
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`switch${draft.webDAVEnabled ? ' on' : ''}`}
                      onClick={() => patchDraft({ webDAVEnabled: !draft.webDAVEnabled })}
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>

                  <div className="field-group">
                    <span className="field-label">云盘预设</span>
                    <select
                      className="select"
                      value={draft.cloudPreset}
                      onChange={(e) => {
                        const preset = e.target.value as CloudPreset;
                        const def = CLOUD_PRESETS.find((c) => c.id === preset);
                        patchDraft({
                          cloudPreset: preset,
                          webDAVServerURL: def ? def.defaultURL : draft.webDAVServerURL
                        });
                      }}
                    >
                      {CLOUD_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field-group">
                    <span className="field-label">服务器地址</span>
                    <input
                      className="input"
                      value={draft.webDAVServerURL}
                      onChange={(e) => patchDraft({ webDAVServerURL: e.target.value })}
                      placeholder="https://dav.jianguoyun.com/dav/"
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <div className="field-group">
                      <span className="field-label">账号（邮箱）</span>
                      <input
                        className="input"
                        value={draft.webDAVUsername}
                        onChange={(e) => patchDraft({ webDAVUsername: e.target.value })}
                        placeholder="your@email.com"
                      />
                    </div>
                    <div className="field-group">
                      <span className="field-label">应用专用密码</span>
                      <input
                        type="password"
                        className="input"
                        value={draft.webDAVPassword}
                        onChange={(e) => patchDraft({ webDAVPassword: e.target.value })}
                        placeholder="坚果云第三方应用密码"
                      />
                    </div>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: -4 }}>
                    🔒 应用密码优先加密托管于系统钥匙串（{isMac ? 'macOS Keychain' : 'Windows 凭据管理器'}），不再以明文保存在本地配置文件中；同步采用 ETag 条件写入以防止多端覆盖。
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <div className="field-group">
                      <span className="field-label">云端目录名</span>
                      <input
                        className="input"
                        value={draft.webDAVRemoteFolder}
                        onChange={(e) => patchDraft({ webDAVRemoteFolder: e.target.value })}
                      />
                    </div>
                    <div className="field-group">
                      <span className="field-label">自动同步间隔（分钟）</span>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        className="input"
                        value={draft.webDAVAutoSyncMinutes}
                        onChange={(e) => {
                          const num = Number(e.target.value);
                          const clamped = Number.isFinite(num)
                            ? Math.min(120, Math.max(0, Math.round(num)))
                            : 0;
                          patchDraft({ webDAVAutoSyncMinutes: clamped });
                        }}
                      />
                    </div>
                  </div>

                  {/* Network Proxy Strategy for Windows / macOS WebDAV */}
                  <div style={{ display: 'grid', gridTemplateColumns: draft.webDAVProxyMode === 'custom' ? '1fr 1fr' : '1fr', gap: 8 }}>
                    <div className="field-group">
                      <span className="field-label">网络与代理策略</span>
                      <select
                        className="select"
                        value={draft.webDAVProxyMode}
                        onChange={(e) =>
                          patchDraft({ webDAVProxyMode: e.target.value as WebDAVProxyMode })
                        }
                      >
                        {WEBDAV_PROXY_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    {draft.webDAVProxyMode === 'custom' && (
                      <div className="field-group">
                        <span className="field-label">自定义代理地址</span>
                        <input
                          className="input"
                          value={draft.webDAVProxyURL}
                          onChange={(e) => patchDraft({ webDAVProxyURL: e.target.value })}
                          placeholder="http://127.0.0.1:7890 或 socks5://127.0.0.1:10808"
                        />
                      </div>
                    )}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: -4 }}>
                    {selectedProxyMeta.hint}
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={testingConn}
                      onClick={() => void handleTestWebDAV()}
                    >
                      {testingConn ? '正在测试...' : '测试当前配置连接'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isSyncing}
                      onClick={() => void handleSyncNow()}
                    >
                      <RefreshCw size={13} /> {isSyncing ? '同步中...' : '立即双向同步'}
                    </button>
                  </div>

                  {testResult && (
                    <div
                      style={{
                        fontSize: 12,
                        padding: '8px 10px',
                        borderRadius: 8,
                        background: testResult.ok
                          ? 'rgba(16,185,129,0.14)'
                          : 'rgba(239,68,68,0.14)',
                        color: testResult.ok ? '#10b981' : '#ef4444',
                        lineHeight: 1.55
                      }}
                    >
                      {testResult.message}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* TYPORA & GIT TRACE TAB */}
            {tab === 'typora' && (
              <>
                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap'
                    }}
                  >
                    <div>
                      <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <GitCommitHorizontal size={15} color="#8b5cf6" />
                        本地 Git 工作痕迹采集
                      </strong>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                        纯离线读取本地仓库 <code>git log</code>（无需 Token，不上传代码），在日报、周报和月/年终总结中一键汇总真实开发产出。
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={discoveringRepos}
                        onClick={() => void handleDiscoverGitRepos()}
                      >
                        <FolderSearch size={13} />
                        {discoveringRepos ? '扫描中...' : '添加仓库 / 扫描工作目录'}
                      </button>
                      {draft.gitTraceRepos.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ color: '#ef4444' }}
                          onClick={() => patchDraft({ gitTraceRepos: [] })}
                        >
                          清空列表
                        </button>
                      )}
                    </div>
                  </div>

                  {draft.gitTraceRepos.length === 0 ? (
                    <div className="git-settings-empty">
                      <FolderGit2 size={18} color="var(--text-muted)" />
                      <span>
                        尚未添加仓库。可直接选择单个项目，或选择存放多个项目的父文件夹（如{' '}
                        <code>~/github</code>）批量发现。
                      </span>
                    </div>
                  ) : (
                    <div className="git-settings-repo-list">
                      {draft.gitTraceRepos.map((repo) => (
                        <div
                          key={repo.id}
                          className={`git-settings-repo-row${repo.enabled ? '' : ' disabled'}`}
                        >
                          <button
                            type="button"
                            className={`switch${repo.enabled ? ' on' : ''}`}
                            style={{ transform: 'scale(0.84)', flexShrink: 0 }}
                            title={repo.enabled ? '停用该仓库' : '启用该仓库'}
                            onClick={() =>
                              patchDraft({
                                gitTraceRepos: draft.gitTraceRepos.map((item) =>
                                  item.id === repo.id
                                    ? { ...item, enabled: !item.enabled }
                                    : item
                                )
                              })
                            }
                          >
                            <span className="switch-knob" />
                          </button>

                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 600 }}>{repo.name}</div>
                            <div
                              style={{
                                fontSize: 11,
                                color: 'var(--text-muted)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap'
                              }}
                              title={repo.path}
                            >
                              {repo.path}
                            </div>
                          </div>

                          <input
                            className="input"
                            style={{ width: 118, padding: '5px 8px', fontSize: 12 }}
                            value={repo.defaultTag ?? ''}
                            placeholder="默认标签"
                            title="导入为已完成待办时自动附加的标签"
                            onChange={(e) =>
                              patchDraft({
                                gitTraceRepos: draft.gitTraceRepos.map((item) =>
                                  item.id === repo.id
                                    ? { ...item, defaultTag: e.target.value }
                                    : item
                                )
                              })
                            }
                          />

                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            style={{ color: '#ef4444' }}
                            title="移除该仓库"
                            onClick={() =>
                              patchDraft({
                                gitTraceRepos: draft.gitTraceRepos.filter(
                                  (item) => item.id !== repo.id
                                )
                              })
                            }
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                      paddingTop: 8,
                      borderTop: '1px solid var(--border)'
                    }}
                  >
                    <div className="switch-row">
                      <div>
                        <div style={{ fontSize: 13 }}>默认仅采集我的提交</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          自动匹配各仓库的 <code>git config user.name / user.email</code>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`switch${draft.gitTraceOnlyMine ? ' on' : ''}`}
                        onClick={() =>
                          patchDraft({ gitTraceOnlyMine: !draft.gitTraceOnlyMine })
                        }
                      >
                        <span className="switch-knob" />
                      </button>
                    </div>

                    <div className="field-group">
                      <span className="field-label">自定义作者过滤关键词（可选）</span>
                      <input
                        className="input"
                        value={draft.gitTraceAuthorFilter}
                        onChange={(e) => patchDraft({ gitTraceAuthorFilter: e.target.value })}
                        placeholder="留空自动读取本地 git config；如需多账号匹配可用逗号分隔，如 zhangsan, corp@example.com"
                      />
                    </div>

                    <div className="switch-row">
                      <div>
                        <div style={{ fontSize: 13 }}>默认包含 Merge 合并提交</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          关闭时自动传递 <code>--no-merges</code>，保持工作记录更简洁
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`switch${draft.gitTraceIncludeMerges ? ' on' : ''}`}
                        onClick={() =>
                          patchDraft({ gitTraceIncludeMerges: !draft.gitTraceIncludeMerges })
                        }
                      >
                        <span className="switch-knob" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <strong>从 Typora 导入历史周待办与周总结</strong>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    自动识别 <code>YYYYMMDD周待办.md</code>、<code>YYYYMMDD周代办.md</code>、
                    <code>YYYYMMDD周总结.md</code>、日待办及普通 Markdown 笔记，保留勾选状态、优先级和{' '}
                    <code>#标签</code>。
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => void importTyporaFromPicker('folder')}
                    >
                      <FolderInput size={13} /> 选择整个文件夹导入
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void importTyporaFromPicker('files')}
                    >
                      选择单个/多个 .md 文件
                    </button>
                  </div>
                </div>

                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <strong>导出与自动 Markdown 镜像</strong>
                  <div className="switch-row">
                    <div>
                      <div style={{ fontSize: 13 }}>保存时自动同步导出 Markdown 镜像</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {draft.markdownMirrorFolderPath || '尚未选择镜像输出目录'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`switch${draft.autoExportMarkdownMirror ? ' on' : ''}`}
                      onClick={() => {
                        if (!draft.autoExportMarkdownMirror && !draft.markdownMirrorFolderPath) {
                          void handlePickMirrorFolder();
                          return;
                        }
                        patchDraft({
                          autoExportMarkdownMirror: !draft.autoExportMarkdownMirror
                        });
                      }}
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="btn btn-sm" onClick={() => void handlePickMirrorFolder()}>
                      选择镜像目录
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void exportAllMarkdown()}
                    >
                      <Download size={13} /> 立即全量导出 Markdown
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* APPEARANCE TAB */}
            {tab === 'appearance' && (
              <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="field-group">
                  <span className="field-label">待办卡片背景着色</span>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>
                    根据待办绑定的标签颜色自动渲染整条卡片底色与左侧色条（例如红色标签整行醒目标红）
                  </div>
                  <div className="segmented" style={{ width: 'fit-content', flexWrap: 'wrap' }}>
                    {(
                      [
                        ['tag', '按标签颜色（推荐）'],
                        ['priority', '仅按重要程度'],
                        ['none', '关闭底色']
                      ] as Array<[RowTintMode, string]>
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={`segmented-btn${draft.todoRowTintMode === mode ? ' active' : ''}`}
                        onClick={() => patchDraft({ todoRowTintMode: mode })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field-group">
                  <span className="field-label">外观主题</span>
                  <div className="segmented" style={{ width: 'fit-content' }}>
                    {(
                      [
                        ['system', '跟随系统'],
                        ['light', '浅色模式'],
                        ['dark', '深色模式']
                      ] as Array<[AppearanceMode, string]>
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={`segmented-btn${draft.appearanceMode === mode ? ' active' : ''}`}
                        onClick={() => patchDraft({ appearanceMode: mode })}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field-group">
                  <span className="field-label">主题强调色</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {ACCENT_THEMES.map((t) => {
                      const active = draft.accentTheme === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          className="btn btn-sm"
                          style={{
                            borderColor: active ? t.colorHex : 'var(--border)',
                            background: active ? `${t.colorHex}20` : 'var(--bg-input)'
                          }}
                          onClick={() => patchDraft({ accentTheme: t.id })}
                        >
                          <span className="tag-dot" style={{ background: t.colorHex }} />
                          {t.title}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="field-group" style={{ paddingTop: 6, borderTop: '1px solid var(--border)' }}>
                  <div className="switch-row">
                    <div>
                      <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Keyboard size={14} color="var(--accent)" /> 全局快捷键悬浮速记
                      </strong>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        在任意软件中随时一键呼出居中速记条，支持自然语言时间（如「明天下午3点」「周五前」「30分钟后」）与工作日志快速追加
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`switch${draft.globalQuickCaptureEnabled ? ' on' : ''}`}
                      onClick={() =>
                        patchDraft({
                          globalQuickCaptureEnabled: !draft.globalQuickCaptureEnabled
                        })
                      }
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>

                  {draft.globalQuickCaptureEnabled && (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        marginTop: 8,
                        padding: '10px 12px',
                        borderRadius: 10,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border)'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className={`shortcut-recorder-btn${recordingShortcut ? ' recording' : ''}`}
                          onClick={() => setRecordingShortcut((v) => !v)}
                          onBlur={() => setRecordingShortcut(false)}
                          onKeyDown={(e) => {
                            if (!recordingShortcut) return;
                            e.preventDefault();
                            e.stopPropagation();
                            if (e.key === 'Escape') {
                              setRecordingShortcut(false);
                              return;
                            }
                            const acc = keyboardEventToAccelerator(
                              e,
                              window.pulseNote?.platform ?? 'darwin'
                            );
                            if (acc) {
                              patchDraft({ globalQuickCaptureShortcut: acc });
                              setRecordingShortcut(false);
                            }
                          }}
                        >
                          {recordingShortcut
                            ? '请直接按下组合键（需含 ⌘/Ctrl/Alt，Esc 取消）...'
                            : formatShortcutForDisplay(
                                resolveQuickCaptureShortcut(
                                  draft.globalQuickCaptureShortcut,
                                  window.pulseNote?.platform ?? 'darwin'
                                ),
                                window.pulseNote?.platform ?? 'darwin'
                              )}
                        </button>

                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            patchDraft({ globalQuickCaptureShortcut: '' });
                            setRecordingShortcut(false);
                          }}
                          title={`恢复默认快捷键 ${defaultQuickCaptureShortcut(window.pulseNote?.platform ?? 'darwin')}`}
                        >
                          <RotateCcw size={12} /> 恢复默认
                        </button>

                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => void window.pulseNote.openQuickCapture()}
                        >
                          <Zap size={12} /> 立即试用
                        </button>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>常用预设：</span>
                        {quickCaptureShortcutPresets(window.pulseNote?.platform ?? 'darwin').map(
                          (preset) => {
                            const active =
                              resolveQuickCaptureShortcut(
                                draft.globalQuickCaptureShortcut,
                                window.pulseNote?.platform ?? 'darwin'
                              ).toLowerCase() === preset.accelerator.toLowerCase();
                            return (
                              <button
                                key={preset.accelerator}
                                type="button"
                                className={`chip-btn${active ? ' active' : ''}`}
                                onClick={() => {
                                  patchDraft({ globalQuickCaptureShortcut: preset.accelerator });
                                  setRecordingShortcut(false);
                                }}
                              >
                                {preset.label}
                              </button>
                            );
                          }
                        )}
                      </div>

                      {quickCaptureShortcutError && (
                        <div style={{ fontSize: 11.5, color: '#ef4444', lineHeight: 1.5 }}>
                          ⚠️ {quickCaptureShortcutError}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="switch-row">
                  <div>
                    <strong>开机自动启动</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      登录 Windows / macOS 后自动驻留托盘，确保每天早间提醒准时送达
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`switch${draft.launchAtLogin ? ' on' : ''}`}
                    onClick={() => patchDraft({ launchAtLogin: !draft.launchAtLogin })}
                  >
                    <span className="switch-knob" />
                  </button>
                </div>

                <div className="switch-row">
                  <div>
                    <strong>托盘显示今日待办角标计数</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      macOS 菜单栏显示数字，Windows 托盘悬停显示实时未完成数量
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`switch${draft.showMenuBarCount ? ' on' : ''}`}
                    onClick={() => patchDraft({ showMenuBarCount: !draft.showMenuBarCount })}
                  >
                    <span className="switch-knob" />
                  </button>
                </div>

                <div className="switch-row">
                  <div>
                    <strong>首页工作台显示成就成长条</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      在首页展示当前成长等级、工作日连胜与固定展示徽章
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`switch${draft.showHomeAchievementStrip ? ' on' : ''}`}
                    onClick={() =>
                      patchDraft({
                        showHomeAchievementStrip: !draft.showHomeAchievementStrip
                      })
                    }
                  >
                    <span className="switch-knob" />
                  </button>
                </div>

                <div className="switch-row">
                  <div>
                    <strong>解锁新成就时弹出庆祝提示</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      完成待办、写日志或周总结达成新成就时，在右下角展示轻盈解锁提示
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`switch${draft.achievementToastsEnabled ? ' on' : ''}`}
                    onClick={() =>
                      patchDraft({
                        achievementToastsEnabled: !draft.achievementToastsEnabled
                      })
                    }
                  >
                    <span className="switch-knob" />
                  </button>
                </div>
              </div>
            )}

            {/* ABOUT & UPDATES TAB */}
            {tab === 'about' && (
              <>
                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <div className="brand-logo" style={{ width: 40, height: 40, fontSize: 18 }}>
                        轻
                      </div>
                      <div>
                        <div style={{ fontSize: 15.5, fontWeight: 700 }}>轻笺 · PulseNote</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          当前版本：v{appVersion} ·{' '}
                          {window.pulseNote.platform === 'darwin' ? 'macOS' : 'Windows'} 桌面端
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={checkingUpdate || updateDownload?.status === 'downloading'}
                      onClick={() => void checkForUpdates(false)}
                    >
                      <RefreshCw size={14} />
                      {checkingUpdate ? '正在检查...' : '检查更新'}
                    </button>
                  </div>

                  {/* Update check result panel */}
                  {updateInfo && (
                    <div
                      style={{
                        padding: 12,
                        borderRadius: 10,
                        background: updateInfo.hasUpdate
                          ? 'rgba(16, 185, 129, 0.08)'
                          : 'var(--bg-input)',
                        border: `1px solid ${
                          updateInfo.hasUpdate ? 'rgba(16, 185, 129, 0.35)' : 'var(--border)'
                        }`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10
                      }}
                    >
                      {!updateInfo.ok ? (
                        <div style={{ fontSize: 12.5, color: '#ef4444' }}>
                          {updateInfo.error || '检查更新失败，请检查网络连接'}
                        </div>
                      ) : updateInfo.noReleasesYet ? (
                        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                          GitHub 仓库暂未发布正式 Release 版本（当前运行 v{updateInfo.currentVersion}）。
                        </div>
                      ) : !updateInfo.hasUpdate ? (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 7,
                            fontSize: 13,
                            color: '#10b981',
                            fontWeight: 600
                          }}
                        >
                          <CheckCircle2 size={15} />
                          当前已是最新版本（v{updateInfo.currentVersion}）
                        </div>
                      ) : (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <div style={{ fontSize: 13.5, fontWeight: 700, color: '#10b981' }}>
                              发现新版本：{updateInfo.releaseName || `v${updateInfo.latestVersion}`}
                            </div>
                            {updateInfo.publishedAt && (
                              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                                {new Date(updateInfo.publishedAt).toLocaleDateString('zh-CN')}
                              </span>
                            )}
                          </div>

                          {updateInfo.releaseNotes && (
                            <div
                              style={{
                                fontSize: 12,
                                color: 'var(--text-secondary)',
                                background: 'var(--bg-surface)',
                                border: '1px solid var(--border)',
                                borderRadius: 8,
                                padding: 10,
                                maxHeight: 130,
                                overflowY: 'auto',
                                whiteSpace: 'pre-wrap',
                                lineHeight: 1.6
                              }}
                            >
                              {updateInfo.releaseNotes}
                            </div>
                          )}

                          {updateDownload?.status === 'downloading' ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                                <span>正在下载安装包... {updateDownload.percent}%</span>
                                <span style={{ color: 'var(--text-muted)' }}>
                                  {formatBytes(updateDownload.transferredBytes)} /{' '}
                                  {formatBytes(updateDownload.totalBytes)}
                                </span>
                              </div>
                              <div className="progress-track">
                                <div
                                  className="progress-fill"
                                  style={{ width: `${updateDownload.percent}%` }}
                                />
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => void cancelUpdateDownload()}
                                >
                                  取消下载
                                </button>
                              </div>
                            </div>
                          ) : updateDownload?.status === 'completed' && updateDownload.filePath ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  className="btn btn-primary"
                                  onClick={() => void installDownloadedUpdate()}
                                >
                                  <Download size={14} />
                                  {window.pulseNote.platform === 'darwin'
                                    ? '打开 DMG 安装镜像'
                                    : '立即安装并重启'}
                                </button>
                                <button
                                  type="button"
                                  className="btn"
                                  onClick={() =>
                                    void window.pulseNote.openExternal(
                                      updateInfo.htmlUrl || GITHUB_RELEASES_URL
                                    )
                                  }
                                >
                                  <ExternalLink size={13} /> 查看 Release 页面
                                </button>
                              </div>
                              {window.pulseNote.platform === 'darwin' && (
                                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                                  提示：macOS 端打开 DMG 后将 PulseNote 拖入 Applications 替换即可，原有待办与周报数据完整保留。
                                </div>
                              )}
                            </div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                {updateInfo.asset && (
                                  <button
                                    type="button"
                                    className="btn btn-primary"
                                    onClick={() => void downloadAvailableUpdate()}
                                  >
                                    <Download size={14} />
                                    下载新版（{updateInfo.asset.name} ·{' '}
                                    {formatBytes(updateInfo.asset.size)}）
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn"
                                  onClick={() =>
                                    void window.pulseNote.openExternal(
                                      updateInfo.htmlUrl || GITHUB_RELEASES_URL
                                    )
                                  }
                                >
                                  <ExternalLink size={13} /> 在浏览器打开 Release
                                </button>
                              </div>
                              {!updateInfo.asset && (
                                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                                  当前系统的安装包正在云端构建上传中，请稍后重新点击「检查更新」或前往 Release 页面查看。
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void window.pulseNote.openExternal(GITHUB_REPO_URL)}
                    >
                      <ExternalLink size={13} /> GitHub 项目主页
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void window.pulseNote.openExternal(GITHUB_RELEASES_URL)}
                    >
                      <ExternalLink size={13} /> 历史版本与下载页
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setSettingsOpen(false);
                        setOnboardingOpen(true);
                      }}
                    >
                      <Compass size={13} /> 重温新手引导
                    </button>
                  </div>
                </div>

                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="switch-row">
                    <div>
                      <strong>启动时自动检查更新</strong>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        每次启动软件后静默请求 GitHub Releases，有新版本时在顶部柔和提醒
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`switch${draft.autoCheckUpdates ? ' on' : ''}`}
                      onClick={() => patchDraft({ autoCheckUpdates: !draft.autoCheckUpdates })}
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>

                  <div className="field-group">
                    <span className="field-label">GitHub 安装包下载加速镜像前缀（可选）</span>
                    <input
                      className="input"
                      value={draft.updateMirrorPrefix}
                      onChange={(e) => patchDraft({ updateMirrorPrefix: e.target.value })}
                      placeholder="留空则直连 GitHub；如国内下载慢可填镜像前缀，例如 https://gh-proxy.com/"
                    />
                  </div>

                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--text-muted)',
                      background: 'var(--bg-input)',
                      padding: '8px 10px',
                      borderRadius: 8,
                      lineHeight: 1.6
                    }}
                  >
                    <strong>作者发版速查：</strong>在项目目录运行{' '}
                    <code>npm version patch &amp;&amp; git push origin main --tags</code>
                    ，GitHub Actions 会自动并行打包 Windows <code>.exe</code> 与 macOS{' '}
                    <code>.dmg</code> 并发布到 Releases，已安装客户端随后即可检测到新版本。
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Sticky Footer with Explicit Save Controls */}
        <div className="modal-footer">
          <div
            className={`modal-footer-status${
              isDirty ? ' dirty' : justSaved ? ' saved' : ''
            }`}
          >
            {isDirty ? (
              <>
                <span className="tag-dot" style={{ background: '#f59e0b' }} />
                <span>有未保存的配置修改（{isMac ? '⌘S' : 'Ctrl+S'} 快捷保存）</span>
              </>
            ) : justSaved ? (
              <>
                <CheckCircle2 size={14} />
                <span>配置已保存并生效</span>
              </>
            ) : (
              <span>所有配置均已保存</span>
            )}
          </div>

          <div className="modal-footer-actions">
            {isDirty && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={saving}
                onClick={handleResetDraft}
              >
                <RotateCcw size={13} /> 重置修改
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              disabled={saving}
              onClick={() => void requestCloseModal()}
            >
              {isDirty ? '取消' : '关闭'}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!isDirty || saving}
              onClick={() => void handleSaveSettings()}
            >
              <Save size={13} /> {saving ? '正在保存...' : '保存设置'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
