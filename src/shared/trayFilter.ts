import { PriorityLevel, TaskScope, TodoItem } from './types';
import { dayKey, isBeforeToday, weekKey } from './dateHelpers';

export type TrayScopeFilter = 'all' | TaskScope;
export type TrayPriorityFilter = 'all' | PriorityLevel;

/**
 * Filters unfinished todos for the tray quick-note popover by scope and priority.
 * - `daily`: today's or overdue unfinished daily todos
 * - `weekly`: this week's unfinished weekly todos
 * - `all`: union of eligible daily and weekly unfinished todos
 */
export function filterTrayPendingTodos(
  todos: TodoItem[],
  scopeFilter: TrayScopeFilter,
  priorityFilter: TrayPriorityFilter,
  reference: Date = new Date()
): TodoItem[] {
  const todayStr = dayKey(reference);
  const currentWk = weekKey(reference);

  return todos.filter((t) => {
    if (t.isCompleted || t.isDeleted) return false;

    const target = new Date(t.targetDate);
    const isEligibleDaily =
      t.scope === 'daily' && (dayKey(target) === todayStr || isBeforeToday(target, reference));
    const isEligibleWeekly = t.scope === 'weekly' && weekKey(target) === currentWk;

    const scopeMatched =
      scopeFilter === 'daily'
        ? isEligibleDaily
        : scopeFilter === 'weekly'
          ? isEligibleWeekly
          : isEligibleDaily || isEligibleWeekly;

    if (!scopeMatched) return false;
    if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
    return true;
  });
}

/**
 * Derives default scope & priority for a newly created todo from the active tray filters.
 */
export function resolveTrayQuickAddDefaults(
  scopeFilter: TrayScopeFilter,
  priorityFilter: TrayPriorityFilter
): { scope: TaskScope; priority: PriorityLevel } {
  return {
    scope: scopeFilter === 'all' ? 'daily' : scopeFilter,
    priority: priorityFilter === 'all' ? 1 : priorityFilter
  };
}
