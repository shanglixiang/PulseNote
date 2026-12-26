import React, { useEffect, useMemo, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Calendar, Check, ExternalLink, Plus, Power, RefreshCw, Repeat, RotateCcw, X } from 'lucide-react';
import { PRIORITY_META, PriorityLevel } from '../shared/types';
import { dayKey, weekKey } from '../shared/dateHelpers';
import {
  describeQuickSchedule,
  parseQuickCapture,
  resolveQuickSchedule
} from '../shared/nlpDate';
import { recurrenceSummaryText } from '../shared/recurrence';
import {
  filterTrayPendingTodos,
  resolveTrayQuickAddDefaults,
  TrayPriorityFilter,
  TrayScopeFilter
} from '../shared/trayFilter';
import { hexToRgba, resolveTodoTintColor } from '../shared/tint';
import { useApp } from '../store/AppContext';
import { DeadlineBadge } from '../components/Badges';

export const TrayPopoverApp: React.FC = () => {
  const {
    clockNow,
    activeTodos,
    activeTags,
    yesterdayUnfinishedTodos,
    sortTodosForDashboard,
    addTodo,
    toggleTodoCompletion,
    carryOverYesterdayTodos,
    triggerWebDAVSync,
    isSyncing,
    toastMessage,
    showToast,
    quitAppSafely,
    settings
  } = useApp();

  useEffect(() => {
    document.documentElement.classList.add('transparent-mode');
    document.body.classList.add('transparent-mode');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void getCurrentWindow().hide().catch(() => {});
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.documentElement.classList.remove('transparent-mode');
      document.body.classList.remove('transparent-mode');
    };
  }, []);

  const [title, setTitle] = useState('');
  const [scopeFilter, setScopeFilter] = useState<TrayScopeFilter>('all');
  const [priorityFilter, setPriorityFilter] = useState<TrayPriorityFilter>('all');
  const [ignoreParsedDate, setIgnoreParsedDate] = useState(false);

  useEffect(() => {
    if (!title.trim() && ignoreParsedDate) {
      setIgnoreParsedDate(false);
    }
  }, [title, ignoreParsedDate]);

  const liveParsed = useMemo(() => {
    const { priority } = resolveTrayQuickAddDefaults(scopeFilter, priorityFilter);
    return parseQuickCapture(title, priority, {
      now: clockNow,
      disableDate: ignoreParsedDate
    });
  }, [title, scopeFilter, priorityFilter, clockNow, ignoreParsedDate]);

  const schedulePreview = useMemo(() => {
    if (!liveParsed.dateResult) return null;
    return describeQuickSchedule(liveParsed.dateResult, clockNow);
  }, [liveParsed, clockNow]);

  const todayStr = dayKey(clockNow);
  const currentWk = weekKey(clockNow);
  const isFiltered = scopeFilter !== 'all' || priorityFilter !== 'all';

  const allPendingList = useMemo(() => {
    return sortTodosForDashboard(filterTrayPendingTodos(activeTodos, 'all', 'all', clockNow), clockNow);
  }, [activeTodos, todayStr, currentWk, clockNow, sortTodosForDashboard]);

  const pendingList = useMemo(() => {
    return sortTodosForDashboard(
      filterTrayPendingTodos(activeTodos, scopeFilter, priorityFilter, clockNow),
      clockNow
    );
  }, [activeTodos, todayStr, currentWk, clockNow, scopeFilter, priorityFilter, sortTodosForDashboard]);

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const now = new Date();
    const { scope, priority } = resolveTrayQuickAddDefaults(scopeFilter, priorityFilter);
    const parsed = parseQuickCapture(title, priority, { now, disableDate: ignoreParsedDate });
    if (!parsed.title) return;

    const schedule =
      parsed.hasSchedule && parsed.dateResult
        ? resolveQuickSchedule(parsed.dateResult, now)
        : { targetDate: now, dueDate: null, exactRemindAt: null };
    const effectiveTargetDate = scope === 'weekly' ? now : schedule.targetDate;
    const dueDate = schedule.dueDate;

    let reminder = null;
    if (schedule.exactRemindAt && schedule.exactRemindAt.getTime() > now.getTime()) {
      reminder = {
        isEnabled: true,
        remindAt: schedule.exactRemindAt.toISOString(),
        repeatRule: 'none' as const,
        useStrongAlert: true,
        snoozedUntil: null,
        lastTriggeredAt: null
      };
    } else if (dueDate && dueDate.getTime() > now.getTime()) {
      const msUntilDue = dueDate.getTime() - now.getTime();
      const remindMs =
        msUntilDue > 35 * 60_000
          ? dueDate.getTime() - 30 * 60_000
          : msUntilDue > 10 * 60_000
            ? dueDate.getTime() - 5 * 60_000
            : dueDate.getTime();
      reminder = {
        isEnabled: true,
        remindAt: new Date(Math.max(now.getTime() + 60_000, remindMs)).toISOString(),
        repeatRule: 'none' as const,
        useStrongAlert: parsed.priority >= 2 || settings.importantDefaultStrongAlert,
        snoozedUntil: null,
        lastTriggeredAt: null
      };
    }

    addTodo({
      title: parsed.title,
      scope,
      targetDate: effectiveTargetDate,
      priority: parsed.priority,
      tags: parsed.tags,
      dueDate,
      reminder,
      recurrence: parsed.recurrence
    });

    if (scope === 'daily' && dayKey(effectiveTargetDate) !== dayKey(now)) {
      showToast(`已添加到 ${dayKey(effectiveTargetDate)}：${parsed.title}`);
    }
    setTitle('');
    setIgnoreParsedDate(false);
  };

  const resetFilters = () => {
    setScopeFilter('all');
    setPriorityFilter('all');
  };

  const inputPlaceholder =
    scopeFilter === 'daily'
      ? '快速记今日待办（支持 明天3点 #标签 !紧急）...'
      : scopeFilter === 'weekly'
        ? '快速记本周重点（支持 周五前 #标签 !紧急）...'
        : '快速记待办（支持 明天下午3点 #标签 !紧急）...';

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
                {isFiltered
                  ? `筛选 ${pendingList.length} / ${allPendingList.length} 项`
                  : `待处理 ${allPendingList.length} 项`}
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

      {/* Quick input & linked filter */}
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
            placeholder={inputPlaceholder}
            style={{ fontSize: 12.5 }}
          />
          <button type="submit" className="btn btn-primary btn-icon" disabled={!title.trim()}>
            <Plus size={15} />
          </button>
        </div>
        {((schedulePreview && liveParsed.dateResult) || liveParsed.recurrence) && (
          <div className="nlp-preview-row" style={{ marginTop: 0 }}>
            {liveParsed.recurrence && (
              <span className="nlp-chip nlp-chip-recurrence">
                <Repeat size={11} />
                <span>重复：{recurrenceSummaryText(liveParsed.recurrence)}</span>
                <button
                  type="button"
                  className="nlp-chip-close"
                  onClick={() => setIgnoreParsedDate(true)}
                  title="忽略识别的重复与时间"
                >
                  <X size={10} />
                </button>
              </span>
            )}
            {schedulePreview && liveParsed.dateResult && (
              <span className="nlp-chip">
                <Calendar size={11} />
                <span>{schedulePreview}</span>
                <button
                  type="button"
                  className="nlp-chip-close"
                  onClick={() => setIgnoreParsedDate(true)}
                  title="忽略识别的时间"
                >
                  <X size={10} />
                </button>
              </span>
            )}
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <select
            className={`chip-select${scopeFilter !== 'all' ? ' active' : ''}`}
            value={scopeFilter}
            aria-label="按分类筛选"
            onChange={(e) => setScopeFilter(e.target.value as TrayScopeFilter)}
          >
            <option value="all">全部待办</option>
            <option value="daily">今日待办</option>
            <option value="weekly">本周重点</option>
          </select>
          <select
            className={`chip-select${priorityFilter !== 'all' ? ' active' : ''}`}
            value={priorityFilter === 'all' ? 'all' : String(priorityFilter)}
            aria-label="按优先级筛选"
            onChange={(e) =>
              setPriorityFilter(
                e.target.value === 'all' ? 'all' : (Number(e.target.value) as PriorityLevel)
              )
            }
          >
            <option value="all">全部优先级</option>
            {([0, 1, 2, 3] as PriorityLevel[]).map((p) => (
              <option key={p} value={p}>
                {PRIORITY_META[p].title}
              </option>
            ))}
          </select>
          {isFiltered && (
            <button
              type="button"
              className="chip-btn"
              onClick={resetFilters}
              title="重置筛选条件"
              style={{ marginLeft: 'auto', padding: '0 7px' }}
            >
              <RotateCcw size={11} /> 重置
            </button>
          )}
        </div>
      </form>

      {/* Pending checklist */}
      <div style={{ flex: 1, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {yesterdayUnfinishedTodos.length > 0 && scopeFilter !== 'weekly' && (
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
            <div>{isFiltered ? '当前筛选条件下暂无待办' : '待办已全部清空 🎉'}</div>
            {isFiltered && allPendingList.length > 0 && (
              <button type="button" className="chip-btn" onClick={resetFilters}>
                查看全部待办（{allPendingList.length}）
              </button>
            )}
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
                    style={
                      {
                        '--check-color': tintHex || PRIORITY_META[item.priority].colorHex
                      } as React.CSSProperties
                    }
                  >
                    {item.isCompleted && <Check size={10} strokeWidth={3} />}
                  </span>
                </button>
                <div className="todo-body">
                  <div className="todo-title" style={{ fontSize: 12.5 }}>
                    {item.title}
                  </div>
                  {(item.dueDate || item.scope === 'weekly') && (
                    <div className="todo-meta" style={{ marginTop: 3 }}>
                      {item.scope === 'weekly' && (
                        <span
                          className="badge"
                          style={{
                            background: 'var(--bg-pill)',
                            color: 'var(--text-secondary)',
                            fontSize: 10
                          }}
                        >
                          周重点
                        </span>
                      )}
                      <DeadlineBadge item={item} reference={clockNow} />
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {toastMessage && <div className="tray-toast">{toastMessage}</div>}

      {/* Footer */}
      <div className="tray-footer">
        {settings.webDAVEnabled ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={isSyncing}
            onClick={() => void triggerWebDAVSync(false)}
          >
            <RefreshCw size={12} /> {isSyncing ? '同步中...' : '同步云端'}
          </button>
        ) : (
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>轻笺后台运行中</span>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ color: '#ef4444' }}
          onClick={() => void quitAppSafely()}
        >
          <Power size={12} /> 退出
        </button>
      </div>
      </div>
    </div>
  );
};
