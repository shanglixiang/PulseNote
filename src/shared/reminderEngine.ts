import { AppSettings, PRIORITY_META, ReminderAlertPayload, ReminderConfig, TodoItem } from './types';
import {
  dateAt,
  dayKey,
  isBeforeToday,
  nextAnchoredRepeatDate,
  tomorrowMorning,
  weekKey
} from './dateHelpers';

export interface ReminderEvaluationOutput {
  triggered: ReminderAlertPayload[];
  updatedTodos: TodoItem[];
  updatedSettings: AppSettings;
  didMutate: boolean;
}

/**
 * Returns the actual next scheduled reminder timestamp (taking any active snooze into account).
 */
export function getEffectiveReminderISO(reminder?: ReminderConfig | null): string | null {
  if (!reminder) return null;
  return reminder.snoozedUntil || reminder.remindAt || null;
}

/**
 * Computes the next ReminderConfig after snoozing by `minutes` from `now`.
 * - For one-time reminders (`repeatRule === 'none'`), updates `remindAt` directly and clears
 *   `snoozedUntil` so both storage and UI reflect the new scheduled time cleanly.
 * - For repeating reminders, records the one-off delayed trigger in `snoozedUntil` while keeping
 *   the regular recurring `remindAt` slot intact (if valid).
 */
export function applySnoozeToReminder(
  existing: ReminderConfig | null | undefined,
  minutes: number,
  now: Date = new Date()
): ReminderConfig {
  const safeMinutes = Math.max(1, Math.round(minutes));
  const nextFireISO = new Date(now.getTime() + safeMinutes * 60_000).toISOString();
  const repeatRule = existing?.repeatRule ?? 'none';
  const useStrongAlert = existing?.useStrongAlert ?? true;

  if (repeatRule === 'none') {
    return {
      isEnabled: true,
      remindAt: nextFireISO,
      repeatRule: 'none',
      useStrongAlert,
      snoozedUntil: null,
      lastTriggeredAt: null
    };
  }

  const hasValidRemindAt = Boolean(existing?.remindAt && !Number.isNaN(Date.parse(existing.remindAt)));
  return {
    isEnabled: true,
    remindAt: hasValidRemindAt ? existing!.remindAt : nextFireISO,
    repeatRule,
    useStrongAlert,
    snoozedUntil: nextFireISO,
    lastTriggeredAt: null
  };
}

/**
 * Computes the next ReminderConfig after deferring a reminder to tomorrow morning.
 */
export function applySnoozeToTomorrow(
  existing: ReminderConfig | null | undefined,
  hour: number,
  minute: number,
  now: Date = new Date()
): ReminderConfig {
  const nextMorning = tomorrowMorning(hour, minute, now).toISOString();
  return {
    isEnabled: true,
    remindAt: nextMorning,
    repeatRule: existing?.repeatRule ?? 'none',
    useStrongAlert: existing?.useStrongAlert ?? true,
    snoozedUntil: null,
    lastTriggeredAt: null
  };
}

