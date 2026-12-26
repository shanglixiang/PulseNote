import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultQuickCaptureShortcut,
  formatShortcutForDisplay,
  keyboardEventToAccelerator,
  resolveQuickCaptureShortcut
} from '../src/shared/shortcut';

test('platform defaults and formatting work for macOS and Windows', () => {
  assert.equal(defaultQuickCaptureShortcut('darwin'), 'Alt+Space');
  assert.equal(defaultQuickCaptureShortcut('win32'), 'Ctrl+Alt+Space');
  assert.equal(resolveQuickCaptureShortcut('', 'darwin'), 'Alt+Space');
  assert.equal(resolveQuickCaptureShortcut('  Ctrl+Shift+K  ', 'win32'), 'Ctrl+Shift+K');
  assert.equal(formatShortcutForDisplay('Alt+Space', 'darwin'), '⌥ Space');
  assert.equal(formatShortcutForDisplay('CommandOrControl+Shift+K', 'darwin'), '⌘ ⇧ K');
  assert.equal(formatShortcutForDisplay('Ctrl+Alt+Space', 'win32'), 'Ctrl + Alt + Space');
});

test('keyboardEventToAccelerator uses event.code cleanly and rejects bare keys', () => {
  assert.equal(
    keyboardEventToAccelerator(
      { code: 'Space', ctrlKey: false, altKey: true, shiftKey: false, metaKey: false },
      'darwin'
    ),
    'Alt+Space'
  );
  assert.equal(
    keyboardEventToAccelerator(
      { code: 'KeyN', ctrlKey: true, altKey: true, shiftKey: false, metaKey: false },
      'win32'
    ),
    'Ctrl+Alt+N'
  );
  assert.equal(
    keyboardEventToAccelerator(
      { code: 'KeyK', ctrlKey: false, altKey: false, shiftKey: true, metaKey: true },
      'darwin'
    ),
    'Command+Shift+K'
  );
  // Shift-only or unmodified keys are rejected
  assert.equal(
    keyboardEventToAccelerator(
      { code: 'KeyA', ctrlKey: false, altKey: false, shiftKey: true, metaKey: false },
      'darwin'
    ),
    null
  );
  assert.equal(
    keyboardEventToAccelerator(
      { code: 'AltLeft', ctrlKey: false, altKey: true, shiftKey: false, metaKey: false },
      'darwin'
    ),
    null
  );
});
