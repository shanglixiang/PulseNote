import {
  AchievementCounters,
  AchievementState,
  CustomDayMark,
  PRIORITY_META,
  TagItem,
  TodoItem,
  WorkNote
} from './types';
import {
  addingDays,
  dayKey,
  endOfWeek,
  isSameDay,
  parseCompactDate,
  parseDayKey,
  startOfDay,
  weekKey
} from './dateHelpers';
import { getDayScheduleInfo } from './chineseCalendar';

export type AchievementCategory =
  | 'execution'
  | 'streak'
  | 'punctuality'
  | 'planning'
  | 'writing'
  | 'hidden';

export type AchievementTier = 'bronze' | 'silver' | 'gold' | 'platinum';

export type AchievementIconName =
  | 'check'
  | 'flame'
  | 'trophy'
  | 'crown'
  | 'zap'
  | 'sparkles'
  | 'target'
  | 'clock'
  | 'shield'
  | 'layers'
  | 'git-branch'
  | 'book-open'
  | 'pen-tool'
  | 'sticky-note'
  | 'tags'
  | 'sunrise'
  | 'moon'
  | 'coffee'
  | 'wand'
  | 'folder-input'
  | 'wind'
  | 'calendar-check'
  | 'award'
  | 'star';

export const ACHIEVEMENT_CATEGORY_ORDER: AchievementCategory[] = [
  'execution',
  'streak',
  'punctuality',
  'planning',
  'writing',
  'hidden'
];

export const ACHIEVEMENT_CATEGORY_META: Record<
  AchievementCategory,
  { title: string; subtitle: string; colorHex: string }
> = {
  execution: {
    title: '笃行致远',
    subtitle: '每日执行与待办清空里程碑',
    colorHex: '#10B981'
  },
  streak: {
    title: '滴水穿石',
    subtitle: '工作日连胜与周度复盘节律',
    colorHex: '#F59E0B'
  },
  punctuality: {
    title: '使命必达',
    subtitle: '截止准时交付与高优攻坚战绩',
    colorHex: '#EF4444'
  },
  planning: {
    title: '运筹帷幄',
    subtitle: '本周大方向达成、拆解与周总结',
    colorHex: '#4F6DF5'
  },
  writing: {
    title: '笔耕不辍',
    subtitle: '每日日志、便签灵感与标签秩序',
    colorHex: '#0EA5E9'
  },
  hidden: {
    title: '隐藏彩蛋',
    subtitle: '在不经意间触发的特别瞬间',
    colorHex: '#8B5CF6'
  }
};

export const ACHIEVEMENT_TIER_META: Record<
  AchievementTier,
  {
    label: string;
    points: number;
    colorHex: string;
    gradient: string;
  }
> = {
  bronze: {
    label: '青铜',
    points: 20,
    colorHex: '#D97706',
    gradient: 'linear-gradient(135deg, #d97706, #b45309)'
  },
  silver: {
    label: '白银',
    points: 50,
    colorHex: '#64748B',
    gradient: 'linear-gradient(135deg, #94a3b8, #475569)'
  },
  gold: {
    label: '黄金',
    points: 100,
    colorHex: '#F59E0B',
    gradient: 'linear-gradient(135deg, #fbbf24, #d97706)'
  },
  platinum: {
    label: '璀璨',
    points: 200,
    colorHex: '#8B5CF6',
    gradient: 'linear-gradient(135deg, #8b5cf6, #06b6d4)'
  }
};

export interface LevelThreshold {
  level: number;
  title: string;
  subtitle: string;
  minPoints: number;
  colorHex: string;
}

export const LEVEL_LADDER: LevelThreshold[] = [
  { level: 1, title: '初执轻笺', subtitle: '开启你的清晰工作节拍', minPoints: 0, colorHex: '#64748B' },
  { level: 2, title: '日程新芽', subtitle: '开始建立每日推进习惯', minPoints: 60, colorHex: '#10B981' },
  { level: 3, title: '节拍行者', subtitle: '执行与复盘渐入佳境', minPoints: 160, colorHex: '#0EA5E9' },
  { level: 4, title: '清单匠人', subtitle: '井然有序地掌控日常交付', minPoints: 320, colorHex: '#4F6DF5' },
  { level: 5, title: '周度舵手', subtitle: '既见每日细节，亦握每周大局', minPoints: 550, colorHex: '#8B5CF6' },
  { level: 6, title: '节奏大师', subtitle: '稳健连胜，准时从容', minPoints: 850, colorHex: '#F59E0B' },
  { level: 7, title: '效率领航员', subtitle: '以长期沉淀构筑复利优势', minPoints: 1250, colorHex: '#F43F5E' },
  { level: 8, title: '轻笺宗师', subtitle: '知行合一的时间建筑师', minPoints: 1750, colorHex: '#7C3AED' }
];

export interface AchievementMetrics {
  completedTotal: number;
  todayCompletedCount: number;
  maxCompletedInSingleDay: number;
  perfectDaysCount: number;

  currentWorkdayStreak: number;
  longestWorkdayStreak: number;
  activeDaysTotal: number;
  currentWeeklySummaryStreak: number;
  longestWeeklySummaryStreak: number;

