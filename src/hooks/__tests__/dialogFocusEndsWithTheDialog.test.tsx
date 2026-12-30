/**
 * A dialog focuses its first control 100 ms after it opens. One closed or taken away before that
 * still moved the focus afterwards, to the first button of the page behind it.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, cleanup } from '@testing-library/react';
import { useDialogKeyboard } from '@hooks/useDialogKeyboard';

afterEach(() => { cleanup(); vi.useRealTimers(); document.body.innerHTML = ''; });

const open = () => renderHook(({ isOpen }) => useDialogKeyboard({ isOpen, onConfirm: () => {}, onCancel: () => {} }), { initialProps: { isOpen: true } });
const button = () => { document.body.innerHTML = '<button id="page">Page</button>'; return document.getElementById('page')!; };

describe('focus of a dialog', () => {
  it('goes to the first control while the dialog is open', () => {
    vi.useFakeTimers(); const page = button(); open();
    vi.advanceTimersByTime(150);
    expect(document.activeElement).toBe(page);
  });
  it('stays where it was when the dialog closed or left before that', () => {
    vi.useFakeTimers();
    for (const end of [(h: ReturnType<typeof open>) => h.unmount(), (h: ReturnType<typeof open>) => h.rerender({ isOpen: false })]) {
      const page = button(); end(open());
      vi.advanceTimersByTime(150);
      expect(document.activeElement).not.toBe(page);
    }
  });
});
