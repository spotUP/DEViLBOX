/**
 * Owner 2026-12-23: the knobs under the tracker did nothing for samples. Attack, Release and Volume had no way to
 * the note, and Filter / Resonance only moved channel strips that keys and whole-song engines never pass.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const tone = vi.hoisted(() => ({ setInstrumentVolume: vi.fn(), invalidateInstrument: vi.fn() }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => tone }));
vi.mock('@/engine/tone/connectAudio', () => ({ connectAudio: vi.fn() }));
vi.mock('@utils/audio-context', async (original) => ({
  ...await original<object>(),
  getDevilboxAudioContext: () => ({
    currentTime: 0,
    createBiquadFilter: () => {
      const param = () => ({ value: 0, cancelScheduledValues() {}, setTargetAtTime(v: number) { this.value = v; } });
      return { type: '', frequency: param(), Q: param(), connect: vi.fn(), disconnect: vi.fn() };
    },
  }),
}));

import type { InstrumentConfig } from '@/types/instrument';
import { ArtOfNoiseEngine } from '../artofnoise/ArtOfNoiseEngine';
import { getChannelFilterManager } from '../ChannelFilterManager';
import { applyInstrumentOutputLevel } from '../instrumentOutputLevel';
import { connectAudio } from '../tone/connectAudio';
import { sampleFades, setSampleNote } from '../tone/samplePlayerLoop';
import { knobValue, routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { useInstrumentStore } from '@/stores/useInstrumentStore';

const sampler = (over: object = {}) => ({
  id: 1, name: 's', type: 'sample', synthType: 'Sampler', volume: -10, pan: 0, effects: [],
  envelope: { attack: 10, decay: 500, sustain: 0, release: 100 }, ...over,
}) as unknown as InstrumentConfig;
const stored = () => useInstrumentStore.getState().instruments[0];
const player = () => ({ volume: { value: 0 }, fadeIn: 0, fadeOut: 0 });

beforeEach(() => {
  tone.setInstrumentVolume.mockClear();
  tone.invalidateInstrument.mockClear();
  useInstrumentStore.setState({ instruments: [sampler()], currentInstrumentId: 1 });
});

describe('the sample knobs', () => {
  it('leave an untouched sample as it sounded', () => {
    const p = player();
    setSampleNote(p as never, stored(), 1);
    expect(p).toEqual({ volume: { value: 0 }, fadeIn: 0, fadeOut: 0 });
  });

  it('Attack and Release reach the next note and show their value', async () => {
    routeParameterToEngine('sampler.attack', 0.5, 1);
    routeParameterToEngine('sampler.release', 0.1, 1);
    await vi.waitFor(() => expect(sampleFades(stored())).toEqual({ attack: 1, release: 0.5 }));
    const p = player();
    setSampleNote(p as never, stored(), 1);
    expect([p.fadeIn, p.fadeOut]).toEqual([1, 0.5]);
    expect(knobValue('sampler.attack', stored())).toBeCloseTo(0.5, 2);
    expect(tone.invalidateInstrument, 'the sample is not decoded again').not.toHaveBeenCalled();
  });

  it('Volume trims the next note and the one that sounds, in dB', async () => {
    const p = player();
    setSampleNote(p as never, stored(), 0.5);
    routeParameterToEngine('mixer.volume', 40 / 60, 1);
    await vi.waitFor(() => expect(stored().volume).toBeCloseTo(-20, 5));
    expect(tone.setInstrumentVolume).toHaveBeenCalledWith(1, 'Sampler', expect.closeTo(-20, 5));
    applyInstrumentOutputLevel(p, 'Player', stored().volume);
    expect(p.volume.value).toBeCloseTo(-16.02, 1);
    const next = player();
    setSampleNote(next as never, stored(), 1);
    expect(next.volume.value).toBeCloseTo(-10, 5);
  });

  it('Volume reaches Art of Noise as its own 0-64', () => {
    const postMessage = vi.fn();
    const engine = Object.assign(Object.create(ArtOfNoiseEngine.prototype) as ArtOfNoiseEngine, { workletNode: { port: { postMessage } } });
    engine.setInstrumentVolume(3, -6.02);
    expect(postMessage).toHaveBeenCalledWith({ type: 'setInstrumentParam', inst: 2, param: 'volume', value: 32 });
  });

  it('Filter and Resonance act on the whole mix, spliced in once, and stay after a song is unloaded', () => {
    const from = { disconnect: vi.fn() };
    const to = {};
    const filters = getChannelFilterManager();
    filters.setSongPath(from as never, to as never);
    expect(from.disconnect).not.toHaveBeenCalled();
    routeParameterToEngine('mixer.filterPosition', 1, 1);
    routeParameterToEngine('mixer.filterResonance', 0.5, 1);
    expect(from.disconnect).toHaveBeenCalledTimes(1);
    expect(vi.mocked(connectAudio).mock.calls.map(([a, b]) => [a === (from as never), b === (to as never)])).toEqual([[true, false], [false, true]]);
    expect(filters.songFilter()).toEqual({ position: 1, resonance: 0.5 });
    filters.disposeAll();
    expect(filters.songFilter().position).toBe(1);
    filters.resetAll();
    expect(filters.songFilter().position).toBe(0.5);
  });
});
