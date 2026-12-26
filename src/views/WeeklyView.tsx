import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardCopy,
  Download,
  GitCommitHorizontal,
  Layers,
  Loader2,
  RotateCcw,
  Sparkles,
  Wand2
} from 'lucide-react';
import {
  AI_REPORT_STYLES,
  AIReportStyle,
  REPORT_TEMPLATES,
  ReportTemplateId,
  WeeklyTabMode
} from '../shared/types';
import {
  addingWeeks,
  dayKey,
  daysOfWeek,
  endOfWeek,
  startOfDay,
  startOfWeek,
  weekDisplayTitle,
  weekKey,
  weekRangeText,
  weekdayShortName
} from '../shared/dateHelpers';
import {
  collectPeriodReportData,
  formatReportForIM,
  renderReportFromTemplate
} from '../shared/reportEngine';
import { useApp } from '../store/AppContext';
import { QuickAddBar } from '../components/QuickAddBar';
import { TodoRow } from '../components/TodoRow';
import { MarkdownEditor } from '../components/MarkdownEditor';
import { GitTraceModal } from '../components/GitTraceModal';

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
    activeNotes,
    activeFocusSessions,
    settings,
    sortTodosForDashboard,
    weeklySummaryFor,
    upsertWeeklySummary,
    generateSmartWeeklySummary,
    polishReportWithAI,
    rolloverWeekUnfinishedToNextWeek,
    exportWeekMarkdown,
    openSettingsTab,
    showToast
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
  const [templateId, setTemplateId] = useState<ReportTemplateId>(
    settings.defaultReportTemplate || 'standard'
  );
  const [aiStyle, setAiStyle] = useState<AIReportStyle>(settings.aiDefaultStyle || 'polish');
  const [aiPolishing, setAiPolishing] = useState(false);
  const [preAiBackup, setPreAiBackup] = useState<{ wk: string; content: string } | null>(null);
  const [copiedIM, setCopiedIM] = useState(false);
  const [gitModalOpen, setGitModalOpen] = useState(false);

  useEffect(() => {
    setTemplateId(settings.defaultReportTemplate || 'standard');
  }, [settings.defaultReportTemplate]);

  useEffect(() => {
    setAiStyle(settings.aiDefaultStyle || 'polish');
  }, [settings.aiDefaultStyle]);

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

  const handleAIPolishWeek = async () => {
    if (aiPolishing) return;
    const data = collectPeriodReportData(
      { kind: 'weekly', anchorDate: selectedWeekAnchor },
      activeTodos,
      activeNotes,
      activeFocusSessions
    );
    const baseDraft =
      summaryContent.trim() ||
      renderReportFromTemplate(data, templateId, settings.customReportTemplate);

    setAiPolishing(true);
    try {
      const res = await polishReportWithAI(data, baseDraft, aiStyle);
      if (res.ok && res.content) {
        setPreAiBackup({ wk, content: summaryContent });
        upsertWeeklySummary(wk, res.content);
      }
    } finally {
      setAiPolishing(false);
    }
  };

  const handleCopyIM = async () => {
    if (!summaryContent.trim()) {
      showToast('周总结为空，请先点击「智能汇总」生成内容');
      return;
    }
    try {
      await navigator.clipboard.writeText(formatReportForIM(summaryContent));
      setCopiedIM(true);
      showToast('已复制为飞书 / 钉钉易读格式');
      window.setTimeout(() => setCopiedIM(false), 1800);
    } catch {
      showToast('复制失败，请手动复制文本');
    }
  };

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
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {tab === 'todos' && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setGitModalOpen(true)}
              title="扫描本周本地 Git 提交，导入为已完成记录或追加至周总结"
            >
              <GitCommitHorizontal size={13} color="#8b5cf6" /> Git 采集
            </button>
          )}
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
    <section className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
      <div className="section-header-row" style={{ marginBottom: 0, flexWrap: 'wrap', gap: 8 }}>
        <div>
          <h2 className="section-title">{wk} 周总结</h2>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
            兼容 Typora 格式（{wk}周总结.md）
            {settings.aiEnabled && settings.aiModel ? ` · AI 模型：${settings.aiModel}` : ''}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <select
            className="chip-select"
            value={templateId}
            onChange={(e) => setTemplateId(e.target.value as ReportTemplateId)}
            title="选择汇总模板"
          >
            {REPORT_TEMPLATES.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                模板：{tpl.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => generateSmartWeeklySummary(selectedWeekAnchor, templateId)}
          >
            <Sparkles size={13} /> 汇总本周完成
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setGitModalOpen(true)}
            title="扫描本周本地 Git 提交，追加到周总结草稿后可直接配合「AI 润色」"
          >
            <GitCommitHorizontal size={13} color="#8b5cf6" /> Git 采集
          </button>

          <select
            className="chip-select"
            value={aiStyle}
            onChange={(e) => setAiStyle(e.target.value as AIReportStyle)}
            title="选择 AI 润色风格"
          >
            {AI_REPORT_STYLES.map((st) => (
              <option key={st.id} value={st.id}>
                风格：{st.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={aiPolishing}
            onClick={() => void handleAIPolishWeek()}
            title={
              settings.aiEnabled
                ? `使用 ${settings.aiModel || 'AI'} 润色当前周报`
                : '点击前往配置 AI 模型（支持 DeepSeek / 通义 / 本地 Ollama）'
            }
          >
            {aiPolishing ? (
              <>
                <Loader2 size={13} className="spin" /> AI 润色中...
              </>
            ) : (
              <>
                <Wand2 size={13} /> AI 润色
              </>
            )}
          </button>

          {preAiBackup && preAiBackup.wk === wk && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                upsertWeeklySummary(wk, preAiBackup.content);
                setPreAiBackup(null);
                showToast('已恢复 AI 润色前的周总结');
              }}
              title="撤回本次 AI 润色"
            >
              <RotateCcw size={12.5} /> 撤回润色
            </button>
          )}

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleCopyIM()}
            title="去除 Markdown 符号，一键复制粘贴到飞书、钉钉或企业微信"
          >
            {copiedIM ? <Check size={13} color="#10b981" /> : <ClipboardCopy size={13} />}
            {copiedIM ? '已复制' : '复制给飞书/钉钉'}
          </button>

          {!settings.aiEnabled && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ fontSize: 11.5 }}
              onClick={() => openSettingsTab('ai')}
            >
              配置 AI / 模板
            </button>
          )}
        </div>
      </div>

      <MarkdownEditor
        value={summaryContent}
        onChange={(val) => upsertWeeklySummary(wk, val)}
        minHeight={460}
        defaultMode={tab === 'split' ? 'edit' : 'split'}
        placeholder={`# ${wk} 周总结\n\n点击上方「汇总本周完成」按模板自动聚合，再点击「AI 润色」一键打磨成专业周报...`}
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

      <GitTraceModal
        open={gitModalOpen}
        onClose={() => setGitModalOpen(false)}
        initialSince={startOfWeek(selectedWeekAnchor)}
        initialUntil={endOfWeek(selectedWeekAnchor)}
        destinationLabel="本周总结"
        onAppendMarkdown={(md, commits) => {
          const merged = summaryContent.trim() ? `${summaryContent.trim()}\n\n${md}` : md;
          upsertWeeklySummary(wk, merged);
          if (tab === 'todos' && enabledTabs.includes('summary')) {
            setTab('summary');
          }
          showToast(`已将 ${commits.length} 条 Git 提交追加到 ${wk} 周总结，可直接点击「AI 润色」`);
        }}
      />
    </div>
  );
};
