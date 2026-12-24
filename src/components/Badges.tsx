import React from 'react';
import { AlertTriangle, Clock, Flame, Flag, CalendarClock } from 'lucide-react';
import {
  DEADLINE_URGENCY_META,
  DeadlineUrgency,
  PRIORITY_META,
  PriorityLevel,
  TodoItem
} from '../shared/types';
import { getDeadlineSummaryText, getDeadlineUrgency } from '../shared/dateHelpers';

export const PriorityBadge: React.FC<{ priority: PriorityLevel; compact?: boolean }> = ({
  priority,
  compact = false
}) => {
  const meta = PRIORITY_META[priority];
  if (compact && priority < 2) return null;
  return (
    <span
      className="badge"
      style={{
        background: `${meta.colorHex}20`,
        color: meta.colorHex
      }}
    >
      {priority === 3 ? <Flame size={11} /> : <Flag size={11} />}
      {meta.title}
    </span>
  );
};

export const DeadlineBadge: React.FC<{ item: TodoItem; reference?: Date }> = ({
  item,
  reference
}) => {
  const text = getDeadlineSummaryText(item, reference);
  if (!text) return null;
  const urgency: DeadlineUrgency | null = getDeadlineUrgency(item, reference);
  const color = urgency ? DEADLINE_URGENCY_META[urgency].colorHex : '#64748B';
  const Icon = urgency === 'overdue' ? AlertTriangle : urgency === 'imminent' ? Clock : CalendarClock;

  return (
    <span
      className="badge"
      style={{
        background: `${color}1e`,
        color,
        border: urgency === 'overdue' || urgency === 'imminent' ? `1px solid ${color}45` : undefined
      }}
    >
      <Icon size={11} />
      {text}
    </span>
  );
};

export const TagPill: React.FC<{ name: string; colorHex?: string; onRemove?: () => void }> = ({
  name,
  colorHex = '#4F6DF5',
  onRemove
}) => (
  <span
    className="tag-pill"
    style={{
      background: `${colorHex}24`,
      color: colorHex,
      border: `1px solid ${colorHex}45`
    }}
  >
    #{name}
    {onRemove && (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
        style={{ marginLeft: 2, fontWeight: 700, color: 'inherit', opacity: 0.78 }}
        title="移除标签"
      >
        ×
      </button>
    )}
  </span>
);

export const ProgressRing: React.FC<{ completed: number; total: number; size?: number }> = ({
  completed,
  total,
  size = 44
}) => {
  const ratio = total > 0 ? Math.min(1, completed / total) : 0;
  const stroke = 4;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dashOffset = c * (1 - ratio);

  return (
    <div
      style={{
        position: 'relative',
        width: size,
        height: size,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0
      }}
    >
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--bg-pill)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={stroke}
          strokeDasharray={c}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.25s ease' }}
        />
      </svg>
      <span style={{ position: 'absolute', fontSize: 11, fontWeight: 700, color: 'var(--text-primary)' }}>
        {total === 0 ? '0%' : `${Math.round(ratio * 100)}%`}
      </span>
    </div>
  );
};