  onTimeCompletedCount: number;
  onTimeEligibleCount: number;
  onTimeRate: number | null;
  importantCompletedCount: number;
  urgentP0CompletedCount: number;

  weeklyCompletedCount: number;
  perfectWeeksCount: number;
  fullyDecomposedWeeklyGoalsCount: number;
  weeklySummariesCount: number;

  dailyLogsCount: number;
  quickNotesCount: number;
  usedDistinctTagsCount: number;

  earlyBirdCount: number;
  nightOwlCount: number;
  offDayCompletedCount: number;

  smartSummariesGenerated: number;
  typoraImportsCompleted: number;
  carryOversCompleted: number;
}

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  clue?: string;
  category: AchievementCategory;
  tier: AchievementTier;
  points: number;
  icon: AchievementIconName;
  hidden?: boolean;
  target: number;
  unit: string;
  getValue: (m: AchievementMetrics) => number;
}

function def(
  item: Omit<AchievementDefinition, 'points'>
): AchievementDefinition {
  return {
    ...item,
    points: ACHIEVEMENT_TIER_META[item.tier].points
  };
}

export const ACHIEVEMENT_CATALOG: AchievementDefinition[] = [
  // 1. 执行里程碑 (execution)
  def({
    id: 'first-step',
    title: '初次落笔',
    description: '完成第 1 条待办事项，迈出高效工作第一步',
    category: 'execution',
    tier: 'bronze',
    icon: 'check',
    target: 1,
    unit: '条',
    getValue: (m) => m.completedTotal
  }),
  def({
    id: 'tasks-10',
    title: '初见成效',
    description: '累计完成 10 条待办事项',
    category: 'execution',
    tier: 'bronze',
    icon: 'sparkles',
    target: 10,
    unit: '条',
    getValue: (m) => m.completedTotal
  }),
  def({
    id: 'tasks-50',
    title: '稳步推进',
    description: '累计完成 50 条待办事项',
    category: 'execution',
    tier: 'silver',
    icon: 'award',
    target: 50,
    unit: '条',
    getValue: (m) => m.completedTotal
  }),
  def({
    id: 'tasks-200',
    title: '百战不殆',
    description: '累计完成 200 条待办事项',
    category: 'execution',
    tier: 'gold',
    icon: 'trophy',
    target: 200,
    unit: '条',
    getValue: (m) => m.completedTotal
  }),
  def({
    id: 'tasks-500',
    title: '千锤百炼',
    description: '累计完成 500 条待办事项，铸就扎实交付记录',
    category: 'execution',
    tier: 'platinum',
    icon: 'crown',
    target: 500,
    unit: '条',
    getValue: (m) => m.completedTotal
  }),
  def({
    id: 'daily-surge-5',
    title: '高效一日',
    description: '单日完成至少 5 条待办事项',
    category: 'execution',
    tier: 'bronze',
    icon: 'zap',
    target: 5,
    unit: '条/日',
    getValue: (m) => m.maxCompletedInSingleDay
  }),
  def({
    id: 'daily-surge-10',
    title: '全速运转',
    description: '单日完成至少 10 条待办事项，势如破竹',
    category: 'execution',
    tier: 'silver',
    icon: 'flame',
    target: 10,
    unit: '条/日',
    getValue: (m) => m.maxCompletedInSingleDay
  }),
  def({
    id: 'inbox-zero-day',
    title: '日清日毕',
    description: '某一天完成当日全部已规划日待办（至少 3 条）且无遗留',
    category: 'execution',
    tier: 'silver',
    icon: 'calendar-check',
    target: 1,
    unit: '天',
    getValue: (m) => m.perfectDaysCount
  }),
  def({
    id: 'inbox-zero-7',
    title: '七日清零',
    description: '累计达成 7 个「日清日毕」完美工作日',
    category: 'execution',
    tier: 'gold',
    icon: 'star',
    target: 7,
    unit: '天',
    getValue: (m) => m.perfectDaysCount
  }),

  // 2. 连胜节律 (streak)
  def({
    id: 'streak-3',
    title: '三日成习',
    description: '连续 3 个工作日完成待办或写下工作日志（周末节假日自动保连）',
    category: 'streak',
    tier: 'bronze',
    icon: 'flame',
    target: 3,
    unit: '天',
    getValue: (m) => m.longestWorkdayStreak
  }),
  def({
    id: 'streak-7',
    title: '一周节拍',
    description: '连续 7 个活跃工作日保持稳定推进（含节假日/补休/请假智能保连）',
    category: 'streak',
    tier: 'silver',
    icon: 'flame',
    target: 7,
    unit: '天',
    getValue: (m) => m.longestWorkdayStreak
  }),
  def({
    id: 'streak-21',
    title: '习惯养成',
    description: '连续 21 个活跃工作日持续交付与记录',
    category: 'streak',
    tier: 'gold',
    icon: 'trophy',
    target: 21,
    unit: '天',
    getValue: (m) => m.longestWorkdayStreak
  }),
  def({
    id: 'streak-60',
    title: '常青树',
    description: '连续 60 个活跃工作日不断档，时间会回报长期主义者',
    category: 'streak',
    tier: 'platinum',
    icon: 'crown',
    target: 60,
    unit: '天',
    getValue: (m) => m.longestWorkdayStreak
  }),
  def({
    id: 'weekly-streak-4',
    title: '月度复盘家',
    description: '连续 4 周坚持沉淀周总结，形成月度复盘闭环',
    category: 'streak',
    tier: 'gold',
    icon: 'book-open',
    target: 4,
    unit: '周',
    getValue: (m) => m.longestWeeklySummaryStreak
  }),

  // 3. 守时攻坚 (punctuality)
  def({
    id: 'on-time-5',
    title: '准时交付',
    description: '累计 5 次在截止时间前完成带截止日期的待办',
    category: 'punctuality',
    tier: 'bronze',
    icon: 'clock',
    target: 5,
    unit: '次',
    getValue: (m) => m.onTimeCompletedCount
  }),
  def({
    id: 'on-time-30',
    title: '守时典范',
    description: '累计 30 次按时交付带截止时间的待办',
    category: 'punctuality',
    tier: 'silver',
    icon: 'clock',
    target: 30,
    unit: '次',
    getValue: (m) => m.onTimeCompletedCount
  }),
  def({
    id: 'on-time-100',
    title: '零拖延契约',
    description: '累计 100 次在截止时间前如期交付，言出必行',
    category: 'punctuality',
    tier: 'gold',
    icon: 'shield',
    target: 100,
    unit: '次',
    getValue: (m) => m.onTimeCompletedCount
  }),
  def({
    id: 'urgent-slayer-5',
    title: '迎难而上',
    description: '累计攻克 5 条「重要(P1)」或「紧急(P0)」待办',
    category: 'punctuality',
    tier: 'bronze',
    icon: 'target',
    target: 5,
    unit: '条',
    getValue: (m) => m.importantCompletedCount
  }),
  def({
    id: 'urgent-slayer-30',
    title: '关键先生',
    description: '累计攻克 30 条「重要/紧急」高优先级待办',
    category: 'punctuality',
    tier: 'silver',
    icon: 'shield',
    target: 30,
    unit: '条',
    getValue: (m) => m.importantCompletedCount
  }),
  def({
    id: 'p0-firefighter',
    title: '救火队长',
    description: '累计搞定 15 条「紧急(P0)」最高优先级事项',
    category: 'punctuality',
    tier: 'gold',
    icon: 'zap',
    target: 15,
    unit: '条',
    getValue: (m) => m.urgentP0CompletedCount
  }),

  // 4. 周度格局 (planning)
  def({
    id: 'weekly-goal-first',
    title: '大局观',
    description: '完成第 1 条本周大方向目标',
    category: 'planning',
    tier: 'bronze',
    icon: 'layers',
    target: 1,
    unit: '项',
    getValue: (m) => m.weeklyCompletedCount
  }),
  def({
    id: 'weekly-goal-20',
    title: '目标收割者',
    description: '累计完成 20 条本周大方向目标',
    category: 'planning',
    tier: 'silver',
    icon: 'target',
    target: 20,
    unit: '项',
    getValue: (m) => m.weeklyCompletedCount
  }),
  def({
    id: 'weekly-perfect',
    title: '完美一周',
    description: '某一周 100% 达成全部本周大方向目标（至少 3 项）',
    category: 'planning',
    tier: 'gold',
    icon: 'trophy',
    target: 1,
    unit: '周',
    getValue: (m) => m.perfectWeeksCount
  }),
  def({
    id: 'decomposer',
    title: '拆解大师',
    description: '将至少 1 条本周大方向拆解为 ≥3 条日待办并全部完成',
    category: 'planning',
    tier: 'silver',
    icon: 'git-branch',
    target: 1,
    unit: '项',
    getValue: (m) => m.fullyDecomposedWeeklyGoalsCount
  }),
  def({
    id: 'summary-first',
    title: '周报启航',
    description: '写下或生成第 1 篇本周工作总结',
    category: 'planning',
    tier: 'bronze',
    icon: 'book-open',
    target: 1,
    unit: '篇',
    getValue: (m) => m.weeklySummariesCount
  }),
  def({
    id: 'summary-12',
    title: '季度掌舵人',
    description: '累计沉淀 12 篇周总结，跨越完整一季工作历程',
    category: 'planning',
    tier: 'gold',
    icon: 'award',
    target: 12,
    unit: '篇',
    getValue: (m) => m.weeklySummariesCount
  }),

  // 5. 沉淀记录 (writing)
  def({
    id: 'daily-log-1',
    title: '今日留痕',
    description: '写下第 1 篇每日工作日志',
    category: 'writing',
    tier: 'bronze',
    icon: 'pen-tool',
    target: 1,
    unit: '篇',
    getValue: (m) => m.dailyLogsCount
  }),
  def({
    id: 'daily-log-20',
    title: '工作手账',
    description: '累计写下 20 篇每日工作日志',
    category: 'writing',
    tier: 'silver',
    icon: 'pen-tool',
    target: 20,
    unit: '篇',
    getValue: (m) => m.dailyLogsCount
  }),
  def({
    id: 'daily-log-100',
    title: '百日纪实',
    description: '累计沉淀 100 篇每日工作日志，字字皆是足迹',
    category: 'writing',
    tier: 'platinum',
    icon: 'crown',
    target: 100,
    unit: '篇',
    getValue: (m) => m.dailyLogsCount
  }),
  def({
    id: 'quick-note-10',
    title: '灵感捕手',
    description: '累计创建并写下 10 篇有内容的标签便签',
    category: 'writing',
    tier: 'bronze',
    icon: 'sticky-note',
    target: 10,
    unit: '篇',
    getValue: (m) => m.quickNotesCount
  }),
  def({
    id: 'tag-organizer',
    title: '分类秩序',
    description: '使用至少 5 个不同标签整理待办或便签',
    category: 'writing',
    tier: 'silver',
    icon: 'tags',
    target: 5,
    unit: '个',
    getValue: (m) => m.usedDistinctTagsCount
  }),

  // 6. 隐藏彩蛋 (hidden)
  def({
    id: 'early-bird',
    title: '晨光启程',
    description: '在清晨 05:00–08:30 之间完成 1 条待办，迎着朝阳开工',
    clue: '在清晨的第一缕阳光里完成一条待办…',
    category: 'hidden',
    tier: 'silver',
    icon: 'sunrise',
    hidden: true,
    target: 1,
    unit: '次',
    getValue: (m) => m.earlyBirdCount
  }),
  def({
    id: 'night-owl',
    title: '星夜守望',
    description: '在深夜 22:30–03:59 之间完成 1 条待办（辛苦了，记得早点休息）',
    clue: '在万籁俱寂的深夜里点亮完成状态…',
    category: 'hidden',
    tier: 'silver',
    icon: 'moon',
    hidden: true,
    target: 1,
    unit: '次',
    getValue: (m) => m.nightOwlCount
  }),
  def({
    id: 'weekend-hero',
    title: '休假不打烊',
    description: '在周末、法定节假日或个人休假日仍完成了至少 1 条待办',
    clue: '在原本休息的日子里依然推进了一项任务…',
    category: 'hidden',
    tier: 'silver',
    icon: 'coffee',
    hidden: true,
    target: 1,
    unit: '次',
    getValue: (m) => m.offDayCompletedCount
  }),
  def({
    id: 'smart-synthesizer',
    title: '一键成章',
    description: '使用「智能汇总」功能自动聚合生成本周工作总结',
    clue: '试试在本周看板中让轻笺为你自动汇总周报…',
    category: 'hidden',
    tier: 'bronze',
    icon: 'wand',
    hidden: true,
    target: 1,
    unit: '次',
    getValue: (m) => m.smartSummariesGenerated
  }),
  def({
    id: 'typora-migrator',
    title: '记忆迁徙',
    description: '成功从 Typora 导入历史周待办或周总结 Markdown 文件',
    clue: '把过往的 Markdown 工作记忆迁入轻笺…',
    category: 'hidden',
    tier: 'silver',
    icon: 'folder-input',
    hidden: true,
    target: 1,
    unit: '次',
    getValue: (m) => m.typoraImportsCompleted
  }),
  def({
    id: 'fresh-start',
    title: '轻装上阵',
    description: '使用「往日未完成一键顺延」优雅整理昨日遗留事项',
    clue: '面对往日遗留时，尝试一键整理轻装再出发…',
    category: 'hidden',
    tier: 'bronze',
    icon: 'wind',
    hidden: true,
    target: 1,
    unit: '次',
    getValue: (m) => m.carryOversCompleted
  })
];

