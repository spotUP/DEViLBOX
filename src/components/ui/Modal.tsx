/**
 * Modal - Reusable modal wrapper component
 * Supports both modern and retro (FT2) themes with consistent behavior
 * 
 * Keyboard behavior:
 * - Escape: closes modal (when closeOnEscape=true)
 * - Enter: triggers onConfirm if provided (smart detection avoids text inputs)
 * - Ctrl/Cmd+Enter: force confirm even in text inputs
 */

import React, { useEffect, useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRegisterOpenModal } from './useRegisterOpenModal';

/** Focusable element selector for focus trap */
const FOCUSABLE_SELECTOR = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled])',
  'select:not([disabled])', 'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;

  // Confirm action (if provided, Enter triggers it)
  onConfirm?: () => void;
  confirmDisabled?: boolean;

  // Style
  theme?: 'modern' | 'retro'; // dark-* vs ft2-*
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'fullscreen';
  backdropOpacity?: 'light' | 'medium' | 'dark'; // 50 | 60 | 80
  rounded?: boolean; // true for modern, false for retro

  // Behavior
  closeOnBackdropClick?: boolean;
  closeOnEscape?: boolean;
  closeOnEnter?: boolean; // If no onConfirm, Enter closes modal (default: true)

  // Animation
  animation?: 'fade' | 'slide' | 'scale';

  // Custom classes
  className?: string;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  children,
  onConfirm,
  confirmDisabled = false,
  theme = 'modern',
  size = 'md',
  backdropOpacity = 'medium',
  rounded = true,
  closeOnBackdropClick = true,
  closeOnEscape = true,
  closeOnEnter = true,
  animation = 'fade',
  className = '',
}) => {
  const modalRef = useRef<HTMLDivElement>(null);
  // The modal portals to the body of the document it is rendered in (the main window or a pop-out), so no
  // ancestor stacking context (transform, z-index, isolate) can trap it under later siblings like the piano.
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);
  const anchorRef = useCallback((el: HTMLSpanElement | null) => setPortalHost(el?.ownerDocument.body ?? null), []);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  // Handle keyboard events (including focus trap)
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (!isOpen) return;

    const target = e.target as HTMLElement;
    const isTextarea = target.tagName === 'TEXTAREA';
    const isSelect = target.tagName === 'SELECT';
    const isButton = target.tagName === 'BUTTON';
    const isInput = target.tagName === 'INPUT';
    const inputType = isInput ? (target as HTMLInputElement).type : '';
    const isTextInput = isInput && ['text', 'search', 'url', 'email', 'password'].includes(inputType);

    // Focus trap: Tab/Shift+Tab cycles within modal
    if (e.key === 'Tab' && modalRef.current) {
      const focusable = Array.from(
        modalRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !modalRef.current.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last || !modalRef.current.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
      return;
    }

    // Escape to close
    if (closeOnEscape && e.key === 'Escape') {
      // A sheet opened over this dialog is the topmost thing: Escape is its to take (BottomSheet), and the dialog
      // stays. The sheet is mounted later, so it follows the dialog in the document.
      const dialog = modalRef.current;
      const sheetOnTop = !!dialog && Array.from(document.querySelectorAll('[data-ui="bottom-sheet"]'))
        .some((sheet) => (dialog.compareDocumentPosition(sheet) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
      if (sheetOnTop) return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }

    // Ctrl/Cmd+Enter - force confirm/close even in text inputs
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      if (onConfirm && !confirmDisabled) {
        e.preventDefault();
        e.stopPropagation();
        onConfirm();
      } else if (closeOnEnter) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
      return;
    }

    // Enter to confirm/close (smart detection)
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      // Allow Enter in textarea (for newlines)
      if (isTextarea) return;
      // Allow Enter in select (to select option)
      if (isSelect) return;
      // Allow Enter on buttons (triggers click)
      if (isButton) return;
      // Allow Enter in text inputs (might be for form submission within modal)
      // But if there's no form, we want Enter to close - let individual modals handle this
      if (isTextInput) return;

      if (onConfirm && !confirmDisabled) {
        e.preventDefault();
        e.stopPropagation();
        onConfirm();
      } else if (closeOnEnter) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    }
  }, [isOpen, onClose, onConfirm, confirmDisabled, closeOnEscape, closeOnEnter]);

  // Focus management: save previous focus on open, restore on close.
  // Depends ONLY on isOpen — must not re-run when handleKeyDown identity
  // changes, otherwise every parent re-render would steal focus from inputs.
  useEffect(() => {
    if (!isOpen) return;

    previouslyFocusedRef.current = document.activeElement as HTMLElement;

    requestAnimationFrame(() => {
      if (!modalRef.current) return;
      const firstFocusable = modalRef.current.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      if (firstFocusable) {
        firstFocusable.focus();
      } else {
        modalRef.current.focus();
      }
    });

    return () => {
      const prev = previouslyFocusedRef.current;
      if (prev && typeof prev.focus === 'function') {
        requestAnimationFrame(() => prev.focus());
      }
    };
  }, [isOpen]);

  // The modal owns the keyboard while open, store-routed (modalOpen) or not.
  useRegisterOpenModal(isOpen);

  // Keyboard listener — re-registers when handleKeyDown identity changes,
  // but doesn't touch focus state.
  useEffect(() => {
    if (!isOpen) return;
    document.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      document.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [isOpen, handleKeyDown]);

  // Handle backdrop click
  const handleBackdropClick = (e: React.MouseEvent) => {
    if (closeOnBackdropClick && e.target === e.currentTarget) {
      onClose();
    }
  };

  if (!isOpen) return null;

  // Backdrop classes
  const backdropOpacityMap = {
    light: 'bg-dark-bg/50',
    medium: 'bg-dark-bg/60',
    dark: 'bg-dark-bg/80',
  };

  const backdropClasses = `
    dialog-screen fixed inset-0 z-[99990] flex items-center justify-center p-4
    ${backdropOpacityMap[backdropOpacity]}
  `;

  // Size classes
  // `w-full max-w-*`, never a fixed `w-<n>`: `w-96` is 384px, which on a
  // 375px phone is wider than the 343px the backdrop's `p-4` leaves, and
  // `max-w-md` cannot rescue a fixed width. Above 400px nothing changes.
  const sizeMap = {
    sm: 'w-full max-w-sm',
    md: 'w-full max-w-md',
    lg: 'max-w-2xl w-full',
    xl: 'max-w-4xl w-full',
    // For content that is a diagram rather than a form — a controller panel
    // is 22 grid units wide and was overflowing `xl` (896px) into scrollbars.
    // 6xl (1152px) fits that panel's natural 1000px with its padding; 7xl
    // just left a band of empty dialog either side of it.
    '2xl': 'max-w-6xl w-full',
    fullscreen: 'w-full h-full',
  };

  // Theme-based classes
  const themeClasses = theme === 'retro'
    ? 'bg-ft2-bg border-ft2-border'
    : 'bg-dark-bgSecondary border-dark-borderLight';

  // Border classes
  const borderClasses = theme === 'retro'
    ? 'border-2'
    : 'border';

  const roundedClasses = rounded ? 'rounded-lg' : '';

  // Animation classes
  const animationMap = {
    fade: 'animate-fade-in',
    slide: 'animate-slide-in-up',
    scale: 'animate-scale-in',
  };

  const modalClasses = `
    ${sizeMap[size]}
    ${themeClasses}
    ${borderClasses}
    ${roundedClasses}
    ${animationMap[animation]}
    ${size !== 'fullscreen' ? 'shadow-2xl max-h-[90vh] overflow-hidden' : ''}
    ${className}
    flex flex-col outline-none
  `;

  return (
    <>
      <span ref={anchorRef} hidden />
      {portalHost && createPortal(
    <div
      className={backdropClasses}
      onClick={handleBackdropClick}
    >
      <div 
        ref={modalRef}
        data-ui="modal"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={modalClasses}
      >
        {children}
      </div>
    </div>,
        portalHost,
      )}
    </>
  );
};
