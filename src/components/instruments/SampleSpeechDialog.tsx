/**
 * SampleSpeechDialog - Audio Sculpture's "Text to synthesize": type text, SAM or the Amiga Narrator speaks it
 * into the sample. The Narrator engine reuses the Narrator synth's own controls (NarratorControls), so Sonix and
 * every other sampled instrument reach the narrator through this one dialog.
 */
import React, { useEffect, useState } from 'react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { NarratorControls } from '@components/instruments/controls/NarratorControls';
import { DEFAULT_SPEECH_SAMPLE, type SpeechSampleOptions } from '@/engine/sam/renderSpeechSample';
import { DEFAULT_NARRATOR, type NarratorConfig } from '@/types/instrument/tonejs';

export type SpeechEngine = 'sam' | 'narrator';
const ENGINE_OPTIONS = [{ value: 'sam', label: 'SAM' }, { value: 'narrator', label: 'Amiga Narrator' }];

export interface SampleSpeechDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** `narrator` set = render with the Amiga Narrator (its own text field), else SAM with `opts`. */
  onApply: (text: string, opts: SpeechSampleOptions, narrator?: NarratorConfig) => void;
  /** Engine the dialog opens on: `narrator` for Audio Sculpture, whose "Text to synthesize" spoke through narrator.device. */
  defaultEngine?: SpeechEngine;
}

export const SampleSpeechDialog: React.FC<SampleSpeechDialogProps> = ({ isOpen, onClose, onApply, defaultEngine = 'sam' }) => {
  const [text, setText] = useState('');
  const [opts, setOpts] = useState<SpeechSampleOptions>(DEFAULT_SPEECH_SAMPLE);
  const [engine, setEngine] = useState<SpeechEngine>(defaultEngine);
  useEffect(() => { if (isOpen) setEngine(defaultEngine); }, [isOpen, defaultEngine]);
  const [narrator, setNarrator] = useState<NarratorConfig>(DEFAULT_NARRATOR);
  const set = (key: keyof SpeechSampleOptions) => (v: number) => setOpts((o) => ({ ...o, [key]: Math.round(v) }));
  const spoken = engine === 'narrator' ? narrator.text : text;
  const apply = () => {
    if (!spoken.trim()) return;
    if (engine === 'narrator') onApply(narrator.text, opts, narrator);
    else onApply(text, opts);
  };
  return (
    <Modal isOpen={isOpen} onClose={onClose} onConfirm={apply} size="md">
      <ModalHeader title="Text to Speech" onClose={onClose} />
      <div className="p-4 flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono text-text-secondary">Engine</span>
          <CustomSelect value={engine} options={ENGINE_OPTIONS} onChange={(v) => setEngine(v as SpeechEngine)} />
        </div>
        {engine === 'narrator' ? (
          <NarratorControls config={narrator} onChange={(u) => setNarrator((n) => ({ ...n, ...u }))} />
        ) : (<>
        <input
          autoFocus value={text} onChange={(e) => setText(e.target.value)}
          placeholder="Text to speak into the sample"
          className="w-full px-2 py-1 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs focus:outline-none focus:ring-1 focus:ring-accent-primary"
        />
        <div className="flex items-center justify-center gap-6">
          <Knob label="Speed" value={opts.speed} min={20} max={200} defaultValue={DEFAULT_SPEECH_SAMPLE.speed}
            onChange={set('speed')} formatValue={(v) => `${Math.round(v)}`} title="Speaking rate: lower is faster" />
          <Knob label="Pitch" value={opts.pitch} min={1} max={255} defaultValue={DEFAULT_SPEECH_SAMPLE.pitch}
            onChange={set('pitch')} formatValue={(v) => `${Math.round(v)}`} title="Voice pitch: lower is higher" />
          <Knob label="Mouth" value={opts.mouth} min={0} max={255} defaultValue={DEFAULT_SPEECH_SAMPLE.mouth}
            onChange={set('mouth')} formatValue={(v) => `${Math.round(v)}`} title="Mouth shape" />
          <Knob label="Throat" value={opts.throat} min={0} max={255} defaultValue={DEFAULT_SPEECH_SAMPLE.throat}
            onChange={set('throat')} formatValue={(v) => `${Math.round(v)}`} title="Throat shape" />
        </div>
        </>)}
      </div>
      <ModalFooter>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={apply} disabled={!spoken.trim()}>Speak into Sample</Button>
      </ModalFooter>
    </Modal>
  );
};
