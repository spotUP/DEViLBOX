/**
 * Max Slices (owner 2026-12-04: "protracker for example has a limit of 32 sample slots"): Detect keeps
 * the strongest hits up to the cap, in time order; the automatic cap is the song's free sample slots
 * (sampleSlots.ts, the same count the slice refusal uses); a typed cap wins, and a typed cap above
 * the free slots still meets the refusal when the slices are made.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useInstrumentStore, useFormatStore } from '@/stores';
import { notify } from '@/stores/useNotificationStore';
import { BeatSliceAnalyzer, sliceCap } from '../BeatSliceAnalyzer';
import { sampleSlotRoom } from '@engine/libopenmpt/sampleSlots';
import { exportSliceInstruments } from '@/lib/audio/breakPatternToTracker';
import { DEFAULT_BEAT_SLICE_CONFIG } from '../../../types/beatSlicer';
import type { InstrumentConfig } from '@typedefs/instrument';

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));

const SR = 48000;
const ms = (t: number): number => Math.round((t * SR) / 1000);
const bufferOf = (data: Float32Array) =>
  ({ sampleRate: SR, length: data.length, numberOfChannels: 1, duration: data.length / SR, getChannelData: () => data }) as unknown as AudioBuffer;

/** Decaying noise burst of peak `amp` at `atMs`. */
function hit(d: Float32Array, atMs: number, amp: number): void {
  let s = 12345;
  for (let i = 0; i < ms(150) && ms(atMs) + i < d.length; i++) {
    s = (s * 1664525 + 1013904223) >>> 0;
    d[ms(atMs) + i] += amp * Math.exp(-i / ms(30)) * (s / 2 ** 31 - 1);
  }
}

/** Loud hits at 100, 500, 900 ms; quiet ones (18 dB under) at 300 and 700 ms. */
function mixedBreak(): AudioBuffer {
  const d = new Float32Array(ms(1200));
  for (const t of [100, 500, 900]) hit(d, t, 0.9);
  for (const t of [300, 700]) hit(d, t, 0.11);
  return bufferOf(d);
}

const startsMs = (buffer: AudioBuffer, maxSlices?: number) =>
  new BeatSliceAnalyzer(buffer).analyze({ ...DEFAULT_BEAT_SLICE_CONFIG, maxSlices }).map((s) => Math.round((s.startFrame * 1000) / SR / 10) * 10);

/** A loaded MOD with `used` filled slots of 31; slot 1 holds the break. */
function loadMod(used: number): InstrumentConfig {
  const pcm = () => ({ audioBuffer: new ArrayBuffer(64), url: '', baseNote: 'C4', detune: 0, loop: false,
    loopStart: 0, loopEnd: 0, reverse: false, playbackRate: 1, sampleRate: SR });
  const instruments = Array.from({ length: 31 }, (_, i) => ({
    id: i + 1, name: '', type: 'sample', synthType: 'Sampler', sample: i < used ? pcm() : undefined,
  })) as unknown as InstrumentConfig[];
  useInstrumentStore.setState({ instruments });
  useFormatStore.setState({ libopenmptFileData: new ArrayBuffer(16), songFormat: 'MOD' } as never);
  return instruments[0];
}

afterEach(() => {
  vi.restoreAllMocks();
  useFormatStore.setState({ libopenmptFileData: null, songFormat: null } as never);
});

describe('Beat Slicer Max Slices', () => {
  it('keeps the strongest hits up to the cap, in time order', () => {
    const buffer = mixedBreak();
    expect(startsMs(buffer)).toEqual([0, 100, 300, 500, 700, 900]);
    expect(startsMs(buffer, 4)).toEqual([0, 100, 500, 900]);
  });

  it('a cap above the hit count changes nothing', () => {
    const buffer = mixedBreak();
    expect(startsMs(buffer, 50)).toEqual(startsMs(buffer));
  });

  it('caps the grid division count over the whole sample', () => {
    const buffer = bufferOf(new Float32Array(SR * 4));
    const grid = { ...DEFAULT_BEAT_SLICE_CONFIG, mode: 'grid' as const, gridDivision: 32, snapToZeroCrossing: false };
    expect(new BeatSliceAnalyzer(buffer).analyze(grid, 120)).toHaveLength(64);
    const capped = new BeatSliceAnalyzer(buffer).analyze({ ...grid, maxSlices: 10 }, 120);
    expect(capped).toHaveLength(10);
    expect(capped[capped.length - 1].endFrame).toBe(SR * 4);
  });

  it('automatic default in a MOD with k used slots is 31 - k', () => {
    for (const k of [1, 8, 31]) {
      loadMod(k);
      expect(sampleSlotRoom(useInstrumentStore.getState().instruments)).toEqual({ free: 31 - k, limit: 31 });
    }
    useFormatStore.setState({ libopenmptFileData: null } as never);
    expect(sampleSlotRoom(useInstrumentStore.getState().instruments)).toBeNull();
  });

  it('a typed cap wins over the automatic one; no song limit means no cap', () => {
    expect(sliceCap(40, { free: 23 })).toBe(40);
    expect(sliceCap(undefined, { free: 23 })).toBe(23);
    expect(sliceCap(undefined, null)).toBeUndefined();
  });

  it('a typed cap above the free slots still refuses when the slices are made', async () => {
    const source = loadMod(1);
    const error = vi.spyOn(notify, 'error');
    const room = sampleSlotRoom(useInstrumentStore.getState().instruments);
    const buffer = bufferOf(new Float32Array(SR * 4));
    const slices = new BeatSliceAnalyzer(buffer).analyze(
      { ...DEFAULT_BEAT_SLICE_CONFIG, mode: 'grid', gridDivision: 32, maxSlices: sliceCap(40, room) }, 120);
    expect(slices).toHaveLength(40);
    expect(await exportSliceInstruments(source.id, slices)).toEqual([]);
    expect(error.mock.calls[0][0]).toContain('Not enough empty sample slots: 30 free of 31, 40 needed.');
  });
});
