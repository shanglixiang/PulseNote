import { FocusSession } from './types';
import { dayKey, isSameDay } from './dateHelpers';

export interface FocusTagBreakdown {
  name: string;
  minutes: number;
  percent: number;
  sessions: number;
}

export interface FocusTodoBreakdown {
  todoId: string | null;
  title: string;
  minutes: number;
  sessions: number;
}

export interface FocusPeriodSummary {
  totalMinutes: number;
  sessionCount: number;
  pomodoroCount: number;
  activeDays: number;
  byTag: FocusTagBreakdown[];
  byTodo: FocusTodoBreakdown[];
}

export interface TodayFocusSummary {
  totalMinutes: number;
  pomodoroCount: number;
  sessionCount: number;
  sessions: FocusSession[];
}

/** Formats seconds into `MM:SS` or `H:MM:SS` for timer displays. */
export function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Formats focus minutes cleanly in Chinese (`45 分钟`, `2 小时 15 分钟`) or compact (`45m`, `2h 15m`). */
export function formatFocusMinutes(minutes: number, compact = false): string {
  const m = Math.max(0, Math.round(minutes));
  if (m === 0) return compact ? '0m' : '0 分钟';
  if (m < 60) return compact ? `${m}m` : `${m} 分钟`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (rem === 0) return compact ? `${h}h` : `${h} 小时`;
  return compact ? `${h}h ${rem}m` : `${h} 小时 ${rem} 分钟`;
}

/** Converts elapsed wall-clock seconds into recordable focus minutes (0 if under 60s). */
export function computeRecordableFocusMinutes(elapsedSeconds: number): number {
  if (elapsedSeconds < 60) return 0;
  return Math.max(1, Math.round(elapsedSeconds / 60));
}

/** Computes total elapsed seconds combining accumulated ms + active running segment. */
export function computeElapsedFocusSeconds(
  runningStartedAtMs: number | null,
  accumulatedMs: number,
  nowMs: number = Date.now()
): number {
  const activeMs = runningStartedAtMs !== null ? Math.max(0, nowMs - runningStartedAtMs) : 0;
  return Math.max(0, Math.floor((accumulatedMs + activeMs) / 1000));
}

function sessionTimestamp(s: FocusSession): Date {
  const d = new Date(s.endedAt || s.startedAt);
  return Number.isNaN(d.getTime()) ? new Date(0) : d;
}

/** Aggregates focus sessions within `[startMs, endMs]` for dashboards and multi-period reports. */
export function summarizeFocusSessions(
  sessions: FocusSession[],
  startMs: number,
  endMs: number
): FocusPeriodSummary {
  const filtered = sessions.filter((s) => {
    if (s.isDeleted || s.durationMinutes <= 0) return false;
    const t = sessionTimestamp(s).getTime();
    return t >= startMs && t <= endMs;
  });

  let totalMinutes = 0;
  let pomodoroCount = 0;
  const activeDaySet = new Set<string>();
  const tagMap = new Map<string, { minutes: number; sessions: number }>();
  const todoMap = new Map<string, FocusTodoBreakdown>();

  for (const s of filtered) {
    totalMinutes += s.durationMinutes;
    if (s.mode === 'pomodoro' && s.completed) {
      pomodoroCount += 1;
    }
    activeDaySet.add(dayKey(sessionTimestamp(s)));

    const tags = s.tags.length > 0 ? s.tags : ['未分类'];
    const shareMinutes = s.durationMinutes / tags.length;
    for (const tag of tags) {
      const prev = tagMap.get(tag) ?? { minutes: 0, sessions: 0 };
      tagMap.set(tag, {
        minutes: prev.minutes + shareMinutes,
        sessions: prev.sessions + 1
      });
    }

    const todoKey = s.todoId || `free::${s.todoTitle}`;
    const prevTodo = todoMap.get(todoKey);
    if (prevTodo) {
      prevTodo.minutes += s.durationMinutes;
      prevTodo.sessions += 1;
    } else {
      todoMap.set(todoKey, {
        todoId: s.todoId ?? null,
        title: s.todoTitle || '自由专注',
        minutes: s.durationMinutes,
        sessions: 1
      });
    }
  }

  const byTag: FocusTagBreakdown[] = [...tagMap.entries()]
    .map(([name, val]) => ({
      name,
      minutes: Math.round(val.minutes),
      percent: totalMinutes > 0 ? Math.round((val.minutes / totalMinutes) * 100) : 0,
      sessions: val.sessions
    }))
    .sort((a, b) => {
      if (a.name === '未分类' && b.name !== '未分类') return 1;
      if (b.name === '未分类' && a.name !== '未分类') return -1;
      return b.minutes - a.minutes || a.name.localeCompare(b.name);
    });

  const byTodo: FocusTodoBreakdown[] = [...todoMap.values()].sort(
    (a, b) => b.minutes - a.minutes || b.sessions - a.sessions
  );

  return {
    totalMinutes,
    sessionCount: filtered.length,
    pomodoroCount,
    activeDays: activeDaySet.size,
    byTag,
    byTodo
  };
}

/** Summarizes today's completed focus sessions for the workbench & quick bar. */
export function summarizeTodayFocus(
  sessions: FocusSession[],
  now: Date = new Date()
): TodayFocusSummary {
  const todaySessions = sessions
    .filter((s) => !s.isDeleted && s.durationMinutes > 0 && isSameDay(sessionTimestamp(s), now))
    .sort((a, b) => b.endedAt.localeCompare(a.endedAt));

  let totalMinutes = 0;
  let pomodoroCount = 0;
  for (const s of todaySessions) {
    totalMinutes += s.durationMinutes;
    if (s.mode === 'pomodoro' && s.completed) {
      pomodoroCount += 1;
    }
  }

  return {
    totalMinutes,
    pomodoroCount,
    sessionCount: todaySessions.length,
    sessions: todaySessions
  };
}
