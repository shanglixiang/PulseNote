import React, { useEffect, useState } from 'react';
import { Bell, Plus } from 'lucide-react';
import { PRIORITY_META, PriorityLevel, TaskScope } from '../shared/types';
import { parseQuickInput } from '../shared/typoraParser';
import { useApp } from '../store/AppContext';
import { DateTimePicker } from './DateTimePicker';
import { TagPicker } from './TagPicker';
import { TagPill } from './Badges';

interface QuickAddBarProps {
  scope: TaskScope;
  targetDate: Date;
  placeholder?: string;
  presetTags?: string[];
  parentWeeklyTodoID?: string | null;
}

export const QuickAddBar: React.FC<QuickAddBarProps> = ({
  scope,
  targetDate,
  placeholder,
  presetTags = [],
  parentWeeklyTodoID = null
}) => {
  const { addTodo, tagByName, settings } = useApp();
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<PriorityLevel>(1);
  const [dueDate, setDueDate] = useState<Date | null>(null);
  const [autoRemindBeforeDue, setAutoRemindBeforeDue] = useState(true);
  const [customRemindDate, setCustomRemindDate] = useState<Date | null>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>(presetTags);
  const [expanded, setExpanded] = useState(false);

  const presetTagsKey = presetTags.join('\u0000');
  useEffect(() => {
    setSelectedTags(presetTags);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetTagsKey]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const raw = title.trim();
    if (!raw) return;

    const parsed = parseQuickInput(raw, priority);
    if (!parsed.title) return;

    const mergedTags = [...new Set([...selectedTags, ...parsed.tags])];
    const finalPriority = parsed.priority;

    let reminder = null;
    if (customRemindDate) {
      reminder = {
        isEnabled: true,
        remindAt: customRemindDate.toISOString(),
        repeatRule: 'none' as const,
        useStrongAlert: finalPriority >= 2 || settings.importantDefaultStrongAlert,
        snoozedUntil: null,
        lastTriggeredAt: null
      };
    } else if (dueDate && autoRemindBeforeDue && dueDate.getTime() > Date.now()) {
      const remindMs = Math.max(Date.now() + 60_000, dueDate.getTime() - 30 * 60_000);
      reminder = {
        isEnabled: true,
        remindAt: new Date(remindMs).toISOString(),
        repeatRule: 'none' as const,
        useStrongAlert: true,
        snoozedUntil: null,
        lastTriggeredAt: null
      };
    }

    addTodo({
      title: parsed.title,
      scope,
      targetDate,
      priority: finalPriority,
      tags: mergedTags,
      dueDate,
      parentWeeklyTodoID,
      reminder
    });

    setTitle('');
    setDueDate(null);
    setCustomRemindDate(null);
    setPriority(1);
    setSelectedTags(presetTags);
  };

  return (
    <form className="quick-add-box" onSubmit={handleSubmit}>
      <div className="quick-add-top">
        <Plus size={16} color="var(--accent)" style={{ flexShrink: 0 }} />
        <input
          className="quick-add-input"
          value={title}
          onFocus={() => setExpanded(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setExpanded(false);
              (e.currentTarget as HTMLInputElement).blur();
            }
          }}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={
            placeholder ??
            (scope === 'weekly'
              ? '添加本周重点（支持 #标签、!紧急 / !重要，回车添加）...'
              : '添加今日待办（支持 #标签、!紧急 / !重要，回车添加）...')
          }
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={!title.trim()}>
          添加
        </button>
      </div>

      {expanded && (
        <div className="quick-add-bar-tools">
          <select
            className="chip-select"
            value={priority}
            onChange={(e) => setPriority(Number(e.target.value) as PriorityLevel)}
            title="重要程度"
          >
            {([0, 1, 2, 3] as PriorityLevel[]).map((p) => (
              <option key={p} value={p}>
                {PRIORITY_META[p].shortBadge} · {PRIORITY_META[p].title}
              </option>
            ))}
          </select>

          <DateTimePicker
            value={dueDate}
            onChange={setDueDate}
            mode="datetime"
            placeholder="截止时间"
            compact
          />

          {dueDate && (
            <button
              type="button"
              className={`chip-btn${autoRemindBeforeDue ? ' active' : ''}`}
              onClick={() => setAutoRemindBeforeDue((v) => !v)}
              title="截止前 30 分钟自动强提醒"
            >
              <Bell size={11} /> 截止前30分提醒
            </button>
          )}

          <DateTimePicker
            value={customRemindDate}
            onChange={setCustomRemindDate}
            mode="datetime"
            placeholder="定时提醒"
            icon="clock"
            compact
          />

          <TagPicker selectedTags={selectedTags} onChange={setSelectedTags} />

          {selectedTags.map((tagName) => {
            const tObj = tagByName.get(tagName);
            return (
              <TagPill
                key={tagName}
                name={tagName}
                colorHex={tObj?.colorHex}
                onRemove={() => setSelectedTags((prev) => prev.filter((x) => x !== tagName))}
              />
            );
          })}
        </div>
      )}
    </form>
  );
};
