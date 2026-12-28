import { describe, expect, it } from 'vitest';
import { PROGRESSION_PRESETS, presetStyles, presetToProgression } from '../presets';
import { slotLabel, slotRoman, voiceProgression } from '../theory';

const labels = (id: string, keyRoot: number) => {
  const preset = PROGRESSION_PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(id);
  const prog = presetToProgression(preset, keyRoot, 16);
  return prog.slots.map((s) => slotLabel(prog, s));
};

describe('presets', () => {
  it('resolve to chords in the chosen key', () => {
    expect(labels('pop-axis', 0)).toEqual(['C', 'G', 'Am', 'F']);
    expect(labels('pop-axis', 7)).toEqual(['G', 'D', 'Em', 'C']);
    expect(labels('pop-andalusian', 9)).toEqual(['Am', 'G', 'F', 'E']);
    expect(labels('chip-mario-cadence', 0)).toEqual(['C', 'G#', 'A#', 'C']);
    expect(labels('jazz-two-five-one', 0)).toEqual(['Dm7', 'G7', 'Cmaj7', 'Cmaj7']);
    expect(labels('jazz-minor-two-five', 0)).toEqual(['Ddim', 'G7', 'Cm', 'Cm']);
    expect(labels('edm-phrygian', 4)).toEqual(['Em', 'F', 'Em', 'F']);
    expect(labels('metal-phrygian', 4)).toEqual(['E5', 'F5', 'E5', 'F5']);
    expect(labels('classical-circle-minor', 9)).toEqual(['Am', 'Dm', 'G', 'C', 'F', 'Bdim', 'E', 'Am']);
    expect(labels('synth-suspended-pad', 0)).toEqual(['Csus2', 'Csus2', 'Fsus2', 'Gsus4']);
  });

  it('every preset parses, voices and round-trips its numerals; every style has 5+', () => {
    for (const preset of PROGRESSION_PRESETS) {
      const prog = presetToProgression(preset, 2, 8);
      expect(voiceProgression(prog)).toHaveLength(prog.slots.length);
      expect(prog.slots.map(slotRoman).join(' ')).toBe(preset.numerals);
    }
    for (const style of presetStyles()) {
      expect(PROGRESSION_PRESETS.filter((p) => p.style === style).length).toBeGreaterThanOrEqual(5);
    }
    expect(presetStyles().length).toBeGreaterThanOrEqual(20);
    expect(new Set(PROGRESSION_PRESETS.map((p) => p.id)).size).toBe(PROGRESSION_PRESETS.length);
    for (const p of PROGRESSION_PRESETS) expect(p.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});
