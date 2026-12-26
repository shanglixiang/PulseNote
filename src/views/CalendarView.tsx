import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Layers,
  SlidersHorizontal,
  Sparkles
} from 'lucide-react';
import { CalendarViewMode, CustomDayMark, DEADLINE_URGENCY_META } from '../shared/types';
import {
  CUSTOM_DAY_MARK_PRESETS,
  DayScheduleKind,
  getDayScheduleInfo
} from '../shared/chineseCalendar';
import {
  addingDays,
  addingMonths,
  addingWeeks,
  chineseFullDate,
  dayKey,
  daysOfWeek,
  getDeadlineUrgency,
  isSameDay,
  isSameMonth,
  monthDisplayTitle,
  monthGridDays,
  startOfDay,
  weekDisplayTitle,
  weekKey,
  weekRangeText,
  weekdayShortName
} from '../shared/dateHelpers';
import { generateDailyWorkSummary } from '../shared/summary';
import { useApp } from '../store/AppContext';
import { QuickAddBar } from '../components/QuickAddBar';
import { TodoRow } from '../components/TodoRow';
import { MarkdownEditor } from '../components/MarkdownEditor';

const WEEKDAY_HEADERS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const ALL_CALENDAR_VIEWS: Array<{ id: CalendarViewMode; label: string }> = [
  { id: 'month', label: '月视图' },
  { id: 'week', label: '周视图' },
  { id: 'day', label: '日视图' }
];

