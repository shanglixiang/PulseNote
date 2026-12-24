import React, { useEffect, useMemo, useState } from 'react';
import { Check, ExternalLink, Plus, Power, RefreshCw } from 'lucide-react';
import { PRIORITY_META, PriorityLevel, TaskScope } from '../shared/types';
import { dayKey, isBeforeToday } from '../shared/dateHelpers';
import { hexToRgba, resolveTodoTintColor } from '../shared/tint';
import { useApp } from '../store/AppContext';

export const TrayPopoverApp: React.FC = () => {
  const {
    activeTodos,
    activeTags,
    yesterdayUnfinishedTodos,
    addTodo,
    toggleTodoCompletion,
    carryOverYesterdayTodos,
    triggerWebDAVSync,
    settings
  } = useApp();

  useEffect(() => {
    document.documentElement.classList.add('transparent-mode');
    document.body.classList.add('transparent-mode');
    return () => {
      document.documentElement.classList.remove('transparent-mode');
      document.body.classList.remove('transparent-mode');
    };
  }, []);

  const [title, setTitle] = useState('');
  const [scope, setScope] = useState<TaskScope>('daily');
  const [priority, setPriority] = useState<PriorityLevel>(1);

  const todayStr = dayKey(new Date());
  const pendingList = useMemo(
    () =>
      activeTodos
        .filter(
          (t) =>
            !t.isCompleted &&
            (t.scope === 'daily'
              ? dayKey(new Date(t.targetDate)) === todayStr || isBeforeToday(new Date(t.targetDate))
              : PRIORITY_META[t.priority].isImportant)
        )
        .sort((a, b) => b.priority - a.priority)
        .slice(0, 12),
    [activeTodos, todayStr]
  );

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    addTodo({ title: title.trim(), scope, targetDate: new Date(), priority });
    setTitle('');
  };

  return (
    <div className="tray-popover-wrap">
      <div className="tray-shell">
        <div className="tray-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div className="brand-logo" style={{ width: 26, height: 26, fontSize: 12.5, borderRadius: 8 }}>
              轻
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 13.5, lineHeight: 1.2 }}>轻笺速记</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 1 }}>
                待处理 {pendingList.length} 项
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void window.pulseNote.showMainWindow({ section: 'home' })}
          >
            <ExternalLink size={12} /> 主窗口
          </button>
        </div>

      {/* Quick input */}
      <form
        onSubmit={handleQuickAdd}
        style={{
          padding: '10px 12px',
          borderBottom: '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          gap: 7
        }}
      >
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="快速记一条今日/本周待办..."
            style={{ fontSize: 12.5 }}
          />
          <button type="submit" className="btn btn-primary btn-icon" disabled={!title.trim()}>
            <Plus size={15} />
          </button>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <select
            className="chip-select"
            value={scope}
            onChange={(e) => setScope(e.target.value as TaskScope)}
          >
            <option value="daily">今日待办</option>
            <option value="weekly">本周重点</option>
          </select>
          <select
            className="chip-select"
            value={priority}
            onChange={(e) => setPriority(Number(e.target.value) as PriorityLevel)}
          >
            {([0, 1, 2, 3] as PriorityLevel[]).map((p) => (
              <option key={p} value={p}>
                {PRIORITY_META[p].title}
              </option>
            ))}
          </select>
        </div>
      </form>

      {/* Pending checklist */}
      <div style={{ flex: 1, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {yesterdayUnfinishedTodos.length > 0 && (
          <div className="callout-banner" style={{ marginBottom: 4, padding: '7px 10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 11.5, color: '#f59e0b', fontWeight: 600 }}>
                昨日遗留 {yesterdayUnfinishedTodos.length} 项
              </span>
              <button
                type="button"
                className="btn btn-sm"
                style={{ height: 22, fontSize: 11, background: '#f59e0b', color: '#fff', border: 'none' }}
                onClick={carryOverYesterdayTodos}
              >
                顺延今日
              </button>
            </div>
          </div>
        )}

        {pendingList.length === 0 ? (
          <div className="empty-state" style={{ padding: 28 }}>
            今日待办已全部清空 🎉
          </div>
        ) : (
          pendingList.map((item) => {
            const tintHex = resolveTodoTintColor(item, activeTags, settings.todoRowTintMode);
            const rowStyle: React.CSSProperties = {
              padding: '8px 10px',
              ...(tintHex
                ? ({
                    '--row-tint-bg-light': hexToRgba(tintHex, 0.1),
                    '--row-tint-bg-light-hover': hexToRgba(tintHex, 0.16),
                    '--row-tint-bg-dark': hexToRgba(tintHex, 0.17),
                    '--row-tint-bg-dark-hover': hexToRgba(tintHex, 0.25),
                    '--row-tint-border': hexToRgba(tintHex, 0.36),
                    '--row-tint-stripe': tintHex
                  } as React.CSSProperties)
                : {})
            };
            return (
              <div
                key={item.id}
                className={`todo-row${tintHex ? ' tinted' : ''}`}
                style={rowStyle}
                onClick={() => void window.pulseNote.showMainWindow({ todoId: item.id })}
              >
                <button
                  type="button"
                  className="todo-check-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleTodoCompletion(item.id);
                  }}
                >
                  <span
                    className={`todo-check-circle${item.isCompleted ? ' checked' : ''}`}
                    style={{ '--check-color': PRIORITY_META[item.priority].colorHex } as React.CSSProperties}
                  >
                    {item.isCompleted && <Check size={10} strokeWidth={3} />}
                  </span>
                </button>
                <div className="todo-body">
                  <div className="todo-title" style={{ fontSize: 12.5 }}>
                    {item.title}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer */}
      <div className="tray-footer">
        {settings.webDAVEnabled ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void triggerWebDAVSync(false)}
          >
            <RefreshCw size={12} /> 同步云端
          </button>
        ) : (
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>轻笺后台运行中</span>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ color: '#ef4444' }}
          onClick={() => void window.pulseNote.quitApp()}
        >
          <Power size={12} /> 退出
        </button>
      </div>
      </div>
    </div>
  );
};
