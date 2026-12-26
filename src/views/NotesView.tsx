import React, { useEffect, useMemo, useState } from 'react';
import { Pin, Plus, StickyNote, Trash2 } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { TagPill } from '../components/Badges';
import { MarkdownEditor } from '../components/MarkdownEditor';

export const NotesView: React.FC = () => {
  const {
    activeNotes,
    activeTags,
    selectedNoteId,
    setSelectedNoteId,
    addQuickNote,
    updateNote,
    deleteNote,
    requestConfirm
  } = useApp();
  const [tagFilter, setTagFilter] = useState<string | null>(null);

  const quickNotes = useMemo(() => {
    const list = activeNotes.filter((n) => n.kind === 'quickNote');
    const filtered = tagFilter ? list.filter((n) => n.tags.includes(tagFilter)) : list;
    return filtered.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [activeNotes, tagFilter]);

  useEffect(() => {
    if (selectedNoteId && tagFilter && !quickNotes.some((n) => n.id === selectedNoteId)) {
      const existsInAll = activeNotes.some((n) => n.kind === 'quickNote' && n.id === selectedNoteId);
      if (existsInAll) setTagFilter(null);
    }
  }, [selectedNoteId, tagFilter, quickNotes, activeNotes]);

  const currentNote = quickNotes.find((n) => n.id === selectedNoteId) ?? quickNotes[0] ?? null;

  const handleCreate = () => {
    const note = addQuickNote('新建标签便签', tagFilter ? [tagFilter] : []);
    setSelectedNoteId(note.id);
  };

  return (
    <div className="main-content">
      <div className="view-header" data-tauri-drag-region>
        <div>
          <h1 className="view-title">
            <StickyNote size={19} color="#8b5cf6" />
            标签便签
          </h1>
          <div className="view-subtitle">记录项目文档、会议纪要与随手灵感，支持多标签归类</div>
        </div>
        <div className="no-drag">
          <button type="button" className="btn btn-primary btn-sm" onClick={handleCreate}>
            <Plus size={14} /> 新建便签
          </button>
        </div>
      </div>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: '280px minmax(0, 1fr)',
          overflow: 'hidden'
        }}
      >
        {/* Left list */}
        <div
          style={{
            borderRight: '1px solid var(--border)',
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0
          }}
        >
          <div
            style={{
              padding: '10px 12px',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              flexWrap: 'wrap',
              gap: 5
            }}
          >
            <button
              type="button"
              className={`chip-btn${tagFilter === null ? ' active' : ''}`}
              onClick={() => setTagFilter(null)}
            >
              全部
            </button>
            {activeTags.map((t) => (
              <button
                key={t.name}
                type="button"
                className={`chip-btn${tagFilter === t.name ? ' active' : ''}`}
                onClick={() => setTagFilter(t.name)}
              >
                #{t.name}
              </button>
            ))}
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {quickNotes.length === 0 ? (
              <div className="empty-state" style={{ padding: 24 }}>
                暂无便签，点击右上角新建
              </div>
            ) : (
              quickNotes.map((note) => {
                const active = currentNote?.id === note.id;
                return (
                  <button
                    key={note.id}
                    type="button"
                    className={`todo-row${active ? ' selected' : ''}`}
                    style={{ textAlign: 'left', flexDirection: 'column', gap: 4 }}
                    onClick={() => setSelectedNoteId(note.id)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
                      {note.isPinned && <Pin size={11} color="#f59e0b" />}
                      <strong
                        style={{
                          fontSize: 13,
                          flex: 1,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {note.title || '未命名便签'}
                      </strong>
                    </div>
                    <div
                      style={{
                        fontSize: 11.5,
                        color: 'var(--text-muted)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        width: '100%'
                      }}
                    >
                      {note.content.trim() || '空白内容...'}
                    </div>
                    {note.tags.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {note.tags.map((tn) => (
                          <TagPill
                            key={tn}
                            name={tn}
                            colorHex={activeTags.find((x) => x.name === tn)?.colorHex}
                          />
                        ))}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right editor */}
        <div style={{ padding: 18, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {currentNote ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  className="input"
                  style={{ fontSize: 16, fontWeight: 700, flex: 1 }}
                  value={currentNote.title}
                  onChange={(e) => updateNote(currentNote.id, { title: e.target.value })}
                  placeholder="便签标题..."
                />
                <button
                  type="button"
                  className="btn btn-icon"
                  title="置顶"
                  style={{ color: currentNote.isPinned ? '#f59e0b' : undefined }}
                  onClick={() => updateNote(currentNote.id, { isPinned: !currentNote.isPinned })}
                >
                  <Pin size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-icon"
                  title="删除便签"
                  onClick={async () => {
                    const ok = await requestConfirm({
                      title: '确认删除该便签？',
                      description: `「${currentNote.title || '未命名便签'}」将被移入回收站，可随时在回收站恢复。`,
                      confirmLabel: '移入回收站',
                      danger: true
                    });
                    if (ok) deleteNote(currentNote.id);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                {activeTags.map((t) => {
                  const has = currentNote.tags.includes(t.name);
                  return (
                    <button
                      key={t.name}
                      type="button"
                      className={`chip-btn${has ? ' active' : ''}`}
                      onClick={() =>
                        updateNote(currentNote.id, {
                          tags: has
                            ? currentNote.tags.filter((x) => x !== t.name)
                            : [...currentNote.tags, t.name]
                        })
                      }
                    >
                      #{t.name}
                    </button>
                  );
                })}
              </div>

              <MarkdownEditor
                value={currentNote.content}
                onChange={(val) => updateNote(currentNote.id, { content: val })}
                minHeight={440}
                defaultMode="split"
              />
            </>
          ) : (
            <div className="empty-state" style={{ marginTop: 80 }}>
              <StickyNote size={36} />
              <div>选择左侧便签或新建一条开始记录</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
