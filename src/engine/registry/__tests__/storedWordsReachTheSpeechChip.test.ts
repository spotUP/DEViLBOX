/**
 * The words and the vowels of a stored speech instrument reach the chip when the song is loaded.
 * The loader sent numbers only, so every loaded speech line said the default text of its chip.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { applyChipParameters } from '@engine/registry/sdk/mame';
import { HC55516Synth } from '@engine/hc55516/HC55516Synth';
import { MEA8000Synth } from '@engine/mea8000/MEA8000Synth';
import { S14001ASynth } from '@engine/s14001a/S14001ASynth';
import { SP0250Synth } from '@engine/sp0250/SP0250Synth';
import { TMS5220Synth } from '@engine/tms5220/TMS5220Synth';
import { VLM5030Synth } from '@engine/vlm5030/VLM5030Synth';
import { VotraxSynth } from '@engine/votrax/VotraxSynth';
import type { InstrumentConfig } from '@typedefs/instrument';

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

describe('stored words and vowels', () => {
  it.each([
    ['MAMEHC55516', HC55516Synth], ['MAMEMEA8000', MEA8000Synth], ['MAMES14001A', S14001ASynth], ['MAMESP0250', SP0250Synth],
    ['MAMETMS5220', TMS5220Synth], ['MAMEVLM5030', VLM5030Synth], ['MAMEVotrax', VotraxSynth],
  ] as Array<[string, new () => MAMEBaseSynth]>)('%s', (synthType, Synth) => {
    const synth = new Synth();
    applyChipParameters(synth as unknown as Parameters<typeof applyChipParameters>[0], {
      id: 1, name: 'x', type: 'synth', synthType, volume: 0, pan: 0, effects: [],
      parameters: { speechText: 'duty cycle', vowelSequence: 'AA,IY' },
    } as unknown as InstrumentConfig);
    const state = synth as unknown as { _speechText: string; _vowelSequence?: string[]; _presetSequence?: string[] };
    expect(state._speechText).toBe('duty cycle');
    expect(state._vowelSequence ?? state._presetSequence).toEqual(['AA', 'IY']);
  });
});
