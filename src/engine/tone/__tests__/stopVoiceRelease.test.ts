import { describe, it, expect, vi } from 'vitest';
import { stopVoice } from '../ChannelRouting';
import type { VoiceState } from '../ChannelRouting';

const nodes = () => ({ gain: { dispose() {} }, filter: { dispose() {} }, panner: { dispose() {} } });
const nativeOutput = { connect() {}, disconnect() {}, numberOfOutputs: 1 };

describe('stopping a DX7 voice releases the note instead of sending noteOff with the time as the note', () => {
  it('a native synth gets triggerRelease(undefined, time)', () => {
    const triggerRelease = vi.fn();
    const instrument = { output: nativeOutput, name: 'DX7', dispose() {}, triggerRelease };
    stopVoice({ instrument, nodes: nodes() } as unknown as VoiceState, 84.132);
    expect(triggerRelease).toHaveBeenCalledWith(undefined, 84.132);
  });
  it('a stand-in for a monophonic Tone synth gets triggerRelease(time)', () => {
    const triggerRelease = vi.fn();
    stopVoice({ instrument: { kind: 'mono', triggerRelease }, note: 'C4', nodes: nodes() } as unknown as VoiceState, 5.5);
    expect(triggerRelease.mock.calls).toEqual([[5.5]]);
  });
  it('a ChipSynth-like wrapper gets the note it plays, not the time in the note slot', () => {
    const triggerRelease = vi.fn();
    stopVoice({ instrument: { triggerRelease }, note: 'C4', nodes: nodes() } as unknown as VoiceState, 5.5);
    expect(triggerRelease.mock.calls).toEqual([['C4', 5.5]]);
  });
});
