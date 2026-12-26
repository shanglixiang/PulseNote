import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus, Search, Tag } from 'lucide-react';
import { DEFAULT_TAG_GROUP, TagItem } from '../shared/types';
import { useApp } from '../store/AppContext';

const QUICK_PALETTE = ['#EF4444', '#F59E0B', '#3B82F6', '#10B981', '#8B5CF6', '#EC4899', '#0EA5E9', '#64748B'];

interface TagPickerProps {
  selectedTags: string[];
  onChange: (nextTags: string[]) => void;
  buttonLabel?: string;
  compact?: boolean;
}

export const TagPicker: React.FC<TagPickerProps> = ({
  selectedTags,
  onChange,
  buttonLabel = '标签',
  compact = true
}) => {
  const { activeTags, allTagGroups, ensureTag } = useApp();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [newColor, setNewColor] = useState('#EF4444');
  const [newGroup, setNewGroup] = useState('');
  const [coords, setCoords] = useState({ top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        setOpen(false);
        return;
      }
      const popW = 276;
      const popH = 340;
      let left = rect.left;
      let top = rect.bottom + 6;
      if (left + popW > window.innerWidth - 10) left = Math.max(10, window.innerWidth - popW - 10);
      if (top + popH > window.innerHeight - 10) top = Math.max(10, rect.top - popH - 6);
      setCoords({ top, left });
    };

    updatePosition();
    const onScroll = (e: Event) => {
      if (popoverRef.current && e.target instanceof Node && popoverRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => inputRef.current?.focus());
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const cleanQuery = query.trim().replace(/^#/, '');
  const lowerQuery = cleanQuery.toLowerCase();

  const groupedTags = useMemo(() => {
    const filtered = activeTags.filter(
      (t) =>
        !lowerQuery ||
        t.name.toLowerCase().includes(lowerQuery) ||
        (t.group ?? DEFAULT_TAG_GROUP).toLowerCase().includes(lowerQuery)
    );

    const map = new Map<string, TagItem[]>();
    for (const g of allTagGroups) map.set(g, []);
    for (const t of filtered) {
      const gName = t.group?.trim() || DEFAULT_TAG_GROUP;
      const arr = map.get(gName) ?? [];
      arr.push(t);
      map.set(gName, arr);
    }
    return [...map.entries()].filter(([, list]) => list.length > 0);
  }, [activeTags, allTagGroups, lowerQuery]);

  const exactMatchExists = useMemo(
    () => activeTags.some((t) => t.name.toLowerCase() === lowerQuery),
    [activeTags, lowerQuery]
  );

  const toggleTag = (name: string) => {
    if (selectedTags.includes(name)) {
      onChange(selectedTags.filter((x) => x !== name));
    } else {
      onChange([...selectedTags, name]);
    }
  };

  const handleCreateAndSelect = () => {
    if (!cleanQuery) return;
    ensureTag(cleanQuery, newColor, newGroup || undefined);
    if (!selectedTags.includes(cleanQuery)) {
      onChange([...selectedTags, cleanQuery]);
    }
    setQuery('');
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`chip-btn${selectedTags.length > 0 ? ' active' : ''}`}
        style={{ height: compact ? 26 : 30 }}
        onClick={() => setOpen((v) => !v)}
      >
        <Tag size={11} />
        <span>
          {selectedTags.length > 0 ? `${buttonLabel} (${selectedTags.length})` : buttonLabel}
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className="tag-picker-popover"
            style={{ top: coords.top, left: coords.left }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tag-picker-search">
              <Search size={13} />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && cleanQuery && !exactMatchExists) {
                    e.preventDefault();
                    handleCreateAndSelect();
                  }
                }}
                placeholder="搜索标签或输入新建..."
              />
            </div>

            <div className="tag-picker-list">
              {groupedTags.map(([groupName, list]) => (
                <div key={groupName} className="tag-picker-group">
                  <div className="tag-picker-group-title">{groupName}</div>
                  {list.map((tag) => {
                    const checked = selectedTags.includes(tag.name);
                    return (
                      <button
                        key={tag.name}
                        type="button"
                        className={`tag-picker-item${checked ? ' checked' : ''}`}
                        onClick={() => toggleTag(tag.name)}
                      >
                        <span className="tag-dot" style={{ background: tag.colorHex, width: 9, height: 9 }} />
                        <span className="tag-picker-item-name">#{tag.name}</span>
                        {checked && <Check size={13} color="var(--accent)" />}
                      </button>
                    );
                  })}
                </div>
              ))}

              {groupedTags.length === 0 && !cleanQuery && (
                <div style={{ padding: 14, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                  暂无标签，输入名称回车新建
                </div>
              )}
            </div>

            {cleanQuery && !exactMatchExists && (
              <div className="tag-picker-create">
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6 }}>
                  {QUICK_PALETTE.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setNewColor(hex)}
                      style={{
                        width: 15,
                        height: 15,
                        borderRadius: '50%',
                        background: hex,
                        border: hex === newColor ? '2px solid var(--text-primary)' : '2px solid transparent'
                      }}
                    />
                  ))}
                </div>
                {allTagGroups.length > 0 && (
                  <select
                    className="chip-select"
                    style={{ width: '100%', marginBottom: 6 }}
                    value={newGroup}
                    onChange={(e) => setNewGroup(e.target.value)}
                  >
                    <option value="">放入默认分组</option>
                    {allTagGroups.map((g) => (
                      <option key={g} value={g}>
                        分组：{g}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ width: '100%' }}
                  onClick={handleCreateAndSelect}
                >
                  <Plus size={12} /> 新建并选中 #{cleanQuery}
                </button>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
