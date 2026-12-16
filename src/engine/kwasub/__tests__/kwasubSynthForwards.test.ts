// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ createGain: () => ({}) }),
  noteToMidi: () => 60,
}));

describe('K-WASUB host forwards', () => {
  it('posts setBpm on a live tempo change and pitchBend on a bend', async () => {
    const { KWasubSynth } = await import('../KWasubSynth');
    const { useTransportStore } = await import('@/stores/useTransportStore');
    vi.spyOn(KWasubSynth.prototype as unknown as { initialize(): Promise<void> }, 'initialize').mockResolvedValue();
    const synth = new KWasubSynth();
    const post = vi.fn();
    Object.assign(synth, { _worklet: { port: { postMessage: post } }, isInitialized: true });

    useTransportStore.getState().setBPM(173);
    expect(post).toHaveBeenCalledWith({ type: 'setBpm', bpm: 173 });

    synth.pitchBend(1);
    expect(post).toHaveBeenCalledWith({ type: 'pitchBend', value: 16383 });
    synth.pitchBend(0);
    expect(post).toHaveBeenCalledWith({ type: 'pitchBend', value: 8192 });

    Object.assign(synth, { _worklet: null });
    synth.dispose();
    post.mockClear();
    useTransportStore.getState().setBPM(140);
    expect(post).not.toHaveBeenCalled();
  });
});
