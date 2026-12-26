import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Calendar,
  Check,
  ExternalLink,
  FileText,
  Flag,
  Layers,
  LucideIcon,
  Repeat,
  Sparkles,
  X,
  Zap
} from 'lucide-react';
import { PRIORITY_META, PriorityLevel } from '../shared/types';
import { dayKey, timeOnly } from '../shared/dateHelpers';
import {
  describeQuickSchedule,
  parseQuickCapture,
  resolveQuickSchedule
} from '../shared/nlpDate';
import { recurrenceSummaryText } from '../shared/recurrence';
import {
  formatShortcutForDisplay,
  resolveQuickCaptureShortcut
} from '../shared/shortcut';
import { useApp } from '../store/AppContext';
import { TagPill } from '../components/Badges';

type CaptureMode = 'daily' | 'weekly' | 'dailyLog';

const CAPTURE_MODES: Array<{ id: CaptureMode; label: string; icon: LucideIcon }> = [
  { id: 'daily', label: '今日待办', icon: Zap },
  { id: 'weekly', label: '本周重点', icon: Layers },
  { id: 'dailyLog', label: '工作日志', icon: FileText }
];

export const QuickCaptureApp: React.FC = () => {
  const {
    activeTags,
    tagByName,
    settings,
    addTodo,
    dailyLogFor,
    upsertDailyLog,
    flushPendingSave
  } = useApp();

  const [mode, setMode] = useState<CaptureMode>('daily');
  const [rawInput, setRawInput] = useState('');
  const [manualPriority, setManualPriority] = useState<PriorityLevel>(1);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [ignoreParsedDate, setIgnoreParsedDate] = useState(false);
  const [autoRemind, setAutoRemind] = useState(true);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [nowAnchor, setNowAnchor] = useState<Date>(() => new Date());

  const inputRef = useRef<HTMLInputElement | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const focusInput = useCallback(() => {
    setNowAnchor(new Date());
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
  }, []);

  useEffect(() => {
    document.documentElement.classList.add('transparent-mode');
    document.body.classList.add('transparent-mode');
    focusInput();

    const unlistenOpened = window.pulseNote.onQuickCaptureOpened(() => {
      setIgnoreParsedDate(false);
      setSavedNotice(null);
      focusInput();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void window.pulseNote.hideQuickCapture();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        setMode((prev) => {
          const idx = CAPTURE_MODES.findIndex((m) => m.id === prev);
          return CAPTURE_MODES[(idx + 1) % CAPTURE_MODES.length].id;
        });
        inputRef.current?.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      unlistenOpened();
      window.removeEventListener('keydown', onKeyDown);
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      document.documentElement.classList.remove('transparent-mode');
      document.body.classList.remove('transparent-mode');
    };
  }, [focusInput]);

  // Reset date-ignore toggle when input becomes empty
  useEffect(() => {
    if (!rawInput.trim() && ignoreParsedDate) {
      setIgnoreParsedDate(false);
    }
  }, [rawInput, ignoreParsedDate]);

  const parsed = useMemo(() => {
    if (mode === 'dailyLog') return null;
    return parseQuickCapture(rawInput, manualPriority, {
      now: nowAnchor,
      disableDate: ignoreParsedDate
    });
  }, [mode, rawInput, manualPriority, nowAnchor, ignoreParsedDate]);

  const effectiveTags = useMemo(() => {
    if (!parsed) return selectedTags;
    return [...new Set([...selectedTags, ...parsed.tags])];
  }, [parsed, selectedTags]);

  const effectivePriority: PriorityLevel = parsed ? parsed.priority : manualPriority;

  const schedulePreview = useMemo(() => {
    if (!parsed?.dateResult) return null;
    return describeQuickSchedule(parsed.dateResult, nowAnchor);
  }, [parsed, nowAnchor]);

  const showNotice = useCallback((msg: string) => {
    setSavedNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setSavedNotice(null), 1800);
  }, []);

  const submitCapture = useCallback(
    (keepOpen: boolean) => {
      const trimmed = rawInput.trim();
      if (!trimmed) return;
      const now = new Date();

      if (mode === 'dailyLog') {
        const existing = dailyLogFor(now)?.content?.trimEnd() ?? '';
        const stamp = timeOnly(now);
        const line = `- ${stamp} ${trimmed}`;
        const nextContent = existing ? `${existing}\n${line}` : line;
        upsertDailyLog(now, nextContent);
        flushPendingSave();

        setRawInput('');
        if (keepOpen) {
          showNotice('已记入今日工作日志');
          inputRef.current?.focus();
        } else {
          void window.pulseNote.hideQuickCapture();
        }
        return;
      }

      const fresh = parseQuickCapture(trimmed, manualPriority, {
        now,
        disableDate: ignoreParsedDate
      });
      if (!fresh.title) return;

      const schedule =
        fresh.hasSchedule && fresh.dateResult
          ? resolveQuickSchedule(fresh.dateResult, now)
          : { targetDate: now, dueDate: null, exactRemindAt: null };

      const targetDate = mode === 'weekly' ? now : schedule.targetDate;
      const dueDate = schedule.dueDate;
      const finalPriority = fresh.priority;
      const mergedTags = [...new Set([...selectedTags, ...fresh.tags])];

      let reminder = null;
      if (autoRemind && schedule.exactRemindAt && schedule.exactRemindAt.getTime() > now.getTime()) {
        reminder = {
          isEnabled: true,
          remindAt: schedule.exactRemindAt.toISOString(),
          repeatRule: 'none' as const,
          useStrongAlert: true,
          snoozedUntil: null,
          lastTriggeredAt: null
        };
      } else if (autoRemind && dueDate && dueDate.getTime() > now.getTime()) {
        const msUntilDue = dueDate.getTime() - now.getTime();
        const remindMs =
          msUntilDue > 35 * 60_000
            ? dueDate.getTime() - 30 * 60_000
            : msUntilDue > 10 * 60_000
              ? dueDate.getTime() - 5 * 60_000
              : dueDate.getTime();
        reminder = {
          isEnabled: true,
          remindAt: new Date(Math.max(now.getTime() + 60_000, remindMs)).toISOString(),
          repeatRule: 'none' as const,
          useStrongAlert: finalPriority >= 2 || settings.importantDefaultStrongAlert,
          snoozedUntil: null,
          lastTriggeredAt: null
        };
      }

      addTodo({
        title: fresh.title,
        scope: mode,
        targetDate,
        priority: finalPriority,
        tags: mergedTags,
        dueDate,
        reminder,
        recurrence: fresh.recurrence
      });
      flushPendingSave();

      setRawInput('');
      setManualPriority(1);
      setSelectedTags([]);
      setIgnoreParsedDate(false);

      if (keepOpen) {
        const diffDay = mode === 'daily' && dayKey(targetDate) !== dayKey(now);
        showNotice(diffDay ? `已添加到 ${dayKey(targetDate)}` : '已保存，可继续录入');
        inputRef.current?.focus();
      } else {
        void window.pulseNote.hideQuickCapture();
      }
    },
    [
      rawInput,
      mode,
      dailyLogFor,
      upsertDailyLog,
      flushPendingSave,
      manualPriority,
      ignoreParsedDate,
      selectedTags,
      autoRemind,
      settings.importantDefaultStrongAlert,
      addTodo,
      showNotice
    ]
  );

  const cyclePriority = () => {
    setManualPriority((p) => ((p + 1) % 4) as PriorityLevel);
    inputRef.current?.focus();
  };

  const toggleQuickTag = (name: string) => {
    setSelectedTags((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
    inputRef.current?.focus();
  };

  const platform = window.pulseNote?.platform ?? 'darwin';
  const isMac = platform === 'darwin';
  const shortcutLabel = settings.globalQuickCaptureEnabled
    ? formatShortcutForDisplay(
        resolveQuickCaptureShortcut(settings.globalQuickCaptureShortcut, platform),
        platform
      )
    : '已关闭';

  const quickTagCandidates = useMemo(() => activeTags.slice(0, 6), [activeTags]);
  const placeholder =
    mode === 'dailyLog'
      ? '随手记一条工作进展，自动追加到今日工作日志（自动带时间戳）...'
      : mode === 'weekly'
        ? '记录本周重点目标，支持「周五前」「#标签」「!重要」...'
        : '随时速记：明天下午3点 跟进合同 #沟通 !紧急（支持「30分钟后」「下周一」）...';

  return (
    <div className="quick-capture-wrap">
      <div className="quick-capture-shell">
        {/* Top bar — draggable on empty area */}
        <div className="quick-capture-top" data-tauri-drag-region>
          <div className="quick-capture-modes">
            {CAPTURE_MODES.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={`qc-mode-pill${mode === id ? ' active' : ''}`}
                onClick={() => {
                  setMode(id);
                  inputRef.current?.focus();
                }}
              >
                <Icon size={12} /> {label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="qc-kbd-badge" title="全局呼出快捷键">
              {shortcutLabel}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ height: 24, padding: '0 7px', fontSize: 11.5 }}
              onClick={() => void window.pulseNote.showMainWindow({ section: mode === 'weekly' ? 'weekly' : 'home' })}
              title="打开轻笺主窗口"
            >
              <ExternalLink size={11.5} /> 主窗口
            </button>
          </div>
        </div>

        {/* Main input */}
        <form
          className="quick-capture-form"
          onSubmit={(e) => {
            e.preventDefault();
            submitCapture(false);
          }}
        >
          <div className="quick-capture-input-row">
            <Sparkles size={17} color="var(--accent)" style={{ flexShrink: 0 }} />
            <input
              ref={inputRef}
              className="quick-capture-input"
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  submitCapture(true);
                }
              }}
              placeholder={placeholder}
              autoFocus
            />
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={!rawInput.trim()}
              style={{ height: 30, padding: '0 13px', fontSize: 12.5 }}
            >
              保存
            </button>
          </div>

          {/* Live NLP + Priority + Tag Preview Bar */}
          {mode !== 'dailyLog' ? (
            <div className="quick-capture-chips">
              {parsed?.recurrence && (
                <span className="nlp-chip nlp-chip-recurrence">
                  <Repeat size={11} />
                  <span>重复：{recurrenceSummaryText(parsed.recurrence)}</span>
                  <button
                    type="button"
                    className="nlp-chip-close"
                    onClick={() => {
                      setIgnoreParsedDate(true);
                      inputRef.current?.focus();
                    }}
                    title="忽略识别的重复与时间"
                  >
                    <X size={10} />
                  </button>
                </span>
              )}

              {schedulePreview && parsed?.dateResult && (
                <span className="nlp-chip">
                  <Calendar size={11} />
                  <span>{schedulePreview}</span>
                  <button
                    type="button"
                    className="nlp-chip-close"
                    onClick={() => {
                      setIgnoreParsedDate(true);
                      inputRef.current?.focus();
                    }}
                    title="忽略识别的时间，作为普通文字保留"
                  >
                    <X size={10} />
                  </button>
                </span>
              )}

              {parsed?.hasSchedule &&
                parsed.dateResult &&
                (parsed.dateResult.time || parsed.dateResult.isDeadline) && (
                  <button
                    type="button"
                    className={`chip-btn${autoRemind ? ' active' : ''}`}
                    style={{ height: 22, fontSize: 11, padding: '0 7px' }}
                    onClick={() => {
                      setAutoRemind((v) => !v);
                      inputRef.current?.focus();
                    }}
                    title="自动为识别的截止/提醒时间开启桌面提醒"
                  >
                    <Bell size={10.5} />
                    {parsed.dateResult.isRelativeTime ? '到点强提醒' : '自动提醒'}
                  </button>
                )}

              <button
                type="button"
                className="chip-btn"
                style={{
                  height: 22,
                  fontSize: 11,
                  padding: '0 7px',
                  borderColor:
                    effectivePriority >= 2 ? PRIORITY_META[effectivePriority].colorHex : undefined,
                  color:
                    effectivePriority >= 2 ? PRIORITY_META[effectivePriority].colorHex : undefined
                }}
                onClick={cyclePriority}
                title="点击切换重要程度（也可输入 !紧急 / !重要）"
              >
                <Flag size={10.5} />
                {PRIORITY_META[effectivePriority].shortBadge} · {PRIORITY_META[effectivePriority].title}
              </button>

              {effectiveTags.map((tagName) => {
                const tObj = tagByName.get(tagName);
                const isSelected = selectedTags.includes(tagName);
                return (
                  <TagPill
                    key={tagName}
                    name={tagName}
                    colorHex={tObj?.colorHex}
                    onRemove={isSelected ? () => toggleQuickTag(tagName) : undefined}
                  />
                );
              })}

              {quickTagCandidates
                .filter((t) => !effectiveTags.includes(t.name))
                .slice(0, 4)
                .map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    className="qc-tag-suggest"
                    onClick={() => toggleQuickTag(t.name)}
                    title={`添加标签 #${t.name}`}
                  >
                    <span className="tag-dot" style={{ background: t.colorHex, width: 6, height: 6 }} />
                    #{t.name}
                  </button>
                ))}
            </div>
          ) : (
            <div className="quick-capture-chips" style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>
              <span>
                将自动附带当前时间 <code>{timeOnly(nowAnchor)}</code> 追加至今日工作日志，周五可一键汇总进周报
              </span>
            </div>
          )}
        </form>

        {/* Footer hints */}
        <div className="quick-capture-footer">
          {savedNotice ? (
            <span className="qc-saved-notice">
              <Check size={12} /> {savedNotice}
            </span>
          ) : (
            <div className="qc-hints">
              <span>
                <kbd>⏎</kbd> 保存并隐藏
              </span>
              <span>
                <kbd>{isMac ? '⌘' : 'Ctrl'}</kbd>+<kbd>⏎</kbd> 连续录入
              </span>
              <span>
                <kbd>Tab</kbd> 切换模式
              </span>
              <span>
                <kbd>Esc</kbd> 关闭
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
