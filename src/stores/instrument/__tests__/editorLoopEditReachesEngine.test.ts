/**
 * The instrument editor sends every edit through updateInstrumentRealtime. A loop switched on or
 * moved in the sample editor must reach the engine's sounding Players (applySampleLoop), or the
 * waveform shows a loop and the keyboard note goes silent after the first pass.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useInstrumentStore } from '@/stores';
import type { InstrumentConfig } from '@typedefs/instrument';

const applied: Array<{ id: number; loop?: boolean; loopStart?: number; loopEnd?: number }> = [];
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    applySampleLoop: (id: number, config: InstrumentConfig) => {
      applied.push({ id, loop: config.sample?.loop, loopStart: config.sample?.loopStart, loopEnd: config.sample?.loopEnd });
      return true;
    },
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

const sample = () => ({ url: 'blob:x', baseNote: 'C4', detune: 0, loop: false, loopStart: 0, loopEnd: 2,
  reverse: false, playbackRate: 1, sampleRate: 8363 });
const stored = () => useInstrumentStore.getState().instruments.find((i) => i.id === 6)!.sample!;

beforeEach(() => {
  applied.length = 0;
  useInstrumentStore.setState({ instruments: [
    { id: 6, name: 'bass', type: 'sample', synthType: 'Sampler', sample: sample() },
  ] as unknown as InstrumentConfig[] });
});

describe('a loop edit from the instrument editor (updateInstrumentRealtime)', () => {
  it('switching the loop on reaches the sounding Players at once', () => {
    useInstrumentStore.getState().updateInstrumentRealtime(6, { sample: { ...stored(), loop: true, loopStart: 1088, loopEnd: 3264 } });
    expect(stored()).toMatchObject({ loop: true, loopStart: 1088, loopEnd: 3264 });
    expect(applied).toEqual([{ id: 6, loop: true, loopStart: 1088, loopEnd: 3264 }]);
  });

  it('moving a loop point and switching the loop off reach them too', () => {
    const { updateInstrumentRealtime } = useInstrumentStore.getState();
    updateInstrumentRealtime(6, { sample: { ...stored(), loop: true, loopStart: 1088, loopEnd: 3264 } });
    updateInstrumentRealtime(6, { sample: { ...stored(), loopStart: 2000 } });
    updateInstrumentRealtime(6, { sample: { ...stored(), loop: false } });
    expect(applied.slice(1)).toEqual([
      { id: 6, loop: true, loopStart: 2000, loopEnd: 3264 },
      { id: 6, loop: false, loopStart: 2000, loopEnd: 3264 },
    ]);
  });

  it('a volume drag stays on the fast path and touches no loop', () => {
    useInstrumentStore.getState().updateInstrumentRealtime(6, { volume: -6 });
    expect(applied).toEqual([]);
  });
});
