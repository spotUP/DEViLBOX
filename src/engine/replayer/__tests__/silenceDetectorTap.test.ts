/**
 * A disposed SilenceDetector left its tap on the engine output: the output
 * node kept an edge to the detector's AnalyserNode, so after ~30 song loads
 * 19 analysers were still alive.
 */
import { describe, it, expect, vi } from 'vitest';
import { SilenceDetector } from '../SilenceDetector';

function fakeContext() {
  const analyser = { fftSize: 0, context: { state: 'running' }, disconnect() {}, getFloatTimeDomainData() {} };
  return { analyser, ctx: { createAnalyser: () => analyser, sampleRate: 44100 } as unknown as AudioContext };
}

describe('SilenceDetector', () => {
  it('disposing a detector removes the tap from the engine output', () => {
    const edges = new Set<unknown>();
    const source = {
      connect: (n: unknown) => { edges.add(n); },
      disconnect: (n: unknown) => { edges.delete(n); },
    } as unknown as AudioNode;
    const gain = { context: { currentTime: 0 }, gain: { value: 1 } } as unknown as GainNode;

    for (let i = 0; i < 5; i++) {
      const { ctx } = fakeContext();
      const d = new SilenceDetector(ctx);
      d.start(source, gain, () => {});
      d.dispose();
    }
    expect(edges.size).toBe(0);
  });

  it('keeps a song playing while its channels are routed to effect slots', () => {
    vi.useFakeTimers();
    try {
      // The song is heard on the main output, then every channel moves to an
      // effect slot: the main output goes silent, output 1 carries the song.
      const taps = new Set<number>();
      let mainPlays = true;
      const analyser = {
        fftSize: 0, context: { state: 'running' }, disconnect() {},
        getFloatTimeDomainData(buf: Float32Array) { buf.fill(mainPlays || taps.has(1) ? 0.1 : 0); },
      };
      const ctx = { createAnalyser: () => analyser, sampleRate: 44100 } as unknown as AudioContext;
      const source = { connect() {}, disconnect() {} } as unknown as AudioNode;
      const worklet = {
        numberOfOutputs: 9,
        connect: (_n: unknown, out: number) => { taps.add(out); },
        disconnect: (_n: unknown, out: number) => { taps.delete(out); },
      } as unknown as AudioNode;
      const gain = { context: { currentTime: 0 }, gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} } } as unknown as GainNode;
      const onSilence = vi.fn();
      const d = new SilenceDetector(ctx);
      d.start(source, gain, onSilence, undefined, worklet);
      vi.advanceTimersByTime(1_000);
      mainPlays = false;
      vi.advanceTimersByTime(20_000);
      expect(onSilence).not.toHaveBeenCalled();
      d.dispose();
      expect(taps.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
