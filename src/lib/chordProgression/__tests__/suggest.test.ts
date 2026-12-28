import { describe, expect, it } from 'vitest';
import { suggestNextChords } from '../suggest';
import type { Progression } from '../theory';

describe('suggestNextChords', () => {
  it('empty progression suggests a tonic start', () => {
    const s = suggestNextChords({ keyRoot: 0, scale: 'major', slots: [] });
    expect(s[0].roman).toBe('I');
    expect(s.every((x) => x.reason.length > 0)).toBe(true);
  });

  it('dominant resolves home first in major, with a reason', () => {
    const p: Progression = { keyRoot: 0, scale: 'major', slots: [{ degree: 5, chordType: 'Major', rows: 4 }] };
    const s = suggestNextChords(p);
    expect(s[0]).toMatchObject({ roman: 'I', slot: { degree: 1, chordType: 'Major' } });
    expect(s[0].reason).toMatch(/Authentic cadence/);
    expect(s.map((x) => x.roman)).toContain('vi');
  });

  it('minor uses the minor table and never repeats the current chord', () => {
    const p: Progression = { keyRoot: 9, scale: 'minor', slots: [{ degree: 6, chordType: 'Major', rows: 4 }] };
    expect(suggestNextChords(p)[0].roman).toBe('VII');
    const tonic: Progression = { keyRoot: 9, scale: 'dorian', slots: [{ degree: 1, chordType: 'Minor', rows: 4 }] };
    expect(suggestNextChords(tonic).map((x) => x.roman)).not.toContain('i');
    const flat7: Progression = { keyRoot: 0, scale: 'major', slots: [{ degree: 7, accidental: -1, chordType: 'Major', rows: 4 }] };
    expect(suggestNextChords(flat7)[0].reason).toMatch(/Mixolydian/);
  });
});
