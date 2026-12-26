import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Cloud,
  FolderGit2,
  FolderInput,
  FolderSearch,
  GitCommitHorizontal,
  Keyboard,
  Loader2,
  Lock,
  Plus,
  Repeat,
  Sparkles,
  Wand2,
  X,
  Zap
} from 'lucide-react';
import {
  describeQuickSchedule,
  parseQuickCapture,
  resolveQuickSchedule
} from '../shared/nlpDate';
import { recurrenceSummaryText } from '../shared/recurrence';
import { startOfDay } from '../shared/dateHelpers';
import { formatShortcutForDisplay, resolveQuickCaptureShortcut } from '../shared/shortcut';
import { mergeDiscoveredRepos } from '../shared/gitTrace';
import { SettingsTabId, useApp } from '../store/AppContext';

const SAMPLE_PROMPTS = [
  '明天下午3点 对齐本周需求文档 #工作 !重要',
  '每周五 17:00 汇总周报并复盘 #工作',
  '30分钟后 确认测试环境部署状态 #开发 !紧急'
];

export const OnboardingModal: React.FC = () => {
  const {
    onboardingOpen,
    completeOnboarding,
    settings,
    updateSettings,
    addTodo,
    importTyporaFromPicker,
    openSettingsTab,
    showToast
  } = useApp();

  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [tryInput, setTryInput] = useState(SAMPLE_PROMPTS[0]);
  const [triedCount, setTriedCount] = useState(0);
  const [discoveringRepos, setDiscoveringRepos] = useState(false);

  const platform = window.pulseNote?.platform ?? 'darwin';
  const shortcutDisplay = formatShortcutForDisplay(
    resolveQuickCaptureShortcut(settings.globalQuickCaptureShortcut, platform),
    platform
  );

  const parsedPreview = useMemo(() => {
    const trimmed = tryInput.trim();
    if (!trimmed) return null;
    const now = new Date();
    const parsed = parseQuickCapture(trimmed, 1, { now });
    const scheduleLabel = parsed.dateResult
      ? describeQuickSchedule(parsed.dateResult, now)
      : null;
    return { parsed, scheduleLabel };
  }, [tryInput]);

  if (!onboardingOpen) return null;

  const handleTryAddTodo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsedPreview || !parsedPreview.parsed.title.trim()) return;
    const now = new Date();
    const parsed = parseQuickCapture(tryInput.trim(), 1, { now });
    const baseDay = startOfDay(now);
    const schedule =
      parsed.hasSchedule && parsed.dateResult
        ? resolveQuickSchedule(parsed.dateResult, baseDay)
        : { targetDate: baseDay, dueDate: null, exactRemindAt: null };
    addTodo({
      title: parsed.title,
      scope: 'daily',
      targetDate: schedule.targetDate,
      dueDate: schedule.dueDate,
      priority: parsed.priority,
      tags: parsed.tags,
      recurrence: parsed.recurrence ?? null,
      reminder: schedule.exactRemindAt
        ? {
            isEnabled: true,
            remindAt: schedule.exactRemindAt.toISOString(),
            repeatRule: 'none',
            useStrongAlert: parsed.priority >= 2
          }
        : null
    });
    setTriedCount((c) => c + 1);
    setTryInput('');
    showToast(`已通过自然语言创建待办：「${parsed.title}」`);
  };

  const handleDiscoverRepos = async () => {
    setDiscoveringRepos(true);
    try {
      const picked = await window.pulseNote.pickFolder(
        '选择本地 Git 仓库或代码工作区父目录（自动发现子仓库）'
      );
      if (!picked) return;
      const discovered = await window.pulseNote.detectGitRepos(picked);
      if (discovered.length === 0) {
        showToast('所选目录中未发现 Git 仓库（缺少 .git 目录）');
        return;
      }
      const { nextRepos, addedCount } = mergeDiscoveredRepos(settings.gitTraceRepos, discovered);
      if (addedCount === 0) {
        showToast(`检测到的 ${discovered.length} 个仓库均已在列表中`);
        return;
      }
      const res = await updateSettings({ gitTraceRepos: nextRepos });
      if (res.ok) {
        showToast(`已自动发现并关联 ${addedCount} 个本地 Git 仓库`);
      }
    } catch (err) {
      showToast(`扫描仓库失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDiscoveringRepos(false);
    }
  };

  const handleFinishAndOpenSettings = async (targetTab: SettingsTabId) => {
    await completeOnboarding();
    openSettingsTab(targetTab);
  };

  const stepsMeta = ['核心工作流与速记', '连接 Git 与历史笔记', 'AI 润色与多端同步'];

  return (
    <div className="modal-backdrop">
      <div
        className="modal-window onboarding-modal"
        style={{ width: 'min(740px, 94vw)', height: 'auto', maxHeight: '88vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="brand-logo" style={{ width: 30, height: 30, fontSize: 14 }}>
              轻
            </div>
            <div>
              <strong style={{ fontSize: 15 }}>欢迎使用轻笺 · PulseNote</strong>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                本地优先的日周工作台 · 让日常速记自动长成周报与年终述职
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void completeOnboarding()}
          >
            跳过引导 <X size={13} />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="onboarding-stepper">
          {stepsMeta.map((label, idx) => {
            const active = idx === step;
            const done = idx < step;
            return (
              <button
                key={label}
                type="button"
                className={`onboarding-step-pill${active ? ' active' : ''}${done ? ' done' : ''}`}
                onClick={() => setStep(idx as 0 | 1 | 2)}
              >
                <span className="onboarding-step-num">
                  {done ? <Check size={11} /> : idx + 1}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Step Content */}
        <div className="onboarding-body">
          {step === 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="onboarding-flow-grid">
                <div className="onboarding-feature-card">
                  <div className="onboarding-feature-icon" style={{ background: 'rgba(79, 109, 245, 0.14)', color: '#4f6df5' }}>
                    <Zap size={17} />
                  </div>
                  <strong>1. 随时捕获</strong>
                  <p>
                    全局快捷键 <code>{shortcutDisplay}</code> 在任何软件中呼出悬浮速记条，输入中文自动解析时间与周期。
                  </p>
                </div>
                <div className="onboarding-feature-card">
                  <div className="onboarding-feature-icon" style={{ background: 'rgba(244, 63, 94, 0.14)', color: '#f43f5e' }}>
                    <CalendarClock size={17} />
                  </div>
                  <strong>2. 专注执行</strong>
                  <p>
                    首页同屏管「今日 + 本周」，支持子任务拆解、循环任务、番茄专注计时与桌面强提醒防遗漏。
                  </p>
                </div>
                <div className="onboarding-feature-card">
                  <div className="onboarding-feature-icon" style={{ background: 'rgba(16, 185, 129, 0.14)', color: '#10b981' }}>
                    <Sparkles size={17} />
                  </div>
                  <strong>3. 自动成稿</strong>
                  <p>
                    周五一键汇总完成事项、Git 提交与专注时长，配合 AI 润色秒出周报、月报与年终述职。
                  </p>
                </div>
              </div>

              {/* Interactive NLP sandbox */}
              <div className="onboarding-try-box">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 13 }}>
                    <Keyboard size={14} color="var(--accent)" style={{ verticalAlign: -2, marginRight: 5 }} />
                    现在试一句中文自然语言速记：
                  </strong>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void window.pulseNote.openQuickCapture()}
                  >
                    <Zap size={12} /> 体验悬浮速记条（{shortcutDisplay}）
                  </button>
                </div>

                <form onSubmit={handleTryAddTodo} style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="input"
                    value={tryInput}
                    onChange={(e) => setTryInput(e.target.value)}
                    placeholder="例如：明天下午3点 评审迭代方案 #工作 !重要"
                  />
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    style={{ height: 34, flexShrink: 0 }}
                    disabled={!parsedPreview?.parsed.title.trim()}
                  >
                    <Plus size={13} /> 添加到待办
                  </button>
                </form>

                {parsedPreview && parsedPreview.parsed.title && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11.5 }}>
                    <span style={{ color: 'var(--text-muted)' }}>实时识别结果：</span>
                    <span className="badge" style={{ background: 'var(--bg-card)', color: 'var(--text-primary)' }}>
                      {parsedPreview.parsed.title}
                    </span>
                    {parsedPreview.scheduleLabel && (
                      <span className="badge" style={{ background: 'rgba(59,130,246,0.14)', color: '#3b82f6' }}>
                        时间：{parsedPreview.scheduleLabel}
                      </span>
                    )}
                    {parsedPreview.parsed.recurrence && (
                      <span className="badge" style={{ background: 'rgba(139,92,246,0.14)', color: '#8b5cf6' }}>
                        <Repeat size={10} /> {recurrenceSummaryText(parsedPreview.parsed.recurrence)}
                      </span>
                    )}
                    {parsedPreview.parsed.tags.map((t) => (
                      <span key={t} className="badge" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                        #{t}
                      </span>
                    ))}
                  </div>
                )}

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>点选示例：</span>
                  {SAMPLE_PROMPTS.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      className="chip-btn"
                      onClick={() => setTryInput(sample)}
                    >
                      {sample}
                    </button>
                  ))}
                  {triedCount > 0 && (
                    <span style={{ fontSize: 11.5, color: '#10b981', fontWeight: 600, marginLeft: 'auto' }}>
                      <CheckCircle2 size={12} style={{ verticalAlign: -2, marginRight: 3 }} />
                      已添加 {triedCount} 条试用待办
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="onboarding-action-card">
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                  <div className="onboarding-feature-icon" style={{ background: 'rgba(139, 92, 246, 0.14)', color: '#8b5cf6' }}>
                    <GitCommitHorizontal size={18} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 14 }}>关联本地 Git 仓库（开发者强烈推荐）</strong>
                      {settings.gitTraceRepos.length > 0 && (
                        <span className="badge" style={{ background: 'rgba(16,185,129,0.15)', color: '#10b981' }}>
                          已关联 {settings.gitTraceRepos.length} 个仓库
                        </span>
                      )}
                    </div>
                    <p style={{ margin: '4px 0 10px', fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                      纯离线读取本地 <code>git log</code>（无需 Token，不上传代码）。写日报或周五总结时，点击「Git 采集」即可自动拉出你的真实提交记录。
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={discoveringRepos}
                      onClick={() => void handleDiscoverRepos()}
                    >
                      {discoveringRepos ? (
                        <Loader2 size={13} className="spin" />
                      ) : (
                        <FolderSearch size={13} />
                      )}
                      {settings.gitTraceRepos.length > 0
                        ? '继续添加代码目录'
                        : '选择代码工作区自动发现仓库'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="onboarding-action-card">
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                  <div className="onboarding-feature-icon" style={{ background: 'rgba(14, 165, 233, 0.14)', color: '#0ea5e9' }}>
                    <FolderInput size={18} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <strong style={{ fontSize: 14 }}>从 Typora / Markdown 笔记零痛点迁移</strong>
                    <p style={{ margin: '4px 0 10px', fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                      如果之前习惯用 Markdown 记录 <code>YYYYMMDD周待办.md</code> 或工作笔记，现在可以一键整目录导入，自动保留勾选状态与标签。
                    </p>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void importTyporaFromPicker('folder')}
                    >
                      <FolderGit2 size={13} /> 选择 Markdown 文件夹导入
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
                以上均为可选项，随时可以在「设置 → 导入与 Git 采集」中配置或调整。
              </div>
            </div>
          )}

          {step === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="onboarding-action-card">
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                  <div className="onboarding-feature-icon" style={{ background: 'rgba(16, 185, 129, 0.14)', color: '#10b981' }}>
                    <Wand2 size={18} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 14 }}>AI 周报与年终述职润色（自带 Key 或离线 Ollama）</strong>
                      {settings.aiEnabled && (
                        <span className="badge" style={{ background: 'rgba(16,185,129,0.15)', color: '#10b981' }}>
                          已启用
                        </span>
                      )}
                    </div>
                    <p style={{ margin: '4px 0 10px', fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                      原生兼容 DeepSeek、通义千问、Kimi、智谱 GLM 与本地完全离线 Ollama，支持专业润色、汇报老板、STAR 述职与 OKR 四种风格。
                    </p>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void handleFinishAndOpenSettings('ai')}
                    >
                      <Sparkles size={13} /> 完成引导并配置 AI 模型
                    </button>
                  </div>
                </div>
              </div>

              <div className="onboarding-action-card">
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                  <div className="onboarding-feature-icon" style={{ background: 'rgba(59, 130, 246, 0.14)', color: '#3b82f6' }}>
                    <Cloud size={18} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 14 }}>多端同步与本地快照保障</strong>
                      {settings.webDAVEnabled && (
                        <span className="badge" style={{ background: 'rgba(16,185,129,0.15)', color: '#10b981' }}>
                          已开启同步
                        </span>
                      )}
                    </div>
                    <p style={{ margin: '4px 0 10px', fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                      支持坚果云 / Nextcloud WebDAV 双向 ETag 防覆盖同步，以及一键完整 JSON 快照导出与 Markdown 自动镜像，Windows &amp; macOS 无缝切换。
                    </p>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void handleFinishAndOpenSettings('sync')}
                    >
                      <Cloud size={13} /> 完成引导并配置同步 / 备份
                    </button>
                  </div>
                </div>
              </div>

              <div className="onboarding-privacy-strip">
                <Lock size={14} color="#10b981" style={{ flexShrink: 0 }} />
                <span>
                  <strong>本地优先 · 隐私承诺：</strong>无需注册账号、无云端强制托管，你的数据始终以标准 JSON 与 Markdown 保存在本机，密码与 API Key 加密托管于系统钥匙串。
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <div>
            {step > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setStep((s) => (s - 1) as 0 | 1 | 2)}
              >
                <ArrowLeft size={13} /> 上一步
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {step < 2 ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setStep((s) => (s + 1) as 0 | 1 | 2)}
              >
                下一步 <ArrowRight size={13} />
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void completeOnboarding()}
              >
                <CheckCircle2 size={14} /> 开始使用轻笺 PulseNote
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
