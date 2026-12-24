import React, { useMemo, useState } from 'react';
import { Bell, BellRing, Clock, Flame, Settings2 } from 'lucide-react';
import { PRIORITY_META } from '../shared/types';
import { getDeadlineUrgency } from '../shared/dateHelpers';
import { useApp } from '../store/AppContext';
import { TodoRow } from '../components/TodoRow';

type ReminderFilter = 'all' | 'urgent' | 'scheduled' | 'deadline';

export const RemindersHubView: React.FC = () => {
  const {
    activeTodos,
    settings,
    sortTodosForDashboard,
    previewMorningBriefing,
    setSettingsOpen,
    snoozeTodo,
    snoozeTodoToTomorrow
  } = useApp();

  const [filter, setFilter] = useState<ReminderFilter>('all');

  const items = useMemo(() => {
    const unfinished = activeTodos.filter((t) => !t.isCompleted);
    const matched = unfinished.filter((t) => {
      if (filter === 'urgent') return PRIORITY_META[t.priority].isImportant;
      if (filter === 'scheduled') return Boolean(t.reminder?.isEnabled);
      if (filter === 'deadline') return Boolean(t.dueDate);
      return (
        PRIORITY_META[t.priority].isImportant ||
        Boolean(t.reminder?.isEnabled) ||
        Boolean(getDeadlineUrgency(t))
      );
    });
    return sortTodosForDashboard(matched);
  }, [activeTodos, filter, sortTodosForDashboard]);

  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);

  return (
    <div className="main-content">
      <div className="view-header" data-tauri-drag-region>
        <div>
          <h1 className="view-title">
            <BellRing size={19} color="#ef4444" />
            重要与自定义提醒
          </h1>
          <div className="view-subtitle">集中管理重要待办、定时强提醒、截止倒计时与次日早间简报</div>
        </div>
        <div className="no-drag" style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-sm" onClick={previewMorningBriefing}>
            <Bell size={13} /> 立即测试早间弹窗
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setSettingsOpen(true)}>
            <Settings2 size={13} /> 提醒时间设置
          </button>
        </div>
      </div>

      <div className="view-scroll">
        {/* Daily Morning Briefing Status Card */}
        <div
          className="panel-card"
          style={{
            marginBottom: 16,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
            borderColor: 'var(--accent)'
          }}
        >
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <BellRing size={16} color="var(--accent)" />
              每日早间待办简报
              <span
                className="badge"
                style={{
                  background: settings.dailyMorningReminderEnabled
                    ? 'rgba(16,185,129,0.16)'
                    : 'var(--bg-pill)',
                  color: settings.dailyMorningReminderEnabled ? '#10b981' : 'var(--text-muted)'
                }}
              >
                {settings.dailyMorningReminderEnabled ? '已开启' : '已关闭'}
              </span>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
              每天{' '}
              <strong>
                {pad(settings.dailyReminderHour)}:{pad(settings.dailyReminderMinute)}
              </strong>{' '}
              自动汇总「昨日未完成 + 今日待办 + 重要跟进」并通过
              {settings.dailyReminderUseStrongAlert ? '桌面置顶强提醒浮窗 + 系统通知' : '系统通知'}提醒你处理。
            </div>
          </div>

          <button type="button" className="btn btn-primary btn-sm" onClick={previewMorningBriefing}>
            立即预览弹窗
          </button>
        </div>

        {/* Filter Bar */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          {(
            [
              ['all', '全部关注提醒'],
              ['urgent', '重要 / 紧急 (P0-P1)'],
              ['scheduled', '已设定时提醒'],
              ['deadline', '已设截止时间']
            ] as Array<[ReminderFilter, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`chip-btn${filter === id ? ' active' : ''}`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {items.length === 0 ? (
          <div className="panel-card empty-state">
            <Flame size={28} color="var(--text-muted)" />
            <div>当前筛选下暂无待提醒事项</div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {items.map((item) => (
              <div key={item.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <TodoRow item={item} showScopeBadge />
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    paddingLeft: 32,
                    fontSize: 11.5
                  }}
                >
                  <Clock size={11} color="var(--text-muted)" />
                  <span style={{ color: 'var(--text-muted)' }}>快捷推迟：</span>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => snoozeTodo(item.id, 15)}
                  >
                    15分钟后
                  </button>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => snoozeTodo(item.id, 60)}
                  >
                    1小时后
                  </button>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => snoozeTodoToTomorrow(item.id)}
                  >
                    明早提醒
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
