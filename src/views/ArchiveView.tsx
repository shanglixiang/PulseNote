import React from 'react';
import { Archive, Download, FileCheck2, FolderInput, ListChecks } from 'lucide-react';
import { useApp } from '../store/AppContext';

export const ArchiveView: React.FC = () => {
  const {
    archiveWeeks,
    setSelectedWeekAnchor,
    setActiveSection,
    importTyporaFromPicker,
    exportAllMarkdown
  } = useApp();

  return (
    <div className="main-content">
      <div className="view-header" data-tauri-drag-region>
        <div>
          <h1 className="view-title">
            <Archive size={19} color="#10b981" />
            历史周报归档
          </h1>
          <div className="view-subtitle">
            按 Typora 周五日期命名（如 20261225周待办 / 20261225周总结）自动整理全部历史记录
          </div>
        </div>
        <div className="no-drag" style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void importTyporaFromPicker('folder')}
          >
            <FolderInput size={13} /> 导入 Typora 目录
          </button>
          <button type="button" className="btn btn-sm" onClick={() => void exportAllMarkdown()}>
            <Download size={13} /> 全量导出 Markdown
          </button>
        </div>
      </div>

      <div className="view-scroll">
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
      </div>
    </div>
  );
};
