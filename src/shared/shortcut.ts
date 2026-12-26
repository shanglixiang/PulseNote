/**
 * Cross-platform global quick-capture shortcut utilities.
 * Accelerator strings follow Tauri's `global-shortcut` syntax, e.g.
 * `Alt+Space`, `Ctrl+Alt+Space`, `CommandOrControl+Shift+K`.
 */

export function defaultQuickCaptureShortcut(platform: string): string {
  return platform === 'darwin' ? 'Alt+Space' : 'Ctrl+Alt+Space';
}

export function resolveQuickCaptureShortcut(
  shortcut: string | null | undefined,
  platform: string
): string {
  const trimmed = (shortcut ?? '').trim();
  return trimmed || defaultQuickCaptureShortcut(platform);
}

export function quickCaptureShortcutPresets(platform: string): Array<{
  accelerator: string;
  label: string;
}> {
  if (platform === 'darwin') {
    return [
      { accelerator: 'Alt+Space', label: '⌥ Space（推荐）' },
      { accelerator: 'CommandOrControl+Shift+Space', label: '⌘ ⇧ Space' },
      { accelerator: 'Alt+Shift+Space', label: '⌥ ⇧ Space' },
      { accelerator: 'CommandOrControl+Shift+K', label: '⌘ ⇧ K' }
    ];
  }
  return [
    { accelerator: 'Ctrl+Alt+Space', label: 'Ctrl + Alt + Space（推荐）' },
    { accelerator: 'Ctrl+Alt+N', label: 'Ctrl + Alt + N' },
    { accelerator: 'Alt+Shift+Space', label: 'Alt + Shift + Space' },
    { accelerator: 'Ctrl+Shift+K', label: 'Ctrl + Shift + K' }
  ];
}

export function formatShortcutForDisplay(shortcut: string, platform: string): string {
  const isMac = platform === 'darwin';
  const parts = shortcut
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return '未设置';

  const mapped = parts.map((token) => {
    const lower = token.toLowerCase();
    if (lower === 'commandorcontrol' || lower === 'cmdorctrl') {
      return isMac ? '⌘' : 'Ctrl';
    }
    if (lower === 'command' || lower === 'cmd' || lower === 'super' || lower === 'meta') {
      return isMac ? '⌘' : 'Win';
    }
    if (lower === 'control' || lower === 'ctrl') {
      return isMac ? '⌃' : 'Ctrl';
    }
    if (lower === 'alt' || lower === 'option') {
      return isMac ? '⌥' : 'Alt';
    }
    if (lower === 'shift') {
      return isMac ? '⇧' : 'Shift';
    }
    if (lower === 'space') return 'Space';
    if (lower === 'enter' || lower === 'return') return '⏎';
    return token.length === 1 ? token.toUpperCase() : token;
  });

  return isMac ? mapped.join(' ') : mapped.join(' + ');
}

const CODE_TO_KEY: Record<string, string> = {
  Space: 'Space',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  Enter: 'Enter',
  Tab: 'Tab'
};

/**
 * Converts a browser `KeyboardEvent` into a Tauri global-shortcut accelerator string.
 * Uses `e.code` rather than `e.key` so macOS Option+<key> combinations (which produce dead keys
 * or non-ASCII glyphs in `e.key`) are recorded accurately.
 * Returns `null` when the key press is incomplete (modifier-only, or missing modifiers).
 */
export function keyboardEventToAccelerator(
  e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>,
  platform: string
): string | null {
  const code = e.code || '';
  // Ignore bare modifier keys
  if (
    code.startsWith('Shift') ||
    code.startsWith('Control') ||
    code.startsWith('Alt') ||
    code.startsWith('Meta') ||
    code === 'OSLeft' ||
    code === 'OSRight' ||
    code === 'Escape' ||
    code === 'Backspace' ||
    code === 'Delete'
  ) {
    return null;
  }

  // Must include at least one primary modifier (Ctrl / Alt / Meta); Shift alone would hijack typing.
  if (!e.ctrlKey && !e.altKey && !e.metaKey) return null;

  let mainKey: string | null = null;
  if (/^Key([A-Z])$/.test(code)) {
    mainKey = code.slice(3);
  } else if (/^Digit([0-9])$/.test(code)) {
    mainKey = code.slice(5);
  } else if (/^F([1-9]|1[0-2])$/.test(code)) {
    mainKey = code;
  } else if (CODE_TO_KEY[code]) {
    mainKey = CODE_TO_KEY[code];
  }
  if (!mainKey) return null;

  const isMac = platform === 'darwin';
  const mods: string[] = [];
  if (e.metaKey) mods.push(isMac ? 'Command' : 'Super');
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');

  return [...mods, mainKey].join('+');
}
