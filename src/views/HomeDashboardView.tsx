import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CalendarDays,
  CheckCircle2,
  Clock,
  Flame,
  Layers,
  RefreshCw,
  Sun,
  Timer,
  Trophy
} from 'lucide-react';
import { DEADLINE_URGENCY_META, DeadlineUrgency } from '../shared/types';
import { ACHIEVEMENT_TIER_META } from '../shared/achievements';
import { formatFocusMinutes } from '../shared/focusEngine';
import {
  chineseFullDate,
  dayKey,
  getDeadlineUrgency,
  greetingText,
  isBeforeToday,
  isSameDay,
  weekDisplayTitle,
  weekKey,
  weekRangeText
} from '../shared/dateHelpers';
import { useApp } from '../store/AppContext';
import { QuickAddBar } from '../components/QuickAddBar';
import { TodoRow } from '../components/TodoRow';
import { AchievementIcon } from '../components/AchievementIcon';

const URGENCY_ORDER: DeadlineUrgency[] = ['overdue', 'imminent', 'dueToday', 'dueSoon', 'upcoming'];

export const HomeDashboardView: React.FC = () => {
  const {
    clockNow,
    activeTodos,
    todayPendingCount,
    thisWeekPendingCount,
    yesterdayUnfinishedTodos,
    carryOverYesterdayTodos,
    sortTodosForDashboard,
    setActiveSection,
    previewMorningBriefing,
    triggerWebDAVSync,
    settings,
    isSyncing,
    achievementOverview,
    todayFocusSummary,
    startFocusOnTodo
  } = useApp();

  const [onlyWithDeadline, setOnlyWithDeadline] = useState(false);

  const now = clockNow;
  const todayStr = dayKey(now);
  const currentWk = weekKey(now);

  const todayAllUnfinished = useMemo(() => {
    const raw = activeTodos.filter(
      (t) =>
        t.scope === 'daily' &&
        !t.isCompleted &&
        (dayKey(new Date(t.targetDate)) === todayStr || isBeforeToday(new Date(t.targetDate), now))
    );
    const filtered = onlyWithDeadline ? raw.filter((t) => Boolean(t.dueDate)) : raw;
    return sortTodosForDashboard(filtered, now);
  }, [activeTodos, todayStr, now, onlyWithDeadline, sortTodosForDashboard]);

  const weeklyAllThisWeek = useMemo(
    () => activeTodos.filter((t) => t.scope === 'weekly' && weekKey(new Date(t.targetDate)) === currentWk),
    [activeTodos, currentWk]
  );

  const weeklyUnfinished = useMemo(() => {
    const raw = weeklyAllThisWeek.filter((t) => !t.isCompleted);
    const filtered = onlyWithDeadline ? raw.filter((t) => Boolean(t.dueDate)) : raw;
    return sortTodosForDashboard(filtered, now);
  }, [weeklyAllThisWeek, now, onlyWithDeadline, sortTodosForDashboard]);

  const weeklyCompletedCount = weeklyAllThisWeek.filter((t) => t.isCompleted).length;
  const weeklyRatio =
    weeklyAllThisWeek.length > 0 ? Math.round((weeklyCompletedCount / weeklyAllThisWeek.length) * 100) : 0;

  const todayCompletedCount = useMemo(
    () =>
      activeTodos.filter((t) => {
        if (!t.isCompleted) return false;
        const doneDate = t.completedAt ? new Date(t.completedAt) : new Date(t.targetDate);
        return isSameDay(doneDate, now);
      }).length,
    [activeTodos, todayStr]
  );

  const urgentDeadlineCount = useMemo(
    () =>
      activeTodos.filter((t) => {
        const u = getDeadlineUrgency(t, now);
        return u === 'overdue' || u === 'imminent' || u === 'dueToday';
      }).length,
    [activeTodos, now]
  );

  return (
    <div className="main-content">
      <div className="view-header" data-tauri-drag-region>
        <div>
          <h1 className="view-title">
            {greetingText(now)}
            <span
              className="badge"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)', fontSize: 11.5 }}
            >
              {weekDisplayTitle(now)} · {currentWk}
            </span>
          </h1>
          <div className="view-subtitle">
            {chineseFullDate(now)} · 本周区间 {weekRangeText(now)}
          </div>
        </div>

        <div className="no-drag" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => startFocusOnTodo(todayAllUnfinished[0] ?? null)}
            title={
              todayAllUnfinished[0]
                ? `立即专注：${todayAllUnfinished[0].title}`
                : '开启一轮自由番茄专注'
            }
          >
            <Timer size={13} color="#f43f5e" />
            {todayFocusSummary.totalMinutes > 0
              ? `今日专注 ${formatFocusMinutes(todayFocusSummary.totalMinutes, true)}`
              : '番茄专注'}
          </button>
          <button type="button" className="btn btn-sm" onClick={previewMorningBriefing}>
            <BellRing size={13} /> 预览早间简报
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setActiveSection('calendar')}>
            <CalendarDays size={13} /> 日历回顾
          </button>
          {settings.webDAVEnabled && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={isSyncing}
              onClick={() => void triggerWebDAVSync(false)}
            >
              <RefreshCw size={13} /> {isSyncing ? '同步中' : '立即同步'}
            </button>
          )}
        </div>
      </div>

      <div className="view-scroll">
        {/* 4 KPI Summary Cards */}
        <div className="kpi-grid">
          <div className="kpi-card" onClick={() => setActiveSection('today')} style={{ cursor: 'pointer' }}>
            <div>
              <div className="kpi-label">今日待办（含顺延）</div>
              <div className="kpi-value">{todayPendingCount}</div>
              <div className="kpi-sub">
                {yesterdayUnfinishedTodos.length > 0
                  ? `含昨日遗留 ${yesterdayUnfinishedTodos.length} 项`
                  : '无昨日遗留'}
              </div>
            </div>
            <div className="kpi-icon-box" style={{ background: 'rgba(245, 158, 11, 0.14)', color: '#f59e0b' }}>
              <Sun size={20} />
            </div>
          </div>

          <div className="kpi-card" onClick={() => setActiveSection('weekly')} style={{ cursor: 'pointer' }}>
            <div>
              <div className="kpi-label">本周大方向待完成</div>
              <div className="kpi-value">{thisWeekPendingCount}</div>
              <div className="kpi-sub">
                本周进度 {weeklyCompletedCount}/{weeklyAllThisWeek.length}（{weeklyRatio}%）
              </div>
            </div>
            <div className="kpi-icon-box" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <Layers size={20} />
            </div>
          </div>

          <div className="kpi-card">
            <div>
              <div className="kpi-label">逾期 / 今日截止</div>
              <div
                className="kpi-value"
                style={{ color: urgentDeadlineCount > 0 ? '#ef4444' : 'var(--text-primary)' }}
              >
                {urgentDeadlineCount}
              </div>
              <div className="kpi-sub">按紧迫度自动排在最前</div>
            </div>
            <div className="kpi-icon-box" style={{ background: 'rgba(239, 68, 68, 0.14)', color: '#ef4444' }}>
              <AlertTriangle size={20} />
            </div>
          </div>

          <div className="kpi-card" onClick={() => setActiveSection('calendar')} style={{ cursor: 'pointer' }}>
            <div>
              <div className="kpi-label">今日已完成</div>
              <div className="kpi-value" style={{ color: '#10b981' }}>
                {todayCompletedCount}
              </div>
              <div className="kpi-sub">点击在日历回顾中复盘</div>
            </div>
            <div className="kpi-icon-box" style={{ background: 'rgba(16, 185, 129, 0.14)', color: '#10b981' }}>
              <CheckCircle2 size={20} />
            </div>
          </div>
        </div>

        {/* Compact Achievement Growth Strip */}
        {settings.showHomeAchievementStrip && (
          <div
            className="home-ach-strip"
            role="button"
            tabIndex={0}
            onClick={() => setActiveSection('achievements')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActiveSection('achievements');
              }
            }}
          >
            <div className="home-ach-left">
              <span
                className="home-ach-lv-pill"
                style={{
                  background: `linear-gradient(135deg, ${achievementOverview.level.colorHex}, var(--accent))`
                }}
              >
                <Trophy size={12} /> Lv.{achievementOverview.level.level} ·{' '}
                {achievementOverview.level.title}
              </span>

              <span className="home-ach-streak">
                <Flame size={13} color="#f59e0b" />
                {achievementOverview.metrics.currentWorkdayStreak > 0
                  ? `连胜 ${achievementOverview.metrics.currentWorkdayStreak} 个工作日`
                  : '今日开启连胜'}
              </span>

              <div className="home-ach-mini-progress" title="升级进度">
                <div
                  className="home-ach-mini-fill"
                  style={{
                    width: `${Math.round(achievementOverview.level.progressToNext * 100)}%`,
                    background: achievementOverview.level.colorHex
                  }}
                />
              </div>
            </div>

            <div className="home-ach-mid">
              {(achievementOverview.pinnedItems.length > 0
                ? achievementOverview.pinnedItems
                : achievementOverview.recentUnlockedItems.slice(0, 2)
              ).map((badge) => {
                const tMeta = ACHIEVEMENT_TIER_META[badge.definition.tier];
                return (
                  <span key={badge.definition.id} className="home-ach-badge-chip">
                    <span className="home-ach-badge-dot" style={{ background: tMeta.gradient }}>
                      <AchievementIcon name={badge.definition.icon} size={10} />
                    </span>
                    {badge.definition.title}
                  </span>
                );
              })}
              {achievementOverview.pinnedItems.length === 0 &&
                achievementOverview.recentUnlockedItems.length === 0 &&
                achievementOverview.nextUpItems[0] && (
                  <span className="home-ach-next-hint">
                    下个目标：「{achievementOverview.nextUpItems[0].definition.title}」（
                    {achievementOverview.nextUpItems[0].current}/
                    {achievementOverview.nextUpItems[0].target}）
                  </span>
                )}
            </div>

            <div className="home-ach-right">
              <span>
                {achievementOverview.unlockedCount}/{achievementOverview.totalCount} 成就
              </span>
              {achievementOverview.unseenCount > 0 && (
                <span className="nav-badge ach-unseen">+{achievementOverview.unseenCount}</span>
              )}
              <ArrowRight size={13} />
            </div>
          </div>
        )}

        {/* 5-tier Deadline Legend + Filter Toggle */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            marginBottom: 14,
            padding: '8px 12px',
            borderRadius: 10,
            background: 'var(--bg-card)',
            border: '1px solid var(--border)'
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, fontSize: 12 }}>
            <span style={{ color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Clock size={12} /> 截止提醒级别：
            </span>
            {URGENCY_ORDER.map((level) => {
              const meta = DEADLINE_URGENCY_META[level];
              return (
                <span key={level} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span className="tag-dot" style={{ background: meta.colorHex }} />
                  <span style={{ color: 'var(--text-secondary)' }}>{meta.label}</span>
                </span>
              );
            })}
          </div>

          <button
            type="button"
            className={`chip-btn${onlyWithDeadline ? ' active' : ''}`}
            onClick={() => setOnlyWithDeadline((v) => !v)}
          >
            仅看有截止时间的事项
          </button>
        </div>

        {/* Two-Column Workbench: Left = Today Daily Tasks, Right = This Week Big-Picture Goals */}
        <div className="dashboard-cols">
          {/* Left Column: Today Unfinished */}
          <section className="panel-card">
            <div className="section-header-row">
              <div>
                <h2 className="section-title">
                  <Sun size={16} color="#f59e0b" />
                  今日未完成
                  <span className="nav-badge">{todayAllUnfinished.length}</span>
                </h2>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  当天具体执行事项（默认独立，也可在详情中关联本周大方向）
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setActiveSection('today')}
              >
                全部 <ArrowRight size={12} />
              </button>
            </div>

            <QuickAddBar
              scope="daily"
              targetDate={now}
              placeholder="快速添加今日待办（支持 #标签，可设截止与提醒）..."
            />

            {yesterdayUnfinishedTodos.length > 0 && (
              <div className="callout-banner">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: '#f59e0b' }}>
                    有 {yesterdayUnfinishedTodos.length} 条往日未完成待办等待处理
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
              </div>
            )}

            {todayAllUnfinished.length === 0 ? (
              <div className="empty-state">
                <CheckCircle2 size={28} color="#10b981" />
                <div>{onlyWithDeadline ? '今日暂无设置截止时间的未完成待办' : '今日待办已全部完成！'}</div>
              </div>
            ) : (
              <div className="todo-list">
                {todayAllUnfinished.map((item) => (
                  <TodoRow key={item.id} item={item} />
                ))}
              </div>
            )}
          </section>

          {/* Right Column: This Week Big-Picture Unfinished */}
          <section className="panel-card">
            <div className="section-header-row">
              <div>
                <h2 className="section-title">
                  <Layers size={16} color="var(--accent)" />
                  本周未完成
                  <span className="nav-badge">{weeklyUnfinished.length}</span>
                </h2>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  本周大方向目标与重点跟进（对应 {currentWk}周待办.md）
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setActiveSection('weekly')}
              >
                周看板 <ArrowRight size={12} />
              </button>
            </div>

            {weeklyAllThisWeek.length > 0 && (
              <div style={{ marginBottom: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 11.5,
                    color: 'var(--text-muted)',
                    marginBottom: 4
                  }}
                >
                  <span>本周完成进度</span>
                  <span>
                    {weeklyCompletedCount} / {weeklyAllThisWeek.length}（{weeklyRatio}%）
                  </span>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${weeklyRatio}%` }} />
                </div>
              </div>
            )}

            <QuickAddBar
              scope="weekly"
              targetDate={now}
              placeholder="快速添加本周重点 / 大方向跟进事项..."
            />

            {weeklyUnfinished.length === 0 ? (
              <div className="empty-state">
                <CheckCircle2 size={28} color="#10b981" />
                <div>
                  {onlyWithDeadline ? '本周暂无设置截止时间的未完成重点' : '本周大方向目标已全部达成！'}
                </div>
              </div>
            ) : (
              <div className="todo-list">
                {weeklyUnfinished.map((item) => (
                  <TodoRow key={item.id} item={item} />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