export const ACHIEVEMENT_MAP: Record<string, AchievementDefinition> = Object.fromEntries(
  ACHIEVEMENT_CATALOG.map((a) => [a.id, a])
);

export const TOTAL_POSSIBLE_POINTS = ACHIEVEMENT_CATALOG.reduce((sum, a) => sum + a.points, 0);

const SEED_SUMMARY_MARKER = '开始使用 **轻笺 PulseNote** 管理本周重点与每日待办';

function isSubstantiveWeeklySummary(note: WorkNote): boolean {
  if (note.isDeleted || note.kind !== 'weeklySummary') return false;
  const trimmed = note.content.trim();
  if (trimmed.length === 0) return false;
  if (trimmed.includes(SEED_SUMMARY_MARKER) && trimmed.length < 180) return false;
  return true;
}

function safeDate(iso?: string | null): Date | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return new Date(ms);
}

/**
 * Checks whether every day strictly between `earlier` and `later` is an off-day
 * (weekend, statutory holiday, or personal comp-off/leave/holiday).
 */
function hasMissedWorkdayBetween(
  earlier: Date,
  later: Date,
  customDayMarks?: Record<string, CustomDayMark>
): boolean {
  let cursor = addingDays(1, startOfDay(earlier));
  const limit = startOfDay(later).getTime();
  while (cursor.getTime() < limit) {
    if (!getDayScheduleInfo(cursor, customDayMarks).isOffDay) {
      return true;
    }
    cursor = addingDays(1, cursor);
  }
  return false;
}

