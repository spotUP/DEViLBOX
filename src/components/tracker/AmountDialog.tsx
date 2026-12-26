/**
 * AmountDialog - shared shell for the tracker amount dialogs (scale volume, fade volume, remap instrument):
 * a small Modal with labelled number fields, Cancel and Apply. Enter applies, Escape cancels.
 */

import React from 'react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { useDialogKeyboard } from '@hooks/useDialogKeyboard';

type AmountDialogScope = 'block' | 'track' | 'pattern' | 'song';

const SCOPE_LABEL: Record<AmountDialogScope, string> = {
  block: 'Selection', track: 'Channel', pattern: 'Pattern', song: 'Song',
};

export interface AmountField {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

export interface AmountDialogProps {
  /** Shown with the scope, e.g. "Scale Volume (Selection)". */
  title: string;
  scope: AmountDialogScope;
  fields: AmountField[];
  hint?: string;
  warning?: string;
  /** Extra controls (selects, toggles), shown above the number fields. */
  children?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}

export const AmountDialog: React.FC<AmountDialogProps> = ({ title, scope, fields, hint, warning, children, onConfirm, onCancel }) => {
  const { shortcuts } = useDialogKeyboard({ isOpen: true, onConfirm, onCancel });
  return (
    <Modal isOpen onClose={onCancel} size="sm" theme="modern" backdropOpacity="medium" closeOnBackdropClick closeOnEscape>
      <ModalHeader title={`${title} (${SCOPE_LABEL[scope]})`} onClose={onCancel} theme="modern" />
      <div className="p-4 space-y-3">
        {children}
        {fields.map((f, i) => (
          <div key={f.label}>
            <label className="block text-[10px] font-mono text-text-muted mb-1">{f.label} ({f.min} to {f.max})</label>
            <input
              type="number"
              min={f.min}
              max={f.max}
              step="any"
              value={f.value}
              autoFocus={i === 0}
              onChange={(e) => f.onChange(Math.max(f.min, Math.min(f.max, Number(e.target.value) || 0)))}
              className="w-full px-2 py-1 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs focus:outline-none focus:ring-1 focus:ring-accent-primary"
            />
          </div>
        ))}
        {hint && <p className="text-[10px] font-mono text-text-secondary">{hint}</p>}
        {warning && <p className="text-[10px] font-mono text-accent-warning">{warning}</p>}
      </div>
      <ModalFooter theme="modern" align="right">
        <Button variant="ghost" onClick={onCancel}>
          Cancel {shortcuts.cancel && <span className="text-xs opacity-70 ml-2">{shortcuts.cancel}</span>}
        </Button>
        <Button variant="primary" onClick={onConfirm}>Apply</Button>
      </ModalFooter>
    </Modal>
  );
};
