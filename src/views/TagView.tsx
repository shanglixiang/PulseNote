import React, { useMemo } from 'react';
import { Tag as TagIcon, Trash2 } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { QuickAddBar } from '../components/QuickAddBar';
import { TodoRow } from '../components/TodoRow';

const TAG_PALETTE: Array<{ hex: string; label: string }> = [
  { hex: '#EF4444', label: '醒目红（重要/标红）' },
  { hex: '#F59E0B', label: '琥珀橙（重点跟进）' },
  { hex: '#3B82F6', label: '靛青蓝' },
  { hex: '#10B981', label: '森野绿' },
  { hex: '#8B5CF6', label: '优雅紫' },
  { hex: '#EC4899', label: '玫瑰粉' },
  { hex: '#0EA5E9', label: '晴空蓝' },
  { hex: '#64748B', label: '中性灰' }
];

export const TagView: React.FC<{ tagName: string }> = ({ tagName }) => {
  const {
    activeTodos,
    activeNotes,
    activeTags,
    allTagGroups,
    sortTodosForDashboard,
    updateTagColor,
    updateTagGroup,
    deleteTag,
    requestConfirm,
    openNote
  } = useApp();

  const tagObj = activeTags.find((t) => t.name === tagName);
  const colorHex = tagObj?.colorHex ?? '#4F6DF5';

  const taggedTodos = useMemo(
    () => sortTodosForDashboard(activeTodos.filter((t) => t.tags.includes(tagName))),
    [activeTodos, tagName, sortTodosForDashboard]
  );

  const taggedNotes = useMemo(
    () => activeNotes.filter((n) => n.tags.includes(tagName)),
    [activeNotes, tagName]
  );

  const pending = taggedTodos.filter((t) => !t.isCompleted);
  const completed = taggedTodos.filter((t) => t.isCompleted);

  return (
    <div className="main-content">
      <div className="view-header" data-tauri-drag-region>
        <div>
          <h1 className="view-title">
            <TagIcon size={18} color={colorHex} />#{tagName}
          </h1>
          <div className="view-subtitle">
            {pending.length} 项待完成 · {completed.length} 项已完成 · {taggedNotes.length} 篇相关笔记
          </div>
        </div>
        <div className="no-drag" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <select
            className="chip-select"
            style={{ height: 28 }}
            value={tagObj?.group ?? ''}
            onChange={(e) => updateTagGroup(tagName, e.target.value || undefined)}
            title="选择该标签所属的标签组"
          >
            <option value="">默认分组</option>
            {allTagGroups.map((g) => (
              <option key={g} value={g}>
                分组：{g}
              </option>
            ))}
          </select>

          <div style={{ display: 'flex', gap: 5 }} title="选择标签颜色（同步渲染待办卡片底色）">
            {TAG_PALETTE.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => updateTagColor(tagName, c.hex)}
                style={{
                  width: 19,
                  height: 19,
                  borderRadius: '50%',
                  background: c.hex,
                  border:
                    c.hex.toLowerCase() === colorHex.toLowerCase()
                      ? '2.5px solid var(--text-primary)'
                      : '2px solid transparent'
                }}
                title={c.label}
              />
            ))}
          </div>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={async () => {
              const affectedCount = taggedTodos.length + taggedNotes.length;
              const ok = await requestConfirm({
                title: `确认删除标签 #${tagName}？`,
                description:
                  affectedCount > 0
                    ? `将移除该标签并从 ${taggedTodos.length} 条待办、${taggedNotes.length} 篇笔记中取消关联（待办和笔记本身不会被删除）。`
                    : '删除后该标签将从侧边栏移除。',
                confirmLabel: '确认删除',
                danger: true
              });
              if (ok) deleteTag(tagName);
            }}
          >
            <Trash2 size={13} /> 删除标签
          </button>
        </div>
      </div>

      <div className="view-scroll">
        <QuickAddBar
          scope="daily"
          targetDate={new Date()}
          presetTags={[tagName]}
          placeholder={`在 #${tagName} 下快速新建待办...`}
        />

        <section className="panel-card" style={{ marginBottom: 14 }}>
          <h3 className="section-title" style={{ marginBottom: 10 }}>
            未完成事项（{pending.length}）
          </h3>
          {pending.length === 0 ? (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>该标签下暂无未完成待办</div>
          ) : (
            <div className="todo-list">
              {pending.map((item) => (
                <TodoRow key={item.id} item={item} showScopeBadge />
              ))}
            </div>
          )}
        </section>

        {completed.length > 0 && (
          <section className="panel-card" style={{ marginBottom: 14 }}>
            <h3 className="section-title" style={{ marginBottom: 10 }}>
              已完成事项（{completed.length}）
            </h3>
            <div className="todo-list">
              {completed.map((item) => (
                <TodoRow key={item.id} item={item} showScopeBadge />
              ))}
            </div>
          </section>
        )}

        {taggedNotes.length > 0 && (
          <section className="panel-card">
            <h3 className="section-title" style={{ marginBottom: 10 }}>
              关联笔记与总结（{taggedNotes.length}）
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {taggedNotes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => openNote(n)}
                  style={{
                    textAlign: 'left',
                    padding: 10,
                    borderRadius: 8,
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border)',
                    cursor: 'pointer'
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: 4, color: 'var(--text-primary)' }}>
                    {n.title}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
                    {n.content.slice(0, 220)}
                    {n.content.length > 220 ? '...' : ''}
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
