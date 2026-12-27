/**
 * voicedConsonantNoise.test.ts — typed words keep the noise frame the toy's
 * recordings give d, g, j, final z and v, and zh. Before, all of them were
 * built fully voiced and read as short vowels.
 */
import { describe, it, expect } from 'vitest';
import { buildFramesFromROMLibrary } from '../ROMPhonemeExtractor';
import { samToTMS5220, type TMS5220Frame } from '../tms5220PhonemeMap';
import { AUTHENTIC_PHONEMES } from '../../../generated/tms5220Phonemes';

const library = new Map(Object.entries(AUTHENTIC_PHONEMES));
const build = (...codes: string[]): TMS5220Frame[] =>
  buildFramesFromROMLibrary(codes.map(code => ({ code, stress: 0 })), library, samToTMS5220);
/** Frames as the audit tools print them: energy hex + v (voiced) / u (noise) / _ (silent). */
const line = (frames: TMS5220Frame[]): string =>
  frames.map(f => (f.energy === 0 ? '_' : f.energy.toString(16) + (f.unvoiced ? 'u' : 'v'))).join(' ');
const noiseFrames = (frames: TMS5220Frame[]): TMS5220Frame[] => frames.filter(f => f.unvoiced && f.energy > 0);

describe('voiced consonants in built words carry the noise frame of the recordings', () => {
  it('a word that starts with d is murmur then one noise burst, as DOZEN is', () => {
    const frames = build('D*', 'AA');
    expect(line(frames.slice(0, 3))).toMatch(/^[1-5]v [1-5]v [6-9]u$/);
    expect(noiseFrames(frames)).toHaveLength(1);
    expect(frames[2].pitch).toBe(0);
    // The murmur is d's own closure frame, not the b's.
    expect(frames.slice(0, 2).map(f => f.k)).toEqual([library.get('D*')![0].k, library.get('D*')![0].k]);
  });

  it('a word that starts with g is murmur then one noise burst, as GUIDE is', () => {
    expect(line(build('G*', 'AA').slice(0, 3))).toMatch(/^[1-5]v [1-5]v [6-9]u$/);
  });

  it('j before a vowel is two noise frames, and a final j is all noise', () => {
    expect(noiseFrames(build('J*', 'AA'))).toHaveLength(2);
    const final = build('AA', 'J*');
    expect(noiseFrames(final).length).toBeGreaterThanOrEqual(4);
    expect(final[final.length - 1].unvoiced).toBe(true);
  });

  it('a final z and a final v end in weak noise', () => {
    for (const [code, count, ceiling] of [['Z*', 3, 5], ['V*', 2, 3]] as const) {
      const tail = build('AA', code).slice(-count);
      expect(tail.every(f => f.unvoiced && f.pitch === 0 && f.energy > 0 && f.energy <= ceiling)).toBe(true);
    }
  });

  it('zh opens with one noise frame, as MEASURE does', () => {
    const frames = build('AA', 'ZH', 'AA');
    // The splice bridge in front of it may add a second, weaker one.
    expect(line(frames)).toMatch(/v( [1-8]u)? 9u [a-e]v/);
    expect(noiseFrames(frames).length).toBeLessThanOrEqual(2);
  });

  it('leaves alone what the recordings speak voiced: d, z, v inside a word, b, dh, final d', () => {
    for (const codes of [['AA', 'D*', 'AA'], ['AA', 'Z*', 'AA'], ['AA', 'V*', 'AA'], ['B*', 'AA'], ['DH', 'AA'], ['AA', 'D*']]) {
      expect(noiseFrames(build(...codes)), codes.join(' ')).toHaveLength(0);
    }
  });

  it('changes nothing when the library lacks the voiceless partner', () => {
    const bare = new Map(library);
    for (const code of ['T*', 'K*', 'S*', 'F*', 'SH']) bare.delete(code);
    const frames = buildFramesFromROMLibrary(
      ['D*', 'AA', 'Z*'].map(code => ({ code, stress: 0 })), bare, samToTMS5220);
    expect(noiseFrames(frames)).toHaveLength(0);
  });
});
