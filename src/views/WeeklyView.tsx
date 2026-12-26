import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Layers,
  Sparkles
} from 'lucide-react';
import { WeeklyTabMode } from '../shared/types';
import {
  addingWeeks,
  dayKey,
  daysOfWeek,
  startOfDay,
  weekDisplayTitle,
  weekKey,
  weekRangeText,
  weekdayShortName
} from '../shared/dateHelpers';
import { useApp } from '../store/AppContext';
import { QuickAddBar } from '../components/QuickAddBar';
import { TodoRow } from '../components/TodoRow';
import { MarkdownEditor } from '../components/MarkdownEditor';

const WEEKLY_TABS: Array<{ id: WeeklyTabMode; label: string }> = [
  { id: 'todos', label: '周待办' },
  { id: 'summary', label: '周总结' },
  { id: 'split', label: '双栏视图' }
];

export const WeeklyView: React.FC = () => {
  const {
    selectedWeekAnchor,
    setSelectedWeekAnchor,
    preferredWeeklyTab,
    setPreferredWeeklyTab,
    activeTodos,
    settings,
    sortTodosForDashboard,
    weeklySummaryFor,
    upsertWeeklySummary,
    generateSmartWeeklySummary,
    rolloverWeekUnfinishedToNextWeek,
    exportWeekMarkdown
  } = useApp();

  const enabledTabs =
    settings.enabledWeeklyTabs && settings.enabledWeeklyTabs.length > 0
      ? settings.enabledWeeklyTabs
      : (['todos', 'summary', 'split'] as WeeklyTabMode[]);

  // Default tab is ALWAYS 周待办 ('todos') when enabled, unless explicitly routed to summary/split
  const [tab, setTab] = useState<WeeklyTabMode>(() =>
    preferredWeeklyTab && enabledTabs.includes(preferredWeeklyTab)
      ? preferredWeeklyTab
      : enabledTabs.includes('todos')
      ? 'todos'
      : enabledTabs[0]
  );
  const [showDailyBreakdown, setShowDailyBreakdown] = useState(false);

  useEffect(() => {
    if (preferredWeeklyTab && enabledTabs.includes(preferredWeeklyTab)) {
      setTab(preferredWeeklyTab);
      setPreferredWeeklyTab(null);
    }
  }, [preferredWeeklyTab, enabledTabs, setPreferredWeeklyTab]);

  useEffect(() => {
    if (!enabledTabs.includes(tab)) {
      setTab(enabledTabs[0]);
    }
  }, [enabledTabs, tab]);

  const wk = weekKey(selectedWeekAnchor);
  const weekTodos = useMemo(
    () =>
      sortTodosForDashboard(
        activeTodos.filter((t) => t.scope === 'weekly' && weekKey(new Date(t.targetDate)) === wk)
      ),
    [activeTodos, wk, sortTodosForDashboard]
  );

  const pendingWeekly = weekTodos.filter((t) => !t.isCompleted);
  const completedWeekly = weekTodos.filter((t) => t.isCompleted);
  const summaryContent = weeklySummaryFor(wk)?.content ?? '';

  const dailyOfWeek = useMemo(() => {
    const days = daysOfWeek(selectedWeekAnchor);
    return days.map((d) => {
      const dk = dayKey(d);
      const items = activeTodos.filter(
        (t) => t.scope === 'daily' && dayKey(new Date(t.targetDate)) === dk
      );
      return { date: d, dk, items };
    });
  }, [activeTodos, selectedWeekAnchor]);

  const weeklyTodosPanel = (
    <section className="panel-card">
      <div className="section-header-row">
        <div>
          <h2 className="section-title">
            <Layers size={16} color="var(--accent)" />
            {wk} 周待办
            <span className="nav-badge">{pendingWeekly.length}</span>
          </h2>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
            已完成 {completedWeekly.length} / {weekTodos.length} 项 · 直接点击左侧圆圈即可勾选完成
          </div>
        </div>
        {pendingWeekly.length > 0 && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => rolloverWeekUnfinishedToNextWeek(selectedWeekAnchor)}
          >
            <ArrowRightCircle size={13} /> 未完成顺延至下周
          </button>
        )}
      </div>

      <QuickAddBar
        scope="weekly"
        targetDate={selectedWeekAnchor}
        placeholder={`添加 ${wk} 周重点待办（支持 #标签，回车直接添加）...`}
      />

      <div className="todo-list">
        {pendingWeekly.map((item) => (
          <TodoRow key={item.id} item={item} />
        ))}
        {pendingWeekly.length === 0 && (
          <div className="empty-state" style={{ padding: 24 }}>
            本周重点待办已全部完成！
          </div>
        )}
      </div>

      {completedWeekly.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div className="field-label" style={{ marginBottom: 8 }}>
            已完成周重点（{completedWeekly.length}）
          </div>
          <div className="todo-list">
            {completedWeekly.map((item) => (
              <TodoRow key={item.id} item={item} />
            ))}
          </div>
        </div>
      )}

      {/* Optional Daily Breakdown Accordion */}
      <div style={{ marginTop: 18, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ width: '100%', justifyContent: 'space-between' }}
          onClick={() => setShowDailyBreakdown((v) => !v)}
        >
          <span>查看本周每日落地拆解（周一 ~ 周日）</span>
          {showDailyBreakdown ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        {showDailyBreakdown && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
            {dailyOfWeek.map(({ date, dk, items }) => (
              <div
                key={dk}
                style={{
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border)'
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: items.length ? 6 : 0 }}>
                  {date.getMonth() + 1}月{date.getDate()}日 {weekdayShortName(date)}（{items.length} 项）
                </div>
                {items.length > 0 && (
                  <div className="todo-list">
                    {items.map((t) => (
                      <TodoRow key={t.id} item={t} compact />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );

  const weeklySummaryPanel = (
    <section className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="section-header-row" style={{ marginBottom: 0 }}>
        <div>
          <h2 className="section-title">{wk} 周总结</h2>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
            兼容 Typora 格式（导出为 {wk}周总结.md）
          </div>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => generateSmartWeeklySummary(selectedWeekAnchor)}
        >
          <Sparkles size={13} /> 智能汇总本周完成
        </button>
      </div>

      <MarkdownEditor
        value={summaryContent}
        onChange={(val) => upsertWeeklySummary(wk, val)}
        minHeight={460}
        defaultMode={tab === 'split' ? 'edit' : 'split'}
        placeholder={`# ${wk} 周总结\n\n点击右上角「智能汇总本周完成」自动汇总本周已完成事项与每日记录...`}
      />
    </section>
  );

  return (
    <div className="main-content">
      <div className="view-header" data-tauri-drag-region>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="btn btn-icon no-drag"
            onClick={() => setSelectedWeekAnchor(addingWeeks(-1, selectedWeekAnchor))}
            title="上一周"
          >
            <ChevronLeft size={15} />
          </button>
          <div>
            <h1 className="view-title">
              {weekDisplayTitle(selectedWeekAnchor)}
              <span
                className="badge"
                style={{ background: 'rgba(245, 158, 11, 0.18)', color: '#f59e0b', fontSize: 12 }}
              >
                {wk}
              </span>
            </h1>
            <div className="view-subtitle">{weekRangeText(selectedWeekAnchor)}</div>
          </div>
          <button
            type="button"
            className="btn btn-icon no-drag"
            onClick={() => setSelectedWeekAnchor(addingWeeks(1, selectedWeekAnchor))}
            title="下一周"
          >
            <ChevronRight size={15} />
          </button>
          <button
            type="button"
            className="btn btn-sm no-drag"
            onClick={() => setSelectedWeekAnchor(startOfDay(new Date()))}
          >
            本周
          </button>
        </div>

        <div className="no-drag" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {/* ORDER: 周待办 FIRST & DEFAULT -> 周总结 -> 双栏视图 (respects custom enabled tabs) */}
          <div className="segmented">
            {WEEKLY_TABS.filter((t) => enabledTabs.includes(t.id)).map((t) => (
              <button
                key={t.id}
                type="button"
                className={`segmented-btn${tab === t.id ? ' active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void exportWeekMarkdown(selectedWeekAnchor)}
          >
            <Download size={13} /> 导出本周 MD
          </button>
        </div>
      </div>

      <div className="view-scroll">
        {tab === 'todos' && weeklyTodosPanel}
        {tab === 'summary' && weeklySummaryPanel}
        {tab === 'split' && (
          <div className="dashboard-cols">
            {weeklyTodosPanel}
            {weeklySummaryPanel}
          </div>
        )}
      </div>
    </div>
  );
};
