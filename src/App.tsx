import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowUpCircle,
  BellRing,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Home,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Settings,
  StickyNote,
  Sun,
  X
} from 'lucide-react';
import { DEFAULT_TAG_GROUP, SidebarModuleId, TagItem } from './shared/types';
import { AppProvider, SidebarSection, useApp } from './store/AppContext';
import { HomeDashboardView } from './views/HomeDashboardView';
import { CalendarView } from './views/CalendarView';
import { TodayView } from './views/TodayView';
import { WeeklyView } from './views/WeeklyView';
import { RemindersHubView } from './views/RemindersHubView';
import { ArchiveView } from './views/ArchiveView';
import { NotesView } from './views/NotesView';
import { TagView } from './views/TagView';
import { SettingsModal } from './views/SettingsModal';
import { TrayPopoverApp } from './views/TrayPopoverApp';
import { FloatingAlertApp } from './views/FloatingAlertApp';
import { TodoInspector } from './components/TodoInspector';
import { TodoRow } from './components/TodoRow';

const SearchResultsView: React.FC = () => {
  const { searchQuery, setSearchQuery, activeTodos, activeNotes, sortTodosForDashboard } = useApp();
  const q = searchQuery.trim().toLowerCase();

  const matchedTodos = useMemo(
    () =>
      sortTodosForDashboard(
        activeTodos.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.notes.toLowerCase().includes(q) ||
            t.tags.some((g) => g.toLowerCase().includes(q))
        )
      ),
    [activeTodos, q, sortTodosForDashboard]
  );

  const matchedNotes = useMemo(
    () =>
      activeNotes.filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q) ||
          n.tags.some((g) => g.toLowerCase().includes(q))
      ),
    [activeNotes, q]
  );

  return (
    <div className="main-content">
      <div className="view-header" data-tauri-drag-region>
        <div>
          <h1 className="view-title">搜索结果：“{searchQuery}”</h1>
          <div className="view-subtitle">
            命中 {matchedTodos.length} 条待办 · {matchedNotes.length} 篇工作记录/周总结
          </div>
        </div>
        <button type="button" className="btn btn-sm no-drag" onClick={() => setSearchQuery('')}>
          清除搜索
        </button>
      </div>
      <div className="view-scroll">
        <section className="panel-card" style={{ marginBottom: 14 }}>
          <h3 className="section-title" style={{ marginBottom: 10 }}>
            待办事项（{matchedTodos.length}）
          </h3>
          {matchedTodos.length === 0 ? (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>未匹配到待办事项</div>
          ) : (
            <div className="todo-list">
              {matchedTodos.map((item) => (
                <TodoRow key={item.id} item={item} showScopeBadge />
              ))}
            </div>
          )}
        </section>

        {matchedNotes.length > 0 && (
          <section className="panel-card">
            <h3 className="section-title" style={{ marginBottom: 10 }}>
              笔记与周总结（{matchedNotes.length}）
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {matchedNotes.map((n) => (
                <div
                  key={n.id}
                  style={{
                    padding: 10,
                    borderRadius: 8,
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border)'
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>{n.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
                    {n.content.slice(0, 260)}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};

const MainWorkspaceShell: React.FC = () => {
  const {
    loaded,
    activeSection,
    setActiveSection,
    activeTodos,
    activeNotes,
    activeTags,
    allTagGroups,
    homePendingCount,
    todayPendingCount,
    thisWeekPendingCount,
    importantPendingCount,
    archiveWeeks,
    searchQuery,
    setSearchQuery,
    openSettingsTab,
    updateInfo,
    updateBannerDismissed,
    dismissUpdateBanner,
    ensureTag,
    createTagGroup,
    toggleTagGroupCollapsed,
    settings,
    triggerWebDAVSync,
    isSyncing,
    toastMessage
  } = useApp();

  const [addingTag, setAddingTag] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState('#EF4444');
  const [newTagGroup, setNewTagGroup] = useState('');
  const [addingGroup, setAddingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [tagSearch, setTagSearch] = useState('');
  const isMac = window.pulseNote?.platform === 'darwin';

  const quickNotesCount = activeNotes.filter((n) => n.kind === 'quickNote').length;
  const hiddenModules = settings.hiddenSidebarModules || [];
  const isModuleVisible = (id: SidebarModuleId) => !hiddenModules.includes(id);

  const normalizedTagQuery = tagSearch.trim().replace(/^#/, '').toLowerCase();

  const groupedSidebarTags = useMemo(() => {
    const filtered = activeTags.filter(
      (t) =>
        !normalizedTagQuery ||
        t.name.toLowerCase().includes(normalizedTagQuery) ||
        (t.group || DEFAULT_TAG_GROUP).toLowerCase().includes(normalizedTagQuery)
    );

    const groups = new Map<string, TagItem[]>();
    for (const g of allTagGroups) {
      if (!normalizedTagQuery || g.toLowerCase().includes(normalizedTagQuery)) {
        groups.set(g, []);
      }
    }
    for (const tag of filtered) {
      const gName = tag.group?.trim() || DEFAULT_TAG_GROUP;
      const arr = groups.get(gName) ?? [];
      arr.push(tag);
      groups.set(gName, arr);
    }

    return [...groups.entries()].filter(([, list]) => !normalizedTagQuery || list.length > 0);
  }, [activeTags, allTagGroups, normalizedTagQuery]);

  const exactTagExists = useMemo(
    () =>
      normalizedTagQuery.length > 0 &&
      activeTags.some((t) => t.name.toLowerCase() === normalizedTagQuery),
    [activeTags, normalizedTagQuery]
  );

  const handleCreateTag = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTagName.trim().replace(/^#/, '');
    if (clean) {
      ensureTag(clean, newTagColor, newTagGroup || undefined);
      setActiveSection({ kind: 'tag', name: clean });
    }
    setNewTagName('');
    setAddingTag(false);
  };

  const handleCreateGroup = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newGroupName.trim();
    if (clean) {
      createTagGroup(clean);
    }
    setNewGroupName('');
    setAddingGroup(false);
  };

  const isSectionActive = (target: SidebarSection): boolean => {
    if (typeof activeSection === 'string' && typeof target === 'string') {
      return activeSection === target;
    }
    if (typeof activeSection === 'object' && typeof target === 'object') {
      return activeSection.name === target.name;
    }
    return false;
  };

  if (!loaded) {
    return (
      <div
        className="app-shell"
        style={{ alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}
      >
        正在加载轻笺 PulseNote 工作区...
      </div>
    );
  }

  return (
    <div className="app-shell">
      {/* Left Sidebar */}
      <aside className="sidebar">
        {isMac && <div className="sidebar-mac-drag" data-tauri-drag-region />}

        <div className={`sidebar-brand${isMac ? ' has-mac-pad' : ''}`}>
          <div className="brand-logo">轻</div>
          <div>
            <div className="brand-title">轻笺 PulseNote</div>
            <div className="brand-sub">日周待办 · 智能提醒</div>
          </div>
        </div>

        <div className="sidebar-search">
          <Search size={13} />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索待办、周报、便签..."
          />
          {searchQuery && (
            <button
              type="button"
              className="sidebar-search-clear"
              onClick={() => setSearchQuery('')}
            >
              <X size={12} />
            </button>
          )}
        </div>

        <div className="sidebar-scroll">
          <div className="sidebar-group-header">工作区</div>

          <button
            type="button"
            className={`nav-item${isSectionActive('home') && !searchQuery ? ' active' : ''}`}
            onClick={() => {
              setSearchQuery('');
              setActiveSection('home');
            }}
          >
            <Home size={15} />
            <span className="nav-item-label">首页工作台</span>
            {homePendingCount > 0 && <span className="nav-badge">{homePendingCount}</span>}
          </button>

          {isModuleVisible('calendar') && (
            <button
              type="button"
              className={`nav-item${isSectionActive('calendar') && !searchQuery ? ' active' : ''}`}
              onClick={() => {
                setSearchQuery('');
                setActiveSection('calendar');
              }}
            >
              <CalendarDays size={15} />
              <span className="nav-item-label">日历回顾</span>
            </button>
          )}

          {isModuleVisible('today') && (
            <button
              type="button"
              className={`nav-item${isSectionActive('today') && !searchQuery ? ' active' : ''}`}
              onClick={() => {
                setSearchQuery('');
                setActiveSection('today');
              }}
            >
              <Sun size={15} />
              <span className="nav-item-label">今日待办与工作</span>
              {todayPendingCount > 0 && <span className="nav-badge">{todayPendingCount}</span>}
            </button>
          )}

          {isModuleVisible('weekly') && (
            <button
              type="button"
              className={`nav-item${isSectionActive('weekly') && !searchQuery ? ' active' : ''}`}
              onClick={() => {
                setSearchQuery('');
                setActiveSection('weekly');
              }}
            >
              <Layers size={15} />
              <span className="nav-item-label">本周看板与总结</span>
              {thisWeekPendingCount > 0 && <span className="nav-badge">{thisWeekPendingCount}</span>}
            </button>
          )}

          {isModuleVisible('reminders') && (
            <button
              type="button"
              className={`nav-item${isSectionActive('reminders') && !searchQuery ? ' active' : ''}`}
              onClick={() => {
                setSearchQuery('');
                setActiveSection('reminders');
              }}
            >
              <BellRing size={15} />
              <span className="nav-item-label">重要与自定义提醒</span>
              {importantPendingCount > 0 && (
                <span className="nav-badge urgent">{importantPendingCount}</span>
              )}
            </button>
          )}

          {isModuleVisible('archive') && (
            <button
              type="button"
              className={`nav-item${isSectionActive('archive') && !searchQuery ? ' active' : ''}`}
              onClick={() => {
                setSearchQuery('');
                setActiveSection('archive');
              }}
            >
              <Archive size={15} />
              <span className="nav-item-label">历史周报归档</span>
              <span className="nav-badge">{archiveWeeks.length}</span>
            </button>
          )}

          {isModuleVisible('notes') && (
            <button
              type="button"
              className={`nav-item${isSectionActive('notes') && !searchQuery ? ' active' : ''}`}
              onClick={() => {
                setSearchQuery('');
                setActiveSection('notes');
              }}
            >
              <StickyNote size={15} />
              <span className="nav-item-label">标签便签</span>
              {quickNotesCount > 0 && <span className="nav-badge">{quickNotesCount}</span>}
            </button>
          )}

          {/* Tags section with Groups + Instant Search */}
          <div className="sidebar-group-header" style={{ marginTop: 8 }}>
            <span>标签与分组（{activeTags.length}）</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <button
                type="button"
                onClick={() => {
                  setAddingGroup((v) => !v);
                  setAddingTag(false);
                }}
                title="新建标签组"
                style={{ color: 'var(--text-muted)', display: 'flex' }}
              >
                <FolderPlus size={13} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingTag((v) => !v);
                  setAddingGroup(false);
                }}
                title="新建标签"
                style={{ color: 'var(--text-muted)', display: 'flex' }}
              >
                <Plus size={14} />
              </button>
            </div>
          </div>

          {/* Instant tag filter box */}
          <div className="sidebar-tag-search">
            <Search size={12} />
            <input
              value={tagSearch}
              onChange={(e) => setTagSearch(e.target.value)}
              placeholder="搜索标签或分组..."
            />
            {tagSearch && (
              <button
                type="button"
                className="sidebar-search-clear"
                style={{ right: 4 }}
                onClick={() => setTagSearch('')}
              >
                <X size={11} />
              </button>
            )}
          </div>

          {addingGroup && (
            <form
              onSubmit={handleCreateGroup}
              style={{
                padding: '6px 6px 8px',
                margin: '0 4px 6px',
                borderRadius: 8,
                background: 'var(--bg-input)',
                border: '1px solid var(--border)',
                display: 'flex',
                gap: 5
              }}
            >
              <input
                autoFocus
                className="input"
                style={{ fontSize: 12, padding: '4px 7px' }}
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="输入标签组名..."
              />
              <button type="submit" className="btn btn-primary btn-sm" style={{ height: 26 }}>
                建组
              </button>
            </form>
          )}

          {addingTag && (
            <form
              onSubmit={handleCreateTag}
              style={{
                padding: '7px 8px',
                margin: '0 4px 8px',
                borderRadius: 8,
                background: 'var(--bg-input)',
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6
              }}
            >
              <input
                autoFocus
                className="input"
                style={{ fontSize: 12, padding: '4px 8px' }}
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder="输入标签名回车..."
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                {['#EF4444', '#F59E0B', '#3B82F6', '#10B981', '#8B5CF6', '#EC4899'].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setNewTagColor(hex)}
                    style={{
                      width: 15,
                      height: 15,
                      borderRadius: '50%',
                      background: hex,
                      border:
                        hex === newTagColor
                          ? '2px solid var(--text-primary)'
                          : '2px solid transparent'
                    }}
                  />
                ))}
              </div>
              <div style={{ display: 'flex', gap: 5 }}>
                <select
                  className="chip-select"
                  style={{ flex: 1 }}
                  value={newTagGroup}
                  onChange={(e) => setNewTagGroup(e.target.value)}
                >
                  <option value="">默认分组</option>
                  {allTagGroups.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <button type="submit" className="btn btn-primary btn-sm" style={{ height: 25 }}>
                  创建
                </button>
              </div>
            </form>
          )}

          {groupedSidebarTags.map(([groupName, list]) => {
            const isCollapsed =
              !normalizedTagQuery && (settings.collapsedTagGroups || []).includes(groupName);
            return (
              <div key={groupName}>
                <button
                  type="button"
                  className="tag-group-header"
                  onClick={() => toggleTagGroupCollapsed(groupName)}
                >
                  {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  <span style={{ flex: 1, textAlign: 'left' }}>{groupName}</span>
                  <span style={{ fontSize: 10.5, opacity: 0.7 }}>{list.length}</span>
                </button>

                {!isCollapsed && (
                  <div className="tag-group-items">
                    {list.map((tag) => {
                      const count = activeTodos.filter(
                        (t) => !t.isCompleted && t.tags.includes(tag.name)
                      ).length;
                      const sec: SidebarSection = { kind: 'tag', name: tag.name };
                      return (
                        <button
                          key={tag.name}
                          type="button"
                          className={`nav-item${isSectionActive(sec) && !searchQuery ? ' active' : ''}`}
                          onClick={() => {
                            setSearchQuery('');
                            setActiveSection(sec);
                          }}
                        >
                          <span className="tag-dot" style={{ background: tag.colorHex }} />
                          <span className="nav-item-label">{tag.name}</span>
                          {count > 0 && <span className="nav-badge">{count}</span>}
                        </button>
                      );
                    })}
                    {list.length === 0 && (
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', padding: '3px 10px 6px' }}>
                        空分组
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {normalizedTagQuery && !exactTagExists && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ width: 'calc(100% - 8px)', margin: '6px 4px' }}
              onClick={() => {
                const clean = tagSearch.trim().replace(/^#/, '');
                ensureTag(clean, '#EF4444');
                setTagSearch('');
                setActiveSection({ kind: 'tag', name: clean });
              }}
            >
              <Plus size={12} /> 新建标签 #{tagSearch.trim().replace(/^#/, '')}
            </button>
          )}
        </div>

        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-footer-btn"
            onClick={() => openSettingsTab(updateInfo?.hasUpdate ? 'about' : 'reminders')}
          >
            <Settings size={14} /> 设置
            {updateInfo?.hasUpdate && (
              <span
                className="tag-dot"
                style={{ background: '#10b981', marginLeft: 2 }}
                title={`发现新版本 v${updateInfo.latestVersion}`}
              />
            )}
          </button>
          {settings.webDAVEnabled && (
            <button
              type="button"
              className="sidebar-footer-btn"
              disabled={isSyncing}
              onClick={() => void triggerWebDAVSync(false)}
              title="立即双向同步坚果云 / WebDAV"
            >
              <RefreshCw size={14} /> {isSyncing ? '同步中' : '同步'}
            </button>
          )}
        </div>
      </aside>

      {/* Main Content + Right Inspector */}
      <main className="main-area">
        {searchQuery.trim() ? (
          <SearchResultsView />
        ) : activeSection === 'home' ? (
          <HomeDashboardView />
        ) : activeSection === 'calendar' ? (
          <CalendarView />
        ) : activeSection === 'today' ? (
          <TodayView />
        ) : activeSection === 'weekly' ? (
          <WeeklyView />
        ) : activeSection === 'reminders' ? (
          <RemindersHubView />
        ) : activeSection === 'archive' ? (
          <ArchiveView />
        ) : activeSection === 'notes' ? (
          <NotesView />
        ) : (
          <TagView tagName={activeSection.name} />
        )}

        {activeSection !== 'notes' && activeSection !== 'archive' && <TodoInspector />}
      </main>

      <SettingsModal />

      {updateInfo?.hasUpdate &&
        !updateBannerDismissed &&
        settings.skippedUpdateVersion !== updateInfo.latestVersion && (
          <div
            className="toast-banner"
            style={{
              bottom: toastMessage ? 66 : 20,
              borderColor: 'rgba(16, 185, 129, 0.45)',
              gap: 10,
              maxWidth: 460
            }}
          >
            <ArrowUpCircle size={16} color="#10b981" style={{ flexShrink: 0 }} />
            <span style={{ flex: 1 }}>
              发现新版本 <strong>v{updateInfo.latestVersion}</strong>
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ height: 24, padding: '0 9px', fontSize: 11.5 }}
              onClick={() => openSettingsTab('about')}
            >
              查看更新
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ height: 24, padding: '0 6px', fontSize: 11 }}
              onClick={() => dismissUpdateBanner(true)}
              title="忽略此版本提醒"
            >
              忽略
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              style={{ width: 22, height: 22 }}
              onClick={() => dismissUpdateBanner(false)}
              title="稍后提醒"
            >
              <X size={13} />
            </button>
          </div>
        )}

      {toastMessage && <div className="toast-banner">{toastMessage}</div>}
    </div>
  );
};

export const App: React.FC = () => {
  const hash = window.location.hash.replace(/^#\/?/, '');

  if (hash.startsWith('alert/')) {
    const id = decodeURIComponent(hash.slice('alert/'.length));
    return <FloatingAlertApp alertId={id} />;
  }

  if (hash === 'tray') {
    return (
      <AppProvider isSecondaryWindow>
        <TrayPopoverApp />
      </AppProvider>
    );
  }

  return (
    <AppProvider>
      <MainWorkspaceShell />
    </AppProvider>
  );
};
