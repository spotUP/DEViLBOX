/**
 * SampleSpeechDialog - Audio Sculpture's "Text to synthesize": type text, SAM speaks it into the sample.
 */
import React, { useState } from 'react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { Knob } from '@components/controls/Knob';
import { DEFAULT_SPEECH_SAMPLE, type SpeechSampleOptions } from '@/engine/sam/renderSpeechSample';

export interface SampleSpeechDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (text: string, opts: SpeechSampleOptions) => void;
}

export const SampleSpeechDialog: React.FC<SampleSpeechDialogProps> = ({ isOpen, onClose, onApply }) => {
  const [text, setText] = useState('');
  const [opts, setOpts] = useState<SpeechSampleOptions>(DEFAULT_SPEECH_SAMPLE);
  const set = (key: keyof SpeechSampleOptions) => (v: number) => setOpts((o) => ({ ...o, [key]: Math.round(v) }));
  const apply = () => { if (text.trim()) onApply(text, opts); };
  return (
    <Modal isOpen={isOpen} onClose={onClose} onConfirm={apply} size="md">
      <ModalHeader title="Text to Speech" onClose={onClose} />
      <div className="p-4 flex flex-col gap-4">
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
      </div>
      <ModalFooter>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={apply} disabled={!text.trim()}>Speak into Sample</Button>
      </ModalFooter>
    </Modal>
  );
};
