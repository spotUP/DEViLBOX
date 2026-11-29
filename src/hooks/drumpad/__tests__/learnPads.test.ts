import { describe, it, expect } from 'vitest';
import type { MIDIMessage } from '../../../midi/types';
import {
  cancelMIDIPadLearning,
  getMIDIPadLearningStatus,
  routeMIDIPadNote,
  startMIDIPadManualLearn,
} from '../useMIDIPadRouting';
import { useDrumPadStore } from '../../../stores/useDrumPadStore';

const noteOn = (note: number): MIDIMessage =>
  ({ type: 'noteOn', channel: 9, note, velocity: 100 }) as MIDIMessage;

describe('Learn Pads', () => {
  it('assigns each hit to the next pad slot, then routes by the learned mapping', () => {
    useDrumPadStore.getState().setControllerPadCount(8);
    const hits = [50, 49, 48, 47, 46, 45, 44, 43];

    startMIDIPadManualLearn();
    hits.forEach((note, i) => {
      expect(getMIDIPadLearningStatus().currentPad).toBe(i + 1);
      expect(routeMIDIPadNote(noteOn(note))).toBeNull(); // consumed, no pad fired
    });

    const status = getMIDIPadLearningStatus();
    expect(status.mode).toBe('off');
    expect(status.notes).toEqual(hits);
    expect(routeMIDIPadNote(noteOn(50))).toBe(0);
    expect(routeMIDIPadNote(noteOn(43))).toBe(7);
  });

  it('cancel keeps the previous mapping', () => {
    const before = getMIDIPadLearningStatus().notes.slice();
    startMIDIPadManualLearn();
    routeMIDIPadNote(noteOn(60));
    cancelMIDIPadLearning();
    expect(getMIDIPadLearningStatus().notes).toEqual(before);
    expect(getMIDIPadLearningStatus().mode).toBe('off');
  });
});
