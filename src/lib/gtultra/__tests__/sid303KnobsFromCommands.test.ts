import { describe, expect, it } from 'vitest';
import { DEFAULT_SID303, sid303KnobRows, sid303KnobsFromCommands, type Sid303Config } from '../sid303';
import { DEFAULT_DEVILFISH } from '../sid303DevilFish';

// The panel shows command B values as knobs: those knobs must compile back to the same knob snapshot.
describe('sid303KnobsFromCommands', () => {
  const target: Sid303Config = { ...DEFAULT_SID303, flat: true, cutoff: 120 / 255, resonance: 0.4, envMod: 0.8, accent: 0.6, decay: 0.7,
    devilFish: { ...DEFAULT_DEVILFISH, accentDecay: 0.5, filterFm: 0.3 } };
  it('turns a knob snapshot into knobs that play the same snapshot', () => {
    const want = sid303KnobRows(target)!.right.slice(0, 9);
    const shown = sid303KnobsFromCommands({ ...DEFAULT_SID303, flat: true, devilFish: { ...DEFAULT_DEVILFISH } }, want);
    expect(sid303KnobRows(shown)!.right.slice(0, 9)).toEqual(want);
  });
  it('keeps the set\'s own knobs where the command holds none', () => {
    const own = { ...target };
    expect(sid303KnobsFromCommands(own, [-1, -1, -1, -1, -1, -1, -1, -1, -1])).toEqual(own);
  });
});
