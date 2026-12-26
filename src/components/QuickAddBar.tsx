import React, { useEffect, useMemo, useState } from 'react';
import { Bell, Calendar, Plus, Repeat, X } from 'lucide-react';
import { PRIORITY_META, PriorityLevel, RecurrenceFrequency, TaskRecurrence, TaskScope } from '../shared/types';
import { dayKey } from '../shared/dateHelpers';
import {
  describeQuickSchedule,
  parseQuickCapture,
  resolveQuickSchedule
} from '../shared/nlpDate';
import { RECURRENCE_PRESETS, recurrenceSummaryText } from '../shared/recurrence';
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
  const { addTodo, tagByName, settings, clockNow, showToast } = useApp();
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<PriorityLevel>(1);
  const [dueDate, setDueDate] = useState<Date | null>(null);
  const [autoRemindBeforeDue, setAutoRemindBeforeDue] = useState(true);
  const [customRemindDate, setCustomRemindDate] = useState<Date | null>(null);
  const [manualRecurrence, setManualRecurrence] = useState<RecurrenceFrequency>('none');
  const [selectedTags, setSelectedTags] = useState<string[]>(presetTags);
  const [expanded, setExpanded] = useState(false);
  const [ignoreParsedDate, setIgnoreParsedDate] = useState(false);

  const presetTagsKey = presetTags.join('\u0000');
  useEffect(() => {
    setSelectedTags(presetTags);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetTagsKey]);

  useEffect(() => {
    if (!title.trim() && ignoreParsedDate) {
      setIgnoreParsedDate(false);
    }
  }, [title, ignoreParsedDate]);

  const liveParsed = useMemo(
    () =>
      parseQuickCapture(title, priority, {
        now: clockNow,
        disableDate: ignoreParsedDate
      }),
    [title, priority, clockNow, ignoreParsedDate]
  );

  const schedulePreview = useMemo(() => {
    if (!liveParsed.dateResult) return null;
    return describeQuickSchedule(liveParsed.dateResult, clockNow);
  }, [liveParsed, clockNow]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const raw = title.trim();
    if (!raw) return;

    const now = new Date();
    const parsed = parseQuickCapture(raw, priority, { now, disableDate: ignoreParsedDate });
    if (!parsed.title) return;

    const schedule =
      parsed.hasSchedule && parsed.dateResult
        ? resolveQuickSchedule(parsed.dateResult, targetDate)
        : { targetDate, dueDate: null, exactRemindAt: null };

    const effectiveTargetDate = scope === 'weekly' ? targetDate : schedule.targetDate;
    const effectiveDueDate = dueDate ?? schedule.dueDate;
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
    } else if (
      !dueDate &&
      autoRemindBeforeDue &&
      schedule.exactRemindAt &&
      schedule.exactRemindAt.getTime() > now.getTime()
    ) {
      reminder = {
        isEnabled: true,
        remindAt: schedule.exactRemindAt.toISOString(),
        repeatRule: 'none' as const,
        useStrongAlert: true,
        snoozedUntil: null,
        lastTriggeredAt: null
      };
    } else if (effectiveDueDate && autoRemindBeforeDue && effectiveDueDate.getTime() > now.getTime()) {
      const msUntilDue = effectiveDueDate.getTime() - now.getTime();
      const remindMs =
        msUntilDue > 35 * 60_000
          ? effectiveDueDate.getTime() - 30 * 60_000
          : msUntilDue > 10 * 60_000
            ? effectiveDueDate.getTime() - 5 * 60_000
            : effectiveDueDate.getTime();
      reminder = {
        isEnabled: true,
        remindAt: new Date(Math.max(now.getTime() + 60_000, remindMs)).toISOString(),
        repeatRule: 'none' as const,
        useStrongAlert: true,
        snoozedUntil: null,
        lastTriggeredAt: null
      };
    }

    const effectiveRecurrence: TaskRecurrence | null =
      manualRecurrence !== 'none'
        ? { frequency: manualRecurrence, interval: 1 }
        : parsed.recurrence;

    addTodo({
      title: parsed.title,
      scope,
      targetDate: effectiveTargetDate,
      priority: finalPriority,
      tags: mergedTags,
      dueDate: effectiveDueDate,
      parentWeeklyTodoID,
      reminder,
      recurrence: effectiveRecurrence
    });

    if (scope === 'daily' && dayKey(effectiveTargetDate) !== dayKey(targetDate)) {
      showToast(`已按自然语言时间添加到 ${dayKey(effectiveTargetDate)}：${parsed.title}`);
    }

    setTitle('');
    setDueDate(null);
    setCustomRemindDate(null);
    setManualRecurrence('none');
    setPriority(1);
    setSelectedTags(presetTags);
    setIgnoreParsedDate(false);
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
              ? '添加本周重点（支持 周五前、#标签、!紧急 / !重要，回车添加）...'
              : '添加今日待办（支持 明天下午3点、周五前、30分钟后、#标签、!紧急）...')
          }
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={!title.trim()}>
          添加
        </button>
      </div>

      {((schedulePreview && liveParsed.dateResult) || liveParsed.recurrence) && (
        <div className="nlp-preview-row">
          {liveParsed.recurrence && (
            <span className="nlp-chip nlp-chip-recurrence">
              <Repeat size={11} />
              <span>重复：{recurrenceSummaryText(liveParsed.recurrence)}</span>
              <button
                type="button"
                className="nlp-chip-close"
                onClick={() => setIgnoreParsedDate(true)}
                title="忽略识别的重复与时间，作为普通文字保留"
              >
                <X size={10} />
              </button>
            </span>
          )}
          {schedulePreview && liveParsed.dateResult && (
            <span className="nlp-chip">
              <Calendar size={11} />
              <span>已识别：{schedulePreview}</span>
              <button
                type="button"
                className="nlp-chip-close"
                onClick={() => setIgnoreParsedDate(true)}
                title="忽略识别的时间，作为普通文字保留"
              >
                <X size={10} />
              </button>
            </span>
          )}
        </div>
      )}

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

          <select
            className={`chip-select${manualRecurrence !== 'none' ? ' active' : ''}`}
            value={manualRecurrence}
            onChange={(e) => setManualRecurrence(e.target.value as RecurrenceFrequency)}
            title="重复周期"
          >
            {RECURRENCE_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.value === 'none' ? '不重复' : `重复：${p.shortLabel}`}
              </option>
            ))}
          </select>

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
