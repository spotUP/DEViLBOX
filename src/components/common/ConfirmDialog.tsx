/**
 * ConfirmDialog — Shared confirmation modal.
 * Used by InstrumentContextMenu, PatternContextMenu, and others.
 */

import React, { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useRegisterOpenModal } from '@components/ui/useRegisterOpenModal';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  alertOnly?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen, title, message, confirmLabel = 'Confirm', danger = false, alertOnly = false, onConfirm, onClose,
}) => {
  useRegisterOpenModal(isOpen);
  // Guard against double-fire (Enter key + button click on same frame)
  const handledRef = useRef(false);

  // Reset guard when dialog opens/closes
  useEffect(() => {
    handledRef.current = false;
  }, [isOpen]);

  const doConfirm = useCallback(() => {
    if (handledRef.current) return;
    handledRef.current = true;
    onConfirm();
    // onConfirm already closes the dialog via _confirm() — do NOT call onClose()
  }, [onConfirm]);

  const doCancel = useCallback(() => {
    if (handledRef.current) return;
    handledRef.current = true;
    onClose();
  }, [onClose]);

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      doCancel();
    } else if (e.key === 'Enter') {
      e.preventDefault(); // Prevent button click from also firing
      e.stopPropagation();
      doConfirm();
    }
  }, [doCancel, doConfirm]);

  useEffect(() => {
    if (isOpen) {
      // Window capture runs before a dialog underneath, which listens on document capture
      window.addEventListener('keydown', handleKeyDown, { capture: true });
      return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
    }
  }, [isOpen, handleKeyDown]);

  if (!isOpen) return null;

  return createPortal(
    <div
      className="dialog-screen fixed inset-0 bg-dark-bg/50 flex items-center justify-center z-[999999]"
      onClick={doCancel}
    >
      <div
        className="bg-dark-bgSecondary border border-dark-border rounded-lg shadow-xl p-4 min-w-[300px] max-w-[400px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
          <button
            onClick={doCancel}
            className="p-1 text-text-muted hover:text-text-primary hover:bg-dark-bgTertiary rounded"
          >
            <X size={14} />
          </button>
        </div>
        <p className="text-sm text-text-secondary mb-4 whitespace-pre-line select-text cursor-text">{message}</p>
        <div className="flex justify-end gap-2">
          {!alertOnly && (
            <button
              onClick={doCancel}
              className="px-3 py-1.5 text-sm text-text-secondary hover:text-text-primary
                       hover:bg-dark-bgTertiary rounded transition-colors"
            >
              Cancel
            </button>
          )}
          <button data-ui="button"
            onClick={doConfirm}
            className={`px-3 py-1.5 text-sm rounded transition-colors ${
              danger
                ? 'bg-accent-error text-text-inverse hover:bg-accent-error/80'
                : 'bg-accent-primary text-text-inverse hover:bg-accent-primary/80'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
