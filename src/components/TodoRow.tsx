import React, { useState } from 'react';
import {
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  FileText,
  ListChecks,
  Pin,
  Play,
  Repeat,
  Timer,
  Trash2
} from 'lucide-react';
import { PRIORITY_META, TodoItem } from '../shared/types';
import { shortDateTime } from '../shared/dateHelpers';
import { formatFocusMinutes } from '../shared/focusEngine';
import { recurrenceSummaryText } from '../shared/recurrence';
import { getEffectiveReminderISO } from '../shared/reminderEngine';
import { hexToRgba, resolveTodoTintColor } from '../shared/tint';
import { useApp } from '../store/AppContext';
import { DeadlineBadge, PriorityBadge, TagPill } from './Badges';

interface TodoRowProps {
  item: TodoItem;
  showScopeBadge?: boolean;
  compact?: boolean;
  onSelect?: (id: string) => void;
}

export const TodoRow: React.FC<TodoRowProps> = React.memo(
  ({ item, showScopeBadge = false, compact = false, onSelect }) => {
    const {
      clockNow,
      selectedTodoId,
      setSelectedTodoId,
      toggleTodoCompletion,
      toggleTodoSubtask,
      updateTodo,
      deleteTodo,
      requestConfirm,
      activeTags,
      todoById,
      tagByName,
      settings,
      weeklyProgressFor,
      focusTimer,
      startFocusOnTodo
    } = useApp();

    const [subtasksExpanded, setSubtasksExpanded] = useState(false);

    const isSelected = selectedTodoId === item.id;
    const priorityMeta = PRIORITY_META[item.priority];

    const tintHex = resolveTodoTintColor(item, activeTags, settings.todoRowTintMode);

    const parentWeekly =
      item.scope === 'daily' && item.parentWeeklyTodoID
        ? todoById.get(item.parentWeeklyTodoID)
        : undefined;

    const weeklyProgress = item.scope === 'weekly' ? weeklyProgressFor(item.id) : null;
    const subtasks = item.subtasks ?? [];
    const subtaskCompletedCount = subtasks.filter((st) => st.isCompleted).length;
    const isFocusingThis =
      focusTimer.phase !== 'idle' &&
      focusTimer.phase !== 'shortBreak' &&
      focusTimer.phase !== 'longBreak' &&
      focusTimer.todoId === item.id;

    const hasMeta =
      !compact &&
      (item.priority >= 2 ||
        Boolean(item.dueDate) ||
        Boolean(item.reminder?.isEnabled) ||
        Boolean(item.recurrence) ||
        subtasks.length > 0 ||
        (item.focusMinutes ?? 0) > 0 ||
        isFocusingThis ||
        item.tags.length > 0 ||
        Boolean(parentWeekly) ||
        Boolean(weeklyProgress && weeklyProgress.total > 0) ||
        showScopeBadge ||
        item.notes.trim().length > 0 ||
        item.isPinned);

    const rowStyle: React.CSSProperties | undefined = tintHex
      ? ({
          '--row-tint-bg-light': hexToRgba(tintHex, 0.1),
          '--row-tint-bg-light-hover': hexToRgba(tintHex, 0.16),
          '--row-tint-bg-dark': hexToRgba(tintHex, 0.17),
          '--row-tint-bg-dark-hover': hexToRgba(tintHex, 0.25),
          '--row-tint-border': hexToRgba(tintHex, 0.36),
          '--row-tint-stripe': tintHex
        } as React.CSSProperties)
      : undefined;

    const handleRowClick = () => {
      if (onSelect) onSelect(item.id);
      else setSelectedTodoId(item.id);
    };

    const handleCheckClick = (e: React.MouseEvent) => {
      e.stopPropagation();
      toggleTodoCompletion(item.id);
    };

    const handleQuickRemind = (e: React.MouseEvent) => {
      e.stopPropagation();
      const target = new Date(Date.now() + 60 * 60_000).toISOString();
      const existingMs = item.reminder?.remindAt ? Date.parse(item.reminder.remindAt) : Number.NaN;
      const nextRemindAt =
        !Number.isNaN(existingMs) && existingMs > Date.now() ? item.reminder!.remindAt : target;
      updateTodo(item.id, {
        reminder: item.reminder?.isEnabled
          ? { ...item.reminder, isEnabled: false, snoozedUntil: null }
          : {
              isEnabled: true,
              remindAt: nextRemindAt,
              repeatRule: item.reminder?.repeatRule ?? 'none',
              useStrongAlert: true,
              snoozedUntil: null,
              lastTriggeredAt: null
            }
      });
    };

    return (
      <div
        className={`todo-row${tintHex ? ' tinted' : ''}${isSelected ? ' selected' : ''}${
          item.isCompleted ? ' completed' : ''
        }`}
        style={rowStyle}
        onClick={handleRowClick}
      >
        <button
          type="button"
          className="todo-check-btn"
          onClick={handleCheckClick}
          title={item.isCompleted ? '标为未完成' : '直接标记完成'}
          aria-label={item.isCompleted ? '标为未完成' : '直接标记完成'}
        >
          <span
            className={`todo-check-circle${item.isCompleted ? ' checked' : ''}`}
            style={{ '--check-color': tintHex || priorityMeta.colorHex } as React.CSSProperties}
          >
            {item.isCompleted && <Check size={11} strokeWidth={3} />}
          </span>
        </button>

        <div className="todo-body">
          <div className="todo-title-line">
            <span className="todo-title" title={item.title}>{item.title}</span>
          </div>

          {hasMeta && (
            <div className="todo-meta">
              {item.isPinned && (
                <span className="badge" style={{ background: 'rgba(245,158,11,0.18)', color: '#f59e0b' }}>
                  <Pin size={10} /> 置顶
                </span>
              )}
              {showScopeBadge && (
                <span className="badge" style={{ background: 'var(--bg-pill)', color: 'var(--text-secondary)' }}>
                  {item.scope === 'weekly' ? '周重点' : '日待办'}
                </span>
              )}
              <PriorityBadge priority={item.priority} compact />
              <DeadlineBadge item={item} reference={clockNow} />

              {item.reminder?.isEnabled && (
                <span
                  className="badge"
                  style={{ background: 'rgba(79, 109, 245, 0.16)', color: 'var(--accent)' }}
                >
                  <Bell size={10} />
                  {shortDateTime(
                    new Date(getEffectiveReminderISO(item.reminder) || item.reminder.remindAt),
                    clockNow
                  )}
                </span>
              )}

              {item.recurrence && (
                <span
                  className="badge"
                  style={{ background: 'rgba(139, 92, 246, 0.15)', color: '#8b5cf6' }}
                  title={`重复周期：${recurrenceSummaryText(item.recurrence)}`}
                >
                  <Repeat size={10} />
                  {recurrenceSummaryText(item.recurrence)}
                </span>
              )}

              {subtasks.length > 0 && (
                <button
                  type="button"
                  className="badge todo-subtask-pill"
                  style={{
                    background:
                      subtaskCompletedCount === subtasks.length
                        ? 'rgba(16, 185, 129, 0.16)'
                        : 'var(--bg-pill)',
                    color:
                      subtaskCompletedCount === subtasks.length
                        ? '#10b981'
                        : 'var(--text-secondary)'
                  }}
                  title={subtasksExpanded ? '收起子任务清单' : '展开子任务清单'}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSubtasksExpanded((v) => !v);
                  }}
                >
                  <ListChecks size={10} />
                  {subtaskCompletedCount}/{subtasks.length}
                  {subtasksExpanded ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                </button>
              )}

              {isFocusingThis && (
                <span
                  className="badge focus-live-pill"
                  style={{ background: 'rgba(244, 63, 94, 0.18)', color: '#f43f5e' }}
                >
                  <Timer size={10} /> 专注中
                </span>
              )}

              {!isFocusingThis && (item.focusMinutes ?? 0) > 0 && (
                <span
                  className="badge"
                  style={{ background: 'rgba(244, 63, 94, 0.12)', color: '#e11d48' }}
                  title={
                    item.pomodoroCount
                      ? `累计专注 ${formatFocusMinutes(item.focusMinutes!)}（${item.pomodoroCount} 个番茄）`
                      : `累计专注 ${formatFocusMinutes(item.focusMinutes!)}`
                  }
                >
                  <Timer size={10} />
                  {formatFocusMinutes(item.focusMinutes!, true)}
                </span>
              )}

              {parentWeekly && (
                <span
                  className="badge"
                  style={{ background: 'rgba(139, 92, 246, 0.16)', color: '#8b5cf6' }}
                  title={`所属周重点：${parentWeekly.title}`}
                >
                  <CornerDownRight size={10} />
                  {parentWeekly.title.length > 14
                    ? `${parentWeekly.title.slice(0, 14)}…`
                    : parentWeekly.title}
                </span>
              )}

              {weeklyProgress && weeklyProgress.total > 0 && (
                <span
                  className="badge"
                  style={{ background: 'rgba(16, 185, 129, 0.16)', color: '#10b981' }}
                >
                  已拆解 {weeklyProgress.completed}/{weeklyProgress.total} 步
                </span>
              )}

              {item.tags.map((tagName) => {
                const tagObj = tagByName.get(tagName);
                return <TagPill key={tagName} name={tagName} colorHex={tagObj?.colorHex} />;
              })}

              {item.notes.trim().length > 0 && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <FileText size={11} /> 备注
                </span>
              )}
            </div>
          )}

          {!compact && subtasksExpanded && subtasks.length > 0 && (
            <div className="todo-inline-subtasks" onClick={(e) => e.stopPropagation()}>
              {subtasks.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className={`todo-inline-subtask-item${st.isCompleted ? ' done' : ''}`}
                  onClick={() => toggleTodoSubtask(item.id, st.id)}
                >
                  <span className={`subtask-mini-box${st.isCompleted ? ' checked' : ''}`}>
                    {st.isCompleted && <Check size={9} strokeWidth={3} />}
                  </span>
                  <span className="todo-inline-subtask-title">{st.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Overlay quick actions — zero layout reflow on hover */}
        <div className="todo-hover-actions" onClick={(e) => e.stopPropagation()}>
          {!item.isCompleted && (
            <button
              type="button"
              className={`todo-action-btn${isFocusingThis ? ' active' : ''}`}
              title={isFocusingThis ? '正在专注此项' : '开启番茄专注'}
              onClick={() => startFocusOnTodo(item)}
            >
              <Play size={12.5} />
            </button>
          )}
          <button
            type="button"
            className={`todo-action-btn${item.isPinned ? ' active' : ''}`}
            title={item.isPinned ? '取消置顶' : '置顶'}
            onClick={() => updateTodo(item.id, { isPinned: !item.isPinned })}
          >
            <Pin size={13} />
          </button>
          <button
            type="button"
            className={`todo-action-btn${item.reminder?.isEnabled ? ' active' : ''}`}
            title={item.reminder?.isEnabled ? '关闭提醒' : '开启 1 小时后强提醒'}
            onClick={handleQuickRemind}
          >
            <Bell size={13} />
          </button>
          <button
            type="button"
            className="todo-action-btn danger"
            title="删除待办"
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
            <Trash2 size={13} />
          </button>
        </div>
      </div>
    );
  }
);
