import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Coffee,
  Maximize2,
  Pause,
  Play,
  SlidersHorizontal,
  Square,
  Timer,
  Trash2,
  X
} from 'lucide-react';
import {
  formatDurationClock,
  formatFocusMinutes
} from '../shared/focusEngine';
import { timeOnly } from '../shared/dateHelpers';
import { useApp } from '../store/AppContext';

const WORK_PRESET_MINUTES = [15, 25, 45, 60];

const PHASE_META: Record<
  'work' | 'shortBreak' | 'longBreak' | 'stopwatch',
  { label: string; colorHex: string }
> = {
  work: { label: '番茄专注', colorHex: '#f43f5e' },
  stopwatch: { label: '正计时专注', colorHex: '#4f6df5' },
  shortBreak: { label: '短休息', colorHex: '#10b981' },
  longBreak: { label: '长休息', colorHex: '#0ea5e9' }
};

export const FocusTimerStrip: React.FC<{ onOpenCockpit: () => void }> = ({ onOpenCockpit }) => {
  const {
    focusTimer,
    pauseFocusTimer,
    resumeFocusTimer,
    completeFocusSessionNow,
    discardFocusTimer,
    setSelectedTodoId,
    todoById
  } = useApp();

  if (focusTimer.phase === 'idle') return null;

  const meta = PHASE_META[focusTimer.phase];
  const isBreak = focusTimer.phase === 'shortBreak' || focusTimer.phase === 'longBreak';
  const isStopwatch = focusTimer.phase === 'stopwatch';

  const displaySeconds = isStopwatch
    ? focusTimer.elapsedSeconds
    : Math.max(0, focusTimer.targetSeconds - focusTimer.elapsedSeconds);
  const ratio = isStopwatch
    ? Math.min(1, (focusTimer.elapsedSeconds % 3600) / 3600)
    : focusTimer.targetSeconds > 0
      ? Math.min(1, focusTimer.elapsedSeconds / focusTimer.targetSeconds)
      : 0;

  const linkedTodo = focusTimer.todoId ? todoById.get(focusTimer.todoId) : undefined;
  const r = 9;
  const c = 2 * Math.PI * r;

  return (
    <div
      className={`focus-strip${focusTimer.isRunning ? ' running' : ' paused'}`}
      style={{ '--focus-color': meta.colorHex } as React.CSSProperties}
    >
      <div className="focus-strip-left">
        <svg width="24" height="24" viewBox="0 0 24 24" className="focus-strip-ring">
          <circle cx="12" cy="12" r={r} fill="none" stroke="var(--bg-pill)" strokeWidth="2.5" />
          <circle
            cx="12"
            cy="12"
            r={r}
            fill="none"
            stroke={meta.colorHex}
            strokeWidth="2.5"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - ratio)}
            strokeLinecap="round"
            transform="rotate(-90 12 12)"
          />
        </svg>

        <span className="focus-strip-clock">{formatDurationClock(displaySeconds)}</span>

        <span
          className="badge"
          style={{
            background: `${meta.colorHex}20`,
            color: meta.colorHex,
            fontWeight: 700
          }}
        >
          {isBreak ? <Coffee size={10.5} /> : <Timer size={10.5} />}
          {meta.label}
          {!focusTimer.isRunning ? ' · 已暂停' : ''}
        </span>

        {!isBreak && (
          <button
            type="button"
            className="focus-strip-task"
            onClick={() => {
              if (linkedTodo) setSelectedTodoId(linkedTodo.id);
              else onOpenCockpit();
            }}
            title={linkedTodo ? `查看待办：${linkedTodo.title}` : '点击打开专注面板'}
          >
            {linkedTodo ? linkedTodo.title : focusTimer.todoTitle}
          </button>
        )}
      </div>

      <div className="focus-strip-actions">
        {focusTimer.isRunning ? (
          <button type="button" className="btn btn-sm" onClick={pauseFocusTimer} title="暂停计时">
            <Pause size={12.5} /> 暂停
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={resumeFocusTimer}
            title="继续计时"
          >
            <Play size={12.5} /> 继续
          </button>
        )}

        <button
          type="button"
          className="btn btn-sm"
          onClick={completeFocusSessionNow}
          title={isBreak ? '跳过休息' : '提前结束并保存本次专注记录'}
        >
          <CheckCircle2 size={12.5} /> {isBreak ? '跳过休息' : '完成并记录'}
        </button>

        <button
          type="button"
          className="btn btn-ghost btn-icon"
          style={{ width: 26, height: 26 }}
          onClick={onOpenCockpit}
          title="展开专注仪表盘"
        >
          <Maximize2 size={13} />
        </button>

        <button
          type="button"
          className="btn btn-ghost btn-icon"
          style={{ width: 26, height: 26 }}
          onClick={discardFocusTimer}
          title="放弃本次计时（不计入记录）"
        >
          <X size={13.5} />
        </button>
      </div>
    </div>
  );
};

