import { AppSettings, PRIORITY_META, ReminderAlertPayload, TodoItem } from './types';
import { dateAt, dayKey, isBeforeToday, nextRepeatDate, weekKey } from './dateHelpers';

export interface ReminderEvaluationOutput {
  triggered: ReminderAlertPayload[];
  updatedTodos: TodoItem[];
  updatedSettings: AppSettings;
  didMutate: boolean;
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

    const fireISO = item.reminder.snoozedUntil || item.reminder.remindAt;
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

    const nextDate = nextRepeatDate(item.reminder.repeatRule, now);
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
