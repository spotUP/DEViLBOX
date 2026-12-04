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
