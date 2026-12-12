/**
 * After the Sample Editor applies an enhance to a MOD-style instrument (sample.url set, no loop write), the
 * editor's sample url is the enhanced one, so its waveform gets the kept original to draw over it. Before
 * the fix sample.url kept the pre-enhance url: the editor reloaded the old wave and drew no original.
 */
import { describe, it, expect, vi } from 'vitest';
import type { SampleConfig } from '@typedefs/instrument';
import { sampleAfterReplace } from '@utils/audio/sampleLoopView';

vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
vi.mock('@utils/audio/NeuralEnhancerWorker', () => ({ runNeuralEnhancement: async () => ({}) }));
vi.mock('@engine/uade/UADEEngine', () => ({ UADEEngine: { hasInstance: () => false } }));

import { useEnhanceAllSamplesStore, rememberEnhanceOriginal, enhanceOriginalFor } from '@/lib/audio/enhanceAllSamples';

const original = { numberOfChannels: 1, sampleRate: 8363, length: 4, duration: 4 / 8363 } as unknown as AudioBuffer;
const modSample: SampleConfig = {
  url: 'data:old', baseNote: 'C4', detune: 0, loop: false, loopStart: 0, loopEnd: 0, reverse: false, playbackRate: 1, sampleRate: 8363,
};
// SampleEditor's own url rule: sample.url wins over parameters.sampleUrl.
const editorUrl = (sample: SampleConfig | undefined, paramsUrl: string) => sample?.url || paramsUrl;

describe('enhance overlay after apply', () => {
  it('gives the editor view the original once a single-sample enhance is applied, and drops it on the next replacement', () => {
    useEnhanceAllSamplesStore.getState().resetForNewSong();
    const enhanced = sampleAfterReplace(modSample, 'data:enh', null);
    rememberEnhanceOriginal(1, 'data:enh', original);
    expect(enhanced?.url).toBe('data:enh');
    expect(enhanced?.sampleRate).toBe(8363); // loop/pitch frames still count at the MOD rate
    expect(enhanceOriginalFor(useEnhanceAllSamplesStore.getState().compare, 1, editorUrl(enhanced, 'data:enh'))).toBe(original);

    const filtered = sampleAfterReplace(enhanced, 'data:filtered', null);
    expect(enhanceOriginalFor(useEnhanceAllSamplesStore.getState().compare, 1, editorUrl(filtered, 'data:filtered'))).toBeNull();
  });

  it('creates no sample record for an instrument that has none and gets no loop', () => {
    expect(sampleAfterReplace(undefined, 'data:enh', null)).toBeUndefined();
    expect(sampleAfterReplace(undefined, 'data:enh', { loop: true })?.url).toBe('data:enh');
  });
});
