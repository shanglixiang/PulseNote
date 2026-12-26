import { RecurrenceFrequency, TaskRecurrence, TodoItem } from './types';
import { addingDays, dateAt, parseDayKey, startOfDay } from './dateHelpers';

export const RECURRENCE_PRESETS: Array<{ value: RecurrenceFrequency; label: string; shortLabel: string }> = [
  { value: 'none', label: '不重复', shortLabel: '不重复' },
  { value: 'daily', label: '每天重复', shortLabel: '每天' },
  { value: 'weekdays', label: '每个工作日（周一~周五）', shortLabel: '工作日' },
  { value: 'weekly', label: '每周重复', shortLabel: '每周' },
  { value: 'monthly', label: '每月重复', shortLabel: '每月' }
];

export function recurrenceSummaryText(rec?: TaskRecurrence | null): string {
  if (!rec) return '';
  const n = Math.max(1, Math.min(30, Math.round(rec.interval || 1)));
  switch (rec.frequency) {
    case 'daily':
      return n === 1 ? '每天' : `每 ${n} 天`;
    case 'weekdays':
      return n === 1 ? '工作日' : `每 ${n} 工作日`;
    case 'weekly':
      return n === 1 ? '每周' : `每 ${n} 周`;
    case 'monthly':
      return n === 1 ? '每月' : `每 ${n} 月`;
  }
}

function advanceOnce(
  d: Date,
  frequency: TaskRecurrence['frequency'],
  interval: number,
  anchorMonthDay: number
): Date {
  if (frequency === 'daily') {
    return addingDays(interval, d);
  }
  if (frequency === 'weekdays') {
    let cursor = d;
    let remaining = interval;
    while (remaining > 0) {
      cursor = addingDays(1, cursor);
      const wd = cursor.getDay();
      if (wd !== 0 && wd !== 6) {
        remaining -= 1;
      }
    }
    return cursor;
  }
  if (frequency === 'weekly') {
    return addingDays(7 * interval, d);
  }
  // monthly: clamp day-of-month to target month's length (e.g. Jan 31 -> Feb 28/29 -> Mar 31)
  const totalMonths = d.getFullYear() * 12 + d.getMonth() + interval;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = totalMonths % 12;
  const maxDay = new Date(targetYear, targetMonth + 1, 0).getDate();
  return new Date(targetYear, targetMonth, Math.min(anchorMonthDay, maxDay), 0, 0, 0, 0);
}

function parseEndDateBoundary(endDate?: string | null): Date | null {
  if (!endDate || !endDate.trim()) return null;
  const byKey = parseDayKey(endDate.trim());
  if (byKey) return startOfDay(byKey);
  const parsed = new Date(endDate);
  if (Number.isNaN(parsed.getTime())) return null;
  return startOfDay(parsed);
}

/**
 * Computes the next occurrence date for a recurring task.
 * - Preserves weekday for `weekly` and anchor day-of-month (clamped) for `monthly`.
 * - If completing an overdue past task, jumps cleanly past `referenceNow`'s today
 *   so the user isn't flooded with stale historical occurrences.
 * - Returns `null` when the next occurrence exceeds `recurrence.endDate`.
 */
export function computeNextRecurrenceDate(
  currentTargetDate: Date,
  recurrence: TaskRecurrence,
  referenceNow: Date = new Date()
): Date | null {
  const interval = Math.max(1, Math.min(30, Math.round(recurrence.interval || 1)));
  const baseDay = startOfDay(currentTargetDate);
  const today = startOfDay(referenceNow);
  const anchorMonthDay = baseDay.getDate();

  let next = advanceOnce(baseDay, recurrence.frequency, interval, anchorMonthDay);
  let guard = 0;
  while (next.getTime() <= today.getTime() && guard < 1000) {
    next = advanceOnce(next, recurrence.frequency, interval, anchorMonthDay);
    guard += 1;
  }

  const endBoundary = parseEndDateBoundary(recurrence.endDate);
  if (endBoundary && next.getTime() > endBoundary.getTime()) {
    return null;
  }
  return next;
}

