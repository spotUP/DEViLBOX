/**
 * One-off overlays not built on components/ui/Modal count in
 * useUIStore.openModalCount while open (useRegisterOpenModal, directly or via
 * useModalClose / useDialogKeyboard), so the global tracker keyboard handler
 * stays off. Before 2026-12-04 only Modal counted: with one of these open in
 * tracker view, the scheme's window-capture handler ran on every key.
 */
import type React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, renderHook, fireEvent, cleanup } from '@testing-library/react';
import { useUIStore } from '@stores/useUIStore';
import { SchemeLoader } from '@engine/keyboard/SchemeLoader';
import type { KeyboardScheme } from '@engine/keyboard/types';
import { useGlobalKeyboardHandler, getGlobalRegistry } from '@hooks/useGlobalKeyboardHandler';
import { useDialogKeyboard } from '@hooks/useDialogKeyboard';
import { ConfirmDialog } from '@components/common/ConfirmDialog';
import { DownloadModal } from '@components/dialogs/DownloadModal';
import { FileBrowser } from '@components/dialogs/FileBrowser';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const noop = () => {};
const overlays: Array<[string, (isOpen: boolean) => React.ReactElement]> = [
  ['ConfirmDialog (useRegisterOpenModal)', (isOpen) => (
    <ConfirmDialog isOpen={isOpen} title="t" message="m" onConfirm={noop} onClose={noop} />
  )],
  ['DownloadModal (useModalClose)', (isOpen) => <DownloadModal isOpen={isOpen} onClose={noop} />],
];

describe('one-off overlays own the keyboard', () => {
  it.each(overlays)('%s counts while open and releases on unmount', (_name, make) => {
    useUIStore.setState({ modalOpen: null, openModalCount: 0 });
    const closed = render(make(false));
    expect(useUIStore.getState().openModalCount).toBe(0);
    closed.unmount();

    const open = render(make(true));
    expect(useUIStore.getState().openModalCount).toBe(1);
    open.unmount();
    expect(useUIStore.getState().openModalCount).toBe(0);
  });

  it('useDialogKeyboard counts while open', () => {
    useUIStore.setState({ modalOpen: null, openModalCount: 0 });
    const { rerender, unmount } = renderHook(
      ({ isOpen }) => useDialogKeyboard({ isOpen, onConfirm: noop, onCancel: noop }),
      { initialProps: { isOpen: true } },
    );
    expect(useUIStore.getState().openModalCount).toBe(1);
    rerender({ isOpen: false });
    expect(useUIStore.getState().openModalCount).toBe(0);
    unmount();
    expect(useUIStore.getState().openModalCount).toBe(0);
  });

  it('a key in an open one-off overlay runs no scheme command', () => {
    useUIStore.setState({ activeView: 'tracker', modalOpen: null, openModalCount: 0 });
    vi.spyOn(SchemeLoader.prototype, 'loadScheme').mockResolvedValue({} as KeyboardScheme);
    vi.spyOn(SchemeLoader.prototype, 'getCommand').mockReturnValue('stop');
    const execute = vi.spyOn(getGlobalRegistry(), 'execute').mockReturnValue(true);
    renderHook(() => useGlobalKeyboardHandler());

    const onClose = vi.fn();
    render(<DownloadModal isOpen onClose={onClose} />);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(execute).not.toHaveBeenCalled();
  });

  it('Escape in a confirmation closes only the confirmation, not the dialog under it', () => {
    const closeUnder = vi.fn();
    const closeConfirm = vi.fn();
    render(<DownloadModal isOpen onClose={closeUnder} />);
    render(<ConfirmDialog isOpen title="t" message="m" onConfirm={noop} onClose={closeConfirm} />);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(closeConfirm).toHaveBeenCalledTimes(1);
    expect(closeUnder).not.toHaveBeenCalled();
  });
});

describe('dialogOwnsKeyboard (tracker note gate)', () => {
  it('is on while a counted dialog is open, whatever its z-index class', async () => {
    const { dialogOwnsKeyboard } = await import('@components/ui/useRegisterOpenModal');
    useUIStore.setState({ modalOpen: null, openModalCount: 0 });
    expect(dialogOwnsKeyboard()).toBe(false);
    // FileBrowser / Modal render at z-[99990]; only the count says they are open.
    useUIStore.setState({ openModalCount: 1 });
    expect(dialogOwnsKeyboard()).toBe(true);
    useUIStore.setState({ openModalCount: 0 });
  });

  it('stays on while the file browser is open, on its local and online lists', async () => {
    // Owner 2026-12-14: letters typed while browsing songs in the file dialog played notes.
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }));
    const { dialogOwnsKeyboard } = await import('@components/ui/useRegisterOpenModal');
    useUIStore.setState({ modalOpen: null, openModalCount: 0 });
    const make = (isOpen: boolean) => (
      <FileBrowser isOpen={isOpen} mode="load" onClose={noop} onLoad={noop} onLoadTrackerModule={async () => {}} />
    );
    const { getAllByText, rerender } = render(make(true));
    expect(dialogOwnsKeyboard()).toBe(true);
    fireEvent.click(getAllByText('Online')[0]);
    fireEvent.keyDown(document.body, { key: 'z' });
    expect(dialogOwnsKeyboard()).toBe(true);
    rerender(make(false));
    expect(dialogOwnsKeyboard()).toBe(false);
    vi.unstubAllGlobals();
  });
});
