import React from 'react';
import {
  Award,
  BookOpen,
  CalendarCheck,
  Check,
  Clock,
  Coffee,
  Crown,
  Flame,
  FolderInput,
  GitBranch,
  Layers,
  Lock,
  Moon,
  PenTool,
  Shield,
  Sparkles,
  Star,
  StickyNote,
  Sunrise,
  Tags,
  Target,
  Trophy,
  Wand2,
  Wind,
  Zap
} from 'lucide-react';
import { AchievementIconName } from '../shared/achievements';

export const AchievementIcon: React.FC<{
  name: AchievementIconName;
  size?: number;
  lockedHidden?: boolean;
}> = ({ name, size = 18, lockedHidden = false }) => {
  if (lockedHidden) return <Lock size={size} />;

  switch (name) {
    case 'check':
      return <Check size={size} />;
    case 'flame':
      return <Flame size={size} />;
    case 'trophy':
      return <Trophy size={size} />;
    case 'crown':
      return <Crown size={size} />;
    case 'zap':
      return <Zap size={size} />;
    case 'sparkles':
      return <Sparkles size={size} />;
    case 'target':
      return <Target size={size} />;
    case 'clock':
      return <Clock size={size} />;
    case 'shield':
      return <Shield size={size} />;
    case 'layers':
      return <Layers size={size} />;
    case 'git-branch':
      return <GitBranch size={size} />;
    case 'book-open':
      return <BookOpen size={size} />;
    case 'pen-tool':
      return <PenTool size={size} />;
    case 'sticky-note':
      return <StickyNote size={size} />;
    case 'tags':
      return <Tags size={size} />;
    case 'sunrise':
      return <Sunrise size={size} />;
    case 'moon':
      return <Moon size={size} />;
    case 'coffee':
      return <Coffee size={size} />;
    case 'wand':
      return <Wand2 size={size} />;
    case 'folder-input':
      return <FolderInput size={size} />;
    case 'wind':
      return <Wind size={size} />;
    case 'calendar-check':
      return <CalendarCheck size={size} />;
    case 'award':
      return <Award size={size} />;
    case 'star':
      return <Star size={size} />;
    default:
      return <Trophy size={size} />;
  }
};