/**
 * Generates the next cycle's TodoItem when a recurring task is marked completed.
 * Shifts `targetDate`, `dueDate` (preserving offset & time-of-day), and `reminder`
 * (re-enabling it cleanly), and resets checklist subtasks & focus counters.
 */
export function buildNextRecurringTodo(
  completedItem: TodoItem,
  referenceNow: Date = new Date()
): TodoItem | null {
  if (!completedItem.recurrence) return null;

  const currentTarget = startOfDay(new Date(completedItem.targetDate));
  if (Number.isNaN(currentTarget.getTime())) return null;

  const nextTarget = computeNextRecurrenceDate(currentTarget, completedItem.recurrence, referenceNow);
  if (!nextTarget) return null;

  const dayDelta = Math.round((nextTarget.getTime() - currentTarget.getTime()) / 86_400_000);
  const nowISO = referenceNow.toISOString();

  let nextDueDate: string | null = null;
  if (completedItem.dueDate) {
    const prevDue = new Date(completedItem.dueDate);
    if (!Number.isNaN(prevDue.getTime())) {
      const shiftedDueDay = addingDays(dayDelta, startOfDay(prevDue));
      nextDueDate = dateAt(prevDue.getHours(), prevDue.getMinutes(), shiftedDueDay).toISOString();
    }
  }

  let nextReminder = null;
  if (completedItem.reminder) {
    const prevRemind = new Date(completedItem.reminder.remindAt);
    if (!Number.isNaN(prevRemind.getTime())) {
      const shiftedRemDay = addingDays(dayDelta, startOfDay(prevRemind));
      nextReminder = {
        ...completedItem.reminder,
        isEnabled: true,
        remindAt: dateAt(prevRemind.getHours(), prevRemind.getMinutes(), shiftedRemDay).toISOString(),
        snoozedUntil: null,
        lastTriggeredAt: null
      };
    }
  }

  const resetSubtasks =
    completedItem.subtasks && completedItem.subtasks.length > 0
      ? completedItem.subtasks.map((st) => ({
          id: crypto.randomUUID(),
          title: st.title,
          isCompleted: false
        }))
      : undefined;

  return {
    id: crypto.randomUUID(),
    title: completedItem.title,
    notes: completedItem.notes,
    scope: completedItem.scope,
    targetDate: nextTarget.toISOString(),
    dueDate: nextDueDate,
    parentWeeklyTodoID: null,
    priority: completedItem.priority,
    tags: [...completedItem.tags],
    isCompleted: false,
    completedAt: null,
    createdAt: nowISO,
    updatedAt: nowISO,
    reminder: nextReminder,
    isPinned: completedItem.isPinned,
    isDeleted: false,
    recurrence: {
      ...completedItem.recurrence,
      seriesId: completedItem.recurrence.seriesId ?? completedItem.id
    },
    recurrenceNextId: null,
    ...(resetSubtasks ? { subtasks: resetSubtasks } : {})
  };
}

const SMALL_CN_NUM: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10
};

const WEEKDAY_CN: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7
};

function parseIntervalToken(raw?: string): number {
  if (!raw) return 1;
  if (/^\d+$/.test(raw)) return Math.max(1, Math.min(30, Number(raw)));
  return SMALL_CN_NUM[raw] ?? 1;
}

export interface NaturalRecurrenceResult {
  text: string;
  recurrence: TaskRecurrence | null;
  initialDate: Date | null;
  matchText: string | null;
}

/**
 * Extracts Chinese recurring phrases for interactive quick capture, e.g.:
 *   「每天 站会」「每个工作日 写日报」「每周五 提交周报」「每2周 版本复盘」「每月15号 核对账单」
 */
