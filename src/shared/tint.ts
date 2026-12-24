import { PRIORITY_META, RowTintMode, TagItem, TodoItem } from './types';

/** Parse #RRGGBB hex string into RGB tuple. */
export function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16)
  ];
}

export function hexToRgba(hex: string, alpha: number): string {
  const rgb = parseHexRgb(hex);
  if (!rgb) return `rgba(79, 109, 245, ${alpha})`;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

/**
 * Red/high-visibility colors get precedence when an item has multiple tags,
 * so tagging an item with a red "重要"/"紧急" tag always highlights the entire row red.
 */
function colorEmphasisWeight(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb;
  // Strong red tones (e.g., #EF4444, #DC2626, #F43F5E)
  if (r >= 200 && g <= 105 && b <= 115) return 3;
  // Warm amber/orange tones (e.g., #F59E0B, #EA580C)
  if (r >= 210 && g >= 110 && g <= 185 && b <= 65) return 2;
  return 1;
}

/**
 * Resolves the background tint hex color for a TodoItem card based on user setting:
 * - 'none': no background tint
 * - 'priority': red for P0 紧急, amber for P1 重要
 * - 'tag' (default): uses matched tag color (red/amber tags take precedence if multiple);
 *   if no tags match, falls back to P0 紧急 (red) / P1 重要 (amber) so important items stay clear.
 */
export function resolveTodoTintColor(
  item: TodoItem,
  activeTags: TagItem[],
  mode: RowTintMode
): string | null {
  if (item.isCompleted || mode === 'none') return null;

  if (mode === 'priority') {
    return item.priority >= 2 ? PRIORITY_META[item.priority].colorHex : null;
  }

  // 'tag' mode
  if (item.tags.length > 0) {
    let bestHex: string | null = null;
    let bestWeight = -1;
    for (const tagName of item.tags) {
      const tag = activeTags.find((t) => !t.isDeleted && t.name === tagName);
      if (!tag) continue;
      const w = colorEmphasisWeight(tag.colorHex);
      if (w > bestWeight) {
        bestWeight = w;
        bestHex = tag.colorHex;
      }
    }
    if (bestHex) {
      // If item itself is P0 紧急 (red) and none of its tags are red, still let red P0 shine?
      // Respect user's tag color directly unless tag is neutral gray and item is P0 urgent.
      return bestHex;
    }
  }

  // Fallback for untagged important/urgent items so P0/P1 still stand out cleanly
  if (item.priority >= 2) {
    return PRIORITY_META[item.priority].colorHex;
  }

  return null;
}