export function computeWorkdayStreaks(
  activeDayKeySet: Set<string>,
  customDayMarks?: Record<string, CustomDayMark>,
  referenceDate: Date = new Date()
): { current: number; longest: number } {
  if (activeDayKeySet.size === 0) return { current: 0, longest: 0 };

  const sortedDates: Date[] = [];
  for (const dk of activeDayKeySet) {
    const parsed = parseDayKey(dk);
    if (parsed) sortedDates.push(parsed);
  }
  sortedDates.sort((a, b) => a.getTime() - b.getTime());
  if (sortedDates.length === 0) return { current: 0, longest: 0 };

  let longest = 1;
  let run = 1;
  for (let i = 1; i < sortedDates.length; i += 1) {
    if (hasMissedWorkdayBetween(sortedDates[i - 1], sortedDates[i], customDayMarks)) {
      run = 1;
    } else {
      run += 1;
      if (run > longest) longest = run;
    }
  }

  // Current streak: consider active dates up to today (inclusive)
  const todayStart = startOfDay(referenceDate);
  const pastOrToday = sortedDates.filter((d) => d.getTime() <= todayStart.getTime());
  if (pastOrToday.length === 0) {
    return { current: 0, longest };
  }

  const lastActive = pastOrToday[pastOrToday.length - 1];
  // Today is still ongoing, so only days strictly between lastActive and today can break the streak
  if (hasMissedWorkdayBetween(lastActive, todayStart, customDayMarks)) {
    return { current: 0, longest };
  }

  let current = 1;
  for (let i = pastOrToday.length - 1; i > 0; i -= 1) {
    if (hasMissedWorkdayBetween(pastOrToday[i - 1], pastOrToday[i], customDayMarks)) {
      break;
    }
    current += 1;
  }

  return { current, longest: Math.max(longest, current) };
}

