/**
 * SampleEchoDialog - Audio Sculpture's sample "Echo": feedback echo into the selection or the whole sample.
 */
import React, { useState } from 'react';
import { Modal } from '@components/ui/Modal';
import { ModalHeader } from '@components/ui/ModalHeader';
import { ModalFooter } from '@components/ui/ModalFooter';
import { Button } from '@components/ui/Button';
import { Knob } from '@components/controls/Knob';

export interface SampleEchoDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (delayMs: number, feedbackPercent: number) => void;
}

export const SampleEchoDialog: React.FC<SampleEchoDialogProps> = ({ isOpen, onClose, onApply }) => {
  const [delayMs, setDelayMs] = useState(120);
  const [feedback, setFeedback] = useState(50);
  const apply = () => onApply(delayMs, feedback);
  return (
    <Modal isOpen={isOpen} onClose={onClose} onConfirm={apply} size="sm">
      <ModalHeader title="Echo" onClose={onClose} />
      <div className="p-4 flex items-center justify-center gap-6">
        <Knob label="Delay" value={delayMs} min={1} max={1000} defaultValue={120}
          onChange={(v) => setDelayMs(Math.round(v))} formatValue={(v) => `${Math.round(v)} ms`} title="Time between repeats" />
        <Knob label="Feedback" value={feedback} min={0} max={95} defaultValue={50}
          onChange={(v) => setFeedback(Math.round(v))} formatValue={(v) => `${Math.round(v)}%`} title="Level of each repeat against the one before" />
      </div>
      <ModalFooter>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={apply}>Apply Echo</Button>
      </ModalFooter>
    </Modal>
  );
};
