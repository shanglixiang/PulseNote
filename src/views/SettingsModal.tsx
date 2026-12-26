import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpCircle,
  Bell,
  Check,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  FileCode2,
  FolderInput,
  FolderOpen,
  LayoutGrid,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X
} from 'lucide-react';
import {
  ACCENT_THEMES,
  AppearanceMode,
  CLOUD_PRESETS,
  CalendarViewMode,
  CloudPreset,
  RowTintMode,
  SidebarModuleId,
  WeeklyTabMode
} from '../shared/types';
import {
  formatBytes,
  GITHUB_RELEASES_URL,
  GITHUB_REPO_URL
} from '../shared/semver';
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

export const SettingsModal: React.FC = () => {
  const {
    settings,
    updateSettings,
    switchStorageFolder,
    activeSection,
    setActiveSection,
    settingsOpen,
    setSettingsOpen,
    settingsInitialTab,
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
    triggerWebDAVSync,
    previewMorningBriefing,
    isSyncing,
    syncStatusText,
    showToast,
    allTagGroups,
    createTagGroup,
    renameTagGroup,
    deleteTagGroup
  } = useApp();

  const [tab, setTab] = useState<SettingsTab>(settingsInitialTab);
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [newGroupInput, setNewGroupInput] = useState('');
  const [editingGroup, setEditingGroup] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');

  // Local drafts for free-text fields so typing doesn't flush settings.json & IPC broadcast per keystroke
  const [webdavUrlDraft, setWebdavUrlDraft] = useState(settings.webDAVServerURL);
  const [webdavUserDraft, setWebdavUserDraft] = useState(settings.webDAVUsername);
  const [webdavPassDraft, setWebdavPassDraft] = useState(settings.webDAVPassword);
  const [webdavFolderDraft, setWebdavFolderDraft] = useState(settings.webDAVRemoteFolder);
  const [mirrorDraft, setMirrorDraft] = useState(settings.updateMirrorPrefix);

  useEffect(() => {
    if (settingsOpen) {
      setTab(settingsInitialTab);
      setWebdavUrlDraft(settings.webDAVServerURL);
      setWebdavUserDraft(settings.webDAVUsername);
      setWebdavPassDraft(settings.webDAVPassword);
      setWebdavFolderDraft(settings.webDAVRemoteFolder);
      setMirrorDraft(settings.updateMirrorPrefix);
      setEditingGroup(null);
    }
  }, [
    settingsOpen,
    settingsInitialTab,
    settings.webDAVServerURL,
    settings.webDAVUsername,
    settings.webDAVPassword,
    settings.webDAVRemoteFolder,
    settings.updateMirrorPrefix
  ]);

  const flushTextDrafts = useCallback(async () => {
    const patch: Partial<typeof settings> = {};
    if (webdavUrlDraft !== settings.webDAVServerURL) patch.webDAVServerURL = webdavUrlDraft.trim();
    if (webdavUserDraft !== settings.webDAVUsername) patch.webDAVUsername = webdavUserDraft.trim();
    if (webdavPassDraft !== settings.webDAVPassword) patch.webDAVPassword = webdavPassDraft;
    if (webdavFolderDraft !== settings.webDAVRemoteFolder) {
      patch.webDAVRemoteFolder = webdavFolderDraft.trim() || 'PulseNote';
    }
    if (mirrorDraft !== settings.updateMirrorPrefix) patch.updateMirrorPrefix = mirrorDraft.trim();
    if (Object.keys(patch).length > 0) {
      await updateSettings(patch);
    }
    return { ...settings, ...patch };
  }, [
    webdavUrlDraft,
    webdavUserDraft,
    webdavPassDraft,
    webdavFolderDraft,
    mirrorDraft,
    settings,
    updateSettings
  ]);

  const closeModal = useCallback(() => {
    void flushTextDrafts();
    setSettingsOpen(false);
  }, [flushTextDrafts, setSettingsOpen]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen, closeModal]);

  if (!settingsOpen) return null;

  const handleTestWebDAV = async () => {
    setTestingConn(true);
    setTestResult(null);
    try {
      const effectiveSettings = await flushTextDrafts();
      const res = await window.pulseNote.webdavTest(effectiveSettings);
      setTestResult(res);
    } finally {
      setTestingConn(false);
    }
  };

  const handleSyncNow = async () => {
    await flushTextDrafts();
    await triggerWebDAVSync(false);
  };

  const handlePickCustomDataFolder = async () => {
    const picked = await window.pulseNote.pickFolder('选择自定义本地数据目录（可选云盘同步文件夹）');
    if (picked) {
      await switchStorageFolder(picked);
    }
  };

  const handlePickMirrorFolder = async () => {
    const picked = await window.pulseNote.pickFolder('选择 Markdown 自动镜像导出目录');
    if (picked) {
      await updateSettings({ markdownMirrorFolderPath: picked, autoExportMarkdownMirror: true });
      showToast('已启用保存时自动导出 Typora Markdown 镜像');
    }
  };

  return (
    <div className="modal-backdrop" onClick={closeModal}>
      <div className="modal-window" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <strong style={{ fontSize: 15 }}>轻笺 PulseNote · 偏好设置</strong>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={closeModal}
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body-split">
          <nav className="modal-tabs">
            {(
              [
                ['reminders', '智能提醒', Bell],
                ['views', '视图与标签组', LayoutGrid],
                ['sync', '存储与坚果云同步', Cloud],
                ['typora', 'Typora 迁移', FileCode2],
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

          <div className="modal-pane">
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
                      className={`switch${settings.dailyMorningReminderEnabled ? ' on' : ''}`}
                      onClick={() =>
                        void updateSettings({
                          dailyMorningReminderEnabled: !settings.dailyMorningReminderEnabled
                        })
                      }
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>

                  <div className="switch-row">
                    <span style={{ fontSize: 13 }}>早间提醒时间</span>
                    <TimePicker
                      hour={settings.dailyReminderHour}
                      minute={settings.dailyReminderMinute}
                      onChange={(h, m) =>
                        void updateSettings({ dailyReminderHour: h, dailyReminderMinute: m })
                      }
                    />
                  </div>

                  <div className="switch-row">
                    <span style={{ fontSize: 13 }}>早间简报自动包含「昨日未完成」事项</span>
                    <button
                      type="button"
                      className={`switch${settings.dailyReminderIncludeYesterdayUnfinished ? ' on' : ''}`}
                      onClick={() =>
                        void updateSettings({
                          dailyReminderIncludeYesterdayUnfinished:
                            !settings.dailyReminderIncludeYesterdayUnfinished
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
                      className={`switch${settings.dailyReminderUseStrongAlert ? ' on' : ''}`}
                      onClick={() =>
                        void updateSettings({
                          dailyReminderUseStrongAlert: !settings.dailyReminderUseStrongAlert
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
                      className={`switch${settings.weeklySummaryReminderEnabled ? ' on' : ''}`}
                      onClick={() =>
                        void updateSettings({
                          weeklySummaryReminderEnabled: !settings.weeklySummaryReminderEnabled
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
                        value={settings.weeklySummaryWeekday}
                        onChange={(e) =>
                          void updateSettings({ weeklySummaryWeekday: Number(e.target.value) })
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
                        hour={settings.weeklySummaryHour}
                        minute={settings.weeklySummaryMinute}
                        onChange={(h, m) =>
                          void updateSettings({ weeklySummaryHour: h, weeklySummaryMinute: m })
                        }
                      />
                    </div>
                  </div>

                  <div className="switch-row">
                    <span style={{ fontSize: 13 }}>提醒触发时播放提示音</span>
                    <button
                      type="button"
                      className={`switch${settings.playSoundOnReminder ? ' on' : ''}`}
                      onClick={() =>
                        void updateSettings({ playSoundOnReminder: !settings.playSoundOnReminder })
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
                      const enabled = settings.enabledCalendarViews.includes(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          className={`btn btn-sm${enabled ? ' btn-primary' : ''}`}
                          onClick={() => {
                            if (enabled && settings.enabledCalendarViews.length <= 1) {
                              showToast('至少保留一个日历视图');
                              return;
                            }
                            const next = (['month', 'week', 'day'] as CalendarViewMode[]).filter(
                              (v) => (v === id ? !enabled : settings.enabledCalendarViews.includes(v))
                            );
                            const nextDef = next.includes(settings.defaultCalendarView)
                              ? settings.defaultCalendarView
                              : next[0];
                            void updateSettings({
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
                      const enabled = settings.enabledWeeklyTabs.includes(id);
                      return (
                        <button
                          key={id}
                          type="button"
                          className={`btn btn-sm${enabled ? ' btn-primary' : ''}`}
                          onClick={() => {
                            if (enabled && settings.enabledWeeklyTabs.length <= 1) {
                              showToast('至少保留一个周看板视图');
                              return;
                            }
                            const next = (['todos', 'summary', 'split'] as WeeklyTabMode[]).filter(
                              (v) => (v === id ? !enabled : settings.enabledWeeklyTabs.includes(v))
                            );
                            void updateSettings({ enabledWeeklyTabs: next });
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
                      const visible = !settings.hiddenSidebarModules.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          className={`btn btn-sm${visible ? ' btn-primary' : ''}`}
                          onClick={() => {
                            const nextHidden = visible
                              ? [...settings.hiddenSidebarModules, m.id]
                              : settings.hiddenSidebarModules.filter((x) => x !== m.id);
                            void updateSettings({ hiddenSidebarModules: nextHidden });
                            if (visible && activeSection === m.id) {
                              setActiveSection('home');
                            }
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
                      将大量标签归入分组，在侧边栏支持折叠与关键字即时搜索
                    </div>
                  </div>
                  <form
                    style={{ display: 'flex', gap: 8 }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newGroupInput.trim()) return;
                      createTagGroup(newGroupInput.trim());
                      setNewGroupInput('');
                    }}
                  >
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
                    {allTagGroups.map((g) =>
                      editingGroup === g ? (
                        <form
                          key={g}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          onSubmit={(e) => {
                            e.preventDefault();
                            renameTagGroup(g, editingGroupName);
                            setEditingGroup(null);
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
                          <button type="submit" className="btn btn-primary btn-icon" style={{ width: 24, height: 24 }} title="保存">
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
                            onClick={() => deleteTagGroup(g)}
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

            {/* SYNC & STORAGE TAB */}
            {tab === 'sync' && (
              <>
                <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <strong>本地数据目录</strong>
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--text-secondary)',
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: 'var(--bg-input)',
                      wordBreak: 'break-all'
                    }}
                  >
                    {activeDataPath}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void window.pulseNote.revealDataFolder()}
                    >
                      <FolderOpen size={13} /> 打开数据目录
                    </button>
                    <button type="button" className="btn btn-sm" onClick={handlePickCustomDataFolder}>
                      更改存储目录
                    </button>
                    {settings.customStorageFolderPath && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void switchStorageFolder('')}
                      >
                        恢复默认（{defaultDataPath.split(/[\\/]/).slice(-2).join('/')}）
                      </button>
                    )}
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
                      className={`switch${settings.webDAVEnabled ? ' on' : ''}`}
                      onClick={() => void updateSettings({ webDAVEnabled: !settings.webDAVEnabled })}
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>

                  <div className="field-group">
                    <span className="field-label">云盘预设</span>
                    <select
                      className="select"
                      value={settings.cloudPreset}
                      onChange={(e) => {
                        const preset = e.target.value as CloudPreset;
                        const def = CLOUD_PRESETS.find((c) => c.id === preset);
                        const nextUrl = def ? def.defaultURL : webdavUrlDraft;
                        setWebdavUrlDraft(nextUrl);
                        void updateSettings({
                          cloudPreset: preset,
                          webDAVServerURL: nextUrl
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
                      value={webdavUrlDraft}
                      onChange={(e) => setWebdavUrlDraft(e.target.value)}
                      onBlur={() => void flushTextDrafts()}
                      placeholder="https://dav.jianguoyun.com/dav/"
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <div className="field-group">
                      <span className="field-label">账号（邮箱）</span>
                      <input
                        className="input"
                        value={webdavUserDraft}
                        onChange={(e) => setWebdavUserDraft(e.target.value)}
                        onBlur={() => void flushTextDrafts()}
                        placeholder="your@email.com"
                      />
                    </div>
                    <div className="field-group">
                      <span className="field-label">应用专用密码</span>
                      <input
                        type="password"
                        className="input"
                        value={webdavPassDraft}
                        onChange={(e) => setWebdavPassDraft(e.target.value)}
                        onBlur={() => void flushTextDrafts()}
                        placeholder="坚果云第三方应用密码"
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <div className="field-group">
                      <span className="field-label">云端目录名</span>
                      <input
                        className="input"
                        value={webdavFolderDraft}
                        onChange={(e) => setWebdavFolderDraft(e.target.value)}
                        onBlur={() => void flushTextDrafts()}
                      />
                    </div>
                    <div className="field-group">
                      <span className="field-label">自动同步间隔（分钟）</span>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        className="input"
                        value={settings.webDAVAutoSyncMinutes}
                        onChange={(e) => {
                          const num = Number(e.target.value);
                          const clamped = Number.isFinite(num)
                            ? Math.min(120, Math.max(0, Math.round(num)))
                            : 0;
                          void updateSettings({ webDAVAutoSyncMinutes: clamped });
                        }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={testingConn}
                      onClick={() => void handleTestWebDAV()}
                    >
                      {testingConn ? '正在测试...' : '测试连接'}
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
                        color: testResult.ok ? '#10b981' : '#ef4444'
                      }}
                    >
                      {testResult.message}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* TYPORA TAB */}
            {tab === 'typora' && (
              <>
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
                        {settings.markdownMirrorFolderPath || '尚未选择镜像输出目录'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`switch${settings.autoExportMarkdownMirror ? ' on' : ''}`}
                      onClick={() => {
                        if (!settings.autoExportMarkdownMirror && !settings.markdownMirrorFolderPath) {
                          void handlePickMirrorFolder();
                          return;
                        }
                        void updateSettings({
                          autoExportMarkdownMirror: !settings.autoExportMarkdownMirror
                        });
                      }}
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="btn btn-sm" onClick={handlePickMirrorFolder}>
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
                        className={`segmented-btn${settings.todoRowTintMode === mode ? ' active' : ''}`}
                        onClick={() => void updateSettings({ todoRowTintMode: mode })}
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
                        className={`segmented-btn${settings.appearanceMode === mode ? ' active' : ''}`}
                        onClick={() => void updateSettings({ appearanceMode: mode })}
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
                      const active = settings.accentTheme === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          className="btn btn-sm"
                          style={{
                            borderColor: active ? t.colorHex : 'var(--border)',
                            background: active ? `${t.colorHex}20` : 'var(--bg-input)'
                          }}
                          onClick={() => void updateSettings({ accentTheme: t.id })}
                        >
                          <span className="tag-dot" style={{ background: t.colorHex }} />
                          {t.title}
                        </button>
                      );
                    })}
                  </div>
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
                    className={`switch${settings.launchAtLogin ? ' on' : ''}`}
                    onClick={() => void updateSettings({ launchAtLogin: !settings.launchAtLogin })}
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
                    className={`switch${settings.showMenuBarCount ? ' on' : ''}`}
                    onClick={() =>
                      void updateSettings({ showMenuBarCount: !settings.showMenuBarCount })
                    }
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
                    className={`switch${settings.showHomeAchievementStrip ? ' on' : ''}`}
                    onClick={() =>
                      void updateSettings({
                        showHomeAchievementStrip: !settings.showHomeAchievementStrip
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
                    className={`switch${settings.achievementToastsEnabled ? ' on' : ''}`}
                    onClick={() =>
                      void updateSettings({
                        achievementToastsEnabled: !settings.achievementToastsEnabled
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
                      className={`switch${settings.autoCheckUpdates ? ' on' : ''}`}
                      onClick={() =>
                        void updateSettings({ autoCheckUpdates: !settings.autoCheckUpdates })
                      }
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>

                  <div className="field-group">
                    <span className="field-label">GitHub 安装包下载加速镜像前缀（可选）</span>
                    <input
                      className="input"
                      value={mirrorDraft}
                      onChange={(e) => setMirrorDraft(e.target.value)}
                      onBlur={() => void flushTextDrafts()}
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
      </div>
    </div>
  );
};