export function computeWeeklySummaryStreaks(
  summaryWeekKeys: Set<string>,
  referenceDate: Date = new Date()
): { current: number; longest: number } {
  if (summaryWeekKeys.size === 0) return { current: 0, longest: 0 };

  const fridays: Date[] = [];
  for (const wk of summaryWeekKeys) {
    const d = parseCompactDate(wk);
    if (d) fridays.push(startOfDay(d));
  }
  fridays.sort((a, b) => a.getTime() - b.getTime());
  if (fridays.length === 0) return { current: 0, longest: 0 };

  const isConsecutiveWeek = (a: Date, b: Date) =>
    Math.round((b.getTime() - a.getTime()) / 86_400_000) === 7;

  let longest = 1;
  let run = 1;
  for (let i = 1; i < fridays.length; i += 1) {
    if (isConsecutiveWeek(fridays[i - 1], fridays[i])) {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 1;
    }
  }

  const curWkFriday = parseCompactDate(weekKey(referenceDate));
  if (!curWkFriday) return { current: 0, longest };

  const eligible = fridays.filter((d) => d.getTime() <= curWkFriday.getTime());
  if (eligible.length === 0) return { current: 0, longest };

  const latest = eligible[eligible.length - 1];
  const gapDays = Math.round((curWkFriday.getTime() - latest.getTime()) / 86_400_000);
  // Alive if latest summary is this week (0 days) or last week (7 days)
  if (gapDays > 7) {
    return { current: 0, longest };
  }

  let current = 1;
  for (let i = eligible.length - 1; i > 0; i -= 1) {
    if (!isConsecutiveWeek(eligible[i - 1], eligible[i])) break;
    current += 1;
  }

  return { current, longest: Math.max(longest, current) };
}

