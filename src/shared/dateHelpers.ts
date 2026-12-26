import { DeadlineUrgency, RepeatRule, TodoItem } from './types';

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function startOfDay(date: Date = new Date()): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

export function dayKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseDayKey(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key.trim());
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
}

export function compactDateString(date: Date): string {
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`;
}

export function parseCompactDate(str: string): Date | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(str.trim());
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
}

export function addingDays(days: number, date: Date = new Date()): Date {
  const d = new Date(date.getTime());
  d.setDate(d.getDate() + days);
  return d;
}

export function addingWeeks(weeks: number, date: Date = new Date()): Date {
  return addingDays(weeks * 7, date);
}

export function addingMonths(months: number, date: Date = new Date()): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1, 0, 0, 0, 0);
}

/** Monday of the ISO week containing `date`. */
export function startOfWeek(date: Date = new Date()): Date {
  const d = startOfDay(date);
  const wd = d.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const offset = wd === 0 ? -6 : 1 - wd;
  return addingDays(offset, d);
}

/** Friday of the week containing `date` (matches Typora naming like 20261225). */
export function fridayOfWeek(date: Date = new Date()): Date {
  return addingDays(4, startOfWeek(date));
}

/** Sunday of the week containing `date`. */
export function endOfWeek(date: Date = new Date()): Date {
  return addingDays(6, startOfWeek(date));
}

export function weekKey(date: Date = new Date()): string {
  return compactDateString(fridayOfWeek(date));
}

export function weekNumber(date: Date = new Date()): number {
  const fri = fridayOfWeek(date);
  const yearStartUtc = Date.UTC(fri.getFullYear(), 0, 1);
  const friUtc = Date.UTC(fri.getFullYear(), fri.getMonth(), fri.getDate());
  const dayOfYear = Math.round((friUtc - yearStartUtc) / 86_400_000) + 1;
  return Math.ceil(dayOfYear / 7);
}

export function weekRangeText(date: Date = new Date()): string {
  const mon = startOfWeek(date);
  const sun = endOfWeek(date);
  return `${mon.getMonth() + 1}月${mon.getDate()}日 - ${sun.getMonth() + 1}月${sun.getDate()}日`;
}

export function weekDisplayTitle(date: Date = new Date()): string {
  const fri = fridayOfWeek(date);
  return `${fri.getFullYear()}年 第${weekNumber(date)}周`;
}

export function daysOfWeek(date: Date = new Date()): Date[] {
  const mon = startOfWeek(date);
  return Array.from({ length: 7 }, (_, i) => addingDays(i, mon));
}

export function startOfMonth(date: Date = new Date()): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1, 0, 0, 0, 0);
}

export function isSameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

export function monthDisplayTitle(date: Date = new Date()): string {
  return `${date.getFullYear()}年 ${date.getMonth() + 1}月`;
}

export function monthGridDays(date: Date = new Date()): Date[] {
  const first = startOfMonth(date);
  const gridStart = startOfWeek(first);
  const lastOfMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0, 0, 0, 0, 0);
  const gridEnd = endOfWeek(lastOfMonth);

  const days: Date[] = [];
  let cursor = gridStart;
  while (cursor.getTime() <= gridEnd.getTime()) {
    days.push(cursor);
    cursor = addingDays(1, cursor);
  }
  return days;
}

const WEEKDAY_NAMES = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const WEEKDAY_SHORT = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function weekdayShortName(date: Date): string {
  return WEEKDAY_SHORT[date.getDay()];
}

export function chineseFullDate(date: Date = new Date()): string {
  return `${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAY_NAMES[date.getDay()]}`;
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function isSameWeek(a: Date, b: Date): boolean {
  return weekKey(a) === weekKey(b);
}

export function isBeforeToday(date: Date, reference: Date = new Date()): boolean {
  return startOfDay(date).getTime() < startOfDay(reference).getTime();
}

export function timeOnly(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function shortDate(date: Date, reference: Date = new Date()): string {
  if (isSameDay(date, reference)) return '今天';
  if (isSameDay(date, addingDays(1, reference))) return '明天';
  if (isSameDay(date, addingDays(-1, reference))) return '昨天';
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function shortDateTime(date: Date, reference: Date = new Date()): string {
  return `${shortDate(date, reference)} ${timeOnly(date)}`;
}

/** Explicit, permanent date-time string (YYYY-MM-DD HH:mm) safe for Markdown exports. */
export function explicitDateTime(date: Date): string {
  return `${dayKey(date)} ${timeOnly(date)}`;
}

export function dateAt(hour: number, minute: number, on: Date = new Date()): Date {
  return new Date(on.getFullYear(), on.getMonth(), on.getDate(), hour, minute, 0, 0);
}

export function tomorrowMorning(hour = 9, minute = 0, from: Date = new Date()): Date {
  return dateAt(hour, minute, addingDays(1, from));
}

export function greetingText(date: Date = new Date()): string {
  const h = date.getHours();
  if (h >= 5 && h < 11) return '早上好';
  if (h >= 11 && h < 14) return '中午好';
  if (h >= 14 && h < 18) return '下午好';
  if (h >= 18 && h < 23) return '晚上好';
  return '夜深了，注意休息';
}

export function toLocalDateTimeInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function toLocalDateInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return dayKey(d);
}

export function nextRepeatDate(rule: RepeatRule, after: Date): Date | null {
  switch (rule) {
    case 'none':
      return null;
    case 'hourly:1':
      return new Date(after.getTime() + 3600 * 1000);
    case 'hourly:2':
      return new Date(after.getTime() + 2 * 3600 * 1000);
    case 'daily':
      return addingDays(1, after);
    case 'weekdays': {
      let c = addingDays(1, after);
      while (c.getDay() === 0 || c.getDay() === 6) {
        c = addingDays(1, c);
      }
      return c;
    }
    case 'weekly':
      return addingWeeks(1, after);
  }
}

/**
 * Computes the next repeating reminder timestamp strictly after `now`,
 * preserving the original `scheduled` HH:mm wall-clock slot for daily / weekdays / weekly rules
 * so waking from laptop sleep never causes permanent clock drift.
 */
export function nextAnchoredRepeatDate(
  rule: RepeatRule,
  scheduled: Date | null,
  now: Date
): Date | null {
  if (rule === 'none') return null;
  if (rule === 'hourly:1' || rule === 'hourly:2' || !scheduled || Number.isNaN(scheduled.getTime())) {
    return nextRepeatDate(rule, now);
  }

  const h = scheduled.getHours();
  const m = scheduled.getMinutes();

  if (rule === 'daily') {
    let candidate = dateAt(h, m, now);
    if (candidate.getTime() <= now.getTime()) {
      candidate = dateAt(h, m, addingDays(1, now));
    }
    return candidate;
  }

  if (rule === 'weekdays') {
    let candidate = dateAt(h, m, now);
    if (candidate.getTime() <= now.getTime()) {
      candidate = dateAt(h, m, addingDays(1, now));
    }
    while (candidate.getDay() === 0 || candidate.getDay() === 6) {
      candidate = dateAt(h, m, addingDays(1, candidate));
    }
    return candidate;
  }

  // 'weekly': preserve scheduled weekday & HH:mm
  const targetWd = scheduled.getDay();
  const todayWd = now.getDay();
  let deltaDays = (targetWd - todayWd + 7) % 7;
  let candidate = dateAt(h, m, addingDays(deltaDays, now));
  if (candidate.getTime() <= now.getTime()) {
    candidate = dateAt(h, m, addingDays(7, candidate));
  }
  return candidate;
}

export function getDeadlineUrgency(item: TodoItem, reference: Date = new Date()): DeadlineUrgency | null {
  if (!item.dueDate || item.isCompleted || item.isDeleted) return null;
  const due = new Date(item.dueDate);
  if (Number.isNaN(due.getTime())) return null;
  const deltaSec = (due.getTime() - reference.getTime()) / 1000;
  if (deltaSec < 0) return 'overdue';
  if (deltaSec <= 2 * 3600) return 'imminent';
  if (isSameDay(due, reference)) return 'dueToday';
  if (deltaSec <= 48 * 3600) return 'dueSoon';
  return 'upcoming';
}

export function getDeadlineSummaryText(item: TodoItem, reference: Date = new Date()): string | null {
  if (!item.dueDate) return null;
  const due = new Date(item.dueDate);
  if (Number.isNaN(due.getTime())) return null;
  if (item.isCompleted) return `截止 ${shortDateTime(due, reference)}`;

  const deltaSec = (due.getTime() - reference.getTime()) / 1000;
  if (deltaSec < 0) {
    const overdueSec = -deltaSec;
    if (overdueSec < 3600) return `已逾期 ${Math.max(1, Math.floor(overdueSec / 60))} 分钟`;
    if (overdueSec < 24 * 3600) return `已逾期 ${Math.max(1, Math.floor(overdueSec / 3600))} 小时`;
    return `已逾期 ${Math.max(1, Math.floor(overdueSec / 86400))} 天`;
  }
  if (deltaSec <= 2 * 3600) {
    const mins = Math.max(1, Math.ceil(deltaSec / 60));
    if (mins < 60) return `${mins} 分钟后截止`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m === 0 ? `${h} 小时后截止` : `${h}小时${m}分后截止`;
  }
  if (isSameDay(due, reference)) {
    return `今天 ${timeOnly(due)} 截止`;
  }
  return `${shortDateTime(due, reference)} 截止`;
}
