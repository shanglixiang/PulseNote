import React, { useEffect, useState } from 'react';
import { BellRing, Check, Clock, Sparkles, Sun, X } from 'lucide-react';
import { PRIORITY_META, ReminderAlertPayload } from '../shared/types';
import { getDeadlineSummaryText } from '../shared/dateHelpers';

export const FloatingAlertApp: React.FC<{ alertId: string }> = ({ alertId }) => {
  const [payload, setPayload] = useState<ReminderAlertPayload | null>(null);
  const [actionSent, setActionSent] = useState(false);

  useEffect(() => {
    document.documentElement.classList.add('transparent-mode');
    document.body.classList.add('transparent-mode');

    const applyThemeFromSettings = (appearanceMode: string, accentTheme: string) => {
      const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const resolved =
        appearanceMode === 'light' || appearanceMode === 'dark'
          ? appearanceMode
          : dark
          ? 'dark'
          : 'light';
      document.documentElement.setAttribute('data-theme', resolved);
      document.documentElement.setAttribute('data-accent', accentTheme || 'indigo');
    };

    applyThemeFromSettings('system', 'indigo');
    void window.pulseNote
      .loadWorkspace()
      .then((res) => {
        applyThemeFromSettings(res.settings.appearanceMode, res.settings.accentTheme);
      })
      .catch(() => {});

    void window.pulseNote.getPendingAlert(alertId).then((data) => {
      setPayload(data);
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void window.pulseNote.dismissFloatingAlert(alertId);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.documentElement.classList.remove('transparent-mode');
      document.body.classList.remove('transparent-mode');
    };
  }, [alertId]);

  if (!payload) return null;

  const dismiss = () => {
    if (actionSent) return;
    setActionSent(true);
    void window.pulseNote.dismissFloatingAlert(alertId);
  };

  const dispatchAction: typeof window.pulseNote.sendAlertAction = (action) => {
    if (actionSent) return Promise.resolve();
    setActionSent(true);
    return window.pulseNote.sendAlertAction(action);
  };

  if (payload.type === 'todo') {
    const todo = payload.todo;
    const pMeta = PRIORITY_META[todo.priority];
    const dueStr = getDeadlineSummaryText(todo);

    return (
      <div className="hud-shell">
        <div className="hud-card" style={{ borderColor: pMeta.colorHex }}>
          <div className="hud-drag-bar" data-tauri-drag-region>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <BellRing size={16} color={pMeta.colorHex} />
              <strong style={{ fontSize: 13.5, color: pMeta.colorHex }}>
                {pMeta.title}待办强提醒
              </strong>
              {dueStr && (
                <span className="badge" style={{ background: `${pMeta.colorHex}20`, color: pMeta.colorHex }}>
                  {dueStr}
                </span>
              )}
            </div>
            <button type="button" className="btn btn-ghost btn-icon" onClick={dismiss}>
              <X size={15} />
            </button>
          </div>

          <div style={{ flex: 1, overflow: 'hidden' }}>
            <div style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.4 }}>{todo.title}</div>
            {todo.notes && (
              <div
                style={{
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                  marginTop: 4,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical'
                }}
              >
                {todo.notes}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={actionSent}
              onClick={() =>
                void dispatchAction({
                  alertId,
                  kind: 'completeTodo',
                  todoId: todo.id
                })
              }
            >
              <Check size={13} /> 标记完成
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={actionSent}
              onClick={() =>
                void dispatchAction({
                  alertId,
                  kind: 'snoozeTodo',
                  todoId: todo.id,
                  minutes: 15
                })
              }
            >
              <Clock size={12} /> 15分后
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={actionSent}
              onClick={() =>
                void dispatchAction({
                  alertId,
                  kind: 'snoozeTodo',
                  todoId: todo.id,
                  minutes: 60
                })
              }
            >
              1小时后
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={actionSent}
              onClick={() =>
                void dispatchAction({
                  alertId,
                  kind: 'openMain',
                  todoId: todo.id
                })
              }
            >
              查看详情
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (payload.type === 'morningBriefing') {
    return (
      <div className="hud-shell">
        <div className="hud-card" style={{ borderColor: '#f59e0b' }}>
          <div className="hud-drag-bar" data-tauri-drag-region>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Sun size={16} color="#f59e0b" />
              <strong style={{ fontSize: 14 }}>早安 · 轻笺每日待办简报</strong>
            </div>
            <button type="button" className="btn btn-ghost btn-icon" onClick={dismiss}>
              <X size={15} />
            </button>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <span className="badge" style={{ background: 'rgba(245,158,11,0.18)', color: '#f59e0b' }}>
              昨日未完成 {payload.yesterdayUnfinished.length}
            </span>
            <span className="badge" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              今日待办 {payload.todayTodos.length}
            </span>
            <span className="badge" style={{ background: 'rgba(239,68,68,0.16)', color: '#ef4444' }}>
              重要跟进 {payload.importantCount}
            </span>
          </div>

          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              fontSize: 12.5
            }}
          >
            {[...payload.yesterdayUnfinished, ...payload.todayTodos].slice(0, 5).map((item) => (
              <div
                key={item.id}
                style={{
                  padding: '5px 8px',
                  borderRadius: 6,
                  background: 'var(--bg-input)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}
              >
                • {item.title}
              </div>
            ))}
            {payload.yesterdayUnfinished.length === 0 && payload.todayTodos.length === 0 && (
              <div style={{ color: 'var(--text-muted)', padding: '8px 0' }}>
                今天暂时没有积压的日待办，去开启新的一天吧！
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            {payload.yesterdayUnfinished.length > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ background: '#f59e0b', color: '#fff', border: 'none' }}
                disabled={actionSent}
                onClick={() => void dispatchAction({ alertId, kind: 'carryOverYesterday' })}
              >
                顺延昨日到今日
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={actionSent}
              onClick={() =>
                void dispatchAction({ alertId, kind: 'openMain', section: 'home' })
              }
            >
              打开首页处理
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={dismiss}>
              稍后
            </button>
          </div>
        </div>
      </div>
    );
  }

  // weeklySummaryPrompt
  return (
    <div className="hud-shell">
      <div className="hud-card" style={{ borderColor: '#10b981' }}>
        <div className="hud-drag-bar" data-tauri-drag-region>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Sparkles size={16} color="#10b981" />
            <strong style={{ fontSize: 14 }}>{payload.weekKey} 周总结时间到</strong>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={dismiss}>
            <X size={15} />
          </button>
        </div>

        <div style={{ flex: 1, fontSize: 13, color: 'var(--text-secondary)' }}>
          本周已累计完成 <strong>{payload.completedCount}</strong> 项工作任务，点击下方按钮即可自动聚合并生成本周 Markdown 周总结。
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={actionSent}
            onClick={() => void dispatchAction({ alertId, kind: 'generateWeeklySummary' })}
          >
            <Sparkles size={13} /> 一键生成周总结
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={dismiss}>
            稍后提醒
          </button>
        </div>
      </div>
    </div>
  );
};
