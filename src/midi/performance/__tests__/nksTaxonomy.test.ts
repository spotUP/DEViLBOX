import { describe, it, expect } from 'vitest';
import {
  SYNTH_TYPE_TO_NKS, getNKSTypeForSynth, isValidNKSCharacter, isValidNKSInstrumentSubType, isValidNKSInstrumentType,
} from '../nksTaxonomy';

describe('NKS taxonomy', () => {
  it('uses only tags Native Instruments accepts, for every synth type', () => {
    const bad = Object.entries(SYNTH_TYPE_TO_NKS).flatMap(([synth, m]) => [
      ...(isValidNKSInstrumentType(m.type) ? [] : [`${synth}: type ${m.type}`]),
      ...(m.subType === undefined || isValidNKSInstrumentSubType(m.type, m.subType) ? [] : [`${synth}: ${m.type} / ${m.subType}`]),
      ...(m.characters ?? []).filter((c) => !isValidNKSCharacter(c)).map((c) => `${synth}: character ${c}`),
    ]);
    expect(bad).toEqual([]);
  });

  it("takes a preset's category for a chip type, never for a synth with its own type", () => {
    expect(getNKSTypeForSynth('Furnace').type).toBe('Synth Misc');
    expect(getNKSTypeForSynth('Furnace', 'Bass').type).toBe('Bass');
    expect(getNKSTypeForSynth('TB303', 'Pad').type).toBe('Bass');
  });
});
