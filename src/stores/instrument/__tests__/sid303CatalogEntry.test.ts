import { describe, it, expect } from 'vitest';
import { buildInstrumentConfig } from '@stores/useInstrumentStore';
import { applySynthTypeDefaults } from '../synthTypeDefaults';
import { SYNTH_INFO, catalogKeyMatches, getInstrumentSynthInfo } from '@constants/synthCategories';
import type { SynthType } from '@typedefs/instrument';

describe('SID 303 synth browser entry', () => {
  it('is in the catalogue on the GT Ultra engine', () => {
    expect(SYNTH_INFO.Sid303?.name).toBe('SID 303');
    expect(SYNTH_INFO.Sid303?.type).toBe('GTUltraSynth');
  });

  it('creates a GT Ultra instrument that carries the SID 303 knobs', () => {
    const inst = buildInstrumentConfig(1, { name: 'x', type: 'synth', synthType: 'Sid303' as SynthType, effects: [], volume: -12, pan: 0 });
    applySynthTypeDefaults(inst, 'Sid303' as SynthType, false);
    expect(inst.synthType).toBe('GTUltraSynth');
    expect(inst.gtUltra?.sid303).toEqual({ flat: true });
    expect(inst.gtUltra?.ad).toBeDefined();
    expect(catalogKeyMatches('Sid303' as SynthType, inst)).toBe(true);
    expect(getInstrumentSynthInfo(inst).name).toBe('SID 303');
    expect(catalogKeyMatches('Sid303' as SynthType, { synthType: 'GTUltraSynth', gtUltra: { ...inst.gtUltra!, sid303: undefined } })).toBe(false);
  });
});
