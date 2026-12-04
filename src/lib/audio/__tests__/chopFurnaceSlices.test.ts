/**
 * Beat Slicer Generate on a Furnace sample voice: each slice is a Furnace instrument of the source's
 * chip and voice type carrying the slice PCM (not a Sampler the chip cannot play), the cells name those
 * ids at C-4 (Furnace plays a sample at its own rate on C-4), a refusal changes nothing, and one undo
 * removes the instruments with the cells.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const CTX = 48000;
vi.mock('@utils/audio-context', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getDevilboxAudioContext: () => ({ sampleRate: CTX }),
}));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));

import { useInstrumentStore, useTrackerStore, useFormatStore, useCursorStore } from '@/stores';
import { FurnaceDispatchPlatform } from '@/engine/furnace-dispatch/platforms';
import { platformHonoursSamplePosition, samplePositionRule } from '@/engine/furnace-dispatch/samplePosition';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { notify } from '@/stores/useNotificationStore';
import { writeChopPattern, exportSliceInstruments, sampleOffsetChopRefusal, sampleOffsetCode } from '@/lib/audio/breakPatternToTracker';
import { DEFAULT_CHOP_OPTIONS } from '@/lib/audio/BreakPatternGenerator';
import { buildFurnaceSlicedInstruments, furnaceSliceCutter } from '@/stores/instrument/sampleOperations';
import { furnaceVoicePcm } from '@/engine/furnace-dispatch/userSampleWav';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { FurnaceModuleSample } from '@/types/tracker';
import { SLICES, STEP } from './chopFixture';

// The chop fixture's slices count at the slicer's decode rate (the context rate); the chip PCM is slower.
const RATE = 16000;
const LENGTH = 64 * STEP;
const floats = Float32Array.from({ length: LENGTH }, (_, i) => Math.sin(i * 0.05) * 0.8);
const buffer = { numberOfChannels: 1, sampleRate: CTX, length: LENGTH, duration: LENGTH / CTX, getChannelData: () => floats } as unknown as AudioBuffer;
const pcm8 = Int8Array.from({ length: Math.ceil(LENGTH * RATE / CTX) }, (_, i) => Math.round(Math.sin(i * 0.15) * 100));
const moduleSample: FurnaceModuleSample = { name: 'Break', data: pcm8, rate: RATE, depth: 8, loopStart: -1, loopEnd: -1, loopMode: 0 };

/** A loaded Furnace song's Amiga voice that plays module sample 0 (no sample of its own). */
const amigaVoice = (): InstrumentConfig => ({
  id: 1, name: 'Break', type: 'synth', synthType: 'FurnaceAMIGA', volume: 0, pan: 0, effects: [],
  furnace: { chipType: 4, divInsType: 4, algorithm: 0, feedback: 0, furnaceIndex: 0,
    amiga: { waveLen: 32, initSample: 0, useNoteMap: false, useSample: true, useWave: false, noteMap: [] } },
} as unknown as InstrumentConfig);

/** XM note number of C-4: tracker C-4 -> MIDI 60 -> Furnace 108, the sample's own rate (furnaceDrumKit NATIVE_FREQ). */
const XM_C4 = 49;

let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  useHistoryStore.getState().clearHistory();
  useFormatStore.setState({ furnaceSamples: [moduleSample] } as never);
  error = vi.spyOn(notify, 'error');
});
afterEach(() => {
  vi.restoreAllMocks();
  useFormatStore.setState({ furnaceSamples: null } as never);
});

