/** The Sfizz sustain pedal switch stores true/false and the oversampling list stores text; both edits were dropped. */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ createGain: () => ({ connect: () => {}, disconnect: () => {}, gain: { value: 1 } }) }),
  noteToMidi: () => 60,
}));

import { SfizzSynthEngine, SfizzSynthImpl } from '@/engine/sfizz/SfizzSynth';
import type { SfizzConfig } from '@/engine/sfizz/SfizzSynth';

describe('Sfizz panel switches', () => {
  it('sustain pedal and oversampling edits reach the engine', () => {
    vi.spyOn(SfizzSynthEngine.prototype as unknown as { initialize: () => Promise<void> }, 'initialize').mockResolvedValue(undefined);
    const synth = new SfizzSynthImpl();
    const postMessage = vi.fn();
    Object.assign(synth, { isInitialized: true, _worklet: { port: { postMessage } } });

    synth.applyConfig({ sustainPedal: true, oversampling: '2' } as unknown as Partial<SfizzConfig>);
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'cc', cc: 64, value: 1 }));
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'setOversampling', value: 2 }));

    synth.applyConfig({ sustainPedal: false } as unknown as Partial<SfizzConfig>);
    expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ cc: 64, value: 0 }));
  });
});
