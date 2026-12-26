import { addingDays, dateAt, startOfDay } from './dateHelpers';
import { parseNaturalRecurrence } from './recurrence';
import { parseQuickInput } from './typoraParser';
import { PriorityLevel, TaskRecurrence } from './types';

/**
 * Lightweight Chinese natural-language date/time extraction for quick capture, e.g.
 *   「明天下午3点 跟进合同」 → tomorrow, 15:00
 *   「周五前 提交周报」       → deadline Friday 18:00
 *   「下周一 10:30 评审」     → next Monday, 10:30
 *   「30分钟后 回电话」       → now + 30 min (relative exact reminder)
 *   「12月31日 年终总结」     → Dec 31
 *
 * Deliberately avoids RegExp lookbehind so it also runs on older WKWebView (macOS 11).
 */

export interface ParsedTime {
  hour: number;
  minute: number;
}

export interface NaturalDateResult {
  /** Input with recognized date/time phrases removed. */
  text: string;
  /** Start of the explicitly mentioned day (null when no day phrase). */
  date: Date | null;
  time: ParsedTime | null;
  /** True when the phrase marks a deadline (「前 / 之前 / 截止」). */
  isDeadline: boolean;
  /** True when parsed from a relative time offset like 「30分钟后」「2小时后」. */
  isRelativeTime: boolean;
  /** Raw fragments that were recognized (for preview UI). */
  matches: string[];
}

const CN_DIGITS: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9
};

/** Parses 0–99 written as Arabic digits or simple Chinese numerals (三 / 十 / 十二 / 二十三). */
export function parseSmallNumber(raw: string): number | null {
  const s = raw.trim();
  if (/^\d{1,2}$/.test(s)) return Number(s);
  if (!/^[零〇一二两三四五六七八九十]{1,3}$/.test(s)) return null;
  if (s === '十') return 10;
  const tenIdx = s.indexOf('十');
  if (tenIdx === -1) return s.length === 1 ? CN_DIGITS[s] ?? null : null;
  const tens = tenIdx === 0 ? 1 : CN_DIGITS[s.slice(0, tenIdx)];
  const onesStr = s.slice(tenIdx + 1);
  const ones = onesStr ? CN_DIGITS[onesStr] : 0;
  if (tens === undefined || ones === undefined) return null;
  return tens * 10 + ones;
}

const WEEKDAY_MAP: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7
};

const DEADLINE_SUFFIX =
  /^\s*(之前|以前|前(?![端台置期面言辈任往进景后天沿缀提奏序排列瞻哨锋线来去])|截止|为止)/;
const DEADLINE_PREFIX = /(截止到?|截至|最晚|deadline\s*)\s*$/i;

/** Common Chinese nouns after a counter 「N点...」 that are NOT clock times (e.g. 「整理3点建议」). */
const NON_TIME_FOLLOWING_NOUN =
  /^(建议|问题|原因|意见|想法|内容|事项|进展|需求|优化|改动|风险|要求|说明|经验|结论|原则|注意|思考|目标|计划|方向|地方|东西|区别|优势|不足|特点|亮点|核心|关键|细节|修改|调整|汇报|总结|思路|要点|情况|变化|反馈|疑问|补充|待确认|要确认|需要)/;

type Span = { start: number; end: number; raw: string };

function isoWeekday(d: Date): number {
  return ((d.getDay() + 6) % 7) + 1;
}

function validDate(y: number, m: number, d: number): Date | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

const PERIOD_PATTERN = '(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|今晚|明晚)?';
const NUM_PATTERN = '(\\d{1,2}|[零〇一二两三四五六七八九十]{1,3})';

function applyPeriod(hour: number, period: string | undefined): number | null {
  let h = hour;
  if (
    period === '下午' ||
    period === '傍晚' ||
    period === '晚上' ||
    period === '今晚' ||
    period === '明晚'
  ) {
    if (h < 12) h += 12;
  } else if (period === '中午') {
    if (h >= 1 && h <= 2) h += 12;
  } else if (period === '凌晨' || period === '早上' || period === '早晨' || period === '上午') {
    if (h === 12) h = 0;
  } else if (!period && h >= 1 && h <= 6) {
    // Work context: bare 1–6 点 almost always means afternoon.
    h += 12;
  }
  return h >= 0 && h <= 23 ? h : null;
}

