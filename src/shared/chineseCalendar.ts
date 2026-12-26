import { CustomDayMark } from './types';
import { dayKey } from './dateHelpers';

export type DayScheduleKind =
  | 'statutoryHoliday' // 法定节假日（休）
  | 'makeupWorkday' // 法定调休补班（班）
  | 'compOff' // 个人补休（补休）
  | 'leave' // 个人请假/年假（假）
  | 'customHoliday' // 自定义休假（休）
  | 'customWork' // 加班/自定义班（班）
  | 'weekend' // 正常周末（休）
  | 'workday'; // 正常工作日

export interface DayScheduleInfo {
  kind: DayScheduleKind;
  isOffDay: boolean;
  /** Short badge shown on calendar cell corner: '休' | '班' | '补休' | '假' | null */
  badge: string | null;
  /** Optional festival / custom note, e.g., '元旦', '春节', '年假', '补休', '调休补班' */
  label: string | null;
  /** Badge accent color */
  colorHex: string | null;
  isCustom: boolean;
}

interface StatutoryEntry {
  kind: 'holiday' | 'workday';
  name: string;
}

function addRange(
  map: Record<string, StatutoryEntry>,
  year: number,
  month: number,
  startDay: number,
  endDay: number,
  name: string
) {
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  for (let d = startDay; d <= endDay; d++) {
    map[`${year}-${pad(month)}-${pad(d)}`] = { kind: 'holiday', name };
  }
}

function buildStatutoryCalendar(): Record<string, StatutoryEntry> {
  const map: Record<string, StatutoryEntry> = {};

  // ========== 2025年（国办发明电〔2024〕12号）==========
  map['2025-01-01'] = { kind: 'holiday', name: '元旦' };
  addRange(map, 2025, 1, 28, 31, '春节');
  addRange(map, 2025, 2, 1, 4, '春节');
  map['2025-01-28'] = { kind: 'holiday', name: '除夕' };
  map['2025-01-26'] = { kind: 'workday', name: '春节调休' };
  map['2025-02-08'] = { kind: 'workday', name: '春节调休' };
  addRange(map, 2025, 4, 4, 6, '清明');
  addRange(map, 2025, 5, 1, 5, '劳动节');
  map['2025-04-27'] = { kind: 'workday', name: '五一调休' };
  map['2025-05-31'] = { kind: 'holiday', name: '端午' };
  addRange(map, 2025, 6, 1, 2, '端午');
  addRange(map, 2025, 10, 1, 8, '国庆');
  map['2025-10-06'] = { kind: 'holiday', name: '中秋' };
  map['2025-09-28'] = { kind: 'workday', name: '国庆调休' };
  map['2025-10-11'] = { kind: 'workday', name: '国庆调休' };

  // ========== 2026年（国办发明电〔2025〕7号）==========
  addRange(map, 2026, 1, 1, 3, '元旦');
  map['2026-01-04'] = { kind: 'workday', name: '元旦调休' };
  addRange(map, 2026, 2, 15, 23, '春节');
  map['2026-02-16'] = { kind: 'holiday', name: '除夕' };
  map['2026-02-14'] = { kind: 'workday', name: '春节调休' };
  map['2026-02-28'] = { kind: 'workday', name: '春节调休' };
  addRange(map, 2026, 4, 4, 6, '清明');
  addRange(map, 2026, 5, 1, 5, '劳动节');
  map['2026-05-09'] = { kind: 'workday', name: '五一调休' };
  addRange(map, 2026, 6, 19, 21, '端午');
  addRange(map, 2026, 9, 25, 27, '中秋');
  addRange(map, 2026, 10, 1, 7, '国庆');
  map['2026-09-20'] = { kind: 'workday', name: '国庆调休' };
  map['2026-10-10'] = { kind: 'workday', name: '国庆调休' };

  // ========== 2027年（国办发明电〔2026〕10号）==========
  addRange(map, 2027, 1, 1, 3, '元旦');
  addRange(map, 2027, 2, 5, 13, '春节');
  map['2027-02-05'] = { kind: 'holiday', name: '除夕' };
  map['2027-01-31'] = { kind: 'workday', name: '春节调休' };
  map['2027-02-14'] = { kind: 'workday', name: '春节调休' };
  addRange(map, 2027, 4, 3, 5, '清明');
  addRange(map, 2027, 5, 1, 5, '劳动节');
  map['2027-05-08'] = { kind: 'workday', name: '五一调休' };
  map['2027-06-09'] = { kind: 'holiday', name: '端午' };
  map['2027-09-15'] = { kind: 'holiday', name: '中秋' };
  addRange(map, 2027, 10, 1, 7, '国庆');
  map['2027-09-26'] = { kind: 'workday', name: '国庆调休' };
  map['2027-10-09'] = { kind: 'workday', name: '国庆调休' };

  return map;
}

