/** One syllable a note, for every speech synth from the same typed words. */
import { describe, expect, it } from 'vitest';
import { CLOSE_MS, SungLine, closeScale, startsWithStop, textSyllables } from '../sungSyllables';
import { isPhonemeNotation, parsePhonemeString } from '../Reciter';
import { textToRonan } from '@engine/v2/ronanText';
import { DEFAULT_SAM, NEW_SAM } from '@typedefs/instrument';
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';

const count = (text: string) => textSyllables(text).length;
const codes = (tokens: ReadonlyArray<{ code: string }> | null | undefined) => tokens?.map((t) => t.code);

describe('the splitter', () => {
  it('starts a syllable at a space, a hyphen and an exclamation mark', () => {
    expect(count('DAISY DAISY GIVE ME YOUR ANSWER DO')).toBe(10);
    expect(count('DAI-SY DAI-SY GIVE ME YOUR AN-SWER DO')).toBe(10);
    expect(count('!DAI !SY')).toBe(2);
  });
  it('holds a syllable for one more note at each underscore', () => {
    expect(textSyllables('DO _ _').map((s) => s.holds)).toEqual([2]);
    expect(textSyllables('DAI-SY_').map((s) => s.holds)).toEqual([0, 1]);
  });
  it('gives V2 Speech the same syllables: one held sound a note', () => {
    for (const text of ['DAISY DAISY GIVE ME YOUR ANSWER DO', 'DAI-SY GIVE ME', 'DO _ _ ME', '!DAI !SY']) {
      const notes = textSyllables(text).reduce((sum, s) => sum + 1 + s.holds, 0);
      expect(textToRonan(text).match(/!/g)?.length, text).toBe(notes);
    }
  });
});

/** SAM's joined sounds UL, UM and UN lost their vowel in the Reciter, so "alone" got one note. Counts: the CMU dictionary. */
describe('every syllable of a word gets its note', () => {
  it.each([
    [2, 'ALONE ALIVE LION IRON NOTHING WANTED MAYBE MARRIAGE CARRIAGE LITTLE COMMON NATIONS HOMELESS NAMELESS MILLION REGION BUTLER DARLING ENDLESS KNOWLEDGE COSMIC DISMISS'],
    [3, 'TOMORROW ANIMALS PERSONAL MARRIAGES NATIONAL OPINION BASICALLY'],
    [4, 'NEVERTHELESS DANDELION ORIGINAL'],
  ] as const)('%i syllables', (syllables, words) => {
    expect(words.split(' ').filter((word) => count(word) !== syllables)).toEqual([]);
  });
  it('reads the joined sounds in phoneme notation as in a word, and the stress stays on the vowel', () => {
    expect(parsePhonemeString('NEYSHUN4Z')).toEqual([['N*', 0], ['EY', 0], ['SH', 0], ['AX', 4], ['N*', 0], ['Z*', 0]].map(([code, stress]) => ({ code, stress })));
    expect(isPhonemeNotation('L*IHTUL')).toBe(true);
  });
  it('gives V2 Speech its own sound for the l of "little", and keeps what follows it', () => {
    expect(textToRonan('LITTLE')).toMatch(/el_$/);
    expect(textToRonan('ANIMALS')).toMatch(/el_[a-z]+ $/);
  });
});

describe('the line that is sung', () => {
  it('holds the open vowel and closes at the key up', () => {
    const line = new SungLine();
    expect(codes(line.strike('GIVE ME', 0)?.tokens)?.at(-1)).toBe('IH');
    expect(codes(line.release(1))).toEqual(['V*']);
    expect(codes(line.strike('GIVE ME', 1.5)?.tokens)).toEqual(['M*', 'IY']);
  });
  it('sings the closing consonants first when the next key joins', () => {
    const line = new SungLine();
    line.strike('GIVE ME', 0);
    expect(line.strike('GIVE ME', 1)).toMatchObject({ joined: true, carry: false });
    line.rewind();
    line.strike('GIVE ME', 2);
    expect(codes(line.strike('GIVE ME', 3)?.tokens)).toEqual(['V*', 'M*', 'IY']);
  });
  it('only changes the pitch on an underscore', () => {
    const line = new SungLine();
    line.strike('DO _', 0);
    expect(line.release(1)).toBeNull();
    expect(line.strike('DO _', 1)).toMatchObject({ carry: true, joined: true });
    expect(line.release(2)).not.toBeNull();
  });
  it('starts again after the last syllable, and at the first after Stop', () => {
    const line = new SungLine();
    const first = codes(line.strike('GIVE ME', 0)?.tokens);
    line.release(0.5); line.strike('GIVE ME', 1); line.release(1.5);
    expect(codes(line.strike('GIVE ME', 2)?.tokens)).toEqual(first);
    line.rewind();
    expect(codes(line.strike('GIVE ME', 3)?.tokens)).toEqual(first);
  });
});

it('shortens closing sounds that would run into the next note, and no others', () => {
  expect(250 * closeScale(250)).toBeCloseTo(CLOSE_MS);
  expect(closeScale(60)).toBe(1);
  expect(closeScale(0)).toBe(1);
});

it('knows a syllable that starts with a silent closure', () => {
  const first = (code: string) => startsWithStop([{ code, stress: 0 }, { code: 'IY', stress: 0 }]);
  for (const code of ['D*', 'G*', 'P*', 'KX', 'CH', 'J*']) expect(first(code), code).toBe(true);
  for (const code of ['S*', 'M*', 'TH', 'DH', 'IY']) expect(first(code), code).toBe(false);
});

it('is off for an instrument that was saved without the switch, and on for a new one', () => {
  expect(DEFAULT_SAM.syllableMode).toBeUndefined();
  expect(NEW_SAM.syllableMode).toBe(true);
  const switches = Object.values(CHIP_SYNTH_DEFS).flatMap((def) => def.parameters.filter((p) => p.key === 'syllable_mode'));
  expect(switches.length, 'every speech chip').toBe(7);
  for (const p of switches) expect(p.default).toBe(0);
});