export function parseNaturalDate(input: string, now: Date = new Date()): NaturalDateResult {
  const today = startOfDay(now);
  const spans: Span[] = [];
  let date: Date | null = null;
  let time: ParsedTime | null = null;
  let eveningHint = false;
  let morningHint = false;
  let isRelativeTime = false;

  const overlaps = (start: number, end: number) => spans.some((s) => start < s.end && end > s.start);
  const claim = (start: number, end: number) => {
    spans.push({ start, end, raw: input.slice(start, end) });
  };

  /** Finds the first match whose (optional) leading guard group is excluded from the span. */
  const findFirst = (
    re: RegExp,
    handler: (m: RegExpExecArray, start: number, end: number) => boolean
  ): void => {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let m: RegExpExecArray | null;
    while ((m = g.exec(input)) !== null) {
      const lead = m.groups?.lead ?? '';
      const start = m.index + lead.length;
      const end = m.index + m[0].length;
      if (end > start && !overlaps(start, end) && handler(m, start, end)) {
        claim(start, end);
        return;
      }
      // Retry from the next character so a rejected/overlapping match does not hide a later one.
      g.lastIndex = m.index + 1;
    }
  };

  // ---- Relative time offsets (半小时后 / 2小时后 / 30分钟后 / 一刻钟后) ----
  findFirst(
    new RegExp(`(?<lead>^|[^\\d])(半(?:个)?小时|一刻钟|${NUM_PATTERN}\\s*(?:个)?小时|${NUM_PATTERN}\\s*分钟)后`),
    (m) => {
      const phrase = m[2];
      let offsetMs = 0;
      if (phrase.startsWith('半')) {
        offsetMs = 30 * 60_000;
      } else if (phrase === '一刻钟') {
        offsetMs = 15 * 60_000;
      } else if (m[3]) {
        const hrs = parseSmallNumber(m[3]);
        if (hrs === null || hrs <= 0 || hrs > 72) return false;
        offsetMs = hrs * 3_600_000;
      } else if (m[4]) {
        const mins = parseSmallNumber(m[4]);
        if (mins === null || mins <= 0 || mins > 720) return false;
        offsetMs = mins * 60_000;
      }
      if (offsetMs <= 0) return false;
      const target = new Date(now.getTime() + offsetMs);
      date = startOfDay(target);
      time = { hour: target.getHours(), minute: target.getMinutes() };
      isRelativeTime = true;
      return true;
    }
  );

  // ---- Relative day offsets (3天后 / 两天后) ----
  if (!date) {
    findFirst(new RegExp(`(?<lead>^|[^\\d])${NUM_PATTERN}\\s*[天日]后`), (m) => {
      const days = parseSmallNumber(m[2]);
      if (days === null || days <= 0 || days > 365) return false;
      date = addingDays(days, today);
      return true;
    });
  }

  // ---- Day phrases (first one wins) ----
  // 2026-12-31 / 2026/12/31 / 2026年12月31日
  if (!date) {
    findFirst(/(?<lead>^|[^\d])(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})[日号]?/, (m) => {
      const d = validDate(Number(m[2]), Number(m[3]), Number(m[4]));
      if (!d) return false;
      date = d;
      return true;
    });
  }

  // 12月31日 / 12月31号
  if (!date) {
    findFirst(/(?<lead>^|[^\d])(\d{1,2})月(\d{1,2})[日号]/, (m) => {
      const month = Number(m[2]);
      const day = Number(m[3]);
      let d = validDate(today.getFullYear(), month, day);
      if (d && d.getTime() < today.getTime()) d = validDate(today.getFullYear() + 1, month, day);
      if (!d) return false;
      date = d;
      return true;
    });
  }

  // 12-31 (standalone MM-DD bounded cleanly)
  if (!date) {
    findFirst(/(?<lead>^|\s)(\d{1,2})-(\d{1,2})(?=$|\s|[\u4e00-\u9fa5])/, (m) => {
      const month = Number(m[2]);
      const day = Number(m[3]);
      let d = validDate(today.getFullYear(), month, day);
      if (d && d.getTime() < today.getTime()) d = validDate(today.getFullYear() + 1, month, day);
      if (!d) return false;
      date = d;
      return true;
    });
  }

  // 今天 / 明天 / 后天 / 大后天 / 今早 / 今晚 / 明早 / 明晚
  if (!date) {
    findFirst(/(?<lead>)(大后天|后天|明天|明日|明早|明晚|今天|今日|今早|今晚)/, (m) => {
      const word = m[2];
      const offset = word === '大后天' ? 3 : word === '后天' ? 2 : word.startsWith('明') ? 1 : 0;
      date = addingDays(offset, today);
      if (word.endsWith('晚')) eveningHint = true;
      if (word.endsWith('早')) morningHint = true;
      return true;
    });
  }

  // 周五 / 星期五 / 礼拜五 / 下周一 / 本周三 / 下下周二 (guard against 「每周一」)
  if (!date) {
    findFirst(/(?<lead>^|[^每])(下下|下个?|这个?|本)?(?:周|星期|礼拜)([一二三四五六日天1-7])/, (m) => {
      const prefix = m[2] ?? '';
      const target = WEEKDAY_MAP[m[3]];
      if (!target) return false;
      const wd = isoWeekday(today);
      let delta: number;
      if (prefix.startsWith('下下')) delta = target - wd + 14;
      else if (prefix.startsWith('下')) delta = target - wd + 7;
      else if (prefix) delta = target - wd;
      else delta = (target - wd + 7) % 7;
      date = addingDays(delta, today);
      return true;
    });
  }

  // 15号 / 15日 (this month, or next month if already past)
  if (!date) {
    findFirst(/(?<lead>^|[^\d第月.\-/])(\d{1,2})[日号](?![楼线房机位门院栋室])/, (m) => {
      const day = Number(m[2]);
      let d = validDate(today.getFullYear(), today.getMonth() + 1, day);
      if (d && d.getTime() < today.getTime()) {
        const next = new Date(today.getFullYear(), today.getMonth() + 1, 1);
        d = validDate(next.getFullYear(), next.getMonth() + 1, day);
      }
      if (!d) return false;
      date = d;
      return true;
    });
  }

  const implicitPeriod = eveningHint ? '晚上' : morningHint ? '早上' : undefined;

  // ---- Time phrases ----
  // 15:30 / 下午3:30
  if (!time) {
    findFirst(
      new RegExp(`(?<lead>^|[^\\d:：])${PERIOD_PATTERN}\\s*(\\d{1,2})[:：](\\d{2})(?!\\d)`),
      (m) => {
        const minute = Number(m[4]);
        const hour = applyPeriod(Number(m[3]), m[2] ?? implicitPeriod);
        if (hour === null || minute > 59) return false;
        time = { hour, minute };
        return true;
      }
    );
  }

  // 3点 / 下午三点半 / 10点15分 / 9点一刻
  if (!time) {
    findFirst(
      new RegExp(
        `(?<lead>^|[^\\d第])${PERIOD_PATTERN}\\s*${NUM_PATTERN}\\s*点(钟)?\\s*(半|一刻|三刻|(\\d{1,2})\\s*分?)?`
      ),
      (m, _start, end) => {
        const period = m[2];
        const rawNumStr = m[3];
        const hasZhong = Boolean(m[4]);
        const minPart = m[5];
        const raw = parseSmallNumber(rawNumStr);
        if (raw === null || raw > 24) return false;

        const afterSlice = input.slice(end).trimStart();
        const hasDeadlineAfter = DEADLINE_SUFFIX.test(input.slice(end));
        const hasStrongTimeCue = Boolean(period || hasZhong || minPart || hasDeadlineAfter);

        // Guard against Chinese quantifiers like 「整理3点建议」「修改一点细节」「总结两点原因」
        if (!hasStrongTimeCue) {
          if (NON_TIME_FOLLOWING_NOUN.test(afterSlice)) return false;
          const isChineseNumeral = !/^\d+$/.test(rawNumStr);
          // Bare 「一点」 without period/minute/date almost always means "a little bit"
          if (rawNumStr === '一' && !date) return false;
          // Bare Chinese 「两点」「三点」「四点」「五点」 without any date/time context
          if (isChineseNumeral && !date && raw <= 5) return false;
        }

        const hour = applyPeriod(raw === 24 ? 0 : raw, period ?? implicitPeriod);
        if (hour === null) return false;
        let minute = 0;
        if (minPart === '半') minute = 30;
        else if (minPart === '一刻') minute = 15;
        else if (minPart === '三刻') minute = 45;
        else if (m[6]) minute = Number(m[6]);
        if (minute > 59) return false;
        time = { hour, minute };
        return true;
      }
    );
  }

  // ---- Deadline markers (suffix right after a recognized span, or prefix before it) ----
  let isDeadline = false;
  if (spans.length > 0 && !isRelativeTime) {
    const sorted = [...spans].sort((a, b) => a.start - b.start);
    const last = sorted[sorted.length - 1];
    const first = sorted[0];
    const suffix = DEADLINE_SUFFIX.exec(input.slice(last.end));
    if (suffix) {
      isDeadline = true;
      claim(last.end, last.end + suffix[0].length);
    }
    const before = input.slice(0, first.start);
    const prefix = DEADLINE_PREFIX.exec(before);
    if (prefix) {
      isDeadline = true;
      claim(first.start - prefix[0].length, first.start);
    }
  }

  if (spans.length === 0) {
    return {
      text: input,
      date: null,
      time: null,
      isDeadline: false,
      isRelativeTime: false,
      matches: []
    };
  }

  // Remove claimed spans and tidy up connecting particles.
  const ordered = [...spans].sort((a, b) => a.start - b.start);
  let out = '';
  let cursor = 0;
  for (const s of ordered) {
    if (s.start < cursor) continue;
    out += input.slice(cursor, s.start) + ' ';
    cursor = s.end;
  }
  out += input.slice(cursor);
  const text = out
    .replace(/\s+/g, ' ')
    .replace(/^[\s的,，、:：。]+/, '')
    .replace(/[\s的,，、:：]+$/, '')
    .trim();

  return {
    text,
    date,
    time,
    isDeadline,
    isRelativeTime,
    matches: ordered.map((s) => s.raw.trim()).filter(Boolean)
  };
}

