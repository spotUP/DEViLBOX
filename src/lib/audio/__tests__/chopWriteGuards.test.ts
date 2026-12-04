/**
 * writeChopPattern guards: Pitch Drop / Stretch skipped (option zeroed, one warning) on chip formats and
 * Stretch on Furnace songs, the "No slices" error, the channel-fold warning on a split chop, and the
 * format-limit cancel (throws, nothing written, no undo step, made instruments dropped).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const CTX = 48000;
const format = vi.hoisted(() => ({
  limits: vi.fn((): unknown => null),
  confirm: vi.fn(async (): Promise<boolean> => true),
}));
vi.mock('@utils/audio-context', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getDevilboxAudioContext: () => ({ sampleRate: CTX }),
}));
// The Sampler slice path decodes the source bytes through the engine: hand back the test buffer.
const decoded = vi.hoisted(() => ({ buffer: null as AudioBuffer | null }));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({}, { get: (_, key) => key === 'decodeAudioData' ? async () => decoded.buffer : () => undefined }),
}));
vi.mock('@/lib/formatCompatibility', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getActiveFormatLimits: format.limits,
  checkFormatViolation: format.confirm,
}));

import { useInstrumentStore, useTrackerStore, useFormatStore, useCursorStore } from '@/stores';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { notify } from '@/stores/useNotificationStore';
import { FORMAT_LIMITS } from '@/lib/formatCompatibility';
import { FurnaceDispatchPlatform } from '@/engine/furnace-dispatch/platforms';
import { writeChopPattern } from '@/lib/audio/breakPatternToTracker';
import { DEFAULT_CHOP_OPTIONS, PORTA_DOWN_CODE, TRACKER_SAMPLE_OFFSET, type ChopOptions } from '@/lib/audio/BreakPatternGenerator';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { FurnaceModuleSample } from '@/types/tracker';
import { SLICES, STEP } from './chopFixture';

const LENGTH = 64 * STEP;
const floats = Float32Array.from({ length: LENGTH }, (_, i) => Math.sin(i * 0.05) * 0.8);
const buffer = { numberOfChannels: 1, sampleRate: CTX, length: LENGTH, duration: LENGTH / CTX, getChannelData: () => floats } as unknown as AudioBuffer;
decoded.buffer = buffer;

/** A Sampler holding the break, in a song with no native format loaded. */
const sampler = (): InstrumentConfig => ({
  id: 1, name: 'Break', type: 'sample', synthType: 'Sampler', volume: 0, pan: 0, effects: [],
  sample: { audioBuffer: new ArrayBuffer(LENGTH * 2), url: '', baseNote: 'C4', detune: 0, loop: false,
    loopStart: 0, loopEnd: 0, reverse: false, playbackRate: 1, sampleRate: CTX },
} as unknown as InstrumentConfig);

const tricks: ChopOptions = { ...DEFAULT_CHOP_OPTIONS, bars: 8, sliceMethod: 'instruments', pitchDrop: 1, stretch: 1 };
const start = { patterns: useTrackerStore.getState().patterns, patternOrder: useTrackerStore.getState().patternOrder };
const allCells = () => useTrackerStore.getState().patterns.flatMap((p) => p.channels.flatMap((c) => c.rows));
const lastRegion = () => useTrackerStore.getState().patterns.at(-1)!.chopRegion!;

let warning: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  useTrackerStore.setState(start);
  useHistoryStore.getState().clearHistory();
  useInstrumentStore.setState({ instruments: [sampler()], currentInstrumentId: 1 });
  useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: 0 } }));
  format.limits.mockReturnValue(null);
  format.confirm.mockResolvedValue(true);
  warning = vi.spyOn(notify, 'warning');
});
afterEach(() => {
  vi.restoreAllMocks();
  useFormatStore.setState({ furnaceNative: null, furnaceSamples: null } as never);
});

