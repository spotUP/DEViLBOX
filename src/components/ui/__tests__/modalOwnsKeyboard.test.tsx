/**
 * While any components/ui/Modal is open the global tracker keyboard handler
 * does nothing; the modal owns the keyboard.
 *
 * Before 2026-12-04 the handler only checked useUIStore.modalOpen (the store
 * router id), so a Modal rendered from local state did not count: in tracker
 * view the scheme's Escape binding ran (stop / toggle_edit_mode) and stopped
 * the event in window capture, and the modal never closed.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, renderHook, fireEvent, cleanup } from '@testing-library/react';
import { Modal } from '../Modal';
import { useUIStore } from '@stores/useUIStore';
import { SchemeLoader } from '@engine/keyboard/SchemeLoader';
import type { KeyboardScheme } from '@engine/keyboard/types';
import { useGlobalKeyboardHandler, getGlobalRegistry } from '@hooks/useGlobalKeyboardHandler';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Modal owns the keyboard', () => {
  it('Escape closes a plain Modal in tracker view and runs no scheme command', () => {
    useUIStore.setState({ activeView: 'tracker', modalOpen: null, openModalCount: 0 });
    // Every scheme binds Escape to something in tracker view; stand in for it.
    vi.spyOn(SchemeLoader.prototype, 'loadScheme').mockResolvedValue({} as KeyboardScheme);
    vi.spyOn(SchemeLoader.prototype, 'getCommand').mockReturnValue('stop');
    const execute = vi.spyOn(getGlobalRegistry(), 'execute').mockReturnValue(true);
    renderHook(() => useGlobalKeyboardHandler());

    const onClose = vi.fn();
    const { getByText, unmount } = render(
      <Modal isOpen onClose={onClose}><button>Inside</button></Modal>,
    );
    expect(useUIStore.getState().openModalCount).toBe(1);

    fireEvent.keyDown(getByText('Inside'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(execute).not.toHaveBeenCalled();

    unmount();
    expect(useUIStore.getState().openModalCount).toBe(0);
    expect(useUIStore.getState().modalOpen).toBeNull();
  });

  it('a store-routed Modal does not leave the guard stuck after close', () => {
    useUIStore.setState({ modalOpen: null, openModalCount: 0 });
    useUIStore.getState().openModal('settings');
    const { unmount } = render(<Modal isOpen onClose={() => {}}>x</Modal>);
    useUIStore.getState().closeModal();
    unmount();
    const s = useUIStore.getState();
    expect(s.modalOpen).toBeNull();
    expect(s.openModalCount).toBe(0);
  });
});
