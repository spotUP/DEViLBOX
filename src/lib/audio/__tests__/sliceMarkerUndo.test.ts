// Symptom: Beat Slicer marker edits (add, delete, drag, nudge) recorded no undo step, so Ctrl+Z left the markers.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useInstrumentStore, useTrackerStore } from '@/stores';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { commitSliceEdit } from '@/lib/audio/breakPatternToTracker';
import type { InstrumentConfig, SampleConfig } from '@typedefs/instrument';
import type { BeatSlice } from '@typedefs/beatSlicer';

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));

const RATE = 48000;
const slice = (id: string, start: number, end: number): BeatSlice =>
  ({ id, startFrame: start, endFrame: end, startTime: start / RATE, endTime: end / RATE, confidence: 1 });
const TWO = [slice('a', 0, 24000), slice('b', 24000, 48000)];
const THREE = [slice('a', 0, 12000), slice('c', 12000, 24000), slice('b', 24000, 48000)];

const sample = (): SampleConfig => useInstrumentStore.getState().instruments[0].sample as SampleConfig;
const ids = () => sample().slices?.map((s) => `${s.id}:${s.startFrame}`);

describe('slice marker undo', () => {
  beforeEach(() => {
    useInstrumentStore.setState({ instruments: [{
      id: 1, name: 'Break', type: 'sample', synthType: 'Sampler',
      sample: { url: '', baseNote: 'C4', detune: 0, loop: false, loopStart: 0, loopEnd: 0,
        reverse: false, playbackRate: 1, sampleRate: RATE, slices: TWO },
    } as unknown as InstrumentConfig] });
    useHistoryStore.getState().clearHistory();
  });

  it('adding a marker is one undo step; undo removes it, redo restores it', () => {
    expect(commitSliceEdit(1, { sample: { ...sample(), slices: THREE } })).toBe(true);
    expect(ids()).toEqual(['a:0', 'c:12000', 'b:24000']);
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);

    useTrackerStore.getState().undoEdit();
    expect(ids()).toEqual(['a:0', 'b:24000']);
    useTrackerStore.getState().redoEdit();
    expect(ids()).toEqual(['a:0', 'c:12000', 'b:24000']);
  });

  it('a drag (live writes, one record on release) is one step back to the start list', () => {
    const at = (f: number) => [slice('a', 0, f), slice('b', f, 48000)];
    for (const f of [25000, 27000, 30000]) {
      useInstrumentStore.getState().updateInstrument(1, { sample: { ...sample(), slices: at(f) } });
    }
    commitSliceEdit(1, { beforeSlices: TWO });
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);

    useTrackerStore.getState().undoEdit();
    expect(ids()).toEqual(['a:0', 'b:24000']);
    useTrackerStore.getState().redoEdit();
    expect(ids()).toEqual(['a:0', 'b:30000']);
  });
});