const STATUTORY_CALENDAR = buildStatutoryCalendar();

export const CUSTOM_DAY_MARK_PRESETS: Array<{
  kind: CustomDayMark['kind'];
  badge: string;
  defaultLabel: string;
  colorHex: string;
}> = [
  { kind: 'compOff', badge: '补休', defaultLabel: '补休', colorHex: '#0EA5E9' },
  { kind: 'leave', badge: '假', defaultLabel: '年假/请假', colorHex: '#EC4899' },
  { kind: 'holiday', badge: '休', defaultLabel: '休假', colorHex: '#10B981' },
  { kind: 'work', badge: '班', defaultLabel: '加班', colorHex: '#F97316' }
];

/**
 * Resolves whether a given calendar date is a statutory holiday, makeup workday,
 * personal comp-off/leave/overtime override, weekend, or normal workday.
 */
export function getDayScheduleInfo(
  date: Date,
  customDayMarks?: Record<string, CustomDayMark>
): DayScheduleInfo {
  const dk = dayKey(date);
  const rawCustom = customDayMarks?.[dk];
  const custom = rawCustom && !rawCustom.isDeleted ? rawCustom : undefined;

  if (custom) {
    if (custom.kind === 'compOff') {
      return {
        kind: 'compOff',
        isOffDay: true,
        badge: '补休',
        label: custom.label?.trim() || '补休',
        colorHex: '#0EA5E9',
        isCustom: true
      };
    }
    if (custom.kind === 'leave') {
      return {
        kind: 'leave',
        isOffDay: true,
        badge: '假',
        label: custom.label?.trim() || '请假',
        colorHex: '#EC4899',
        isCustom: true
      };
    }
    if (custom.kind === 'holiday') {
      return {
        kind: 'customHoliday',
        isOffDay: true,
        badge: '休',
        label: custom.label?.trim() || '休假',
        colorHex: '#10B981',
        isCustom: true
      };
    }
    return {
      kind: 'customWork',
      isOffDay: false,
      badge: '班',
      label: custom.label?.trim() || '加班',
      colorHex: '#F97316',
      isCustom: true
    };
  }

  const stat = STATUTORY_CALENDAR[dk];
  if (stat) {
    if (stat.kind === 'holiday') {
      return {
        kind: 'statutoryHoliday',
        isOffDay: true,
        badge: '休',
        label: stat.name,
        colorHex: '#10B981',
        isCustom: false
      };
    }
    return {
      kind: 'makeupWorkday',
      isOffDay: false,
      badge: '班',
      label: stat.name,
      colorHex: '#F59E0B',
      isCustom: false
    };
  }

  const wd = date.getDay();
  if (wd === 0 || wd === 6) {
    return {
      kind: 'weekend',
      isOffDay: true,
      badge: '休',
      label: '周末',
      colorHex: '#64748B',
      isCustom: false
    };
  }

  return {
    kind: 'workday',
    isOffDay: false,
    badge: null,
    label: null,
    colorHex: null,
    isCustom: false
  };
}
