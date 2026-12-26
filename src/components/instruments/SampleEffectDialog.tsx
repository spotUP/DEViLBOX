/**
 * SampleEffectDialog - the one dialog of the sample editor's effects: a row of knobs described by data,
 * and a slot for anything that is not a knob (the impulse choice of Convolution).
 */
import React, { useState } from 'react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { Knob } from '@components/controls/Knob';

export interface EffectKnob {
  label: string;
  min: number;
  max: number;
  defaultValue: number;
  format: (v: number) => string;
  title: string;
  logarithmic?: boolean;
}

export interface SampleEffectDialogProps<K extends string> {
  isOpen: boolean;
  title: string;
  knobs: Record<K, EffectKnob>;
  onClose: () => void;
  /** The knob values, rounded to whole numbers. */
  onApply: (values: Record<K, number>) => void;
  /** Not ready to apply yet (no impulse chosen). */
  disabled?: boolean;
  children?: React.ReactNode;
}

export function SampleEffectDialog<K extends string>({ isOpen, title, knobs, onClose, onApply, disabled, children }: SampleEffectDialogProps<K>): React.ReactElement {
  const keys = Object.keys(knobs) as K[];
  const [values, setValues] = useState(() => Object.fromEntries(keys.map((k) => [k, knobs[k].defaultValue])) as Record<K, number>);
  const apply = () => { if (!disabled) onApply(values); };
  return (
    <Modal isOpen={isOpen} onClose={onClose} onConfirm={apply} size={keys.length > 3 ? 'lg' : 'sm'}>
      <ModalHeader title={title} onClose={onClose} />
      <div className="p-4 flex flex-col gap-4">
        {children}
        <div className="flex flex-wrap items-center justify-center gap-6">
          {keys.map((k) => {
            const { format, ...knob } = knobs[k];
            return <Knob key={k} {...knob} value={values[k]} formatValue={format}
              onChange={(v) => setValues((o) => ({ ...o, [k]: Math.round(v) }))} />;
          })}
        </div>
      </div>
      <ModalFooter>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={apply} disabled={disabled}>{`Apply ${title}`}</Button>
      </ModalFooter>
    </Modal>
  );
}