describe('Furnace slice instruments', () => {
  it('reads the PCM of a module voice of a sample chip, not only ADPCM-A / ADPCM-B', () => {
    const got = furnaceVoicePcm(amigaVoice().furnace, [moduleSample])!;
    expect(got.rate).toBe(RATE);
    expect(Array.from(got.data.subarray(0, 4))).toEqual(Array.from(pcm8.subarray(0, 4), (v) => v * 256));
  });

  it('a sample-chip slice is a one-sample kit (live synth and .fur export place it); ADPCM-A keeps userSample', () => {
    const pcm = furnaceVoicePcm(amigaVoice().furnace, [moduleSample])!;
    const [amiga] = buildFurnaceSlicedInstruments(amigaVoice(), SLICES.slice(0, 1), [9], pcm, 'Slice', false, CTX);
    expect(amiga.furnace!.userSample).toBeUndefined();
    expect(amiga.furnace!.userSamples).toHaveLength(1);
    expect(amiga.furnace!.amiga).toMatchObject({ initSample: 0, useSample: true, useNoteMap: false });
    expect(amiga.furnace!.furnaceIndex).toBeUndefined();
    const adpcm = { ...amigaVoice(), synthType: 'FurnaceOPNB', furnace: { ...amigaVoice().furnace!, chipType: 9, divInsType: 37 } } as InstrumentConfig;
    const [a] = buildFurnaceSlicedInstruments(adpcm, SLICES.slice(0, 1), [9], pcm, 'Slice', false, CTX);
    expect(a.furnace!.userSample!.data.length).toBeGreaterThan(0);
    expect(a.furnace!.userSamples).toBeUndefined();
    // A slice of a slice: the one-sample kit is sliceable again.
    expect(furnaceVoicePcm(amiga.furnace, null)).toBe(amiga.furnace!.userSamples![0]);
  });

  it('Generate makes Furnace slice instruments with the slice PCM, cells name them at C-4, one undo removes both', async () => {
    const source = amigaVoice();
    useInstrumentStore.setState({ instruments: [source], currentInstrumentId: 1 });
    const patternsBefore = useTrackerStore.getState().patterns;
    const result = await writeChopPattern(source, buffer, SLICES, { ...DEFAULT_CHOP_OPTIONS, sliceMethod: 'instruments' });
    expect(result).not.toBeNull();
    expect(error).not.toHaveBeenCalled();

    const made = useInstrumentStore.getState().instruments.filter((i) => i.id !== 1);
    expect(made.length).toBeGreaterThanOrEqual(SLICES.length);
    const cut = furnaceSliceCutter(furnaceVoicePcm(source.furnace, [moduleSample])!, CTX);
    const forward = made.filter((i) => !i.sample!.reverse);
    expect(forward).toHaveLength(SLICES.length);
    for (const inst of forward) {
      expect(inst.synthType).toBe('FurnaceAMIGA');
      expect(inst.furnace!.divInsType).toBe(4);
      const slice = SLICES.find((s) => s.startFrame === inst.sample!.sliceStart)!;
      expect(Array.from(inst.furnace!.userSamples![0].data)).toEqual(Array.from(cut(slice)));
      expect(inst.furnace!.userSamples![0].rate).toBe(RATE);
    }

    // Every note cell names a made slice instrument and plays C-4.
    const madeIds = new Set(made.map((i) => i.id));
    const cells = useTrackerStore.getState().patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).filter((r) => r.note > 0 && r.note < 97);
    expect(cells.length).toBeGreaterThan(0);
    for (const c of cells) expect(madeIds.has(c.instrument)).toBe(true);
    // Plain hits sit at C-4; fill rolls rise one semitone per hit above it (BreakPatternGenerator.ts:304, :464).
    expect(Math.min(...cells.map((c) => c.note))).toBe(XM_C4);
    expect(cells.filter((c) => c.note === XM_C4).length).toBeGreaterThan(cells.length / 2);

    useTrackerStore.getState().undoEdit();
    expect(useInstrumentStore.getState().instruments.map((i) => i.id)).toEqual([1]);
    expect(useTrackerStore.getState().patterns).toEqual(patternsBefore);
  });

  it('refuses when the ids do not fit: one error with the counts, nothing made, no cells, no undo step', async () => {
    const source = amigaVoice();
    // 127 of 128 ids taken.
    const fillers = Array.from({ length: 126 }, (_, i) => ({ id: i + 2, name: '', type: 'synth', synthType: 'Sampler' })) as unknown as InstrumentConfig[];
    useInstrumentStore.setState({ instruments: [source, ...fillers] });
    const before = useInstrumentStore.getState().instruments;
    const patternsBefore = useTrackerStore.getState().patterns;
    expect(await writeChopPattern(source, buffer, SLICES, { ...DEFAULT_CHOP_OPTIONS, sliceMethod: 'instruments' })).toBeNull();
    expect(error.mock.calls).toEqual([[`Not enough empty instrument slots: 1 free of 128, ${SLICES.length} needed. Nothing was created. Use fewer slices or delete unused instruments.`]]);
    expect(useInstrumentStore.getState().instruments).toEqual(before);
    expect(useTrackerStore.getState().patterns).toBe(patternsBefore);
    expect(useHistoryStore.getState().undoStack).toHaveLength(0);

    expect(await exportSliceInstruments(1, SLICES)).toEqual([]);
    expect(useHistoryStore.getState().undoStack).toHaveLength(0);
  });

  it('Sample offset refuses a Furnace voice outside a Furnace song (tracker 9xx): one error, nothing made, no cells, no undo step', async () => {
    const source = amigaVoice();
    useInstrumentStore.setState({ instruments: [source], currentInstrumentId: 1 });
    const patternsBefore = useTrackerStore.getState().patterns;
    const reason = sampleOffsetChopRefusal(1);
    expect(reason).toMatch(/outside a Furnace song/);
    expect(sampleOffsetCode()).toBe(0x09);
    expect(await writeChopPattern(source, buffer, SLICES, { ...DEFAULT_CHOP_OPTIONS, sliceMethod: 'offset' })).toBeNull();
    expect(error.mock.calls).toEqual([[reason]]);
    expect(useInstrumentStore.getState().instruments.map((i) => i.id)).toEqual([1]);
    expect(useTrackerStore.getState().patterns).toBe(patternsBefore);
    expect(useHistoryStore.getState().undoStack).toHaveLength(0);
    // A Sampler source outside a Furnace song keeps the offset method.
    useInstrumentStore.setState({ instruments: [{ ...source, synthType: 'Sampler', furnace: undefined } as InstrumentConfig] });
    expect(sampleOffsetChopRefusal(1)).toBeNull();
  });

  describe('Sample offset in a Furnace song', () => {
    /** A loaded Furnace song of one chip per entry; the cursor sits on song channel 0. */
    const loadSong = (chips: [platform: number, channels: number][], compatFlags: Record<string, unknown> = {}) => {
      useFormatStore.setState({ furnaceNative: { chipIds: chips.map(([p]) => p), systemChans: chips.map(([, n]) => n), compatFlags, subsongs: [] } } as never);
      useInstrumentStore.setState({ instruments: [amigaVoice()], currentInstrumentId: 1 });
      useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: 0 } }));
    };
    afterEach(() => useFormatStore.setState({ furnaceNative: null } as never));

    it('runs on a chip that honours the sample position effect, with the code the compat flag picks', () => {
      loadSong([[FurnaceDispatchPlatform.AMIGA, 4]]);
      expect(sampleOffsetChopRefusal(1, 3)).toBeNull();
      expect(sampleOffsetCode()).toBe(0x91);
      loadSong([[FurnaceDispatchPlatform.AMIGA, 4]], { oldSampleOffset: true });
      expect(sampleOffsetCode()).toBe(0x90);
    });

    it('refuses a chip without the effect, by channel and chip name, and writes nothing', async () => {
      loadSong([[FurnaceDispatchPlatform.YM2610, 14]]);
      const patternsBefore = useTrackerStore.getState().patterns;
      const reason = sampleOffsetChopRefusal(1);
      expect(reason).toBe('Sample offset does not work on channel 1: its chip (YM2610) has no sample position effect. Use Separate instruments.');
      expect(await writeChopPattern(amigaVoice(), buffer, SLICES, { ...DEFAULT_CHOP_OPTIONS, sliceMethod: 'offset' })).toBeNull();
      expect(error.mock.calls).toEqual([[reason]]);
      expect(useTrackerStore.getState().patterns).toBe(patternsBefore);
    });

    it('checks every lane of a split chop: a supported cursor channel next to an unsupported chip refuses', () => {
      loadSong([[FurnaceDispatchPlatform.AMIGA, 1], [FurnaceDispatchPlatform.YM2610, 14]]);
      expect(sampleOffsetChopRefusal(1)).toBeNull();
      expect(sampleOffsetChopRefusal(1, 3)).toMatch(/channel 2: its chip \(YM2610\)/);
    });

    it('refuses a break that is no Furnace sample voice', () => {
      loadSong([[FurnaceDispatchPlatform.AMIGA, 4]]);
      useInstrumentStore.setState({ instruments: [{ ...amigaVoice(), synthType: 'Sampler', furnace: undefined } as InstrumentConfig] });
      expect(sampleOffsetChopRefusal(1)).toMatch(/needs a Furnace sample voice/);
    });

    it('refuses a channel of a supported chip that plays no sample position, by channel and chip name', () => {
      loadSong([[FurnaceDispatchPlatform.NES, 5]]);
      expect(sampleOffsetChopRefusal(1)).toBe('Sample offset does not work on channel 1: its chip (NES) plays a sample position only on its sample channels, not this one. Use Separate instruments.');
      useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: 4 } }));
      expect(sampleOffsetChopRefusal(1)).toBeNull();
      // Genesis: FM channels 0-4 refuse, the DAC channel 5 plays; a second chip's channels count from its own 0.
      loadSong([[FurnaceDispatchPlatform.AMIGA, 4], [FurnaceDispatchPlatform.GENESIS, 10]]);
      useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: 8 } }));
      expect(sampleOffsetChopRefusal(1)).toMatch(/channel 9: its chip \(GENESIS\) plays a sample position only/);
      useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: 9 } }));
      expect(sampleOffsetChopRefusal(1)).toBeNull();
    });

    it('refuses a split chop whose lanes count the position in different units', () => {
      loadSong([[FurnaceDispatchPlatform.AMIGA, 1], [FurnaceDispatchPlatform.C140, 24]]);
      expect(sampleOffsetChopRefusal(1, 2)).toMatch(/different units/);
    });

    it('refuses a voice the instrument keeps out of the chip\'s sample mode, by channel, chip and reason', () => {
      const P = FurnaceDispatchPlatform;
      /** The break as a placed user sample (a Furnace sample voice) with the instrument's mode fields. */
      const voice = (divInsType: number, useSample: boolean, useWave = false) => useInstrumentStore.setState({ instruments: [{ ...amigaVoice(),
        furnace: { ...amigaVoice().furnace!, divInsType, userSample: {} as never, amiga: { ...amigaVoice().furnace!.amiga!, useSample, useWave } } }] });
      loadSong([[P.AY8910, 3]]);
      voice(6, false); // DIV_INS_AY, Use Sample off: ay.cpp:687 plays a tone
      expect(sampleOffsetChopRefusal(1)).toBe('Sample offset does not work on channel 1: its chip (AY) plays the voice as a tone, not a sample: its Use Sample is off. Use Separate instruments.');
      voice(6, true);
      expect(sampleOffsetChopRefusal(1)).toBeNull();
      voice(4, false); // DIV_INS_AMIGA is a sample instrument without the flag
      expect(sampleOffsetChopRefusal(1)).toBeNull();
      // NDS: channels 0-7 always play PCM (nds.cpp:312), 8-15 only a sample instrument.
      loadSong([[P.NDS, 16]]);
      voice(59, false); // DIV_INS_NDS
      expect(sampleOffsetChopRefusal(1)).toBeNull();
      useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: 8 } }));
      expect(sampleOffsetChopRefusal(1)).toMatch(/channel 9: its chip \(NDS\) plays the voice as a tone/);
      // Amiga: Use Wavetable wins over the sample (amiga.cpp:622).
      loadSong([[P.AMIGA, 4]]);
      voice(4, true, true);
      expect(sampleOffsetChopRefusal(1)).toBe('Sample offset does not work on channel 1: its chip (AMIGA) plays the voice as a wavetable, not a sample: its Use Wavetable is on. Use Separate instruments.');
    });

    it('reads each chip\'s position unit: C140 half frames, Supervision 4-bit bytes, NES DPCM 64-byte steps', () => {
      const P = FurnaceDispatchPlatform;
      expect(samplePositionRule(P.AMIGA, 3)).toEqual({ unitsPerFrame: 1, gridSteps: 1 });
      expect(samplePositionRule(P.C140, 0)).toEqual({ unitsPerFrame: 2, gridSteps: 1 });
      expect(samplePositionRule(P.C219, 0)).toEqual({ unitsPerFrame: 1, gridSteps: 1 });
      expect(samplePositionRule(P.SUPERVISION, 2)).toEqual({ unitsPerFrame: 0.5, gridSteps: 1 });
      expect(samplePositionRule(P.SUPERVISION, 0)).toBeNull();
      expect(samplePositionRule(P.NES, 4)).toEqual({ unitsPerFrame: 1, gridSteps: 2 });
      expect(samplePositionRule(P.QSOUND, 15)).not.toBeNull();
      expect(samplePositionRule(P.QSOUND, 16)).toBeNull();
      expect(samplePositionRule(P.YM2610, 0)).toBeNull();
    });

    it('lists exactly the 38 platform ids of the 29 chip sources that handle DIV_CMD_SAMPLE_POS', () => {
      const ids: number[] = Object.values(FurnaceDispatchPlatform);
      expect(new Set(ids.filter(platformHonoursSamplePosition)).size).toBe(38);
      expect(platformHonoursSamplePosition(FurnaceDispatchPlatform.YM2610)).toBe(false);
      expect(platformHonoursSamplePosition(FurnaceDispatchPlatform.YM2610B)).toBe(false);
    });
  });
});
