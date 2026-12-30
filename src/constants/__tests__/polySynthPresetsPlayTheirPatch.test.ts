/**
 * Every PolySynth preset played the same plain saw: its patch lay only inside `polySynth`, which neither the engine nor
 * the panel reads. The options the engine builds the voice from are checked.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
import * as factory from '@/constants/factoryPresets';
import { MASTER_PRESETS } from '@/constants/masterPresets';
import { POLYSYNTH_PRESETS } from '@/constants/synthPresets/polySynth';
import { synthPresetToInstrumentFields } from '@/components/drumpad/utils/presetLoader';
import { toneVoiceOptions, toneVoiceTypeOf } from '@engine/tone/toneSynthKnobs';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import type { InstrumentConfig, PolySynthConfig } from '@typedefs/instrument';

type VoiceOptions = { envelope: { attack: number; decay: number; sustain: number; release: number } };
const voiceOf = (config: Partial<InstrumentConfig>) => {
  const full = { effects: [], volume: -10, pan: 0, ...config, synthType: 'PolySynth' } as unknown as InstrumentConfig;
  return toneVoiceOptions(toneVoiceTypeOf(full), full) as unknown as VoiceOptions;
};
const seconds = ({ envelope: e }: Pick<PolySynthConfig, 'envelope'>) =>
  ({ attack: e.attack / 1000, decay: e.decay / 1000, sustain: e.sustain / 100, release: e.release / 1000 });

const factoryPolys = [...new Set(Object.values(factory).filter(Array.isArray).flat())]
  .filter((p): p is InstrumentConfig => (p as InstrumentConfig)?.synthType === 'PolySynth');

describe('PolySynth presets', () => {
  it('the factory presets play their own envelope, oscillator and filter', () => {
    expect(factoryPolys.map((p) => p.name)).toEqual(expect.arrayContaining(['Poly Brass', 'Poly Soft Strings']));
    for (const preset of factoryPolys) {
      const { envelope, oscillator, filter } = preset.polySynth!;
      expect(voiceOf(preset).envelope, preset.name).toMatchObject(seconds({ envelope }));
      expect({ oscillator: preset.oscillator, filter: preset.filter }, preset.name).toEqual({ oscillator, filter }); // no filter in the patch: none on the instrument
    }
  });

  it('the master presets play their own envelope', () => {
    const polys = MASTER_PRESETS.flatMap((p) => p.instruments ?? []).filter((i) => i.synthType === 'PolySynth');
    expect(polys.map((i) => i.name)).toContain('Chord Stab');
    for (const i of polys) expect(voiceOf(i).envelope, i.name).toMatchObject(seconds({ envelope: i.polySynth!.envelope }));
  });

  it.each(POLYSYNTH_PRESETS.map((p) => [p.name, p] as const))('%s plays its own envelope and oscillator', (_name, preset) => {
    const patch = preset.config as Partial<PolySynthConfig>;
    const fields = synthPresetToInstrumentFields('PolySynth', preset.config);
    expect(voiceOf(fields).envelope).toMatchObject(seconds({ envelope: patch.envelope! }));
    expect(fields.oscillator).toEqual(patch.oscillator);
  });

  it('a stored song keeps its sound: values only inside polySynth still do not count', () => {
    const shadow = { voiceCount: 8, voiceType: 'Synth', envelope: { attack: 900, decay: 900, sustain: 9, release: 900 } } as unknown as PolySynthConfig;
    expect(voiceOf({ polySynth: shadow })).toEqual(voiceOf({ polySynth: { voiceCount: 8, voiceType: 'Synth' } as PolySynthConfig }));
  });

  it('a sampler turned into a PolySynth plays the new envelope', () => {
    const store = useInstrumentStore.getState();
    const id = store.createInstrument({ name: 'S', type: 'sample', synthType: 'Sampler', envelope: { attack: 1, decay: 2, sustain: 3, release: 4 }, sample: { url: 'x', baseNote: 'C4' } } as unknown as Partial<InstrumentConfig>);
    store.transformInstrument(id, 'PolySynth', 'default');
    const made = useInstrumentStore.getState().instruments.find((i) => i.id === id)!;
    expect(made.envelope).toEqual(made.polySynth!.envelope);
  });
});
