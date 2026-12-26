import React from 'react';
import { ArrowRight, Sparkles, X } from 'lucide-react';
import { ACHIEVEMENT_TIER_META, LEVEL_LADDER } from '../shared/achievements';
import { useApp } from '../store/AppContext';
import { AchievementIcon } from './AchievementIcon';

export const AchievementToast: React.FC<{ bottomOffset?: number }> = ({ bottomOffset = 20 }) => {
  const { activeUnlockNotice, dismissUnlockNotice, setActiveSection, setSearchQuery } = useApp();

  if (!activeUnlockNotice) return null;

  const { achievement, extraCount, leveledUpTo } = activeUnlockNotice;
  const tierMeta = ACHIEVEMENT_TIER_META[achievement.tier];
  const levelInfo = leveledUpTo ? LEVEL_LADDER.find((l) => l.level === leveledUpTo) : null;

  const handleOpenHall = () => {
    setSearchQuery('');
    setActiveSection('achievements');
    dismissUnlockNotice();
  };

  return (
    <div
      className={`ach-toast ach-tier-${achievement.tier}`}
      style={{ bottom: bottomOffset }}
      role="status"
      aria-live="polite"
    >
      <div className="ach-toast-medal" style={{ background: tierMeta.gradient }}>
        <AchievementIcon name={achievement.icon} size={20} />
      </div>

      <div className="ach-toast-body">
        <div className="ach-toast-eyebrow">
          <span className="ach-toast-tag">
            <Sparkles size={11} /> 解锁新成就
          </span>
          <span className="ach-tier-pill" style={{ color: tierMeta.colorHex }}>
            {tierMeta.label} +{achievement.points}
          </span>
          {levelInfo && (
            <span className="ach-levelup-pill">
              升级 Lv.{levelInfo.level} · {levelInfo.title}
            </span>
          )}
        </div>

        <div className="ach-toast-title">
          {achievement.title}
          {extraCount > 0 && <span className="ach-toast-extra">及另外 {extraCount} 项</span>}
        </div>
        <div className="ach-toast-desc">{achievement.description}</div>
      </div>

      <div className="ach-toast-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={handleOpenHall}>
          查看 <ArrowRight size={12} />
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          style={{ width: 24, height: 24 }}
          onClick={dismissUnlockNotice}
          title="关闭提示"
        >
          <X size={13} />
        </button>
      </div>
    </div>
  );
};