export const FocusCockpitModal: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose
}) => {
  const {
    settings,
    activeTodos,
    todoById,
    focusTimer,
    todayFocusSummary,
    startFocusOnTodo,
    startFocusBreak,
    pauseFocusTimer,
    resumeFocusTimer,
    completeFocusSessionNow,
    discardFocusTimer,
    bindFocusTodo,
    deleteFocusSession,
    openSettingsTab
  } = useApp();

  const [selectedMode, setSelectedMode] = useState<'pomodoro' | 'stopwatch'>('pomodoro');
  const [selectedMinutes, setSelectedMinutes] = useState<number>(
    settings.pomodoroWorkMinutes || 25
  );
  const [selectedTodoId, setSelectedTodoId] = useState<string>(focusTimer.todoId ?? '');

  const unfinishedTodos = useMemo(
    () =>
      activeTodos
        .filter((t) => !t.isCompleted)
        .sort((a, b) => b.priority - a.priority || a.targetDate.localeCompare(b.targetDate))
        .slice(0, 40),
    [activeTodos]
  );

  if (!open) return null;

  const isIdle = focusTimer.phase === 'idle';
  const isBreak = focusTimer.phase === 'shortBreak' || focusTimer.phase === 'longBreak';
  const isStopwatch = focusTimer.phase === 'stopwatch';

  const activeColor =
    focusTimer.phase === 'idle'
      ? selectedMode === 'stopwatch'
        ? '#4f6df5'
        : '#f43f5e'
      : PHASE_META[focusTimer.phase].colorHex;

  const displaySeconds = isIdle
    ? selectedMode === 'stopwatch'
      ? 0
      : selectedMinutes * 60
    : isStopwatch
      ? focusTimer.elapsedSeconds
      : Math.max(0, focusTimer.targetSeconds - focusTimer.elapsedSeconds);

  const progressRatio = isIdle
    ? 0
    : isStopwatch
      ? Math.min(1, (focusTimer.elapsedSeconds % 3600) / 3600)
      : focusTimer.targetSeconds > 0
        ? Math.min(1, focusTimer.elapsedSeconds / focusTimer.targetSeconds)
        : 0;

  const r = 74;
  const c = 2 * Math.PI * r;

  const handleStart = () => {
    const todo = selectedTodoId ? todoById.get(selectedTodoId) ?? null : null;
    startFocusOnTodo(todo, {
      mode: selectedMode,
      minutes: selectedMinutes
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-window"
        style={{ width: 'min(540px, 92vw)', height: 'min(640px, 88vh)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Timer size={16} color="#f43f5e" />
            <strong style={{ fontSize: 15 }}>番茄专注与耗时沉淀</strong>
            <span
              className="badge"
              style={{ background: 'rgba(244, 63, 94, 0.14)', color: '#f43f5e' }}
            >
              今日 {formatFocusMinutes(todayFocusSummary.totalMinutes)}
              {todayFocusSummary.pomodoroCount > 0 ? ` · ${todayFocusSummary.pomodoroCount} 番茄` : ''}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                onClose();
                openSettingsTab('reminders');
              }}
              title="配置默认番茄时长与休息间隔"
            >
              <SlidersHorizontal size={13} /> 时长设置
            </button>
            <button type="button" className="btn btn-ghost btn-icon" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="modal-pane" style={{ gap: 16 }}>
          {/* Mode selector when idle */}
          {isIdle && (
            <div style={{ display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div className="segmented">
                <button
                  type="button"
                  className={`segmented-btn${selectedMode === 'pomodoro' ? ' active' : ''}`}
                  onClick={() => setSelectedMode('pomodoro')}
                >
                  🍅 番茄倒计时
                </button>
                <button
                  type="button"
                  className={`segmented-btn${selectedMode === 'stopwatch' ? ' active' : ''}`}
                  onClick={() => setSelectedMode('stopwatch')}
                >
                  ⏱ 正计时深潜
                </button>
              </div>

              <button
                type="button"
                className="btn btn-sm"
                onClick={() => startFocusBreak('shortBreak')}
              >
                <Coffee size={12.5} /> 短休 {settings.pomodoroShortBreakMinutes}m
              </button>
            </div>
          )}

          {/* Main Circular Clock */}
          <div className="focus-cockpit-clock-wrap">
            <svg width="176" height="176" viewBox="0 0 176 176">
              <circle cx="88" cy="88" r={r} fill="none" stroke="var(--bg-pill)" strokeWidth="8" />
              <circle
                cx="88"
                cy="88"
                r={r}
                fill="none"
                stroke={activeColor}
                strokeWidth="8"
                strokeDasharray={c}
                strokeDashoffset={c * (1 - progressRatio)}
                strokeLinecap="round"
                transform="rotate(-90 88 88)"
                style={{ transition: 'stroke-dashoffset 0.35s ease' }}
              />
            </svg>
            <div className="focus-cockpit-clock-center">
              <div className="focus-cockpit-time">{formatDurationClock(displaySeconds)}</div>
              <div className="focus-cockpit-phase" style={{ color: activeColor }}>
                {focusTimer.phase === 'idle'
                  ? selectedMode === 'pomodoro'
                    ? '准备专注'
                    : '自由正计时'
                  : `${PHASE_META[focusTimer.phase].label}${focusTimer.isRunning ? '' : ' · 已暂停'}`}
              </div>
              {focusTimer.completedPomodorosInCycle > 0 && (
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                  本轮已完成 {focusTimer.completedPomodorosInCycle} 个番茄
                </div>
              )}
            </div>
          </div>

          {/* Preset duration chips (Pomodoro idle) */}
          {isIdle && selectedMode === 'pomodoro' && (
            <div style={{ display: 'flex', justifyContent: 'center', gap: 6, flexWrap: 'wrap' }}>
              {WORK_PRESET_MINUTES.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  className={`chip-btn${selectedMinutes === mins ? ' active' : ''}`}
                  onClick={() => setSelectedMinutes(mins)}
                >
                  {mins} 分钟
                </button>
              ))}
              {!WORK_PRESET_MINUTES.includes(settings.pomodoroWorkMinutes) && (
                <button
                  type="button"
                  className={`chip-btn${selectedMinutes === settings.pomodoroWorkMinutes ? ' active' : ''}`}
                  onClick={() => setSelectedMinutes(settings.pomodoroWorkMinutes)}
                >
                  默认 {settings.pomodoroWorkMinutes} 分钟
                </button>
              )}
            </div>
          )}

          {/* Task Binding Selector */}
          {!isBreak && (
            <div className="field-group">
              <span className="field-label">关联待办事项（专注耗时将自动汇总到周报 / 月报）</span>
              <select
                className="select"
                value={isIdle ? selectedTodoId : focusTimer.todoId ?? ''}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedTodoId(id);
                  if (!isIdle) {
                    bindFocusTodo(id ? todoById.get(id) ?? null : null);
                  }
                }}
              >
                <option value="">自由专注（不绑定具体待办）</option>
                {unfinishedTodos.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.scope === 'weekly' ? '周重点' : '日待办'}] {t.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Action Controls */}
          <div style={{ display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
            {isIdle ? (
              <button
                type="button"
                className="btn btn-primary"
                style={{ minWidth: 148, justifyContent: 'center' }}
                onClick={handleStart}
              >
                <Play size={14} /> 开始专注
              </button>
            ) : (
              <>
                {focusTimer.isRunning ? (
                  <button type="button" className="btn" onClick={pauseFocusTimer}>
                    <Pause size={14} /> 暂停
                  </button>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={resumeFocusTimer}>
                    <Play size={14} /> 继续
                  </button>
                )}
                <button type="button" className="btn" onClick={completeFocusSessionNow}>
                  <CheckCircle2 size={14} /> {isBreak ? '结束休息' : '完成并记录'}
                </button>
                <button type="button" className="btn btn-danger" onClick={discardFocusTimer}>
                  <Square size={13} /> 放弃
                </button>
              </>
            )}
          </div>

          {/* Today's Completed Focus Sessions */}
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
            <div className="field-label" style={{ marginBottom: 8 }}>
              <span>今日专注记录（{todayFocusSummary.sessionCount}）</span>
              <span>共 {formatFocusMinutes(todayFocusSummary.totalMinutes)}</span>
            </div>

            {todayFocusSummary.sessions.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center', padding: '14px 0' }}>
                今天还没有专注记录，挑一项待办开始第一个番茄吧 🍅
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {todayFocusSummary.sessions.map((s) => (
                  <div key={s.id} className="focus-session-row">
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="focus-session-title">{s.todoTitle}</div>
                      <div className="focus-session-meta">
                        {timeOnly(new Date(s.startedAt))} ~ {timeOnly(new Date(s.endedAt))} ·{' '}
                        {s.mode === 'pomodoro' ? '🍅 番茄' : '⏱ 正计时'}
                        {s.tags.length > 0 ? ` · ${s.tags.map((t) => `#${t}`).join(' ')}` : ''}
                      </div>
                    </div>
                    <span
                      className="badge"
                      style={{ background: 'rgba(244, 63, 94, 0.14)', color: '#f43f5e' }}
                    >
                      {formatFocusMinutes(s.durationMinutes, true)}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      style={{ width: 24, height: 24, color: 'var(--text-muted)' }}
                      title="删除此条专注记录"
                      onClick={() => deleteFocusSession(s.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
