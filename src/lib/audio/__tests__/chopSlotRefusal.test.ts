/**
 * Symptom: Beat Slicer in a MOD song with more slices than empty sample slots made no slice
 * instruments (all or none, kept), showed only a warning, and Generate then threw a second, vaguer
 * error ("Could not create the slice instruments"); Export recorded an empty undo step. Now every
 * slice path shows ONE error with the numbers and the way out, and changes nothing.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useInstrumentStore, useTrackerStore, useFormatStore } from '@/stores';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { notify } from '@/stores/useNotificationStore';
import { writeChopPattern, exportSliceInstruments } from '@/lib/audio/breakPatternToTracker';
import { DEFAULT_CHOP_OPTIONS } from '@/lib/audio/BreakPatternGenerator';
import type { InstrumentConfig } from '@typedefs/instrument';
import { SLICES, STEP } from './chopFixture';

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));

const RATE = 44100;
const LENGTH = 64 * STEP;
const data = Float32Array.from({ length: LENGTH }, (_, i) => Math.sin(i * 0.05) * 0.8);
const buffer = { numberOfChannels: 1, sampleRate: RATE, length: LENGTH, duration: LENGTH / RATE, getChannelData: () => data } as unknown as AudioBuffer;
const pcm = () => ({ audioBuffer: new ArrayBuffer(LENGTH * 2), url: '', baseNote: 'C4', detune: 0, loop: false,
  loopStart: 0, loopEnd: 0, reverse: false, playbackRate: 1, sampleRate: RATE });

/** A loaded MOD: the break in slot 1, slots 2..31 empty (30 free), fewer than the fixture's slices. */
function loadMod(): InstrumentConfig {
  const instruments = Array.from({ length: 31 }, (_, i) => ({
    id: i + 1, name: i === 0 ? 'Break' : '', type: 'sample', synthType: 'Sampler', sample: i === 0 ? pcm() : undefined,
  })) as unknown as InstrumentConfig[];
  useInstrumentStore.setState({ instruments });
  useFormatStore.setState({ libopenmptFileData: new ArrayBuffer(16), songFormat: 'MOD' } as never);
  return instruments[0];
}

let error: ReturnType<typeof vi.spyOn>;
let warning: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  useHistoryStore.getState().clearHistory();
  error = vi.spyOn(notify, 'error');
  warning = vi.spyOn(notify, 'warning');
});
afterEach(() => {
  vi.restoreAllMocks();
  useFormatStore.setState({ libopenmptFileData: null, songFormat: null } as never);
});

/** The refusal text: numbers and the way out. */
const refusal = `Not enough empty sample slots: 30 free of 31, ${SLICES.length} needed. Nothing was created. Use fewer slices or a song format with more slots.`;

describe('slice refusal in a MOD song', () => {
  it('Generate shows one error, writes no cells, records no undo step and does not throw', async () => {
    expect(SLICES.length).toBeGreaterThan(30);
    const source = loadMod();
    const instrumentsBefore = useInstrumentStore.getState().instruments;
    const patternsBefore = useTrackerStore.getState().patterns;
    const orderBefore = useTrackerStore.getState().patternOrder;
    const result = await writeChopPattern(source, buffer, SLICES, { ...DEFAULT_CHOP_OPTIONS, sliceMethod: 'instruments' });
    expect(result).toBeNull();
    expect(error.mock.calls).toEqual([[refusal]]);
    expect(warning).not.toHaveBeenCalledWith(expect.stringContaining('slots'));
    expect(useInstrumentStore.getState().instruments).toEqual(instrumentsBefore);
    expect(useTrackerStore.getState().patterns).toBe(patternsBefore);
    expect(useTrackerStore.getState().patternOrder).toBe(orderBefore);
    expect(useHistoryStore.getState().undoStack).toHaveLength(0);
  });

  it('Export Slices shows one error, makes nothing and records no undo step', async () => {
    const source = loadMod();
    const before = useInstrumentStore.getState().instruments;
    expect(await exportSliceInstruments(source.id, SLICES)).toEqual([]);
    expect(error.mock.calls).toEqual([[refusal]]);
    expect(useInstrumentStore.getState().instruments).toEqual(before);
    expect(useHistoryStore.getState().undoStack).toHaveLength(0);
  });

  it('Drum kit from slices takes the MOD slot limit: one error, nothing made', async () => {
    const source = loadMod();
    const before = useInstrumentStore.getState().instruments;
    expect(await useInstrumentStore.getState().createDrumKitFromSlices(source.id, SLICES)).toBeNull();
    expect(error.mock.calls).toEqual([[refusal]]);
    expect(useInstrumentStore.getState().instruments).toEqual(before);
  });
});
