/**
 * Escape closes the innermost layer first: an open menu, then the modal.
 *
 * App-level Escape handlers sit in window / document capture and stop the
 * event (useGlobalKeyboardHandler, Modal's document listener), so a menu that
 * only listened through React's onKeyDown never saw Escape while a modal was
 * open (2026-12-04).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { ContextMenu } from '../ContextMenu';

const listeners: Array<() => void> = [];
afterEach(() => {
  cleanup();
  listeners.splice(0).forEach(off => off());
});

function addCapture(target: Window | Document, handler: (e: KeyboardEvent) => void): void {
  const fn = (e: Event) => handler(e as KeyboardEvent);
  target.addEventListener('keydown', fn, { capture: true });
  listeners.push(() => target.removeEventListener('keydown', fn, { capture: true }));
}

describe('ContextMenu Escape inside a modal', () => {
  it('closes the menu, not the modal, on one press', () => {
    // Registered before the menu mounts, like the app-wide keyboard handler.
    addCapture(window, e => { if (e.key === 'Escape') e.stopPropagation(); });
    const closeModal = vi.fn();
    addCapture(document, e => { if (e.key === 'Escape') { e.stopPropagation(); closeModal(); } });

    const closeMenu = vi.fn();
    const { getByRole } = render(
      <ContextMenu items={[{ id: 'a', label: 'Alpha', onClick: () => {} }]} position={{ x: 10, y: 10 }} onClose={closeMenu} />,
    );

    fireEvent.keyDown(getByRole('menu'), { key: 'Escape' });
    expect(closeMenu).toHaveBeenCalledTimes(1);
    expect(closeModal).not.toHaveBeenCalled();
  });
});