export function computeAchievementMetrics(params: {
  todos: TodoItem[];
  notes: WorkNote[];
  tags: TagItem[];
  customDayMarks?: Record<string, CustomDayMark>;
  counters?: AchievementCounters;
  bestWorkdayStreak?: number;
  referenceDate?: Date;
}): AchievementMetrics {
  const {
    todos,
    notes,
    customDayMarks,
    counters = { smartSummariesGenerated: 0, typoraImportsCompleted: 0, carryOversCompleted: 0 },
    bestWorkdayStreak = 0,
    referenceDate = new Date()
  } = params;

  const activeTodos = todos.filter((t) => !t.isDeleted);
  const activeNotes = notes.filter((n) => !n.isDeleted);

  let completedTotal = 0;
  let todayCompletedCount = 0;
  let onTimeCompletedCount = 0;
  let onTimeEligibleCount = 0;
  let importantCompletedCount = 0;
  let urgentP0CompletedCount = 0;
  let weeklyCompletedCount = 0;
  let earlyBirdCount = 0;
  let nightOwlCount = 0;
  let offDayCompletedCount = 0;

  const completedByDay = new Map<string, number>();
  const activeDayKeys = new Set<string>();
  const dailyPlanByDay = new Map<string, { total: number; completed: number }>();
  const weeklyPlanByWeek = new Map<string, { total: number; completed: number }>();
  const childrenByWeeklyId = new Map<string, TodoItem[]>();
  const usedTags = new Set<string>();

  for (const t of activeTodos) {
    for (const tg of t.tags) {
      const clean = tg.trim();
      if (clean) usedTags.add(clean);
    }

    if (t.parentWeeklyTodoID) {
      const arr = childrenByWeeklyId.get(t.parentWeeklyTodoID) ?? [];
      arr.push(t);
      childrenByWeeklyId.set(t.parentWeeklyTodoID, arr);
    }

    const targetD = safeDate(t.targetDate);
    if (targetD) {
      if (t.scope === 'daily') {
        const dk = dayKey(targetD);
        const bucket = dailyPlanByDay.get(dk) ?? { total: 0, completed: 0 };
        bucket.total += 1;
        if (t.isCompleted) bucket.completed += 1;
        dailyPlanByDay.set(dk, bucket);
      } else {
        const wk = weekKey(targetD);
        const bucket = weeklyPlanByWeek.get(wk) ?? { total: 0, completed: 0 };
        bucket.total += 1;
        if (t.isCompleted) bucket.completed += 1;
        weeklyPlanByWeek.set(wk, bucket);
      }
    }

    if (!t.isCompleted) continue;

    completedTotal += 1;
    if (t.scope === 'weekly') weeklyCompletedCount += 1;
    if (PRIORITY_META[t.priority].isImportant) importantCompletedCount += 1;
    if (t.priority === 3) urgentP0CompletedCount += 1;

    const explicitDoneDate = safeDate(t.completedAt);
    const effectiveDoneDate = explicitDoneDate ?? targetD;
    if (effectiveDoneDate) {
      const doneDk = dayKey(effectiveDoneDate);
      completedByDay.set(doneDk, (completedByDay.get(doneDk) ?? 0) + 1);
      activeDayKeys.add(doneDk);
      if (isSameDay(effectiveDoneDate, referenceDate)) {
        todayCompletedCount += 1;
      }
    }

    if (explicitDoneDate) {
      const dueDate = safeDate(t.dueDate);
      if (dueDate) {
        onTimeEligibleCount += 1;
        if (explicitDoneDate.getTime() <= dueDate.getTime()) {
          onTimeCompletedCount += 1;
        }
      }

      const h = explicitDoneDate.getHours();
      const m = explicitDoneDate.getMinutes();
      if (h >= 5 && (h < 8 || (h === 8 && m < 30))) {
        earlyBirdCount += 1;
      }
      if ((h === 22 && m >= 30) || h >= 23 || h < 4) {
        nightOwlCount += 1;
      }
      if (getDayScheduleInfo(explicitDoneDate, customDayMarks).isOffDay) {
        offDayCompletedCount += 1;
      }
    }
  }

  let dailyLogsCount = 0;
  let quickNotesCount = 0;
  const summaryWeekKeys = new Set<string>();

  for (const n of activeNotes) {
    for (const tg of n.tags) {
      const clean = tg.trim();
      if (clean) usedTags.add(clean);
    }
    if (n.kind === 'dailyLog' && n.content.trim().length > 0) {
      dailyLogsCount += 1;
      if (parseDayKey(n.dateKey)) {
        activeDayKeys.add(n.dateKey);
      }
    } else if (n.kind === 'quickNote' && n.content.trim().length > 0) {
      quickNotesCount += 1;
    } else if (isSubstantiveWeeklySummary(n) && /^\d{8}$/.test(n.dateKey)) {
      summaryWeekKeys.add(n.dateKey);
    }
  }

  let maxCompletedInSingleDay = 0;
  for (const count of completedByDay.values()) {
    if (count > maxCompletedInSingleDay) maxCompletedInSingleDay = count;
  }

  let perfectDaysCount = 0;
  for (const bucket of dailyPlanByDay.values()) {
    if (bucket.total >= 3 && bucket.completed === bucket.total) {
      perfectDaysCount += 1;
    }
  }

  let perfectWeeksCount = 0;
  for (const bucket of weeklyPlanByWeek.values()) {
    if (bucket.total >= 3 && bucket.completed === bucket.total) {
      perfectWeeksCount += 1;
    }
  }

  let fullyDecomposedWeeklyGoalsCount = 0;
  for (const w of activeTodos) {
    if (w.scope !== 'weekly') continue;
    const children = childrenByWeeklyId.get(w.id);
    if (children && children.length >= 3 && children.every((c) => c.isCompleted)) {
      fullyDecomposedWeeklyGoalsCount += 1;
    }
  }

  const workdayStreaks = computeWorkdayStreaks(activeDayKeys, customDayMarks, referenceDate);
  const weeklyStreaks = computeWeeklySummaryStreaks(summaryWeekKeys, referenceDate);

  return {
    completedTotal,
    todayCompletedCount,
    maxCompletedInSingleDay,
    perfectDaysCount,

    currentWorkdayStreak: workdayStreaks.current,
    longestWorkdayStreak: Math.max(workdayStreaks.longest, bestWorkdayStreak),
    activeDaysTotal: activeDayKeys.size,
    currentWeeklySummaryStreak: weeklyStreaks.current,
    longestWeeklySummaryStreak: weeklyStreaks.longest,

    onTimeCompletedCount,
    onTimeEligibleCount,
    onTimeRate:
      onTimeEligibleCount > 0 ? Math.round((onTimeCompletedCount / onTimeEligibleCount) * 100) : null,
    importantCompletedCount,
    urgentP0CompletedCount,

    weeklyCompletedCount,
    perfectWeeksCount,
    fullyDecomposedWeeklyGoalsCount,
    weeklySummariesCount: summaryWeekKeys.size,

    dailyLogsCount,
    quickNotesCount,
    usedDistinctTagsCount: usedTags.size,

    earlyBirdCount,
    nightOwlCount,
    offDayCompletedCount,

    smartSummariesGenerated: counters.smartSummariesGenerated,
    typoraImportsCompleted: counters.typoraImportsCompleted,
    carryOversCompleted: counters.carryOversCompleted
  };
}