export function parseNaturalRecurrence(
  input: string,
  now: Date = new Date()
): NaturalRecurrenceResult {
  const today = startOfDay(now);

  const stripRange = (start: number, end: number) =>
    (input.slice(0, start) + ' ' + input.slice(end))
      .replace(/\s+/g, ' ')
      .replace(/^[\s,，、:：]+/, '')
      .replace(/[\s,，、:：]+$/, '')
      .trim();

  // 1. 每个工作日 / 每工作日 / 工作日每天
  const workdaysMatch = /(?:每个?工作日|工作日每天)/.exec(input);
  if (workdaysMatch) {
    let initial = today;
    while (initial.getDay() === 0 || initial.getDay() === 6) {
      initial = addingDays(1, initial);
    }
    return {
      text: stripRange(workdaysMatch.index, workdaysMatch.index + workdaysMatch[0].length),
      recurrence: { frequency: 'weekdays', interval: 1 },
      initialDate: initial,
      matchText: workdaysMatch[0]
    };
  }

  // 2. 每周 / 每周一..日 / 每2周
  const weeklyMatch =
    /每(?:隔)?(\d{1,2}|[一二两三四五六七八九十])?(?:个)?(?:周|星期|礼拜)([一二三四五六日天])?/.exec(
      input
    );
  if (weeklyMatch) {
    const interval = parseIntervalToken(weeklyMatch[1]);
    const wdChar = weeklyMatch[2];
    let initialDate: Date | null = null;
    if (wdChar && WEEKDAY_CN[wdChar]) {
      const targetIso = WEEKDAY_CN[wdChar];
      const todayIso = ((today.getDay() + 6) % 7) + 1;
      const delta = (targetIso - todayIso + 7) % 7;
      initialDate = addingDays(delta, today);
    }
    return {
      text: stripRange(weeklyMatch.index, weeklyMatch.index + weeklyMatch[0].length),
      recurrence: { frequency: 'weekly', interval },
      initialDate,
      matchText: weeklyMatch[0]
    };
  }

  // 3. 每月 / 每月15号 / 每2个月
  const monthlyMatch =
    /每(?:隔)?(\d{1,2}|[一二两三四五六七八九十])?(?:个)?月(?:(\d{1,2})[日号])?/.exec(input);
  if (monthlyMatch) {
    const interval = parseIntervalToken(monthlyMatch[1]);
    let initialDate: Date | null = null;
    if (monthlyMatch[2]) {
      const desiredDay = Math.min(31, Math.max(1, Number(monthlyMatch[2])));
      const thisMonthMax = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
      let candidate = new Date(
        today.getFullYear(),
        today.getMonth(),
        Math.min(desiredDay, thisMonthMax),
        0,
        0,
        0,
        0
      );
      if (candidate.getTime() < today.getTime()) {
        const nextMonthMax = new Date(today.getFullYear(), today.getMonth() + 2, 0).getDate();
        candidate = new Date(
          today.getFullYear(),
          today.getMonth() + 1,
          Math.min(desiredDay, nextMonthMax),
          0,
          0,
          0,
          0
        );
      }
      initialDate = candidate;
    }
    return {
      text: stripRange(monthlyMatch.index, monthlyMatch.index + monthlyMatch[0].length),
      recurrence: { frequency: 'monthly', interval },
      initialDate,
      matchText: monthlyMatch[0]
    };
  }

  // 4. 每天 / 每日 / 每2天 / 每隔3天
  const dailyMatch = /每(?:隔)?(\d{1,2}|[一二两三四五六七八九十])?[天日]/.exec(input);
  if (dailyMatch) {
    const interval = parseIntervalToken(dailyMatch[1]);
    return {
      text: stripRange(dailyMatch.index, dailyMatch.index + dailyMatch[0].length),
      recurrence: { frequency: 'daily', interval },
      initialDate: null,
      matchText: dailyMatch[0]
    };
  }

  return { text: input, recurrence: null, initialDate: null, matchText: null };
}
