import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  BarChart3,
  BookmarkPlus,
  Check,
  ClipboardCopy,
  Download,
  FileCheck2,
  FolderInput,
  GitCommitHorizontal,
  ListChecks,
  Loader2,
  RotateCcw,
  Sparkles,
  Wand2
} from 'lucide-react';
import {
  AI_REPORT_STYLES,
  AIReportStyle,
  REPORT_TEMPLATES,
  ReportTemplateId
} from '../shared/types';
import {
  collectPeriodReportData,
  formatReportForIM,
  renderReportFromTemplate,
  ReportPeriodSpec
} from '../shared/reportEngine';
import { formatFocusMinutes } from '../shared/focusEngine';
import { useApp } from '../store/AppContext';
import { MarkdownEditor } from '../components/MarkdownEditor';
import { GitTraceModal } from '../components/GitTraceModal';

type ArchiveSubTab = 'weeks' | 'reports';
type MultiPeriodKind = 'monthly' | 'quarterly' | 'yearly';

export const ArchiveView: React.FC = () => {
  const {
    archiveWeeks,
    activeTodos,
    activeNotes,
    activeFocusSessions,
    tagByName,
    settings,
    setSelectedWeekAnchor,
    setActiveSection,
    importTyporaFromPicker,
    exportAllMarkdown,
    polishReportWithAI,
    saveReportAsQuickNote,
    openSettingsTab,
    showToast
  } = useApp();

  const now = useMemo(() => new Date(), []);
  const [subTab, setSubTab] = useState<ArchiveSubTab>('weeks');
  const [periodKind, setPeriodKind] = useState<MultiPeriodKind>('monthly');
  const [year, setYear] = useState<number>(now.getFullYear());
  const [month, setMonth] = useState<number>(now.getMonth() + 1);
  const [quarter, setQuarter] = useState<1 | 2 | 3 | 4>(
    (Math.floor(now.getMonth() / 3) + 1) as 1 | 2 | 3 | 4
  );

  const [templateId, setTemplateId] = useState<ReportTemplateId>(
    settings.defaultReportTemplate || 'standard'
  );
  const [aiStyle, setAiStyle] = useState<AIReportStyle>(settings.aiDefaultStyle || 'polish');
  const [reportDraft, setReportDraft] = useState<string>('');
  const [aiPolishing, setAiPolishing] = useState(false);
  const [preAiBackup, setPreAiBackup] = useState<string | null>(null);
  const [copiedIM, setCopiedIM] = useState(false);
  const [gitModalOpen, setGitModalOpen] = useState(false);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>([now.getFullYear(), now.getFullYear() - 1]);
    for (const t of activeTodos) {
      const y = new Date(t.completedAt || t.targetDate).getFullYear();
      if (y >= 2020 && y <= 2035) yrs.add(y);
    }
    return [...yrs].sort((a, b) => b - a);
  }, [activeTodos, now]);

  const periodSpec: ReportPeriodSpec = useMemo(() => {
    if (periodKind === 'monthly') return { kind: 'monthly', year, month };
    if (periodKind === 'quarterly') return { kind: 'quarterly', year, quarter };
    return { kind: 'yearly', year };
  }, [periodKind, year, month, quarter]);

  const periodData = useMemo(
    () => collectPeriodReportData(periodSpec, activeTodos, activeNotes, activeFocusSessions),
    [periodSpec, activeTodos, activeNotes, activeFocusSessions]
  );

  // Suggest best matching template when switching period type
  const handleSelectPeriodKind = (next: MultiPeriodKind) => {
    setPeriodKind(next);
    if (next === 'yearly') {
      setTemplateId('yearEnd');
    } else if (next === 'quarterly') {
      setTemplateId('star');
    } else {
      setTemplateId(settings.defaultReportTemplate || 'standard');
    }
  };

  // Auto-render report preview whenever period or template changes
  useEffect(() => {
    if (subTab !== 'reports') return;
    setReportDraft(
      renderReportFromTemplate(periodData, templateId, settings.customReportTemplate)
    );
    setPreAiBackup(null);
  }, [subTab, periodData, templateId, settings.customReportTemplate]);

  const handleRegenerate = () => {
    setReportDraft(
      renderReportFromTemplate(periodData, templateId, settings.customReportTemplate)
    );
    setPreAiBackup(null);
    showToast(`已重新汇总生成「${periodData.title}」`);
  };

  const handleAIPolish = async () => {
    if (aiPolishing) return;
    const baseDraft =
      reportDraft.trim() ||
      renderReportFromTemplate(periodData, templateId, settings.customReportTemplate);
    setAiPolishing(true);
    try {
      const res = await polishReportWithAI(periodData, baseDraft, aiStyle);
      if (res.ok && res.content) {
        setPreAiBackup(reportDraft);
        setReportDraft(res.content);
      }
    } finally {
      setAiPolishing(false);
    }
  };

  const handleCopyIM = async () => {
    if (!reportDraft.trim()) return;
    try {
      await navigator.clipboard.writeText(formatReportForIM(reportDraft));
      setCopiedIM(true);
      showToast('已复制为飞书 / 钉钉易读格式');
      window.setTimeout(() => setCopiedIM(false), 1800);
    } catch {
      showToast('复制失败，请手动复制文本');
    }
  };

  const handleExportMd = async () => {
    if (!reportDraft.trim()) return;
    const res = await window.pulseNote.exportSingleMarkdown({
      defaultFileName: `${periodData.filePrefix}.md`,
      content: reportDraft
    });
    if (res.ok && res.filePath) {
      showToast(`已导出 Markdown：${res.filePath}`);
    } else if (res.error && res.error !== '已取消导出') {
      showToast(`导出失败：${res.error}`);
    }
  };

  const handleSaveToNotes = () => {
    if (!reportDraft.trim()) return;
    const periodTag =
      periodKind === 'yearly' ? '年终总结' : periodKind === 'quarterly' ? '季度述职' : '月度总结';
    saveReportAsQuickNote(periodData.title, reportDraft, ['报告总结', periodTag]);
  };

  const maxMonthlyCount = useMemo(
    () => Math.max(1, ...periodData.stats.monthlyCounts.map((m) => m.completed)),
    [periodData.stats.monthlyCounts]
  );

  return (
    <div className="main-content">
      <div className="view-header" data-tauri-drag-region>
        <div>
          <h1 className="view-title">
            {subTab === 'weeks' ? (
              <Archive size={19} color="#10b981" />
            ) : (
              <BarChart3 size={19} color="var(--accent)" />
            )}
            {subTab === 'weeks' ? '归档与总结中心' : '多周期报告 · 月报 / 季报 / 年终总结'}
          </h1>
          <div className="view-subtitle">
            {subTab === 'weeks'
              ? '按 Typora 周五日期归档历史周报，也可一键聚合生成月报、季度述职与年终总结'
              : '基于真实完成记录、每日日志与历史周报自动量化汇总，支持 AI 一键润色与多平台导出'}
          </div>
        </div>

        <div className="no-drag" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="segmented">
            <button
              type="button"
              className={`segmented-btn${subTab === 'weeks' ? ' active' : ''}`}
              onClick={() => setSubTab('weeks')}
            >
              按周归档（{archiveWeeks.length}）
            </button>
            <button
              type="button"
              className={`segmented-btn${subTab === 'reports' ? ' active' : ''}`}
              onClick={() => setSubTab('reports')}
            >
              <Sparkles size={12} style={{ marginRight: 4, verticalAlign: '-1px' }} />
              月报 · 季报 · 年终总结
            </button>
          </div>

          {subTab === 'weeks' && (
            <>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void importTyporaFromPicker('folder')}
              >
                <FolderInput size={13} /> 导入 Typora
              </button>
              <button type="button" className="btn btn-sm" onClick={() => void exportAllMarkdown()}>
                <Download size={13} /> 全量导出 MD
              </button>
            </>
          )}
        </div>
      </div>

      <div className="view-scroll">
        {subTab === 'weeks' ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
              gap: 12
            }}
          >
            {archiveWeeks.map((week) => {
              const pct =
                week.weeklyTodoTotal > 0
                  ? Math.round((week.weeklyTodoCompleted / week.weeklyTodoTotal) * 100)
                  : 0;
              return (
                <div
                  key={week.weekKey}
                  className="panel-card"
                  style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 10 }}
                  onClick={() => {
                    setSelectedWeekAnchor(new Date(week.anchorDate));
                    setActiveSection('weekly');
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14.5 }}>{week.weekTitle}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{week.rangeText}</div>
                    </div>
                    <span
                      className="badge"
                      style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      {week.weekKey}
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <span className="badge" style={{ background: 'var(--bg-pill)', color: 'var(--text-secondary)' }}>
                      <ListChecks size={11} /> {week.weekKey}周待办 · {week.weeklyTodoCompleted}/
                      {week.weeklyTodoTotal}
                    </span>
                    <span
                      className="badge"
                      style={{
                        background: week.hasSummary ? 'rgba(16,185,129,0.15)' : 'var(--bg-pill)',
                        color: week.hasSummary ? '#10b981' : 'var(--text-muted)'
                      }}
                    >
                      <FileCheck2 size={11} /> {week.weekKey}周总结 ·{' '}
                      {week.hasSummary ? '已撰写' : '未撰写'}
                    </span>
                  </div>

                  {week.weeklyTodoTotal > 0 && (
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  )}

                  {week.summaryPreview && (
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--text-muted)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      {week.summaryPreview}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Period Selector Bar */}
            <section className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div className="segmented">
                    {(
                      [
                        ['monthly', '月度总结'],
                        ['quarterly', '季度述职'],
                        ['yearly', '年终总结']
                      ] as Array<[MultiPeriodKind, string]>
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        className={`segmented-btn${periodKind === k ? ' active' : ''}`}
                        onClick={() => handleSelectPeriodKind(k)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <select
                    className="chip-select"
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value))}
                  >
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        {y} 年
                      </option>
                    ))}
                  </select>

                  {periodKind === 'monthly' && (
                    <select
                      className="chip-select"
                      value={month}
                      onChange={(e) => setMonth(Number(e.target.value))}
                    >
                      {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                        <option key={m} value={m}>
                          {m} 月
                        </option>
                      ))}
                    </select>
                  )}

                  {periodKind === 'quarterly' && (
                    <select
                      className="chip-select"
                      value={quarter}
                      onChange={(e) => setQuarter(Number(e.target.value) as 1 | 2 | 3 | 4)}
                    >
                      {([1, 2, 3, 4] as const).map((q) => (
                        <option key={q} value={q}>
                          Q{q}（{(q - 1) * 3 + 1}~{q * 3}月）
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Quick shortcuts */}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => {
                      handleSelectPeriodKind('monthly');
                      setYear(now.getFullYear());
                      setMonth(now.getMonth() + 1);
                    }}
                  >
                    本月
                  </button>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => {
                      const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
                      handleSelectPeriodKind('monthly');
                      setYear(prev.getFullYear());
                      setMonth(prev.getMonth() + 1);
                    }}
                  >
                    上月
                  </button>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => {
                      handleSelectPeriodKind('quarterly');
                      setYear(now.getFullYear());
                      setQuarter((Math.floor(now.getMonth() / 3) + 1) as 1 | 2 | 3 | 4);
                    }}
                  >
                    本季度
                  </button>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => {
                      handleSelectPeriodKind('yearly');
                      setYear(now.getFullYear());
                    }}
                  >
                    {now.getFullYear()} 全年
                  </button>
                </div>
              </div>

              {/* KPI Metrics Grid */}
              <div className="report-kpi-grid">
                <div className="report-kpi-card">
                  <div className="report-kpi-label">累计完成任务</div>
                  <div className="report-kpi-value">{periodData.stats.totalCompleted}</div>
                  <div className="report-kpi-sub">
                    周重点 {periodData.stats.weeklyCompleted} · 日待办 {periodData.stats.dailyCompleted} · 高优{' '}
                    {periodData.stats.highPriorityCompleted}
                  </div>
                </div>

                <div className="report-kpi-card">
                  <div className="report-kpi-label">周重点达成率</div>
                  <div className="report-kpi-value">
                    {periodData.stats.weeklyTotal > 0
                      ? `${periodData.stats.weeklyCompletionRate}%`
                      : '—'}
                  </div>
                  <div className="progress-track" style={{ marginTop: 6 }}>
                    <div
                      className="progress-fill"
                      style={{ width: `${periodData.stats.weeklyCompletionRate}%` }}
                    />
                  </div>
                </div>

                <div className="report-kpi-card">
                  <div className="report-kpi-label">活跃记录与深度专注</div>
                  <div className="report-kpi-value">
                    {periodData.stats.focusTotalMinutes > 0
                      ? formatFocusMinutes(periodData.stats.focusTotalMinutes, true)
                      : `${periodData.stats.activeDays} 天`}
                  </div>
                  <div className="report-kpi-sub">
                    {periodData.stats.focusTotalMinutes > 0
                      ? `活跃 ${periodData.stats.activeDays} 天 · ${periodData.stats.focusPomodoroCount} 番茄 · ${periodData.stats.loggedDays} 篇日志`
                      : `日志 ${periodData.stats.loggedDays} 篇 · 周报 ${periodData.stats.weeklySummaryCount} 篇`}
                  </div>
                </div>

                <div className="report-kpi-card">
                  <div className="report-kpi-label">主要投入方向</div>
                  {periodData.stats.tagBreakdown.length === 0 ? (
                    <div className="report-kpi-sub" style={{ marginTop: 8 }}>
                      该周期暂无已完成记录
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 6 }}>
                      {periodData.stats.tagBreakdown.slice(0, 3).map((t) => {
                        const color = tagByName.get(t.name)?.colorHex || 'var(--accent)';
                        return (
                          <div key={t.name} className="report-tag-bar-row">
                            <span className="report-tag-bar-name">{t.name}</span>
                            <div className="report-tag-bar-track">
                              <div
                                className="report-tag-bar-fill"
                                style={{ width: `${Math.max(8, t.percent)}%`, background: color }}
                              />
                            </div>
                            <span className="report-tag-bar-pct">{t.percent}%</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Monthly Trend Chart (for quarterly / yearly) */}
              {periodData.stats.monthlyCounts.length > 0 && (
                <div className="report-trend-box">
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
                    月度完成任务趋势（{periodData.rangeText}）
                  </div>
                  <div className="report-trend-bars">
                    {periodData.stats.monthlyCounts.map((m) => {
                      const pct = Math.round((m.completed / maxMonthlyCount) * 100);
                      return (
                        <div key={m.month} className="report-trend-col">
                          <span className="report-trend-num">{m.completed || ''}</span>
                          <div className="report-trend-track">
                            <div
                              className="report-trend-fill"
                              style={{ height: `${m.completed > 0 ? Math.max(10, pct) : 0}%` }}
                            />
                          </div>
                          <span className="report-trend-label">{m.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Report Editor + AI Polish + Export */}
            <section className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              <div className="section-header-row" style={{ marginBottom: 0, flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <h2 className="section-title">{periodData.title}</h2>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                    统计范围：{periodData.rangeText}
                    {settings.aiEnabled && settings.aiModel ? ` · AI 模型：${settings.aiModel}` : ''}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <select
                    className="chip-select"
                    value={templateId}
                    onChange={(e) => setTemplateId(e.target.value as ReportTemplateId)}
                  >
                    {REPORT_TEMPLATES.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        模板：{tpl.title}
                      </option>
                    ))}
                  </select>

                  <button type="button" className="btn btn-sm" onClick={handleRegenerate}>
                    <Sparkles size={13} /> 重新聚合
                  </button>

                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setGitModalOpen(true)}
                    title="扫描当前报告周期内的本地 Git 提交，追加到报告草稿以辅助月报/季报/年终述职"
                  >
                    <GitCommitHorizontal size={13} color="#8b5cf6" /> Git 采集
                  </button>

                  <select
                    className="chip-select"
                    value={aiStyle}
                    onChange={(e) => setAiStyle(e.target.value as AIReportStyle)}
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
                    onClick={() => void handleAIPolish()}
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

                  {preAiBackup !== null && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setReportDraft(preAiBackup);
                        setPreAiBackup(null);
                        showToast('已恢复 AI 润色前的草稿');
                      }}
                    >
                      <RotateCcw size={12.5} /> 撤回润色
                    </button>
                  )}

                  <button type="button" className="btn btn-sm" onClick={handleSaveToNotes}>
                    <BookmarkPlus size={13} /> 存入便签库
                  </button>

                  <button type="button" className="btn btn-sm" onClick={() => void handleCopyIM()}>
                    {copiedIM ? <Check size={13} color="#10b981" /> : <ClipboardCopy size={13} />}
                    {copiedIM ? '已复制' : '复制给飞书/钉钉'}
                  </button>

                  <button type="button" className="btn btn-sm" onClick={() => void handleExportMd()}>
                    <Download size={13} /> 导出 MD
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
                value={reportDraft}
                onChange={setReportDraft}
                minHeight={440}
                defaultMode="split"
                placeholder="切换周期或点击「重新聚合」生成报告草稿，也可直接编辑并调用 AI 润色..."
              />
            </section>
          </div>
        )}
      </div>

      <GitTraceModal
        open={gitModalOpen}
        onClose={() => setGitModalOpen(false)}
        initialSince={periodData.startDate}
        initialUntil={periodData.endDate}
        destinationLabel="当前周期报告"
        onAppendMarkdown={(md, commits) => {
          setReportDraft((prev) => (prev.trim() ? `${prev.trim()}\n\n${md}` : md));
          showToast(`已将 ${commits.length} 条 Git 提交追加到「${periodData.title}」`);
        }}
      />
    </div>
  );
};
