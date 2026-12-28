import { describe, expect, it } from 'vitest';
import { voiceMovement, voiceProgression, type Progression } from '../theory';

describe('voiceProgression', () => {
  it('picks the inversion with the least movement from the previous chord', () => {
    const p: Progression = { keyRoot: 0, scale: 'major', slots: [
      { degree: 1, chordType: 'Major', rows: 4 }, { degree: 5, chordType: 'Major', rows: 4 },
    ] };
    const [c, g] = voiceProgression(p);
    expect(c.notes).toEqual([49, 53, 56]); // C-4 E-4 G-4
    expect(g.notes).toEqual([48, 51, 56]); // B-3 D-4 G-4: 3 semitones moved
    expect(voiceMovement(c.notes, g.notes)).toBe(3);
    expect(g.label).toBe('G');
  });

  it('a per-slot inversion or octave override wins over voice leading', () => {
    const p: Progression = { keyRoot: 0, scale: 'major', slots: [
      { degree: 1, chordType: 'Major', rows: 4 },
      { degree: 5, chordType: 'Major', rows: 4, inversion: 0 },
      { degree: 5, chordType: 'Major', rows: 4, octave: 3, inversion: 1 },
    ] };
    const [, g, gLow] = voiceProgression(p);
    expect(g.notes).toEqual([56, 60, 63]); // G-4 root position
    expect(gLow.notes).toEqual([48, 51, 56]); // B-3 D-4 G-4 from the octave-3 root
  });
});
