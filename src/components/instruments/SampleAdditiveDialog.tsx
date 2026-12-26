/**
 * SampleAdditiveDialog - Audio Sculpture's additive envelope synth: set harmonic levels and the
 * envelope, render into the sample.
 */
import React, { useState } from 'react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { DEFAULT_ADDITIVE_SAMPLE, type AdditiveSampleOptions } from '@lib/audio/renderAdditiveSample';

export interface SampleAdditiveDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (opts: AdditiveSampleOptions) => void;
}

type ScalarKey = Exclude<keyof AdditiveSampleOptions, 'harmonics' | 'seamless'>;

export const SampleAdditiveDialog: React.FC<SampleAdditiveDialogProps> = ({ isOpen, onClose, onApply }) => {
  const [opts, setOpts] = useState<AdditiveSampleOptions>(DEFAULT_ADDITIVE_SAMPLE);
  const set = (key: ScalarKey) => (v: number) => setOpts((o) => ({ ...o, [key]: key === 'pitchHz' ? v : Math.round(v) }));
  const setHarmonic = (i: number) => (v: number) =>
    setOpts((o) => ({ ...o, harmonics: o.harmonics.map((h, j) => (j === i ? Math.round(v) : h)) }));
  const apply = () => onApply(opts);
  return (
    <Modal isOpen={isOpen} onClose={onClose} onConfirm={apply} size="lg">
      <ModalHeader title="Additive Synth" onClose={onClose} />
      <div className="p-4 flex flex-col gap-4">
        <div className="text-[10px] font-mono text-text-muted">Harmonic Levels</div>
        <div className="flex items-center justify-center gap-3">
          {opts.harmonics.map((h, i) => (
            <Knob key={i} label={`Harmonic ${i + 1}`} value={h} min={0} max={100} defaultValue={DEFAULT_ADDITIVE_SAMPLE.harmonics[i]}
              onChange={setHarmonic(i)} formatValue={(v) => `${Math.round(v)}`} title={`Level of harmonic ${i + 1} (${i + 1} x the pitch)`} />
          ))}
        </div>
        <div className="text-[10px] font-mono text-text-muted">Pitch and Envelope</div>
        <div className="flex items-center justify-center gap-6">
          <Knob label="Pitch" value={opts.pitchHz} min={20} max={2000} logarithmic defaultValue={DEFAULT_ADDITIVE_SAMPLE.pitchHz}
            onChange={set('pitchHz')} formatValue={(v) => `${v.toFixed(1)} Hz`} title="Frequency of harmonic 1" />
          <Knob label="Length" value={opts.lengthMs} min={10} max={5000} defaultValue={DEFAULT_ADDITIVE_SAMPLE.lengthMs}
            onChange={set('lengthMs')} formatValue={(v) => `${Math.round(v)} ms`} title="Length of the rendered sample" />
          <Knob label="Attack" value={opts.attackMs} min={0} max={2000} defaultValue={DEFAULT_ADDITIVE_SAMPLE.attackMs}
            onChange={set('attackMs')} formatValue={(v) => `${Math.round(v)} ms`} title="Rise time from silence to full level" />
          <Knob label="Decay" value={opts.decayMs} min={0} max={5000} defaultValue={DEFAULT_ADDITIVE_SAMPLE.decayMs}
            onChange={set('decayMs')} formatValue={(v) => (Math.round(v) === 0 ? 'Hold' : `${Math.round(v)} ms`)} title="Decay time of harmonic 1; 0 holds the level" />
          <Knob label="Damping" value={opts.damping} min={0} max={100} defaultValue={DEFAULT_ADDITIVE_SAMPLE.damping}
            onChange={set('damping')} formatValue={(v) => `${Math.round(v)}%`} title="How much faster each higher harmonic decays" />
          <Toggle label="Render Seamless" value={opts.seamless} onChange={(seamless) => setOpts((o) => ({ ...o, seamless }))}
            title="Render a loop without a seam: whole cycles, the decay folded onto the start, loop switched on" />
        </div>
      </div>
      <ModalFooter>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={apply}>Render into Sample</Button>
      </ModalFooter>
    </Modal>
  );
};