export interface QuickSchedule {
  targetDate: Date;
  dueDate: Date | null;
  /** Exact reminder timestamp for relative phrases like 「30分钟后」 (null = use default pre-due logic). */
  exactRemindAt: Date | null;
}

/**
 * Converts the parsed phrase into todo fields.
 * - Relative time (「30分钟后」「2小时后」) → dueDate & exactRemindAt at that exact timestamp.
 * - Deadline phrase (「周五前」) → stays on the context day, dueDate = that day at time (default 18:00).
 * - Plain day phrase (「明天」「下周一 10:30」) → targetDate = that day; time becomes dueDate.
 */
export function resolveQuickSchedule(
  parsed: Pick<NaturalDateResult, 'date' | 'time' | 'isDeadline' | 'isRelativeTime'>,
  contextDate: Date,
  defaultDeadlineHour = 18
): QuickSchedule {
  const day = parsed.date ?? contextDate;
  if (parsed.isRelativeTime && parsed.time) {
    const exact = dateAt(parsed.time.hour, parsed.time.minute, day);
    return { targetDate: day, dueDate: exact, exactRemindAt: exact };
  }
  if (parsed.isDeadline) {
    const t = parsed.time ?? { hour: defaultDeadlineHour, minute: 0 };
    return { targetDate: contextDate, dueDate: dateAt(t.hour, t.minute, day), exactRemindAt: null };
  }
  return {
    targetDate: parsed.date ?? contextDate,
    dueDate: parsed.time ? dateAt(parsed.time.hour, parsed.time.minute, day) : null,
    exactRemindAt: null
  };
}

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** Human-readable preview such as 「明天 12/27 周日 15:00 截止」. */
export function describeQuickSchedule(
  parsed: Pick<NaturalDateResult, 'date' | 'time' | 'isDeadline' | 'isRelativeTime'>,
  now: Date = new Date()
): string {
  const parts: string[] = [];
  if (parsed.date) {
    const diff = Math.round(
      (startOfDay(parsed.date).getTime() - startOfDay(now).getTime()) / 86_400_000
    );
    const rel = diff === 0 ? '今天' : diff === 1 ? '明天' : diff === 2 ? '后天' : '';
    const md = `${parsed.date.getMonth() + 1}/${parsed.date.getDate()} ${WEEKDAY_NAMES[parsed.date.getDay()]}`;
    parts.push(rel ? `${rel} ${md}` : md);
  }
  if (parsed.time) {
    parts.push(
      `${String(parsed.time.hour).padStart(2, '0')}:${String(parsed.time.minute).padStart(2, '0')}`
    );
  } else if (parsed.isDeadline) {
    parts.push('18:00');
  }
  if (parsed.isRelativeTime) {
    parts.push('提醒');
  } else if (parsed.isDeadline || parsed.time) {
    parts.push('截止');
  }
  return parts
    .join(' · ')
    .replace(' · 截止', ' 截止')
    .replace(' · 提醒', ' 提醒');
}

