import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarDays,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Pin,
  Sparkles,
  Trophy,
  X
} from 'lucide-react';
import {
  ACHIEVEMENT_CATEGORY_META,
  ACHIEVEMENT_CATEGORY_ORDER,
  ACHIEVEMENT_TIER_META,
  AchievementCategory,
  AchievementTier,
  LEVEL_LADDER
} from '../shared/achievements';
import { dayKey, weekdayShortName } from '../shared/dateHelpers';
import { useApp } from '../store/AppContext';
import { AchievementIcon } from '../components/AchievementIcon';

type CategoryFilter = 'all' | AchievementCategory;
type StatusFilter = 'all' | 'unlocked' | 'locked';

const TIER_ORDER: AchievementTier[] = ['bronze', 'silver', 'gold', 'platinum'];
const HEATMAP_DAY_LABELS = ['一', '', '三', '', '五', '', '日'];

function formatUnlockedDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return dayKey(d);
}

export const AchievementsView: React.FC = () => {
  const {
    achievementOverview,
    togglePinAchievement,
    markAllAchievementsSeen,
    setActiveSection,
    setSelectedDay
  } = useApp();

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [showLevelLadder, setShowLevelLadder] = useState(false);

  const markSeenRef = useRef(markAllAchievementsSeen);
  markSeenRef.current = markAllAchievementsSeen;

  // Automatically clear NEW badges when leaving the Achievement Hall
  useEffect(() => {
    return () => {
      markSeenRef.current();
    };
  }, []);

  const {
    metrics,
    level,
    items,
    unlockedCount,
    totalCount,
    unseenCount,
    earnedPoints,
    totalPossiblePoints,
    completionPercent,
    pinnedItems,
    nextUpItems,
    heatmapWeeks
  } = achievementOverview;

  const tierStats = useMemo(() => {
    return TIER_ORDER.map((tier) => {
      const group = items.filter((i) => i.definition.tier === tier);
      const done = group.filter((i) => i.unlocked).length;
      return { tier, done, total: group.length };
    });
  }, [items]);

  const categoryCounts = useMemo(() => {
    const map: Record<AchievementCategory, { unlocked: number; total: number }> = {
      execution: { unlocked: 0, total: 0 },
      streak: { unlocked: 0, total: 0 },
      punctuality: { unlocked: 0, total: 0 },
      planning: { unlocked: 0, total: 0 },
      writing: { unlocked: 0, total: 0 },
      hidden: { unlocked: 0, total: 0 }
    };
    for (const item of items) {
      map[item.definition.category].total += 1;
      if (item.unlocked) map[item.definition.category].unlocked += 1;
    }
    return map;
  }, [items]);

  const filteredItems = useMemo(() => {
    return items
      .filter((item) => {
        if (categoryFilter !== 'all' && item.definition.category !== categoryFilter) {
          return false;
        }
        if (statusFilter === 'unlocked' && !item.unlocked) return false;
        if (statusFilter === 'locked' && item.unlocked) return false;
        return true;
      })
      .sort((a, b) => {
        // Show unseen newly unlocked first, then unlocked, then highest progress locked, hidden locked last
        if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
        if (a.unlocked && b.unlocked) {
          if (a.seen !== b.seen) return a.seen ? 1 : -1;
          if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
          return (b.unlockedAt ?? '').localeCompare(a.unlockedAt ?? '');
        }
        const aHidden = Boolean(a.definition.hidden);
        const bHidden = Boolean(b.definition.hidden);
        if (aHidden !== bHidden) return aHidden ? 1 : -1;
        if (b.ratio !== a.ratio) return b.ratio - a.ratio;
        return a.definition.points - b.definition.points;
      });
  }, [items, categoryFilter, statusFilter]);

  const nextLevelDelta =
    level.nextLevelPoints !== null ? Math.max(0, level.nextLevelPoints - earnedPoints) : 0;

  return (
    <div className="main-content">
      <div className="view-header" data-tauri-drag-region>
        <div>
          <h1 className="view-title">
            <Trophy size={20} color="#f59e0b" />
            成就殿堂
            <span
              className="badge"
              style={{
                background: `${level.colorHex}20`,
                color: level.colorHex,
                fontSize: 11.5
              }}
            >
              Lv.{level.level} · {level.title}
            </span>
          </h1>
          <div className="view-subtitle">
            记录每一次专注推进与长期复利 · 已解锁 {unlockedCount} / {totalCount} 项（{completionPercent}%）
          </div>
        </div>

        <div className="no-drag" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {unseenCount > 0 && (
            <button type="button" className="btn btn-sm" onClick={markAllAchievementsSeen}>
              <CheckCheck size={13} /> 全部标为已读 ({unseenCount})
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowLevelLadder((v) => !v)}
          >
            <Award size={13} /> 成长阶梯
            {showLevelLadder ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>
      </div>

      <div className="view-scroll">
        {/* Hero Level Profile + Pinned Showcase Slots */}
        <section className="panel-card ach-hero-card">
          <div className="ach-hero-left">
            <div
              className="ach-level-crest"
              style={{
                background: `linear-gradient(135deg, ${level.colorHex}, var(--accent))`
              }}
            >
              <span className="ach-level-crest-label">LV</span>
              <span className="ach-level-crest-num">{level.level}</span>
            </div>

            <div className="ach-hero-meta">
              <div className="ach-hero-title-row">
                <span className="ach-hero-rank">{level.title}</span>
                <span className="ach-hero-points">
                  <strong>{earnedPoints}</strong> / {totalPossiblePoints} 成就点
                </span>
              </div>
              <div className="ach-hero-sub">{level.subtitle}</div>

              <div className="ach-hero-progress-wrap">
                <div className="progress-track" style={{ height: 8 }}>
                  <div
                    className="progress-fill"
                    style={{
                      width: `${Math.round(level.progressToNext * 100)}%`,
                      background: `linear-gradient(90deg, ${level.colorHex}, var(--accent))`
                    }}
                  />
                </div>
                <div className="ach-hero-progress-caption">
                  {level.isMaxLevel ? (
                    <span>已登顶最高成长阶梯 · 继续收藏剩余徽章！</span>
                  ) : (
                    <span>
                      距 Lv.{level.level + 1} 还差 <strong>{nextLevelDelta}</strong> 成就点
                    </span>
                  )}
                  <span>完成度 {completionPercent}%</span>
                </div>
              </div>

              <div className="ach-tier-summary-row">
                {tierStats.map(({ tier, done, total }) => {
                  const meta = ACHIEVEMENT_TIER_META[tier];
                  return (
                    <span key={tier} className="ach-tier-chip">
                      <span className="tag-dot" style={{ background: meta.colorHex }} />
                      {meta.label} {done}/{total}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="ach-showcase-box">
            <div className="ach-showcase-header">
              <span>个人展示徽章（{pinnedItems.length}/3）</span>
              <span className="ach-showcase-hint">固定后将同步展示在首页工作台</span>
            </div>
            <div className="ach-showcase-slots">
              {[0, 1, 2].map((slotIdx) => {
                const pinned = pinnedItems[slotIdx];
                if (!pinned) {
                  return (
                    <div key={slotIdx} className="ach-showcase-slot empty">
                      <Pin size={13} />
                      <span>空展示槽</span>
                    </div>
                  );
                }
                const tMeta = ACHIEVEMENT_TIER_META[pinned.definition.tier];
                return (
                  <div key={pinned.definition.id} className="ach-showcase-slot filled">
                    <div className="ach-showcase-icon" style={{ background: tMeta.gradient }}>
                      <AchievementIcon name={pinned.definition.icon} size={14} />
                    </div>
                    <div className="ach-showcase-slot-text">
                      <div className="ach-showcase-slot-title">{pinned.definition.title}</div>
                      <div className="ach-showcase-slot-tier" style={{ color: tMeta.colorHex }}>
                        {tMeta.label} · +{pinned.definition.points}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="ach-showcase-unpin"
                      onClick={() => togglePinAchievement(pinned.definition.id)}
                      title="取消固定"
                    >
                      <X size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Expandable 8-Level Ladder */}
        {showLevelLadder && (
          <section className="panel-card" style={{ marginBottom: 16 }}>
            <div className="section-header-row" style={{ marginBottom: 10 }}>
              <h2 className="section-title">
                <Award size={15} color="var(--accent)" />
                轻笺 8 级成长阶梯
              </h2>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                解锁不同稀有度成就获得对应成就点（青铜 +20 · 白银 +50 · 黄金 +100 · 璀璨 +200）
              </span>
            </div>
            <div className="ach-ladder-grid">
              {LEVEL_LADDER.map((step) => {
                const reached = earnedPoints >= step.minPoints;
                const isCurrent = step.level === level.level;
                return (
                  <div
                    key={step.level}
                    className={`ach-ladder-item${reached ? ' reached' : ''}${
                      isCurrent ? ' current' : ''
                    }`}
                  >
                    <div className="ach-ladder-top">
                      <span
                        className="ach-ladder-lv"
                        style={{
                          background: reached ? step.colorHex : 'var(--bg-pill)',
                          color: reached ? '#fff' : 'var(--text-muted)'
                        }}
                      >
                        Lv.{step.level}
                      </span>
                      <span className="ach-ladder-pts">{step.minPoints} 点</span>
                    </div>
                    <div className="ach-ladder-title">{step.title}</div>
                    <div className="ach-ladder-sub">{step.subtitle}</div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 4 Rhythm KPI Cards */}
        <div className="kpi-grid">
          <div className="kpi-card">
            <div>
              <div className="kpi-label">工作日连胜</div>
              <div className="kpi-value" style={{ color: '#f59e0b' }}>
                {metrics.currentWorkdayStreak}
                <span style={{ fontSize: 13, fontWeight: 500, marginLeft: 3 }}>天</span>
              </div>
              <div className="kpi-sub">
                历史最长 {metrics.longestWorkdayStreak} 天 · 节假日/休假自动保连
              </div>
            </div>
            <div className="kpi-icon-box" style={{ background: 'rgba(245, 158, 11, 0.14)', color: '#f59e0b' }}>
              <Flame size={20} />
            </div>
          </div>

          <div className="kpi-card">
            <div>
              <div className="kpi-label">累计完成待办</div>
              <div className="kpi-value" style={{ color: '#10b981' }}>
                {metrics.completedTotal}
              </div>
              <div className="kpi-sub">
                今日已完成 {metrics.todayCompletedCount} 项 · 累计活跃 {metrics.activeDaysTotal} 天
              </div>
            </div>
            <div className="kpi-icon-box" style={{ background: 'rgba(16, 185, 129, 0.14)', color: '#10b981' }}>
              <CheckCircle2 size={20} />
            </div>
          </div>

          <div className="kpi-card">
            <div>
              <div className="kpi-label">准时交付率</div>
              <div className="kpi-value" style={{ color: '#0ea5e9' }}>
                {metrics.onTimeRate !== null ? `${metrics.onTimeRate}%` : '—'}
              </div>
              <div className="kpi-sub">
                {metrics.onTimeEligibleCount > 0
                  ? `按时交付 ${metrics.onTimeCompletedCount}/${metrics.onTimeEligibleCount} 项截止任务`
                  : '完成带截止时间的待办后自动统计'}
              </div>
            </div>
            <div className="kpi-icon-box" style={{ background: 'rgba(14, 165, 233, 0.14)', color: '#0ea5e9' }}>
              <Clock size={20} />
            </div>
          </div>

          <div className="kpi-card">
            <div>
              <div className="kpi-label">周总结与日志</div>
              <div className="kpi-value" style={{ color: 'var(--accent)' }}>
                {metrics.weeklySummariesCount}
                <span style={{ fontSize: 13, fontWeight: 500, marginLeft: 3 }}>篇周报</span>
              </div>
              <div className="kpi-sub">
                连续复盘 {metrics.currentWeeklySummaryStreak} 周 · 每日日志 {metrics.dailyLogsCount} 篇
              </div>
            </div>
            <div className="kpi-icon-box" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <BookOpen size={20} />
            </div>
          </div>
        </div>

        {/* Middle Row: 12-Week Rhythm Heatmap + Next Up Recommendations */}
        <div className="ach-insights-grid">
          <section className="panel-card">
            <div className="section-header-row" style={{ marginBottom: 10 }}>
              <div>
                <h2 className="section-title">
                  <CalendarDays size={15} color="var(--accent)" />
                  近 12 周专注节律热力图
                </h2>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  按日完成待办与工作日志强度绘制，点击任意日期可在日历中复盘
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setActiveSection('calendar')}
              >
                打开日历
              </button>
            </div>

            <div className="ach-heatmap-wrap">
              <div className="ach-heatmap-weekdays">
                {HEATMAP_DAY_LABELS.map((lbl, idx) => (
                  <span key={idx}>{lbl}</span>
                ))}
              </div>
              <div className="ach-heatmap-grid">
                {heatmapWeeks.map((week, wIdx) => (
                  <div key={wIdx} className="ach-heatmap-col">
                    {week.map((cell) => {
                      const tooltipParts = [
                        `${cell.dayKey}（${weekdayShortName(cell.date)}）`,
                        cell.completedCount > 0
                          ? `完成 ${cell.completedCount} 项待办`
                          : '暂无完成待办'
                      ];
                      if (cell.hasDailyLog) tooltipParts.push('写有工作日志');
                      if (cell.scheduleLabel) tooltipParts.push(cell.scheduleLabel);
                      else if (cell.isOffDay) tooltipParts.push('休息日（不中断连胜）');

                      return (
                        <button
                          key={cell.dayKey}
                          type="button"
                          disabled={cell.isFuture}
                          className={`ach-heat-cell lv-${cell.level}${
                            cell.isToday ? ' today' : ''
                          }${cell.isOffDay && cell.level === 0 ? ' offday' : ''}${
                            cell.isFuture ? ' future' : ''
                          }`}
                          title={tooltipParts.join(' · ')}
                          onClick={() => {
                            if (cell.isFuture) return;
                            setSelectedDay(cell.date);
                            setActiveSection('calendar');
                          }}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            <div className="ach-heatmap-legend">
              <span style={{ color: 'var(--text-muted)' }}>
                法定节假日、周末及自定义补休/请假均自动保护工作日连胜
              </span>
              <div className="ach-heatmap-scale">
                <span>少</span>
                <span className="ach-heat-cell lv-0" />
                <span className="ach-heat-cell lv-1" />
                <span className="ach-heat-cell lv-2" />
                <span className="ach-heat-cell lv-3" />
                <span className="ach-heat-cell lv-4" />
                <span>多</span>
              </div>
            </div>
          </section>

          <section className="panel-card">
            <div className="section-header-row" style={{ marginBottom: 10 }}>
              <div>
                <h2 className="section-title">
                  <Sparkles size={15} color="#f59e0b" />
                  即将达成
                </h2>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  距离解锁最近的 3 个目标，助你稳步升级
                </div>
              </div>
            </div>

            {nextUpItems.length === 0 ? (
              <div className="empty-state" style={{ padding: '24px 12px' }}>
                <Trophy size={26} color="#f59e0b" />
                <div>所有常规成就已全部达成！试试探索神秘的隐藏彩蛋吧</div>
              </div>
            ) : (
              <div className="ach-nextup-list">
                {nextUpItems.map((item) => {
                  const tMeta = ACHIEVEMENT_TIER_META[item.definition.tier];
                  const remaining = Math.max(0, item.target - item.current);
                  const pct = Math.round(item.ratio * 100);
                  return (
                    <div key={item.definition.id} className="ach-nextup-row">
                      <div
                        className="ach-nextup-icon"
                        style={{ color: tMeta.colorHex, background: `${tMeta.colorHex}18` }}
                      >
                        <AchievementIcon name={item.definition.icon} size={15} />
                      </div>
                      <div className="ach-nextup-body">
                        <div className="ach-nextup-top">
                          <strong>{item.definition.title}</strong>
                          <span className="ach-tier-pill" style={{ color: tMeta.colorHex }}>
                            +{item.definition.points}
                          </span>
                        </div>
                        <div className="ach-nextup-hint">
                          还差 {remaining} {item.definition.unit} · {item.current}/{item.target}（{pct}%）
                        </div>
                        <div className="progress-track" style={{ height: 5, marginTop: 5 }}>
                          <div
                            className="progress-fill"
                            style={{ width: `${pct}%`, background: tMeta.colorHex }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Category & Status Filters */}
        <div className="ach-filter-bar">
          <div className="segmented" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`segmented-btn${categoryFilter === 'all' ? ' active' : ''}`}
              onClick={() => setCategoryFilter('all')}
            >
              全部 ({unlockedCount}/{totalCount})
            </button>
            {ACHIEVEMENT_CATEGORY_ORDER.map((cat) => {
              const meta = ACHIEVEMENT_CATEGORY_META[cat];
              const counts = categoryCounts[cat];
              return (
                <button
                  key={cat}
                  type="button"
                  className={`segmented-btn${categoryFilter === cat ? ' active' : ''}`}
                  onClick={() => setCategoryFilter(cat)}
                >
                  {meta.title} ({counts.unlocked}/{counts.total})
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {(
              [
                ['all', '全部状态'],
                ['unlocked', '已解锁'],
                ['locked', '未解锁']
              ] as Array<[StatusFilter, string]>
            ).map(([status, label]) => (
              <button
                key={status}
                type="button"
                className={`chip-btn${statusFilter === status ? ' active' : ''}`}
                onClick={() => setStatusFilter(status)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Achievement Cards Grid */}
        {filteredItems.length === 0 ? (
          <div className="panel-card empty-state">
            <Trophy size={28} />
            <div>当前筛选条件下暂无成就</div>
          </div>
        ) : (
          <div className="ach-grid">
            {filteredItems.map((item) => {
              const { definition, unlocked, current, target, ratio, unlockedAt, seen, isPinned } =
                item;
              const tierMeta = ACHIEVEMENT_TIER_META[definition.tier];
              const catMeta = ACHIEVEMENT_CATEGORY_META[definition.category];
              const isHiddenLocked = Boolean(definition.hidden && !unlocked);
              const pct = Math.round(ratio * 100);

              return (
                <div
                  key={definition.id}
                  className={`ach-card${unlocked ? ` unlocked ach-tier-${definition.tier}` : ' locked'}${
                    unlocked && !seen ? ' unseen' : ''
                  }${isHiddenLocked ? ' hidden-mystery' : ''}`}
                >
                  <div className="ach-card-top">
                    <div
                      className={`ach-medal${unlocked ? ' lit' : ''}`}
                      style={unlocked ? { background: tierMeta.gradient } : undefined}
                    >
                      <AchievementIcon
                        name={definition.icon}
                        size={19}
                        lockedHidden={isHiddenLocked}
                      />
                    </div>

                    <div className="ach-card-head">
                      <div className="ach-card-title-row">
                        <span className="ach-card-title">
                          {isHiddenLocked ? '？？？' : definition.title}
                        </span>
                        {unlocked && !seen && <span className="ach-new-pill">NEW</span>}
                      </div>
                      <div className="ach-card-meta-row">
                        <span
                          className="ach-tier-pill"
                          style={{
                            color: unlocked ? tierMeta.colorHex : 'var(--text-muted)',
                            background: unlocked ? `${tierMeta.colorHex}18` : 'var(--bg-pill)'
                          }}
                        >
                          {tierMeta.label} · +{definition.points}
                        </span>
                        <span className="ach-cat-label">{catMeta.title}</span>
                      </div>
                    </div>

                    {unlocked && (
                      <button
                        type="button"
                        className={`ach-pin-btn${isPinned ? ' active' : ''}`}
                        onClick={() => togglePinAchievement(definition.id)}
                        title={isPinned ? '取消固定展示' : '固定到顶部展示槽与首页'}
                      >
                        <Pin size={13} />
                      </button>
                    )}
                  </div>

                  <div className="ach-card-desc">
                    {isHiddenLocked
                      ? `隐藏彩蛋 · ${definition.clue ?? '达成隐藏条件后自动揭晓'}`
                      : definition.description}
                  </div>

                  <div className="ach-card-footer">
                    {unlocked ? (
                      <div className="ach-unlocked-foot">
                        <span className="ach-unlocked-tag">
                          <CheckCircle2 size={12} /> 已达成
                        </span>
                        <span className="ach-unlocked-date">
                          {formatUnlockedDate(unlockedAt)} 解锁
                        </span>
                      </div>
                    ) : isHiddenLocked ? (
                      <div className="ach-locked-foot">
                        <span>神秘条件 · 触发后自动解锁</span>
                      </div>
                    ) : (
                      <div className="ach-progress-foot">
                        <div className="ach-progress-foot-row">
                          <span>
                            进度 {Math.min(current, target)} / {target} {definition.unit}
                          </span>
                          <span>{pct}%</span>
                        </div>
                        <div className="progress-track" style={{ height: 5 }}>
                          <div
                            className="progress-fill"
                            style={{
                              width: `${pct}%`,
                              background: tierMeta.colorHex
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
