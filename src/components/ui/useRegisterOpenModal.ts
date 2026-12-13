/**
 * Count an open dialog in useUIStore.openModalCount while `isOpen` is true, so the
 * global tracker keyboard handler stays off: the dialog owns the keyboard. Used by
 * Modal, the useModalClose / useDialogKeyboard hooks, and one-off overlays that
 * use neither. Nested dialogs count each; the count drops on close or unmount.
 */
import { useEffect } from 'react';
import { useUIStore } from '@stores/useUIStore';

export function useRegisterOpenModal(isOpen: boolean): void {
  useEffect(() => {
    if (!isOpen) return;
    useUIStore.getState().modalMounted();
    return () => useUIStore.getState().modalUnmounted();
  }, [isOpen]);
}

/**
 * True while a dialog owns the keyboard, so tracker note / format-key input stays off.
 * The count is the contract; the `.fixed.inset-0.z-50` selector still catches the few
 * overlays that predate it (ExportDialog, NKSLibraryModal). Before 2026-12-13 the note
 * gates used only that selector, which no counted dialog matches since they moved to
 * z-[99990]: typing to jump in the file dialog's online format list played the synth.
 */
export function dialogOwnsKeyboard(): boolean {
  if (useUIStore.getState().openModalCount > 0) return true;
  return typeof document !== 'undefined' && !!document.querySelector('.fixed.inset-0.z-50');
}