export function evaluateDueReminders(
  todos: TodoItem[],
  settings: AppSettings,
  now: Date = new Date()
): ReminderEvaluationOutput {
  const triggered: ReminderAlertPayload[] = [];
  let didMutate = false;
  const nowISO = now.toISOString();
  const nextSettings: AppSettings = { ...settings };

  // 1. Custom item reminders
  const nextTodos = todos.map((item) => {
    if (item.isDeleted || item.isCompleted || !item.reminder?.isEnabled) {
      return item;
    }

    const fireISO = getEffectiveReminderISO(item.reminder);
    if (!fireISO) {
      return item;
    }
    const fireDate = new Date(fireISO);
    if (Number.isNaN(fireDate.getTime()) || fireDate.getTime() > now.getTime()) {
      return item;
    }

    if (item.reminder.lastTriggeredAt) {
      const lastMs = Date.parse(item.reminder.lastTriggeredAt);
      if (!Number.isNaN(lastMs) && now.getTime() - lastMs < 45_000) {
        return item;
      }
    }

    const isSnoozedFire = Boolean(item.reminder.snoozedUntil);
    const scheduledMs = Date.parse(item.reminder.remindAt);
    const keepFutureRepeatSlot =
      isSnoozedFire &&
      item.reminder.repeatRule !== 'none' &&
      !Number.isNaN(scheduledMs) &&
      scheduledMs > now.getTime();

    const scheduledDate = !Number.isNaN(scheduledMs) ? new Date(scheduledMs) : null;
    const nextDate = keepFutureRepeatSlot
      ? new Date(scheduledMs)
      : nextAnchoredRepeatDate(item.reminder.repeatRule, scheduledDate, now);
    const updatedReminder = {
      ...item.reminder,
      lastTriggeredAt: nowISO,
      snoozedUntil: null,
      remindAt: nextDate ? nextDate.toISOString() : item.reminder.remindAt,
      isEnabled: nextDate ? true : false
    };

    const updatedItem: TodoItem = {
      ...item,
      reminder: updatedReminder,
      updatedAt: nowISO
    };

    didMutate = true;
    triggered.push({
      id: crypto.randomUUID(),
      type: 'todo',
      todo: updatedItem,
      triggeredAt: nowISO
    });
    return updatedItem;
  });

  const activeTodos = nextTodos.filter((t) => !t.isDeleted);

  // 2. Daily morning reminder (yesterday unfinished + today's pending)
  if (nextSettings.dailyMorningReminderEnabled) {
    const todayKey = dayKey(now);
    const scheduled = dateAt(nextSettings.dailyReminderHour, nextSettings.dailyReminderMinute, now);

    if (nextSettings.lastMorningBriefingDayKey !== todayKey && now.getTime() >= scheduled.getTime()) {
      const yesterdayUnfinished = nextSettings.dailyReminderIncludeYesterdayUnfinished
        ? activeTodos.filter((t) => t.scope === 'daily' && !t.isCompleted && isBeforeToday(new Date(t.targetDate), now))
        : [];
      const todayPending = activeTodos.filter(
        (t) => t.scope === 'daily' && !t.isCompleted && dayKey(new Date(t.targetDate)) === todayKey
      );
      const importantCount = activeTodos.filter((t) => !t.isCompleted && PRIORITY_META[t.priority].isImportant).length;

      nextSettings.lastMorningBriefingDayKey = todayKey;
      didMutate = true;

      if (yesterdayUnfinished.length > 0 || todayPending.length > 0 || importantCount > 0) {
        triggered.push({
          id: crypto.randomUUID(),
          type: 'morningBriefing',
          yesterdayUnfinished,
          todayTodos: todayPending,
          importantCount,
          triggeredAt: nowISO
        });
      }
    }
  }

  // 3. Weekly summary reminder (default Friday 17:00; Swift weekday 1=Sun..6=Fri -> JS getDay()+1)
  if (nextSettings.weeklySummaryReminderEnabled) {
    const currentWeekKey = weekKey(now);
    const swiftWeekday = now.getDay() + 1;
    const scheduled = dateAt(nextSettings.weeklySummaryHour, nextSettings.weeklySummaryMinute, now);

    if (
      swiftWeekday === nextSettings.weeklySummaryWeekday &&
      nextSettings.lastWeeklyReminderWeekKey !== currentWeekKey &&
      now.getTime() >= scheduled.getTime()
    ) {
      nextSettings.lastWeeklyReminderWeekKey = currentWeekKey;
      didMutate = true;

      const completedCount = activeTodos.filter(
        (t) => t.isCompleted && weekKey(new Date(t.targetDate)) === currentWeekKey
      ).length;

      triggered.push({
        id: crypto.randomUUID(),
        type: 'weeklySummaryPrompt',
        weekKey: currentWeekKey,
        completedCount,
        triggeredAt: nowISO
      });
    }
  }

  return { triggered, updatedTodos: nextTodos, updatedSettings: nextSettings, didMutate };
}
