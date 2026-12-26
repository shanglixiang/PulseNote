import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, FileText, GitCommitHorizontal, Sparkles, Sun, Timer } from 'lucide-react';
import { addingDays, chineseFullDate, dayKey, isSameDay, startOfDay } from '../shared/dateHelpers';
import { formatFocusMinutes } from '../shared/focusEngine';
import { generateDailyWorkSummary } from '../shared/summary';
import { useApp } from '../store/AppContext';
import { ProgressRing } from '../components/Badges';
import { QuickAddBar } from '../components/QuickAddBar';
import { TodoRow } from '../components/TodoRow';
import { MarkdownEditor } from '../components/MarkdownEditor';
import { GitTraceModal } from '../components/GitTraceModal';

export const TodayView: React.FC = () => {
  const {
    clockNow,
    selectedDay,
    setSelectedDay,
    activeTodos,
    yesterdayUnfinishedTodos,
    carryOverYesterdayTodos,
    sortTodosForDashboard,
    dayActivityFor,
    dailyLogFor,
    upsertDailyLog,
    todayFocusSummary,
    startFocusOnTodo,
    showToast
  } = useApp();

  const [showCompleted, setShowCompleted] = useState(true);
  const [gitModalOpen, setGitModalOpen] = useState(false);
  const today = startOfDay(clockNow);
  const isViewingToday = isSameDay(selectedDay, today);
  const dk = dayKey(selectedDay);

  const dayTodos = useMemo(
    () =>
      sortTodosForDashboard(
        activeTodos.filter((t) => t.scope === 'daily' && dayKey(new Date(t.targetDate)) === dk),
        clockNow
      ),
    [activeTodos, dk, clockNow, sortTodosForDashboard]
  );

  const pending = dayTodos.filter((t) => !t.isCompleted);
  const completed = dayTodos.filter((t) => t.isCompleted);
  const logContent = dailyLogFor(selectedDay)?.content ?? '';

  const handleAppendCompleted = () => {
    const allCompletedThatDay = dayActivityFor(selectedDay).completedTodos;
    let snippet = generateDailyWorkSummary(selectedDay, allCompletedThatDay);
    if (isViewingToday && todayFocusSummary.totalMinutes > 0) {
      const pomHint =
        todayFocusSummary.pomodoroCount > 0
          ? `（${todayFocusSummary.pomodoroCount} 个番茄，共 ${todayFocusSummary.sessionCount} 次）`
          : `（共 ${todayFocusSummary.sessionCount} 次）`;
      snippet += `\n- 🍅 今日深度专注：**${formatFocusMinutes(todayFocusSummary.totalMinutes)}**${pomHint}`;
    }
    const merged = logContent.trim() ? `${logContent.trim()}\n\n${snippet}` : snippet;
    upsertDailyLog(selectedDay, merged);
    showToast(
      allCompletedThatDay.length > 0
        ? `已将当日完成的 ${allCompletedThatDay.length} 项工作追加到工作记录`
        : '当日暂无已完成事项，已写入空白工作模板'
    );
  };

  return (
    <div className="main-content">
      <div className="view-header" data-tauri-drag-region>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <ProgressRing completed={completed.length} total={dayTodos.length} size={46} />
          <div>
            <h1 className="view-title">
              <Sun size={18} color="#f59e0b" />
              {isViewingToday ? '今日待办与工作' : chineseFullDate(selectedDay)}
            </h1>
            <div className="view-subtitle">
              {chineseFullDate(selectedDay)} · 已完成 {completed.length} / {dayTodos.length} 项
              {isViewingToday && todayFocusSummary.totalMinutes > 0
                ? ` · 今日已专注 ${formatFocusMinutes(todayFocusSummary.totalMinutes)}`
                : ''}
            </div>
          </div>
        </div>

        <div className="no-drag" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {isViewingToday && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => startFocusOnTodo(pending[0] ?? null)}
              title={pending[0] ? `开始专注：${pending[0].title}` : '开启一轮自由番茄专注'}
            >
              <Timer size={13} color="#f43f5e" /> 开始专注
            </button>
          )}
          <button
            type="button"
            className="btn btn-icon"
            onClick={() => setSelectedDay(addingDays(-1, selectedDay))}
            title="前一天"
          >
            <ChevronLeft size={15} />
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setSelectedDay(today)}>
            回到今天
          </button>
          <button
            type="button"
            className="btn btn-icon"
            onClick={() => setSelectedDay(addingDays(1, selectedDay))}
            title="后一天"
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>

      <div className="view-scroll">
        <div className="dashboard-cols">
          <section className="panel-card">
            <div className="section-header-row">
              <h2 className="section-title">
                待办清单 <span className="nav-badge">{pending.length}</span>
              </h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowCompleted((v) => !v)}
              >
                {showCompleted ? '隐藏已完成' : `显示已完成 (${completed.length})`}
              </button>
            </div>

            <QuickAddBar scope="daily" targetDate={selectedDay} />

            {isViewingToday && yesterdayUnfinishedTodos.length > 0 && (
              <div className="callout-banner">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    marginBottom: 8
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: '#f59e0b' }}>
                    昨日及往日未完成（{yesterdayUnfinishedTodos.length}）
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ background: '#f59e0b', color: '#fff', borderColor: 'transparent' }}
                    onClick={carryOverYesterdayTodos}
                  >
                    全部顺延到今日
                  </button>
                </div>
                <div className="todo-list">
                  {yesterdayUnfinishedTodos.map((item) => (
                    <TodoRow key={item.id} item={item} />
                  ))}
                </div>
              </div>
            )}

            <div className="todo-list">
              {pending.map((item) => (
                <TodoRow key={item.id} item={item} />
              ))}
              {pending.length === 0 && (
                <div className="empty-state" style={{ padding: 24 }}>
                  当日待办已全部清空 🎉
                </div>
              )}
            </div>

            {showCompleted && completed.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <div className="field-label" style={{ marginBottom: 8 }}>
                  已完成（{completed.length}）
                </div>
                <div className="todo-list">
                  {completed.map((item) => (
                    <TodoRow key={item.id} item={item} />
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="section-header-row" style={{ marginBottom: 0, flexWrap: 'wrap', gap: 6 }}>
              <h2 className="section-title">
                <FileText size={16} color="var(--accent)" />
                每日完成工作与记录
              </h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setGitModalOpen(true)}
                  title="扫描本地 Git 仓库当日提交，一键追加到每日工作记录或导入为已完成待办"
                >
                  <GitCommitHorizontal size={13} color="#8b5cf6" /> Git 采集
                </button>
                <button type="button" className="btn btn-sm" onClick={handleAppendCompleted}>
                  <Sparkles size={13} /> 一键汇总已完成
                </button>
              </div>
            </div>
            <MarkdownEditor
              value={logContent}
              onChange={(val) => upsertDailyLog(selectedDay, val)}
              minHeight={420}
              defaultMode="edit"
              placeholder="记录今日推进的工作、踩坑复盘或明日交接..."
            />
          </section>
        </div>
      </div>

      <GitTraceModal
        open={gitModalOpen}
        onClose={() => setGitModalOpen(false)}
        initialSince={selectedDay}
        initialUntil={selectedDay}
        destinationLabel="今日工作记录"
        onAppendMarkdown={(md, commits) => {
          const merged = logContent.trim() ? `${logContent.trim()}\n\n${md}` : md;
          upsertDailyLog(selectedDay, merged);
          showToast(`已将 ${commits.length} 条 Git 提交追加到今日工作记录`);
        }}
      />
    </div>
  );
};
