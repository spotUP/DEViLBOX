/**
 * Adopt as Chop through the real tracker store: the chop region lands on the pattern with every cell
 * byte-equal, as one undo step, and undo restores the pattern without a region.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SLICES } from './chopFixture';

// No audio engine under test: decoding returns a stand-in buffer, the break analysis is the fixture's.
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({
    decodeAudioData: async () => ({ sampleRate: 44100 }),
    disposeInstrument: vi.fn(), invalidateInstrument: vi.fn(), ensureInstrumentReady: vi.fn(),
  }),
}));
vi.mock('../BeatSliceAnalyzer', () => ({ analyzeBreak: () => ({ slices: SLICES, bpm: 170, bars: 4 }) }));

import { useTrackerStore } from '../../../stores/useTrackerStore';
import { useHistoryStore } from '../../../stores/useHistoryStore';
import { useInstrumentStore } from '../../../stores/useInstrumentStore';
import { useFormatStore } from '../../../stores/useFormatStore';
import { resetStore } from '../../../stores/__tests__/_harness';
import { adoptChopPattern } from '../breakPatternToTracker';
import { chopPatternFingerprint } from '../BreakPatternGenerator';
import type { InstrumentConfig } from '../../../types/instrument';

const source = { id: 1, name: 'Break', sample: { slices: SLICES, audioBuffer: new ArrayBuffer(8), baseNote: 'C-4' } };
const sliceInstruments = SLICES.map((s, i) => ({
  id: 100 + i, name: `Slice ${i}`, sample: { sourceInstrumentId: 1, sliceStart: s.startFrame, sliceEnd: s.endFrame, reverse: false },
}));

describe('adoptChopPattern', () => {
  beforeEach(() => {
    resetStore(useTrackerStore);
    useHistoryStore.getState().clearHistory();
    useInstrumentStore.setState({ instruments: [source, ...sliceInstruments] as unknown as InstrumentConfig[] });
    // A typed break on channel 0: slice notes at C-4 (49), one with a retrigger, one other-instrument note.
    const patterns = structuredClone(useTrackerStore.getState().patterns);
    const rows = patterns[0].channels[0].rows;
    [[0, 0], [4, 2], [8, 1], [12, 3], [14, 3]].forEach(([row, slice]) => Object.assign(rows[row], { note: 49, instrument: 100 + slice }));
    Object.assign(rows[12], { effTyp: 0x0E, eff: 0x93 });
    Object.assign(rows[20], { note: 30, instrument: 9 });
    useTrackerStore.setState({ patterns });
  });

  it('adds the region with cells byte-equal, one undo step; undo restores no region', async () => {
    const before = structuredClone(useTrackerStore.getState().patterns);
    const hits = await adoptChopPattern(source as unknown as InstrumentConfig, 0, [0]);
    expect(hits).toBe(5);
    const after = useTrackerStore.getState().patterns[0];
    expect(chopPatternFingerprint(after)).toBe(chopPatternFingerprint(before[0]));
    expect(after.channels).toEqual(before[0].channels);
    expect(after.chopRegion?.adopted).toBe(true);
    expect(after.chopRegion?.lockedHits).toEqual([0, 4, 8, 12, 14, 20]);
    expect(after.chopRegion?.lockedRows.find((e) => e.step === 12)?.retrig).toBe(true);
    expect(useHistoryStore.getState().undoStack.length).toBe(1);

    useTrackerStore.getState().undoEdit();
    expect(useTrackerStore.getState().patterns[0].chopRegion).toBeUndefined();
    expect(useTrackerStore.getState().patterns).toEqual(before);
  });

  it('Furnace song: a 09xx speed cell on the break is no sample offset; 0Cxx reads as the retrigger', async () => {
    useFormatStore.setState({ furnaceNative: { subsongs: [] } } as never);
    try {
      const patterns = structuredClone(useTrackerStore.getState().patterns);
      const rows = patterns[0].channels[0].rows;
      Object.assign(rows[12], { effTyp: 0x0C, eff: 3 });
      Object.assign(rows[2], { note: 49, instrument: 1, effTyp: 0x09, eff: 4 });
      useTrackerStore.setState({ patterns });
      await adoptChopPattern(source as unknown as InstrumentConfig, 0, [0]);
      const region = useTrackerStore.getState().patterns[0].chopRegion!;
      expect(region.options.sliceMethod).toBe('instruments');
      expect(region.sampleOffset).toBeUndefined();
      expect(region.furnaceEffects).toBe(true);
      expect(region.lockedRows.find((e) => e.step === 12)?.retrig).toBe(true);
    } finally {
      useFormatStore.setState({ furnaceNative: null } as never);
    }
  });
});