export interface LevelInfo {
  level: number;
  title: string;
  subtitle: string;
  colorHex: string;
  currentPoints: number;
  totalPossiblePoints: number;
  levelStartPoints: number;
  nextLevelPoints: number | null;
  progressToNext: number; // 0..1
  isMaxLevel: boolean;
}

export function resolveLevelInfo(earnedPoints: number): LevelInfo {
  let idx = 0;
  for (let i = 0; i < LEVEL_LADDER.length; i += 1) {
    if (earnedPoints >= LEVEL_LADDER[i].minPoints) {
      idx = i;
    } else {
      break;
    }
  }
  const current = LEVEL_LADDER[idx];
  const next = LEVEL_LADDER[idx + 1] ?? null;
  const isMaxLevel = next === null;
  const progressToNext = isMaxLevel
    ? 1
    : Math.max(
        0,
        Math.min(1, (earnedPoints - current.minPoints) / Math.max(1, next.minPoints - current.minPoints))
      );

  return {
    level: current.level,
    title: current.title,
    subtitle: current.subtitle,
    colorHex: current.colorHex,
    currentPoints: earnedPoints,
    totalPossiblePoints: TOTAL_POSSIBLE_POINTS,
    levelStartPoints: current.minPoints,
    nextLevelPoints: next ? next.minPoints : null,
    progressToNext,
    isMaxLevel
  };
}

export function computeEarnedPoints(unlocked: Record<string, { unlockedAt: string; seen: boolean }>): number {
  let total = 0;
  for (const id of Object.keys(unlocked)) {
    const defItem = ACHIEVEMENT_MAP[id];
    if (defItem) total += defItem.points;
  }
  return total;
}

export interface EvaluateAchievementsResult {
  nextState: AchievementState;
  newlyUnlocked: AchievementDefinition[];
  didChange: boolean;
  wasBootstrap: boolean;
  leveledUpFrom: number | null;
  leveledUpTo: number | null;
}

export function evaluateAchievements(
  state: AchievementState,
  metrics: AchievementMetrics,
  now: Date = new Date()
): EvaluateAchievementsResult {
  const wasBootstrap = !state.initialized;
  const nowISO = now.toISOString();
  const prevPoints = computeEarnedPoints(state.unlocked);
  const prevLevel = resolveLevelInfo(prevPoints).level;

  let nextUnlocked = state.unlocked;
  let unlockedMutated = false;
  const newlyUnlocked: AchievementDefinition[] = [];

  for (const defItem of ACHIEVEMENT_CATALOG) {
    if (state.unlocked[defItem.id]) continue;
    if (defItem.getValue(metrics) >= defItem.target) {
      if (!unlockedMutated) {
        nextUnlocked = { ...state.unlocked };
        unlockedMutated = true;
      }
      nextUnlocked[defItem.id] = {
        unlockedAt: nowISO,
        seen: wasBootstrap
      };
      newlyUnlocked.push(defItem);
    }
  }

  const nextBestStreak = Math.max(state.bestWorkdayStreak, metrics.longestWorkdayStreak);
  const didChange =
    wasBootstrap || unlockedMutated || nextBestStreak !== state.bestWorkdayStreak;

  if (!didChange) {
    return {
      nextState: state,
      newlyUnlocked: [],
      didChange: false,
      wasBootstrap: false,
      leveledUpFrom: null,
      leveledUpTo: null
    };
  }

  const nextPoints = computeEarnedPoints(nextUnlocked);
  const nextLevel = resolveLevelInfo(nextPoints).level;

  return {
    nextState: {
      ...state,
      initialized: true,
      unlocked: nextUnlocked,
      bestWorkdayStreak: nextBestStreak,
      updatedAt: nowISO
    },
    newlyUnlocked,
    didChange: true,
    wasBootstrap,
    leveledUpFrom: !wasBootstrap && nextLevel > prevLevel ? prevLevel : null,
    leveledUpTo: !wasBootstrap && nextLevel > prevLevel ? nextLevel : null
  };
}

export interface AchievementProgressItem {
  definition: AchievementDefinition;
  current: number;
  target: number;
  ratio: number; // 0..1
  unlocked: boolean;
  unlockedAt: string | null;
  seen: boolean;
  isPinned: boolean;
}

export interface HeatmapDayCell {
  date: Date;
  dayKey: string;
  completedCount: number;
  hasDailyLog: boolean;
  isOffDay: boolean;
  isFuture: boolean;
  isToday: boolean;
  level: 0 | 1 | 2 | 3 | 4;
  scheduleLabel: string | null;
}

