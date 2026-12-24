import { describe, it, expect, vi } from 'vitest';

const calls = vi.hoisted(() => ({ playback: [] as number[], synthBus: [] as number[] }));
vi.mock('tone', async (importOriginal) => {
  const actual = await importOriginal<typeof import('tone')>();
  class Node { connect() { return this; } disconnect() { return this; } dispose() { return this; } gain = { value: 1, setValueAtTime() {}, rampTo() {} }; }
  return {
    ...actual, Gain: Node, Panner: Node, Player: Node, ToneAudioNode: Node,
    getTransport: () => ({ bpm: { value: 125 }, loop: false, cancel() {}, stop() {}, position: 0 }),
    getContext: () => ({ rawContext: {}, lookAhead: 0 }), setContext: () => {}, now: () => 0,
  };
});
vi.mock('@engine/StereoSeparationNode', () => ({
  StereoSeparationNode: class { inputTone = { connect() {} }; outputTone = { connect() {}, disconnect() {} }; setSeparation() {} dispose() {} },
}));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    setGlobalPlaybackRate: (r: number) => { calls.playback.push(r); },
    setSynthBusPitchRate: (r: number) => { calls.synthBus.push(r); },
  } as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }),
}));

import * as Tone from 'tone';
import { installPitchStateSync } from '@engine/PatternScheduler';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useTransportStore } from '@stores/useTransportStore';
import { detunedNote } from '@/utils/audio/cyclePitch';

// DEADCTL-UNSETTABLE-STATE: masterTuning was stored and read by nothing.
describe('master tuning', () => {
  it('a stored tuning and a live change retune Tone, the sample rate and the synth bus, on top of the pitch slider', () => {
    useSettingsStore.getState().setMasterTuning(432);
    const uninstall = installPitchStateSync();
    expect(Tone.Frequency('A4').toFrequency()).toBeCloseTo(432, 6);

    useSettingsStore.getState().setMasterTuning(445);
    expect(Tone.Frequency('A4').toFrequency()).toBeCloseTo(445, 6);
    expect(calls.playback.at(-1)).toBeCloseTo(445 / 440, 6);
    expect(calls.synthBus.at(-1)).toBeCloseTo(445 / 440, 6);
    // Tone.Sampler reads Hz against A4 (445 now): an A4 sample must play faster by the tuning.
    expect((detunedNote('A4', 0) as number) / Tone.Frequency('A4').toFrequency()).toBeCloseTo(445 / 440, 6);

    useTransportStore.getState().setGlobalPitch(12);
    expect(calls.playback.at(-1)).toBeCloseTo((2 * 445) / 440, 4);

    useTransportStore.getState().setGlobalPitch(0);
    useSettingsStore.getState().setMasterTuning(440);
    expect(calls.synthBus.at(-1)).toBeCloseTo(1, 6);
    expect(Tone.Frequency('A4').toFrequency()).toBeCloseTo(440, 6);
    uninstall();
  });
});