export const CalendarView: React.FC = () => {
  const {
    clockNow,
    activeTodos,
    settings,
    updateSettings,
    customDayMarks,
    setCustomDayMark,
    dayActivityFor,
    monthActivityFor,
    dailyLogFor,
    upsertDailyLog,
    weeklySummaryFor,
    selectedDay,
    setSelectedDay,
    setActiveSection,
    setSelectedWeekAnchor,
    showToast
  } = useApp();

  const enabledViews =
    settings.enabledCalendarViews && settings.enabledCalendarViews.length > 0
      ? settings.enabledCalendarViews
      : (['month', 'week', 'day'] as CalendarViewMode[]);

  const [mode, setMode] = useState<CalendarViewMode>(() =>
    enabledViews.includes(settings.defaultCalendarView) ? settings.defaultCalendarView : enabledViews[0]
  );
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const customizerRef = useRef<HTMLDivElement | null>(null);
  const [anchorDate, setAnchorDate] = useState<Date>(() => startOfDay(selectedDay));
  const [focusedDay, setFocusedDay] = useState<Date>(() => startOfDay(selectedDay));

  const selectedDayKey = dayKey(selectedDay);
  useEffect(() => {
    const next = startOfDay(selectedDay);
    setFocusedDay((curr) => (dayKey(curr) === selectedDayKey ? curr : next));
    setAnchorDate((curr) => (dayKey(curr) === selectedDayKey ? curr : next));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDayKey]);

  const selectDay = (d: Date) => {
    const clean = startOfDay(d);
    setFocusedDay(clean);
    setSelectedDay(clean);
  };

  useEffect(() => {
    if (!enabledViews.includes(mode)) {
      setMode(enabledViews[0]);
    }
  }, [enabledViews, mode]);

  useEffect(() => {
    if (!customizeOpen) return;
    const onDown = (e: MouseEvent) => {
      if (customizerRef.current && !customizerRef.current.contains(e.target as Node)) {
        setCustomizeOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [customizeOpen]);

  const toggleCalendarView = (target: CalendarViewMode) => {
    const exists = enabledViews.includes(target);
    if (exists && enabledViews.length <= 1) {
      showToast('至少保留一个日历视图');
      return;
    }
    const ordered: CalendarViewMode[] = (['month', 'week', 'day'] as CalendarViewMode[]).filter((id) =>
      id === target ? !exists : enabledViews.includes(id)
    );
    const nextDefault = ordered.includes(settings.defaultCalendarView)
      ? settings.defaultCalendarView
      : ordered[0];
    void updateSettings({
      enabledCalendarViews: ordered,
      defaultCalendarView: nextDefault
    });
  };

  const today = startOfDay(clockNow);

  const handleStep = (delta: number) => {
    if (mode === 'month') {
      setAnchorDate((d) => addingMonths(delta, d));
    } else if (mode === 'week') {
      setAnchorDate((d) => addingWeeks(delta, d));
    } else {
      const next = addingDays(delta, focusedDay);
      selectDay(next);
      setAnchorDate(next);
    }
  };

  const handleGoToday = () => {
    setAnchorDate(today);
    selectDay(today);
  };

  const monthSummary = useMemo(() => monthActivityFor(anchorDate), [monthActivityFor, anchorDate]);
  const monthDays = useMemo(() => monthGridDays(anchorDate), [anchorDate]);
  const focusedDayActivity = useMemo(() => dayActivityFor(focusedDay), [dayActivityFor, focusedDay]);

  const currentWeekKey = weekKey(anchorDate);
  const weekDays = useMemo(() => daysOfWeek(anchorDate), [anchorDate]);
  const weekBigTodos = useMemo(
    () =>
      activeTodos.filter(
        (t) => t.scope === 'weekly' && weekKey(new Date(t.targetDate)) === currentWeekKey
      ),
    [activeTodos, currentWeekKey]
  );
  const weekSummaryNote = weeklySummaryFor(currentWeekKey);

  const dayLogContent = dailyLogFor(focusedDay)?.content ?? '';

  const headerTitle =
    mode === 'month'
      ? monthDisplayTitle(anchorDate)
      : mode === 'week'
      ? `${weekDisplayTitle(anchorDate)}（${weekRangeText(anchorDate)}）`
      : chineseFullDate(focusedDay);

  const handleAppendCompletedToLog = () => {
    const snippet = generateDailyWorkSummary(focusedDay, focusedDayActivity.completedTodos);
    const merged = dayLogContent.trim() ? `${dayLogContent.trim()}\n\n${snippet}` : snippet;
    upsertDailyLog(focusedDay, merged);
    showToast('已将当日已完成事项汇总追加到工作记录');
  };

  const focusedDayKey = dayKey(focusedDay);
  const focusedSchedule = getDayScheduleInfo(focusedDay, customDayMarks);
  const rawFocusedCustomMark = customDayMarks[focusedDayKey];
  const focusedCustomMark =
    rawFocusedCustomMark && !rawFocusedCustomMark.isDeleted ? rawFocusedCustomMark : null;

  const scheduleCellClass = (kind: DayScheduleKind): string => {
    if (kind === 'statutoryHoliday' || kind === 'customHoliday') return ' is-holiday';
    if (kind === 'makeupWorkday' || kind === 'customWork') return ' is-makeup';
    if (kind === 'compOff') return ' is-compoff';
    if (kind === 'leave') return ' is-leave';
    if (kind === 'weekend') return ' is-weekend';
    return '';
  };

  const applyCustomDayMark = (kind: CustomDayMark['kind'] | null) => {
    if (!kind) {
      setCustomDayMark(focusedDayKey, null);
      return;
    }
    const preset = CUSTOM_DAY_MARK_PRESETS.find((p) => p.kind === kind);
    const prevLabel =
      focusedCustomMark && focusedCustomMark.kind === kind ? focusedCustomMark.label : undefined;
    setCustomDayMark(focusedDayKey, {
      kind,
      label: prevLabel ?? preset?.defaultLabel
    });
  };

  const renderDayMarkControl = () => (
    <div
      style={{
        padding: '9px 10px',
        borderRadius: 9,
        background: 'var(--bg-input)',
        border: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        gap: 7
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
          当日班休标记
        </span>
        {focusedSchedule.badge ? (
          <span
            className="cal-day-badge"
            style={{
              background: `${focusedSchedule.colorHex ?? '#64748B'}22`,
              color: focusedSchedule.colorHex ?? 'var(--text-secondary)'
            }}
          >
            {focusedSchedule.badge}
            {focusedSchedule.label && focusedSchedule.label !== focusedSchedule.badge
              ? ` · ${focusedSchedule.label}`
              : ''}
          </span>
        ) : (
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>正常工作日</span>
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
        <button
          type="button"
          className={`chip-btn${!focusedCustomMark ? ' active' : ''}`}
          style={{ height: 24, padding: '0 8px', fontSize: 11 }}
          onClick={() => applyCustomDayMark(null)}
        >
          自动
        </button>
        {CUSTOM_DAY_MARK_PRESETS.map((preset) => {
          const active = focusedCustomMark?.kind === preset.kind;
          return (
            <button
              key={preset.kind}
              type="button"
              className="chip-btn"
              style={{
                height: 24,
                padding: '0 8px',
                fontSize: 11,
                borderColor: active ? preset.colorHex : undefined,
                background: active ? `${preset.colorHex}22` : undefined,
                color: active ? preset.colorHex : undefined,
                fontWeight: active ? 600 : 500
              }}
              onClick={() => applyCustomDayMark(active ? null : preset.kind)}
            >
              {preset.defaultLabel}
            </button>
          );
        })}
      </div>

      {focusedCustomMark && (
        <input
          className="input"
          style={{ height: 28, fontSize: 12, padding: '0 8px' }}
          value={focusedCustomMark.label ?? ''}
          placeholder="自定义假期备注（如：年假、调休、病假、值班）"
          onChange={(e) =>
            setCustomDayMark(focusedDayKey, {
              kind: focusedCustomMark.kind,
              label: e.target.value
            })
          }
        />
      )}
    </div>
  );

  return (
    <div className="main-content">
      <div className="view-header" data-tauri-drag-region>
        <div>
          <h1 className="view-title">
            <CalendarIcon size={19} color="var(--accent)" />
            日历回顾
          </h1>
          <div className="view-subtitle">按月、按周、按日一目了然查看每天完成了什么与待办安排</div>
        </div>

        <div className="no-drag" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button type="button" className="btn btn-icon" onClick={() => handleStep(-1)} title="上一个周期">
              <ChevronLeft size={15} />
            </button>
            <button type="button" className="btn btn-sm" onClick={handleGoToday}>
              今天
            </button>
            <button type="button" className="btn btn-icon" onClick={() => handleStep(1)} title="下一个周期">
              <ChevronRight size={15} />
            </button>
          </div>

          <div className="segmented">
            {ALL_CALENDAR_VIEWS.filter((v) => enabledViews.includes(v.id)).map((v) => (
              <button
                key={v.id}
                type="button"
                className={`segmented-btn${mode === v.id ? ' active' : ''}`}
                onClick={() => setMode(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>

          <div className="inline-popover-wrap" ref={customizerRef}>
            <button
              type="button"
              className="btn btn-icon"
              title="自定义显示视图（可隐藏不需要的周视图等）"
              onClick={() => setCustomizeOpen((v) => !v)}
            >
              <SlidersHorizontal size={14} />
            </button>

            {customizeOpen && (
              <div className="inline-popover">
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>
                  自定义日历视图分类
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  勾选需要展示的视图（不需要可取消）
                </div>
                {ALL_CALENDAR_VIEWS.map((v) => {
                  const active = enabledViews.includes(v.id);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      className="tag-picker-item"
                      onClick={() => toggleCalendarView(v.id)}
                    >
                      <span
                        style={{
                          width: 16,
                          height: 16,
                          borderRadius: 4,
                          border: `1.5px solid ${active ? 'var(--accent)' : 'var(--border-strong)'}`,
                          background: active ? 'var(--accent)' : 'transparent',
                          color: '#fff',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                      >
                        {active && <Check size={11} strokeWidth={3} />}
                      </span>
                      <span style={{ flex: 1 }}>{v.label}</span>
                      {settings.defaultCalendarView === v.id && (
                        <span style={{ fontSize: 10.5, color: 'var(--accent)' }}>默认</span>
                      )}
                    </button>
                  );
                })}
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                  <div className="field-label" style={{ marginBottom: 4 }}>
                    默认打开视图
                  </div>
                  <select
                    className="chip-select"
                    style={{ width: '100%' }}
                    value={settings.defaultCalendarView}
                    onChange={(e) => {
                      const nextDef = e.target.value as CalendarViewMode;
                      void updateSettings({ defaultCalendarView: nextDef });
                      setMode(nextDef);
                    }}
                  >
                    {ALL_CALENDAR_VIEWS.filter((v) => enabledViews.includes(v.id)).map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="view-scroll">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 14
          }}
        >
          <h2 style={{ margin: 0, fontSize: 16.5, fontWeight: 700 }}>{headerTitle}</h2>
          {mode === 'month' && (
            <div style={{ display: 'flex', gap: 10, fontSize: 12, color: 'var(--text-secondary)' }}>
              <span>
                本月完成 <strong style={{ color: '#10b981' }}>{monthSummary.totalCompletedCount}</strong> 项
              </span>
              <span>·</span>
              <span>
                待处理 <strong>{monthSummary.totalPendingCount}</strong> 项
              </span>
              <span>·</span>
              <span>
                工作日记 <strong>{monthSummary.loggedDaysCount}</strong> 天
              </span>
              <span>·</span>
              <span>
                周总结 <strong>{monthSummary.weeklySummariesCount}</strong> 篇
              </span>
            </div>
          )}
        </div>

        {/* MONTH VIEW */}
        {mode === 'month' && (
          <div className="calendar-month-layout">
            <div className="panel-card" style={{ padding: 12 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                  marginBottom: 8,
                  padding: '0 2px',
                  fontSize: 11,
                  color: 'var(--text-muted)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span
                      className="cal-day-badge"
                      style={{ background: 'rgba(16,185,129,0.18)', color: '#10b981' }}
                    >
                      休
                    </span>
                    法定节假日/休假
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span
                      className="cal-day-badge"
                      style={{ background: 'rgba(245,158,11,0.18)', color: '#f59e0b' }}
                    >
                      班
                    </span>
                    调休补班/加班
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span
                      className="cal-day-badge"
                      style={{ background: 'rgba(14,165,233,0.18)', color: '#0ea5e9' }}
                    >
                      补休
                    </span>
                    个人补休
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span
                      className="cal-day-badge"
                      style={{ background: 'rgba(236,72,153,0.18)', color: '#ec4899' }}
                    >
                      假
                    </span>
                    年假/请假
                  </span>
                </div>
                <span>点击日期可在右侧标记补休或假期</span>
              </div>

              <div className="calendar-grid">
                {WEEKDAY_HEADERS.map((w, idx) => (
                  <div
                    key={w}
                    className="calendar-weekday"
                    style={idx >= 5 ? { color: '#ef4444' } : undefined}
                  >
                    {w}
                  </div>
                ))}

                {monthDays.map((d) => {
                  const dk = dayKey(d);
                  const summary = monthSummary.daySummaries[dk];
                  const sched = getDayScheduleInfo(d, customDayMarks);
                  const isToday = isSameDay(d, today);
                  const isSelected = isSameDay(d, focusedDay);
                  const inMonth = isSameMonth(d, anchorDate);

                  const topUrgency = summary?.dueTodos
                    .map((t) => getDeadlineUrgency(t))
                    .filter(Boolean)
                    .sort(
                      (a, b) =>
                        DEADLINE_URGENCY_META[b!].weight - DEADLINE_URGENCY_META[a!].weight
                    )[0];

                  const showShortLabel =
                    sched.label &&
                    sched.kind !== 'weekend' &&
                    sched.label !== sched.badge;

                  return (
                    <button
                      key={dk}
                      type="button"
                      className={`calendar-cell${scheduleCellClass(sched.kind)}${
                        inMonth ? '' : ' outside'
                      }${isSelected ? ' selected' : ''}`}
                      onClick={() => selectDay(d)}
                      onDoubleClick={() => {
                        selectDay(d);
                        setAnchorDate(d);
                        setMode('day');
                      }}
                    >
                      <div className={`calendar-cell-day${isToday ? ' today' : ''}`}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
                          <span
                            className="day-num"
                            style={
                              !isToday && sched.isOffDay
                                ? { color: sched.kind === 'weekend' ? 'var(--text-secondary)' : sched.colorHex ?? undefined }
                                : undefined
                            }
                          >
                            {d.getDate()}
                          </span>
                          {showShortLabel && (
                            <span
                              className="cal-day-label"
                              style={{ color: sched.colorHex ?? 'var(--text-secondary)' }}
                              title={sched.label ?? undefined}
                            >
                              {sched.label}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                          {sched.badge && (
                            <span
                              className="cal-day-badge"
                              style={{
                                background:
                                  sched.kind === 'weekend'
                                    ? 'rgba(100,116,139,0.16)'
                                    : `${sched.colorHex ?? '#64748B'}24`,
                                color: sched.colorHex ?? 'var(--text-muted)'
                              }}
                              title={sched.label ?? sched.badge}
                            >
                              {sched.badge}
                            </span>
                          )}
                          {topUrgency && (
                            <span
                              className="tag-dot"
                              style={{ background: DEADLINE_URGENCY_META[topUrgency].colorHex }}
                              title={`当日有${DEADLINE_URGENCY_META[topUrgency].label}事项`}
                            />
                          )}
                          {summary?.hasLogContent && (
                            <span
                              className="tag-dot"
                              style={{ background: 'var(--accent)' }}
                              title="有当日工作记录"
                            />
                          )}
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 2 }}>
                        {summary && summary.completedTodos.length > 0 && (
                          <span
                            className="badge"
                            style={{ background: 'rgba(16,185,129,0.16)', color: '#10b981', fontSize: 10.5 }}
                          >
                            ✓ {summary.completedTodos.length}
                          </span>
                        )}
                        {summary && summary.pendingTodos.length > 0 && (
                          <span
                            className="badge"
                            style={{ background: 'rgba(245,158,11,0.16)', color: '#f59e0b', fontSize: 10.5 }}
                          >
                            ○ {summary.pendingTodos.length}
                          </span>
                        )}
                      </div>

                      {summary && summary.completedTodos.length > 0 && (
                        <div
                          style={{
                            fontSize: 11,
                            color: 'var(--text-muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            width: '100%'
                          }}
                        >
                          {summary.completedTodos[0].title}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right Selected Day Detail Pane */}
            <aside className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="section-header-row" style={{ marginBottom: 0 }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>{chineseFullDate(focusedDay)}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    完成 {focusedDayActivity.completedTodos.length} · 待办 {focusedDayActivity.pendingTodos.length} · 截止{' '}
                    {focusedDayActivity.dueTodos.length}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setAnchorDate(focusedDay);
                    setMode('day');
                  }}
                >
                  进入日视图
                </button>
              </div>

              {renderDayMarkControl()}

              {focusedDayActivity.dueTodos.length > 0 && (
                <div>
                  <div className="field-label" style={{ marginBottom: 6 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#ef4444' }}>
                      <Clock size={12} /> 当日截止事项
                    </span>
                  </div>
                  <div className="todo-list">
                    {focusedDayActivity.dueTodos.map((item) => (
                      <TodoRow key={item.id} item={item} compact />
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="field-label" style={{ marginBottom: 6 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#10b981' }}>
                    <CheckCircle2 size={12} /> 当日已完成（{focusedDayActivity.completedTodos.length}）
                  </span>
                </div>
                {focusedDayActivity.completedTodos.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>当日暂无已完成记录</div>
                ) : (
                  <div className="todo-list">
                    {focusedDayActivity.completedTodos.map((item) => (
                      <TodoRow key={item.id} item={item} compact />
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="field-label" style={{ marginBottom: 6 }}>
                  当日未完成（{focusedDayActivity.pendingTodos.length}）
                </div>
                {focusedDayActivity.pendingTodos.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>当日无未完成事项</div>
                ) : (
                  <div className="todo-list">
                    {focusedDayActivity.pendingTodos.map((item) => (
                      <TodoRow key={item.id} item={item} compact />
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="field-label" style={{ marginBottom: 6 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <FileText size={12} /> 当日工作记录
                  </span>
                </div>
                {focusedDayActivity.hasLogContent ? (
                  <div
                    style={{
                      fontSize: 12.5,
                      color: 'var(--text-secondary)',
                      background: 'var(--bg-input)',
                      padding: 10,
                      borderRadius: 8,
                      whiteSpace: 'pre-wrap',
                      maxHeight: 160,
                      overflowY: 'auto'
                    }}
                  >
                    {focusedDayActivity.dailyLog?.content}
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>暂无工作记录</div>
                )}
              </div>
            </aside>
          </div>
        )}

        {/* WEEK VIEW */}
        {mode === 'week' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <section className="panel-card">
              <div className="section-header-row">
                <h3 className="section-title">
                  <Layers size={15} color="var(--accent)" />
                  本周大方向目标（{currentWkLabel(currentWeekKey)}）
                </h3>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setSelectedWeekAnchor(anchorDate);
                    setActiveSection('weekly');
                  }}
                >
                  打开周看板与总结
                </button>
              </div>
              {weekBigTodos.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>本周暂无周级大方向待办</div>
              ) : (
                <div className="todo-list">
                  {weekBigTodos.map((item) => (
                    <TodoRow key={item.id} item={item} />
                  ))}
                </div>
              )}
              {weekSummaryNote && weekSummaryNote.content.trim() && (
                <div
                  style={{
                    marginTop: 12,
                    padding: '10px 12px',
                    borderRadius: 8,
                    background: 'var(--bg-input)',
                    fontSize: 12.5,
                    color: 'var(--text-secondary)'
                  }}
                >
                  <strong>周总结摘录：</strong>
                  {weekSummaryNote.content
                    .split(/\r?\n/)
                    .filter((l) => l.trim())
                    .slice(0, 3)
                    .join(' · ')}
                </div>
              )}
            </section>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
                gap: 12
              }}
            >
              {weekDays.map((d) => {
                const act = dayActivityFor(d);
                const sched = getDayScheduleInfo(d, customDayMarks);
                const isToday = isSameDay(d, today);
                return (
                  <div
                    key={dayKey(d)}
                    className="panel-card"
                    style={{
                      borderColor: isToday ? 'var(--accent)' : undefined,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8
                    }}
                  >
                    <div className="section-header-row" style={{ marginBottom: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong>
                          {d.getMonth() + 1}/{d.getDate()} {weekdayShortName(d)}
                        </strong>
                        {isToday && (
                          <span
                            className="badge"
                            style={{ background: 'var(--accent)', color: '#fff' }}
                          >
                            今天
                          </span>
                        )}
                        {sched.badge && (
                          <span
                            className="cal-day-badge"
                            style={{
                              background:
                                sched.kind === 'weekend'
                                  ? 'rgba(100,116,139,0.16)'
                                  : `${sched.colorHex ?? '#64748B'}22`,
                              color: sched.colorHex ?? 'var(--text-muted)'
                            }}
                          >
                            {sched.badge}
                            {sched.label && sched.kind !== 'weekend' && sched.label !== sched.badge
                              ? ` · ${sched.label}`
                              : ''}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          selectDay(d);
                          setAnchorDate(d);
                          setMode('day');
                        }}
                      >
                        详情
                      </button>
                    </div>

                    <div style={{ display: 'flex', gap: 6, fontSize: 11.5 }}>
                      <span
                        className="badge"
                        style={{ background: 'rgba(16,185,129,0.14)', color: '#10b981' }}
                      >
                        已完成 {act.completedTodos.length}
                      </span>
                      <span
                        className="badge"
                        style={{ background: 'rgba(245,158,11,0.14)', color: '#f59e0b' }}
                      >
                        待办 {act.pendingTodos.length}
                      </span>
                    </div>

                    <div className="todo-list">
                      {act.pendingTodos.slice(0, 4).map((t) => (
                        <TodoRow key={t.id} item={t} compact />
                      ))}
                      {act.completedTodos.slice(0, 4).map((t) => (
                        <TodoRow key={t.id} item={t} compact />
                      ))}
                      {!act.hasAnyActivity && (
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 0' }}>
                          无记录
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* DAY PANORAMA VIEW */}
        {mode === 'day' && (
          <div className="dashboard-cols">
            <section className="panel-card">
              <div className="section-header-row">
                <h3 className="section-title">当日待办与完成清单</h3>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  已完成 {focusedDayActivity.completedTodos.length} · 待办 {focusedDayActivity.pendingTodos.length}
                </span>
              </div>

              <div style={{ marginBottom: 12 }}>{renderDayMarkControl()}</div>

              <QuickAddBar
                scope="daily"
                targetDate={focusedDay}
                placeholder={`给 ${chineseFullDate(focusedDay)} 添加一条待办...`}
              />

              {focusedDayActivity.pendingTodos.length > 0 && (
                <div style={{ marginBottom: 14 }}>
                  <div className="field-label" style={{ marginBottom: 6 }}>
                    待处理（{focusedDayActivity.pendingTodos.length}）
                  </div>
                  <div className="todo-list">
                    {focusedDayActivity.pendingTodos.map((item) => (
                      <TodoRow key={item.id} item={item} />
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="field-label" style={{ marginBottom: 6, color: '#10b981' }}>
                  当日已完成（{focusedDayActivity.completedTodos.length}）
                </div>
                {focusedDayActivity.completedTodos.length === 0 ? (
                  <div className="empty-state" style={{ padding: 20 }}>
                    当日暂无已完成待办
                  </div>
                ) : (
                  <div className="todo-list">
                    {focusedDayActivity.completedTodos.map((item) => (
                      <TodoRow key={item.id} item={item} />
                    ))}
                  </div>
                )}
              </div>
            </section>

            <section className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="section-header-row" style={{ marginBottom: 0 }}>
                <h3 className="section-title">
                  <FileText size={15} color="var(--accent)" />
                  当日工作日志（Markdown）
                </h3>
                <button type="button" className="btn btn-sm" onClick={handleAppendCompletedToLog}>
                  <Sparkles size={13} /> 汇总当日已完成
                </button>
              </div>
              <MarkdownEditor
                value={dayLogContent}
                onChange={(val) => upsertDailyLog(focusedDay, val)}
                minHeight={380}
                defaultMode="edit"
                placeholder="记录当天完成的工作详情、会议结论或明日衔接事项..."
              />
            </section>
          </div>
        )}
      </div>
    </div>
  );
};

function currentWkLabel(wk: string): string {
  return `${wk}周待办`;
}