export function buildActivityHeatmapWeeks(
  todos: TodoItem[],
  notes: WorkNote[],
  customDayMarks?: Record<string, CustomDayMark>,
  referenceDate: Date = new Date(),
  weeksCount = 12
): HeatmapDayCell[][] {
  const completedMap = new Map<string, number>();
  for (const t of todos) {
    if (t.isDeleted || !t.isCompleted) continue;
    const d = safeDate(t.completedAt) ?? safeDate(t.targetDate);
    if (!d) continue;
    const dk = dayKey(d);
    completedMap.set(dk, (completedMap.get(dk) ?? 0) + 1);
  }

  const logSet = new Set<string>();
  for (const n of notes) {
    if (!n.isDeleted && n.kind === 'dailyLog' && n.content.trim().length > 0) {
      logSet.add(n.dateKey);
    }
  }

  const todayStart = startOfDay(referenceDate);
  const gridEnd = endOfWeek(todayStart); // Sunday of current week
  const totalDays = weeksCount * 7;
  const gridStart = addingDays(-(totalDays - 1), gridEnd);

  const weeks: HeatmapDayCell[][] = [];
  for (let w = 0; w < weeksCount; w += 1) {
    const col: HeatmapDayCell[] = [];
    for (let d = 0; d < 7; d += 1) {
      const date = addingDays(w * 7 + d, gridStart);
      const dk = dayKey(date);
      const completedCount = completedMap.get(dk) ?? 0;
      const hasDailyLog = logSet.has(dk);
      const score = completedCount + (hasDailyLog ? 1 : 0);
      const level: 0 | 1 | 2 | 3 | 4 =
        score === 0 ? 0 : score === 1 ? 1 : score <= 3 ? 2 : score <= 5 ? 3 : 4;
      const sched = getDayScheduleInfo(date, customDayMarks);

      col.push({
        date,
        dayKey: dk,
        completedCount,
        hasDailyLog,
        isOffDay: sched.isOffDay,
        isFuture: date.getTime() > todayStart.getTime(),
        isToday: isSameDay(date, todayStart),
        level,
        scheduleLabel: sched.label
      });
    }
    weeks.push(col);
  }
  return weeks;
}

export interface AchievementOverview {
  metrics: AchievementMetrics;
  level: LevelInfo;
  items: AchievementProgressItem[];
  unlockedCount: number;
  totalCount: number;
  unseenCount: number;
  earnedPoints: number;
  totalPossiblePoints: number;
  completionPercent: number;
  pinnedItems: AchievementProgressItem[];
  recentUnlockedItems: AchievementProgressItem[];
  nextUpItems: AchievementProgressItem[];
  heatmapWeeks: HeatmapDayCell[][];
}

export function buildAchievementOverview(params: {
  state: AchievementState;
  todos: TodoItem[];
  notes: WorkNote[];
  tags: TagItem[];
  customDayMarks?: Record<string, CustomDayMark>;
  referenceDate?: Date;
}): AchievementOverview {
  const { state, todos, notes, tags, customDayMarks, referenceDate = new Date() } = params;

  const metrics = computeAchievementMetrics({
    todos,
    notes,
    tags,
    customDayMarks,
    counters: state.counters,
    bestWorkdayStreak: state.bestWorkdayStreak,
    referenceDate
  });

  const pinnedSet = new Set(state.pinnedIds);
  const items: AchievementProgressItem[] = ACHIEVEMENT_CATALOG.map((definition) => {
    const rec = state.unlocked[definition.id];
    const unlocked = Boolean(rec);
    const rawCurrent = definition.getValue(metrics);
    const current = unlocked ? Math.max(rawCurrent, definition.target) : rawCurrent;
    const ratio = unlocked ? 1 : Math.max(0, Math.min(1, current / Math.max(1, definition.target)));
    return {
      definition,
      current,
      target: definition.target,
      ratio,
      unlocked,
      unlockedAt: rec?.unlockedAt ?? null,
      seen: rec?.seen ?? true,
      isPinned: unlocked && pinnedSet.has(definition.id)
    };
  });

  const unlockedItems = items.filter((i) => i.unlocked);
  const unseenCount = unlockedItems.filter((i) => !i.seen).length;
  const earnedPoints = unlockedItems.reduce((s, i) => s + i.definition.points, 0);
  const level = resolveLevelInfo(earnedPoints);

  const pinnedItems = state.pinnedIds
    .map((id) => items.find((i) => i.definition.id === id && i.unlocked))
    .filter((i): i is AchievementProgressItem => Boolean(i));

  const recentUnlockedItems = [...unlockedItems]
    .sort((a, b) => (b.unlockedAt ?? '').localeCompare(a.unlockedAt ?? ''))
    .slice(0, 3);

  const nextUpItems = items
    .filter((i) => !i.unlocked && !i.definition.hidden)
    .sort((a, b) => {
      if (b.ratio !== a.ratio) return b.ratio - a.ratio;
      if (a.definition.points !== b.definition.points) {
        return a.definition.points - b.definition.points;
      }
      return a.target - b.target;
    })
    .slice(0, 3);

  const heatmapWeeks = buildActivityHeatmapWeeks(todos, notes, customDayMarks, referenceDate, 12);

  return {
    metrics,
    level,
    items,
    unlockedCount: unlockedItems.length,
    totalCount: items.length,
    unseenCount,
    earnedPoints,
    totalPossiblePoints: TOTAL_POSSIBLE_POINTS,
    completionPercent:
      items.length > 0 ? Math.round((unlockedItems.length / items.length) * 100) : 0,
    pinnedItems,
    recentUnlockedItems,
    nextUpItems,
    heatmapWeeks
  };
}
