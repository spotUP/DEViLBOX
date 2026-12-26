/**
 * SampleEffectDialog - the one dialog of the sample editor's effects: a row of knobs described by data,
 * and a slot for anything that is not a knob (the impulse choice of Convolution).
 */
import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';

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
  /** Knob values to open with instead of the defaults (the last ones applied). */
  initial?: Partial<Record<K, number>>;
  /** Live listening: called with the values, shortly after each change, while Listen is on. */
  onListen?: (values: Record<K, number>) => void;
  /** Listen was switched off: take the effect back out of the sample. */
  onListenEnd?: () => void;
  /** Not ready to apply yet (no impulse chosen). */
  disabled?: boolean;
  children?: React.ReactNode;
}

export function SampleEffectDialog<K extends string>({ isOpen, title, knobs, onClose, onApply, initial, onListen, onListenEnd, disabled, children }: SampleEffectDialogProps<K>): React.ReactElement {
  const keys = Object.keys(knobs) as K[];
  const [values, setValues] = useState(() => Object.fromEntries(keys.map((k) => [k, initial?.[k] ?? knobs[k].defaultValue])) as Record<K, number>);
  const [listen, setListen] = useState(false);
  const listenRef = useRef(onListen);
  listenRef.current = onListen;
  // Not on every knob step: one render per pause in the turning.
  useEffect(() => {
    if (!listen || !isOpen) return;
    const timer = setTimeout(() => listenRef.current?.(values), 120);
    return () => clearTimeout(timer);
  }, [listen, isOpen, values]);
  const apply = () => { if (!disabled) onApply(values); };
  return (
    <Modal isOpen={isOpen} onClose={onClose} onConfirm={apply} size={keys.length > 3 ? 'lg' : 'sm'}>
      <ModalHeader title={title} onClose={onClose} />
      <div className="p-4 flex flex-col gap-4">
        {children}
        {onListen && (
          <div className="flex items-center justify-center gap-2 text-[11px] text-text-secondary" title="Hear every knob change at once in the sample, also while the song plays. Cancel takes it back.">
            <Toggle label="Listen" value={listen} onChange={(on) => { setListen(on); if (!on) onListenEnd?.(); }} />
          </div>
        )}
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