export interface QuickCaptureParsed {
  /** Final cleaned title (falls back to meta-stripped title if date stripping emptied it). */
  title: string;
  /** Title with only priority and #tags stripped (keeps original date text). */
  rawTitle: string;
  priority: PriorityLevel;
  prioritySpecified: boolean;
  tags: string[];
  /** Present only when a date/time phrase was matched AND meaningful title text remains (or user wants preview). */
  dateResult: NaturalDateResult | null;
  /** True when dateResult should actually strip and schedule on submit. */
  hasSchedule: boolean;
  /** Parsed recurring schedule (e.g. 每天 / 每个工作日 / 每周五 / 每月15号). */
  recurrence: TaskRecurrence | null;
  /** Raw Chinese recurrence phrase that was recognized. */
  recurrenceMatch: string | null;
}

/**
 * Full interactive quick-capture parser combining priority shorthands, `#tags`,
 * Chinese recurrence expressions, and natural-language date/time expressions.
 * Keeps `parseQuickInput` untouched for historical Typora Markdown import.
 */
export function parseQuickCapture(
  raw: string,
  fallbackPriority: PriorityLevel,
  options: { now?: Date; disableDate?: boolean } = {}
): QuickCaptureParsed {
  const meta = parseQuickInput(raw, fallbackPriority);
  if (options.disableDate || !meta.title) {
    return {
      title: meta.title,
      rawTitle: meta.title,
      priority: meta.priority,
      prioritySpecified: meta.prioritySpecified,
      tags: meta.tags,
      dateResult: null,
      hasSchedule: false,
      recurrence: null,
      recurrenceMatch: null
    };
  }

  const recRes = parseNaturalRecurrence(meta.title, options.now);
  const workingText = recRes.recurrence && recRes.text ? recRes.text : meta.title;
  const dateResult = parseNaturalDate(workingText, options.now);

  let effectiveDateResult: NaturalDateResult | null = null;
  if (dateResult.matches.length > 0) {
    effectiveDateResult =
      !dateResult.date && recRes.initialDate
        ? { ...dateResult, date: recRes.initialDate }
        : dateResult;
  } else if (recRes.initialDate) {
    effectiveDateResult = {
      text: workingText,
      date: recRes.initialDate,
      time: null,
      isDeadline: false,
      isRelativeTime: false,
      matches: recRes.matchText ? [recRes.matchText] : []
    };
  }

  const finalTitleCandidate =
    dateResult.matches.length > 0 ? dateResult.text : workingText;
  const hasCleanedTitle = finalTitleCandidate.length > 0;
  const hasSchedule = Boolean(effectiveDateResult && hasCleanedTitle);
  const effectiveRecurrence = recRes.recurrence && hasCleanedTitle ? recRes.recurrence : null;

  return {
    title: hasCleanedTitle ? finalTitleCandidate : meta.title,
    rawTitle: meta.title,
    priority: meta.priority,
    prioritySpecified: meta.prioritySpecified,
    tags: meta.tags,
    dateResult: effectiveDateResult,
    hasSchedule,
    recurrence: effectiveRecurrence,
    recurrenceMatch: effectiveRecurrence ? recRes.matchText : null
  };
}