describe('Pitch Drop and Stretch skipped where they cannot play', () => {
  it('a chip format zeroes both options with one warning each, and writes no 2xx or 9xx cell', async () => {
    const nes = FORMAT_LIMITS.FUR_NES;
    format.limits.mockReturnValue(nes);
    expect(await writeChopPattern(sampler(), buffer, SLICES, tricks)).not.toBeNull();
    expect(warning.mock.calls).toEqual([
      [`Pitch Drop skipped: ${nes.name} may not play 2xx portamento`],
      [`Stretch skipped: ${nes.name} may not play 9xx sample offset`],
    ]);
    expect(lastRegion().options).toMatchObject({ pitchDrop: 0, stretch: 0 });
    expect(allCells().some((c) => c.effTyp === PORTA_DOWN_CODE.mod || c.effTyp === TRACKER_SAMPLE_OFFSET)).toBe(false);
  });

  it('the same options in a plain song keep both tricks and warn nothing', async () => {
    expect(await writeChopPattern(sampler(), buffer, SLICES, tricks)).not.toBeNull();
    expect(warning).not.toHaveBeenCalledWith(expect.stringContaining('skipped'));
    expect(lastRegion().options).toMatchObject({ pitchDrop: 1, stretch: 1 });
    expect(allCells().some((c) => c.effTyp === PORTA_DOWN_CODE.mod)).toBe(true);
  });

  it('a Furnace song zeroes Stretch with one warning', async () => {
    const moduleSample: FurnaceModuleSample = { name: 'Break', data: Int8Array.from({ length: LENGTH }, (_, i) => Math.round(Math.sin(i * 0.05) * 100)),
      rate: CTX, depth: 8, loopStart: -1, loopEnd: -1, loopMode: 0 };
    const voice = { id: 1, name: 'Break', type: 'synth', synthType: 'FurnaceAMIGA', volume: 0, pan: 0, effects: [],
      furnace: { chipType: 4, divInsType: 4, algorithm: 0, feedback: 0, furnaceIndex: 0,
        amiga: { waveLen: 32, initSample: 0, useNoteMap: false, useSample: true, useWave: false, noteMap: [] } } } as unknown as InstrumentConfig;
    useFormatStore.setState({ furnaceSamples: [moduleSample],
      furnaceNative: { chipIds: [FurnaceDispatchPlatform.AMIGA], systemChans: [4], compatFlags: {}, subsongs: [] } } as never);
    useInstrumentStore.setState({ instruments: [voice], currentInstrumentId: 1 });
    expect(await writeChopPattern(voice, buffer, SLICES, { ...tricks, pitchDrop: 0 })).not.toBeNull();
    expect(warning.mock.calls).toEqual([['Stretch skipped: not built for Furnace songs yet']]);
    expect(lastRegion().options.stretch).toBe(0);
  });
});

describe('writeChopPattern errors and warnings', () => {
  it('no slices: throws "No slices to generate from" and writes nothing', async () => {
    await expect(writeChopPattern(sampler(), buffer, [], DEFAULT_CHOP_OPTIONS)).rejects.toThrow('No slices to generate from');
    expect(useTrackerStore.getState().patterns).toBe(start.patterns);
    expect(useHistoryStore.getState().undoStack).toHaveLength(0);
  });

  it('a split chop with one channel left from the cursor warns once and keeps hats and snares on that channel', async () => {
    const channels = start.patterns[0].channels.length;
    useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: channels - 1 } }));
    expect(await writeChopPattern(sampler(), buffer, SLICES, { ...DEFAULT_CHOP_OPTIONS, splitChannels: true })).not.toBeNull();
    expect(warning.mock.calls).toEqual([[`Only 1 channel(s) from the cursor: hats and snares stay on channel ${channels}`]]);
    const region = lastRegion();
    expect(region.channels).toEqual([channels - 1]);
    const classOf = new Map(region.instrumentIds.map((id, i) => [id, region.sliceSnapshot.slices[i].hitClass]));
    const written = useTrackerStore.getState().patterns.slice(-2);
    const lane = written.flatMap((p) => p.channels[channels - 1].rows).filter((r) => r.note > 0 && r.note < 97);
    const classes = new Set(lane.map((r) => classOf.get(r.instrument)));
    expect(classes).toContain('hat');
    expect(classes).toContain('snare');
    for (const p of written) for (const ch of p.channels.slice(0, -1)) expect(ch.rows.every((r) => r.note === 0)).toBe(true);
  });

  for (const [what, limit] of [['pattern count', 'maxPatterns'], ['order length', 'maxPositions']] as const) {
    it(`declining the ${what} limit throws the cancel error, writes nothing, records no undo step, drops made instruments`, async () => {
      const tracker = useTrackerStore.getState();
      format.limits.mockReturnValue({ ...FORMAT_LIMITS.MOD, maxInstruments: 999, maxPatterns: 999, maxPositions: 999,
        [limit]: limit === 'maxPatterns' ? tracker.patterns.length : tracker.patternOrder.length });
      format.confirm.mockResolvedValue(false);
      await expect(writeChopPattern(sampler(), buffer, SLICES, DEFAULT_CHOP_OPTIONS)).rejects.toThrow('Generation cancelled at the song format limit');
      expect(format.confirm).toHaveBeenCalledWith(limit === 'maxPatterns' ? 'patternCount' : 'positionCount', expect.any(String));
      expect(useTrackerStore.getState().patterns).toBe(start.patterns);
      expect(useTrackerStore.getState().patternOrder).toBe(start.patternOrder);
      expect(useInstrumentStore.getState().instruments.map((i) => i.id)).toEqual([1]);
      expect(useHistoryStore.getState().undoStack).toHaveLength(0);
    });
  }
});
