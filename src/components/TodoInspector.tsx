import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  Bell,
  CalendarClock,
  Check,
  CornerDownRight,
  ListChecks,
  Pin,
  Play,
  Plus,
  Repeat,
  Timer,
  Trash2,
  X
} from 'lucide-react';
import {
  PRIORITY_META,
  PriorityLevel,
  REPEAT_RULE_PRESETS,
  RecurrenceFrequency,
  RepeatRule,
  TaskScope
} from '../shared/types';
import { addingDays, dateAt, dayKey, shortDateTime, weekKey } from '../shared/dateHelpers';
import { formatFocusMinutes } from '../shared/focusEngine';
import { RECURRENCE_PRESETS, recurrenceSummaryText } from '../shared/recurrence';
import { getEffectiveReminderISO } from '../shared/reminderEngine';
import { useApp } from '../store/AppContext';
import { DeadlineBadge, TagPill } from './Badges';
import { DateTimePicker } from './DateTimePicker';
import { TagPicker } from './TagPicker';

export const TodoInspector: React.FC = () => {
  const {
    selectedTodoId,
    setSelectedTodoId,
    activeTodos,
    activeTags,
    toggleTodoCompletion,
    updateTodo,
    addTodoSubtask,
    toggleTodoSubtask,
    updateTodoSubtaskTitle,
    deleteTodoSubtask,
    deleteTodo,
    requestConfirm,
    addTodo,
    setDueDatePreReminder,
    previewTodoAlert,
    weeklyProgressFor,
    focusTimer,
    startFocusOnTodo
  } = useApp();

  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [newChecklistTitle, setNewChecklistTitle] = useState('');
  const titleAreaRef = useRef<HTMLTextAreaElement | null>(null);

  const item = selectedTodoId ? activeTodos.find((t) => t.id === selectedTodoId) : undefined;

  useLayoutEffect(() => {
    const el = titleAreaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(168, Math.max(38, el.scrollHeight))}px`;
  }, [item?.id, item?.title]);

  if (!item) return null;

  const sameWeekWeeklyTodos = activeTodos.filter(
    (t) =>
      t.scope === 'weekly' &&
      !t.isCompleted &&
      t.id !== item.id &&
      weekKey(new Date(t.targetDate)) === weekKey(new Date(item.targetDate))
  );

  const subProgress = item.scope === 'weekly' ? weeklyProgressFor(item.id) : null;
  const checklist = item.subtasks ?? [];
  const checklistDoneCount = checklist.filter((st) => st.isCompleted).length;
  const isFocusingThis =
    focusTimer.phase !== 'idle' &&
    focusTimer.phase !== 'shortBreak' &&
    focusTimer.phase !== 'longBreak' &&
    focusTimer.todoId === item.id;

  const handleAddChecklistStep = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newChecklistTitle.trim();
    if (!clean) return;
    addTodoSubtask(item.id, clean);
    setNewChecklistTitle('');
  };

  const handleRecurrenceFrequencyChange = (nextFreq: RecurrenceFrequency) => {
    if (nextFreq === 'none') {
      updateTodo(item.id, { recurrence: null, recurrenceNextId: null });
      return;
    }
    updateTodo(item.id, {
      recurrence: {
        frequency: nextFreq,
        interval: item.recurrence?.interval ?? 1,
        endDate: item.recurrence?.endDate ?? null,
        seriesId: item.recurrence?.seriesId ?? item.id
      }
    });
  };

  const setQuickDue = (d: Date | null) => {
    updateTodo(item.id, { dueDate: d ? d.toISOString() : null });
  };

  const handleToggleReminder = (enabled: boolean) => {
    if (!enabled) {
      updateTodo(item.id, {
        reminder: item.reminder ? { ...item.reminder, isEnabled: false, snoozedUntil: null } : null
      });
      return;
    }
    const defaultTime = item.dueDate
      ? new Date(Math.max(Date.now() + 60_000, Date.parse(item.dueDate) - 30 * 60_000))
      : new Date(Date.now() + 60 * 60_000);
    const existingMs = item.reminder?.remindAt ? Date.parse(item.reminder.remindAt) : Number.NaN;
    const nextRemindAt =
      !Number.isNaN(existingMs) && existingMs > Date.now()
        ? item.reminder!.remindAt
        : defaultTime.toISOString();
    updateTodo(item.id, {
      reminder: {
        isEnabled: true,
        remindAt: nextRemindAt,
        repeatRule: item.reminder?.repeatRule ?? 'none',
        useStrongAlert: item.reminder?.useStrongAlert ?? true,
        snoozedUntil: null,
        lastTriggeredAt: null
      }
    });
  };

  const handleAddChildStep = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newSubtaskTitle.trim();
    if (!clean) return;
    addTodo({
      title: clean,
      scope: 'daily',
      targetDate: new Date(),
      priority: item.priority,
      tags: item.tags,
      parentWeeklyTodoID: item.id
    });
    setNewSubtaskTitle('');
  };

  return (
    <aside className="inspector">
      <div className="inspector-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className={`btn btn-sm${item.isCompleted ? ' btn-primary' : ''}`}
            onClick={() => toggleTodoCompletion(item.id)}
          >
            <Check size={13} />
            {item.isCompleted ? '已完成' : '标记完成'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            title={item.isPinned ? '取消置顶' : '置顶'}
            onClick={() => updateTodo(item.id, { isPinned: !item.isPinned })}
            style={{ color: item.isPinned ? '#f59e0b' : undefined }}
          >
            <Pin size={13} />
          </button>
          {!item.isCompleted && (
            <button
              type="button"
              className={`btn btn-sm${isFocusingThis ? ' btn-primary' : ''}`}
              title="开启番茄专注计时"
              onClick={() => startFocusOnTodo(item)}
            >
              {isFocusingThis ? <Timer size={13} /> : <Play size={12.5} />}
              {isFocusingThis ? '专注中' : '专注'}
            </button>
          )}
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={() => setSelectedTodoId(null)}
          title="关闭详情面板"
        >
          <X size={16} />
        </button>
      </div>

      <div className="inspector-scroll">
        {/* Title & Notes */}
        <div className="field-group">
          <span className="field-label">事项标题</span>
          <textarea
            ref={titleAreaRef}
            rows={1}
            className="textarea inspector-title-input"
            value={item.title}
            placeholder="输入待办事项标题..."
            onChange={(e) => updateTodo(item.id, { title: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
          />
        </div>

        <div className="field-group">
          <span className="field-label">补充说明 / 跟进记录</span>
          <textarea
            className="textarea"
            value={item.notes}
            placeholder="记录上下文、关键链接或阻塞点..."
            onChange={(e) => updateTodo(item.id, { notes: e.target.value })}
          />
        </div>

        {/* Focus Time Summary Strip */}
        {(item.focusMinutes ?? 0) > 0 && (
          <div className="inspector-focus-summary">
            <Timer size={13.5} color="#f43f5e" />
            <span>
              已专注 <strong>{formatFocusMinutes(item.focusMinutes!)}</strong>
              {(item.pomodoroCount ?? 0) > 0 ? ` · ${item.pomodoroCount} 个番茄` : ''}
            </span>
          </div>
        )}

        {/* Inline Checklist Subtasks (available for both Daily & Weekly tasks) */}
        <div
          className="field-group"
          style={{
            padding: 11,
            borderRadius: 10,
            background: 'var(--bg-card)',
            border: '1px solid var(--border)'
          }}
        >
          <span className="field-label">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <ListChecks size={13} /> 子任务清单
            </span>
            {checklist.length > 0 && (
              <span>
                {checklistDoneCount}/{checklist.length}
              </span>
            )}
          </span>

          {checklist.length > 0 && (
            <>
              <div className="progress-track" style={{ height: 4, marginBottom: 4 }}>
                <div
                  className="progress-fill"
                  style={{
                    width: `${Math.round((checklistDoneCount / checklist.length) * 100)}%`,
                    background: checklistDoneCount === checklist.length ? '#10b981' : 'var(--accent)'
                  }}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {checklist.map((st) => (
                  <div key={st.id} className="inspector-subtask-row">
                    <button
                      type="button"
                      className="todo-check-btn"
                      onClick={() => toggleTodoSubtask(item.id, st.id)}
                      aria-label={st.isCompleted ? '取消勾选子步骤' : '完成子步骤'}
                    >
                      <span className={`subtask-mini-box${st.isCompleted ? ' checked' : ''}`}>
                        {st.isCompleted && <Check size={9} strokeWidth={3} />}
                      </span>
                    </button>
                    <input
                      className={`inspector-subtask-input${st.isCompleted ? ' done' : ''}`}
                      value={st.title}
                      onChange={(e) => updateTodoSubtaskTitle(item.id, st.id, e.target.value)}
                    />
                    <button
                      type="button"
                      className="inspector-subtask-del"
                      title="移除子步骤"
                      onClick={() => deleteTodoSubtask(item.id, st.id)}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
              {checklistDoneCount === checklist.length && !item.isCompleted && (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{
                    marginTop: 4,
                    background: 'rgba(16, 185, 129, 0.14)',
                    borderColor: 'rgba(16, 185, 129, 0.4)',
                    color: '#10b981'
                  }}
                  onClick={() => toggleTodoCompletion(item.id)}
                >
                  <Check size={12} /> 全部步骤已完成，标记主任务完成
                </button>
              )}
            </>
          )}

          <form onSubmit={handleAddChecklistStep} style={{ display: 'flex', gap: 6, marginTop: 2 }}>
            <input
              className="input"
              placeholder="添加子步骤，回车新增..."
              value={newChecklistTitle}
              onChange={(e) => setNewChecklistTitle(e.target.value)}
              style={{ fontSize: 12 }}
            />
            <button type="submit" className="btn btn-sm" disabled={!newChecklistTitle.trim()}>
              <Plus size={12} /> 添加
            </button>
          </form>
        </div>

        {/* Scope & Target Date */}
        <div className="field-group">
          <span className="field-label">层级与归属日期</span>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <select
              className="select"
              value={item.scope}
              onChange={(e) => {
                const nextScope = e.target.value as TaskScope;
                updateTodo(item.id, {
                  scope: nextScope,
                  parentWeeklyTodoID: nextScope === 'weekly' ? null : item.parentWeeklyTodoID
                });
              }}
            >
              <option value="daily">今日 / 日待办</option>
              <option value="weekly">本周重点 / 大方向</option>
            </select>
            <DateTimePicker
              value={new Date(item.targetDate)}
              onChange={(d) => {
                if (d) updateTodo(item.id, { targetDate: d.toISOString() });
              }}
              mode="date"
              allowClear={false}
              placeholder="归属日期"
            />
          </div>
        </div>

        {/* Priority */}
        <div className="field-group">
          <span className="field-label">重要程度</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
            {([0, 1, 2, 3] as PriorityLevel[]).map((p) => {
              const m = PRIORITY_META[p];
              const active = item.priority === p;
              return (
                <button
                  key={p}
                  type="button"
                  className="btn btn-sm"
                  style={{
                    background: active ? `${m.colorHex}26` : 'var(--bg-input)',
                    borderColor: active ? m.colorHex : 'var(--border)',
                    color: active ? m.colorHex : 'var(--text-secondary)',
                    fontWeight: active ? 700 : 500
                  }}
                  onClick={() => updateTodo(item.id, { priority: p })}
                >
                  {m.title}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tags (crisp single-line header + non-wrapping picker button) */}
        <div className="field-group">
          <div className="field-label" style={{ gap: 8 }}>
            <span style={{ whiteSpace: 'nowrap' }}>标签</span>
            <TagPicker
              selectedTags={item.tags}
              onChange={(nextTags) => updateTodo(item.id, { tags: nextTags })}
              buttonLabel="选择标签"
            />
          </div>
          {item.tags.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {item.tags.map((name) => {
                const tObj = activeTags.find((x) => x.name === name);
                return (
                  <TagPill
                    key={name}
                    name={name}
                    colorHex={tObj?.colorHex}
                    onRemove={() =>
                      updateTodo(item.id, { tags: item.tags.filter((x) => x !== name) })
                    }
                  />
                );
              })}
            </div>
          ) : (
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              绑定彩色标签后将自动渲染整条待办卡片底色（如标红突出重要项）
            </div>
          )}
        </div>

        {/* Parent Weekly Link (for Daily tasks) */}
        {item.scope === 'daily' && (
          <div className="field-group">
            <span className="field-label">关联本周大方向（可选）</span>
            <select
              className="select"
              value={item.parentWeeklyTodoID ?? ''}
              onChange={(e) =>
                updateTodo(item.id, { parentWeeklyTodoID: e.target.value || null })
              }
            >
              <option value="">独立今日事项（不关联周重点）</option>
              {sameWeekWeeklyTodos.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Linked Daily Sub-steps (for Weekly tasks) */}
        {item.scope === 'weekly' && subProgress && (
          <div className="field-group">
            <span className="field-label">
              <span>拆解的每日落地步骤</span>
              <span>
                {subProgress.completed}/{subProgress.total}
              </span>
            </span>
            {subProgress.children.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {subProgress.children.map((child) => (
                  <div
                    key={child.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '6px 8px',
                      borderRadius: 7,
                      background: 'var(--bg-input)',
                      fontSize: 12.5
                    }}
                  >
                    <button
                      type="button"
                      className="todo-check-btn"
                      onClick={() => toggleTodoCompletion(child.id)}
                    >
                      <span className={`todo-check-circle${child.isCompleted ? ' checked' : ''}`}>
                        {child.isCompleted && <Check size={10} strokeWidth={3} />}
                      </span>
                    </button>
                    <span
                      style={{
                        flex: 1,
                        textDecoration: child.isCompleted ? 'line-through' : 'none',
                        color: child.isCompleted ? 'var(--text-muted)' : 'var(--text-primary)'
                      }}
                    >
                      {child.title}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <form onSubmit={handleAddChildStep} style={{ display: 'flex', gap: 6 }}>
              <input
                className="input"
                placeholder="拆解一条今日落地子待办..."
                value={newSubtaskTitle}
                onChange={(e) => setNewSubtaskTitle(e.target.value)}
                style={{ fontSize: 12 }}
              />
              <button type="submit" className="btn btn-sm" disabled={!newSubtaskTitle.trim()}>
                <CornerDownRight size={12} /> 拆解
              </button>
            </form>
          </div>
        )}

        {/* Recurring Schedule Section */}
        <div
          className="field-group"
          style={{
            padding: 11,
            borderRadius: 10,
            background: 'var(--bg-card)',
            border: '1px solid var(--border)'
          }}
        >
          <span className="field-label">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Repeat size={13} /> 重复周期
            </span>
            {item.recurrence && (
              <span
                className="badge"
                style={{ background: 'rgba(139, 92, 246, 0.16)', color: '#8b5cf6' }}
              >
                {recurrenceSummaryText(item.recurrence)}
              </span>
            )}
          </span>

          <select
            className="select"
            value={item.recurrence?.frequency ?? 'none'}
            onChange={(e) =>
              handleRecurrenceFrequencyChange(e.target.value as RecurrenceFrequency)
            }
          >
            {RECURRENCE_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>

          {item.recurrence && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                <span style={{ color: 'var(--text-secondary)' }}>重复间隔：每</span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  className="input"
                  style={{ width: 64, textAlign: 'center', padding: '4px 6px' }}
                  value={item.recurrence.interval}
                  onChange={(e) => {
                    const n = Math.min(30, Math.max(1, Math.round(Number(e.target.value) || 1)));
                    updateTodo(item.id, {
                      recurrence: { ...item.recurrence!, interval: n }
                    });
                  }}
                />
                <span style={{ color: 'var(--text-secondary)' }}>
                  {item.recurrence.frequency === 'daily'
                    ? '天'
                    : item.recurrence.frequency === 'weekdays'
                      ? '个工作日'
                      : item.recurrence.frequency === 'weekly'
                        ? '周'
                        : '个月'}
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  结束重复日期（留空则持续循环）
                </span>
                <DateTimePicker
                  value={item.recurrence.endDate ? new Date(item.recurrence.endDate) : null}
                  onChange={(d) =>
                    updateTodo(item.id, {
                      recurrence: {
                        ...item.recurrence!,
                        endDate: d ? dayKey(d) : null
                      }
                    })
                  }
                  mode="date"
                  placeholder="永不结束（可选结束日期）"
                />
              </div>

              <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                勾选完成后会自动生成下一期重复待办，并同步顺延截止时间与提醒、重置子任务清单。
              </div>
            </>
          )}
        </div>

        {/* Deadline Section */}
        <div
          className="field-group"
          style={{
            padding: 11,
            borderRadius: 10,
            background: 'var(--bg-card)',
            border: '1px solid var(--border)'
          }}
        >
          <span className="field-label">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <CalendarClock size={13} /> 截止时间
            </span>
            {item.dueDate && (
              <button
                type="button"
                style={{ fontSize: 11, color: '#ef4444' }}
                onClick={() => setQuickDue(null)}
              >
                清除
              </button>
            )}
          </span>

          {item.dueDate && (
            <div style={{ marginBottom: 4 }}>
              <DeadlineBadge item={item} />
            </div>
          )}

          <DateTimePicker
            value={item.dueDate ? new Date(item.dueDate) : null}
            onChange={(d) => setQuickDue(d)}
            mode="datetime"
            placeholder="设置截止日期与时间"
          />

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
            <button
              type="button"
              className="chip-btn"
              onClick={() => setQuickDue(dateAt(18, 0, new Date()))}
            >
              今天 18:00
            </button>
            <button
              type="button"
              className="chip-btn"
              onClick={() => setQuickDue(dateAt(18, 0, addingDays(1, new Date())))}
            >
              明天 18:00
            </button>
            <button
              type="button"
              className="chip-btn"
              onClick={() => setQuickDue(new Date(Date.now() + 2 * 3600_000))}
            >
              2 小时后
            </button>
          </div>

          {item.dueDate && (
            <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
              <button
                type="button"
                className="btn btn-sm"
                style={{ flex: 1 }}
                onClick={() => setDueDatePreReminder(item.id, 30)}
              >
                截止前 30 分提醒
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ flex: 1 }}
                onClick={() => setDueDatePreReminder(item.id, 60)}
              >
                截止前 1 小时提醒
              </button>
            </div>
          )}
        </div>

        {/* Custom Reminder Section */}
        <div
          className="field-group"
          style={{
            padding: 11,
            borderRadius: 10,
            background: 'var(--bg-card)',
            border: '1px solid var(--border)'
          }}
        >
          <div className="switch-row">
            <span className="field-label" style={{ color: 'var(--text-primary)' }}>
              <Bell size={13} style={{ marginRight: 5 }} /> 自定义提醒
            </span>
            <button
              type="button"
              className={`switch${item.reminder?.isEnabled ? ' on' : ''}`}
              onClick={() => handleToggleReminder(!item.reminder?.isEnabled)}
            >
              <span className="switch-knob" />
            </button>
          </div>

          {item.reminder?.isEnabled && (() => {
            const effectiveISO = getEffectiveReminderISO(item.reminder);
            const effectiveDate = effectiveISO ? new Date(effectiveISO) : new Date(item.reminder.remindAt);
            const isTemporarilySnoozed = Boolean(item.reminder.snoozedUntil);
            return (
              <>
                <DateTimePicker
                  value={effectiveDate}
                  onChange={(d) => {
                    if (!d) return;
                    updateTodo(item.id, {
                      reminder: {
                        ...item.reminder!,
                        remindAt: d.toISOString(),
                        snoozedUntil: null,
                        lastTriggeredAt: null
                      }
                    });
                  }}
                  mode="datetime"
                  icon="clock"
                  allowClear={false}
                  placeholder="选择提醒时间"
                />

                {isTemporarilySnoozed && (
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    已临时推迟本次提醒（常规周期：{shortDateTime(new Date(item.reminder.remindAt))}）
                  </div>
                )}

                <select
                  className="select"
                  value={item.reminder.repeatRule}
                  onChange={(e) =>
                    updateTodo(item.id, {
                      reminder: { ...item.reminder!, repeatRule: e.target.value as RepeatRule }
                    })
                  }
                >
                  {REPEAT_RULE_PRESETS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.title}
                    </option>
                  ))}
                </select>

                <div className="switch-row" style={{ marginTop: 2 }}>
                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    桌面置顶强提醒弹窗
                  </span>
                  <button
                    type="button"
                    className={`switch${item.reminder.useStrongAlert ? ' on' : ''}`}
                    onClick={() =>
                      updateTodo(item.id, {
                        reminder: {
                          ...item.reminder!,
                          useStrongAlert: !item.reminder!.useStrongAlert
                        }
                      })
                    }
                  >
                    <span className="switch-knob" />
                  </button>
                </div>

                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => previewTodoAlert(item)}
                >
                  立即预览桌面弹窗效果
                </button>
              </>
            );
          })()}
        </div>

        {/* Delete */}
        <button
          type="button"
          className="btn btn-danger"
          style={{ marginTop: 8 }}
          onClick={async () => {
            const ok = await requestConfirm({
              title: '确认删除该待办？',
              description: `「${item.title}」将被移入回收站，可随时在回收站恢复。`,
              confirmLabel: '移入回收站',
              danger: true
            });
            if (ok) deleteTodo(item.id);
          }}
        >
          <Trash2 size={14} /> 删除该待办
        </button>
      </div>
    </aside>
  );
};
