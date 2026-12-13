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
 * The count is the only contract: every overlay that should own the keyboard registers
 * (Modal, useModalClose, useDialogKeyboard, or useRegisterOpenModal directly). Before
 * 2026-12-13 the gates used a `.fixed.inset-0.z-50` selector, which no dialog matches
 * since they moved to z-[99990]: typing in a dialog played the synth.
 */
export function dialogOwnsKeyboard(): boolean {
  return useUIStore.getState().openModalCount > 0;
}
