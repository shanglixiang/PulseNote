import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react';
import {
  addingDays,
  addingMonths,
  dateAt,
  dayKey,
  fridayOfWeek,
  isSameDay,
  isSameMonth,
  monthDisplayTitle,
  monthGridDays,
  shortDate,
  shortDateTime,
  startOfDay,
  startOfWeek
} from '../shared/dateHelpers';
import { getDayScheduleInfo } from '../shared/chineseCalendar';
import { useApp } from '../store/AppContext';

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const QUICK_TIMES = [
  { label: '09:00', h: 9, m: 0 },
  { label: '12:00', h: 12, m: 0 },
  { label: '14:00', h: 14, m: 0 },
  { label: '18:00', h: 18, m: 0 },
  { label: '20:30', h: 20, m: 30 }
];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

interface DateTimePickerProps {
  value: Date | null;
  onChange: (date: Date | null) => void;
  mode?: 'datetime' | 'date';
  placeholder?: string;
  allowClear?: boolean;
  icon?: 'calendar' | 'clock';
  compact?: boolean;
  className?: string;
}

export const DateTimePicker: React.FC<DateTimePickerProps> = ({
  value,
  onChange,
  mode = 'datetime',
  placeholder = '选择日期时间',
  allowClear = true,
  icon = 'calendar',
  compact = false,
  className = ''
}) => {
  const { customDayMarks } = useApp();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const initialBase = value ?? dateAt(18, 0, new Date());
  const [viewMonth, setViewMonth] = useState<Date>(() => startOfDay(initialBase));
  const [draftDay, setDraftDay] = useState<Date>(() => startOfDay(initialBase));
  const [draftHour, setDraftHour] = useState<number>(() => initialBase.getHours());
  const [draftMinute, setDraftMinute] = useState<number>(() => initialBase.getMinutes());

  // Sync draft whenever opening
  useEffect(() => {
    if (!open) return;
    const base = value ?? dateAt(18, 0, new Date());
    setViewMonth(startOfDay(base));
    setDraftDay(startOfDay(base));
    setDraftHour(base.getHours());
    setDraftMinute(base.getMinutes());
  }, [open, value]);

  // Compute smart viewport-clamped coordinates and keep aligned on scroll/resize
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        setOpen(false);
        return;
      }
      const popW = 296;
      const popH = mode === 'datetime' ? 392 : 300;
      let left = rect.left;
      let top = rect.bottom + 6;

      if (left + popW > window.innerWidth - 10) {
        left = Math.max(10, window.innerWidth - popW - 10);
      }
      if (top + popH > window.innerHeight - 10) {
        top = Math.max(10, rect.top - popH - 6);
      }
      setCoords({ top, left });
    };

    updatePosition();
    const onScroll = (e: Event) => {
      if (popoverRef.current && e.target instanceof Node && popoverRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, mode]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const gridDays = useMemo(() => monthGridDays(viewMonth), [viewMonth]);
  const today = startOfDay(new Date());

  const commit = (day: Date, h: number, m: number, closeAfter = true) => {
    const result = mode === 'date' ? startOfDay(day) : dateAt(h, m, day);
    onChange(result);
    if (closeAfter) setOpen(false);
  };

  const applyPreset = (preset: 'today18' | 'tomorrow9' | 'tomorrow18' | 'friday18' | 'plus2h' | 'today' | 'tomorrow' | 'nextMon') => {
    const now = new Date();
    if (preset === 'today18') return commit(now, 18, 0);
    if (preset === 'tomorrow9') return commit(addingDays(1, now), 9, 0);
    if (preset === 'tomorrow18') return commit(addingDays(1, now), 18, 0);
    if (preset === 'friday18') {
      let fri = fridayOfWeek(now);
      if (mode === 'datetime') {
        if (dateAt(18, 0, fri).getTime() <= now.getTime()) fri = addingDays(7, fri);
      } else if (fri.getTime() < startOfDay(now).getTime()) {
        fri = addingDays(7, fri);
      }
      return commit(fri, 18, 0);
    }
    if (preset === 'plus2h') {
      const d = new Date(now.getTime() + 2 * 3600_000);
      return commit(d, d.getHours(), d.getMinutes());
    }
    if (preset === 'today') return commit(now, 0, 0);
    if (preset === 'tomorrow') return commit(addingDays(1, now), 0, 0);
    if (preset === 'nextMon') return commit(addingDays(7, startOfWeek(now)), 0, 0);
  };

  const displayLabel = useMemo(() => {
    if (!value) return placeholder;
    if (mode === 'date') {
      return `${value.getFullYear()}/${pad2(value.getMonth() + 1)}/${pad2(value.getDate())} (${shortDate(value)})`;
    }
    return shortDateTime(value);
  }, [value, mode, placeholder]);

  const IconComp = icon === 'clock' ? Clock : Calendar;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`dtp-trigger${value ? ' has-value' : ''}${compact ? ' compact' : ''} ${className}`}
        onClick={() => setOpen((v) => !v)}
      >
        <IconComp size={compact ? 12 : 13} style={{ flexShrink: 0, opacity: 0.85 }} />
        <span className="dtp-trigger-text">{displayLabel}</span>
        {allowClear && value && (
          <span
            className="dtp-clear-x"
            role="button"
            title="清除"
            onClick={(e) => {
              e.stopPropagation();
              onChange(null);
            }}
          >
            <X size={11} />
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            className="dtp-popover"
            style={{ top: coords.top, left: coords.left }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Quick presets */}
            <div className="dtp-presets">
              {mode === 'datetime' ? (
                <>
                  <button type="button" className="dtp-preset-btn" onClick={() => applyPreset('plus2h')}>
                    2小时后
                  </button>
                  <button type="button" className="dtp-preset-btn" onClick={() => applyPreset('today18')}>
                    今天 18:00
                  </button>
                  <button type="button" className="dtp-preset-btn" onClick={() => applyPreset('tomorrow9')}>
                    明早 09:00
                  </button>
                  <button type="button" className="dtp-preset-btn" onClick={() => applyPreset('tomorrow18')}>
                    明天 18:00
                  </button>
                  <button type="button" className="dtp-preset-btn" onClick={() => applyPreset('friday18')}>
                    本周五
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="dtp-preset-btn" onClick={() => applyPreset('today')}>
                    今天
                  </button>
                  <button type="button" className="dtp-preset-btn" onClick={() => applyPreset('tomorrow')}>
                    明天
                  </button>
                  <button type="button" className="dtp-preset-btn" onClick={() => applyPreset('friday18')}>
                    本周五
                  </button>
                  <button type="button" className="dtp-preset-btn" onClick={() => applyPreset('nextMon')}>
                    下周一
                  </button>
                </>
              )}
            </div>

            {/* Month Navigation */}
            <div className="dtp-nav">
              <button
                type="button"
                className="dtp-nav-btn"
                onClick={() => setViewMonth((m) => addingMonths(-1, m))}
                title="上个月"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="dtp-month-label">{monthDisplayTitle(viewMonth)}</span>
              <button
                type="button"
                className="dtp-nav-btn"
                onClick={() => setViewMonth((m) => addingMonths(1, m))}
                title="下个月"
              >
                <ChevronRight size={14} />
              </button>
            </div>

            {/* Weekday Header */}
            <div className="dtp-grid">
              {WEEKDAYS.map((w) => (
                <div key={w} className="dtp-weekday">
                  {w}
                </div>
              ))}
              {gridDays.map((d) => {
                const inMonth = isSameMonth(d, viewMonth);
                const isToday = isSameDay(d, today);
                const isSelected = isSameDay(d, draftDay);
                const sched = getDayScheduleInfo(d, customDayMarks);
                const showMiniTag =
                  sched.kind === 'statutoryHoliday' ||
                  sched.kind === 'makeupWorkday' ||
                  sched.isCustom;
                return (
                  <button
                    key={dayKey(d)}
                    type="button"
                    title={sched.label ? `${sched.badge ?? ''} ${sched.label}`.trim() : undefined}
                    className={`dtp-day${inMonth ? '' : ' outside'}${isToday ? ' today' : ''}${
                      isSelected ? ' selected' : ''
                    }`}
                    onClick={() => {
                      setDraftDay(d);
                      setViewMonth(d);
                      if (mode === 'date') {
                        commit(d, 0, 0, true);
                      }
                    }}
                  >
                    <span>{d.getDate()}</span>
                    {showMiniTag && sched.badge && (
                      <span
                        className="dtp-day-tag"
                        style={{
                          color: isSelected
                            ? 'rgba(255,255,255,0.92)'
                            : sched.colorHex ?? undefined
                        }}
                      >
                        {sched.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Time section */}
            {mode === 'datetime' && (
              <div className="dtp-time-box">
                <div className="dtp-time-row">
                  <span className="dtp-time-label">
                    <Clock size={12} /> 时间
                  </span>
                  <div className="dtp-time-selects">
                    <select
                      className="dtp-time-select"
                      value={draftHour}
                      onChange={(e) => setDraftHour(Number(e.target.value))}
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>
                          {pad2(h)} 时
                        </option>
                      ))}
                    </select>
                    <span style={{ color: 'var(--text-muted)', fontWeight: 700 }}>:</span>
                    <select
                      className="dtp-time-select"
                      value={draftMinute}
                      onChange={(e) => setDraftMinute(Number(e.target.value))}
                    >
                      {Array.from({ length: 60 }, (_, m) => (
                        <option key={m} value={m}>
                          {pad2(m)} 分
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="dtp-quick-times">
                  {QUICK_TIMES.map((qt) => {
                    const active = draftHour === qt.h && draftMinute === qt.m;
                    return (
                      <button
                        key={qt.label}
                        type="button"
                        className={`dtp-time-chip${active ? ' active' : ''}`}
                        onClick={() => {
                          setDraftHour(qt.h);
                          setDraftMinute(qt.m);
                        }}
                      >
                        {qt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="dtp-footer">
              <div>
                {allowClear && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ color: '#ef4444' }}
                    onClick={() => {
                      onChange(null);
                      setOpen(false);
                    }}
                  >
                    清除
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setDraftDay(today);
                    setViewMonth(today);
                  }}
                >
                  今天
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => commit(draftDay, draftHour, draftMinute, true)}
                >
                  确定
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

interface TimePickerProps {
  hour: number;
  minute: number;
  onChange: (hour: number, minute: number) => void;
}

export const TimePicker: React.FC<TimePickerProps> = ({ hour, minute, onChange }) => {
  const minuteOptions = useMemo(() => {
    const base = Array.from({ length: 12 }, (_, idx) => idx * 5);
    if (minute >= 0 && minute <= 59 && !base.includes(minute)) {
      base.push(minute);
      base.sort((a, b) => a - b);
    }
    return base;
  }, [minute]);

  return (
    <div className="dtp-time-selects">
      <select
        className="dtp-time-select"
        value={hour}
        onChange={(e) => onChange(Number(e.target.value), minute)}
      >
        {Array.from({ length: 24 }, (_, h) => (
          <option key={h} value={h}>
            {pad2(h)} 时
          </option>
        ))}
      </select>
      <span style={{ color: 'var(--text-muted)', fontWeight: 700 }}>:</span>
      <select
        className="dtp-time-select"
        value={minute}
        onChange={(e) => onChange(hour, Number(e.target.value))}
      >
        {minuteOptions.map((m) => (
          <option key={m} value={m}>
            {pad2(m)} 分
          </option>
        ))}
      </select>
    </div>
  );
};
