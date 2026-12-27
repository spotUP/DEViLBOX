/**
 * finalLengthening.test.ts — phrase-final lengthening (Klatt): the last
 * syllable before a pause or the end of the utterance stretches. Flat rhythm
 * with a hard stop is one of the strongest "machine" tells in the TTS.
 */
import { describe, it, expect } from 'vitest';
import {
  buildFinalLengthening,
  buildFramesFromROMLibrary,
  FINAL_VOWEL_SCALE,
  FINAL_CODA_SCALE,
  applyWordFinalRelease,
} from '../ROMPhonemeExtractor';
import { samToTMS5220, type TMS5220Frame } from '../tms5220PhonemeMap';

const VOWEL: TMS5220Frame = {
  k: [20, 18, 12, 8, 6, 5, 4, 3, 2, 1], energy: 8, pitch: 20, unvoiced: false, durationMs: 25,
};

describe('buildFinalLengthening', () => {
  it('stretches the last vowel and its coda before the end of the utterance', () => {
    // "SEVEN" ≈ S* EH V* IH N* — IH is the final nucleus, N* its coda.
    const scales = buildFinalLengthening(['S*', 'EH', 'V*', 'IH', 'N*']);
    expect(scales).toEqual([1, 1, 1, FINAL_VOWEL_SCALE, FINAL_CODA_SCALE]);
  });

  it('stretches before every pause, not only the utterance end', () => {
    const scales = buildFinalLengthening(['EH', 'N*', ' ', 'EH', 'N*']);
    expect(scales).toEqual([FINAL_VOWEL_SCALE, FINAL_CODA_SCALE, 1, FINAL_VOWEL_SCALE, FINAL_CODA_SCALE]);
  });

  it('leaves a vowel-final word with only the vowel stretched', () => {
    const scales = buildFinalLengthening(['B*', 'IY']);
    expect(scales).toEqual([1, FINAL_VOWEL_SCALE]);
  });

  it('does not scale the pause itself', () => {
    const scales = buildFinalLengthening(['IY', ' ', 'IY']);
    expect(scales[1]).toBe(1);
  });
});

describe('rendered final lengthening', () => {
  it('renders the utterance-final vowel longer than the same vowel mid-utterance', () => {
    const lib = new Map<string, TMS5220Frame[]>();
    // AA is told apart by its K1: the word-final release changes energies.
    const AA_K = [5, ...VOWEL.k.slice(1)];
    lib.set('AA', Array.from({ length: 8 }, (_, i) => ({ ...VOWEL, k: [...AA_K], energy: 7 + (i % 2) })));
    lib.set('EH', Array.from({ length: 8 }, () => ({ ...VOWEL, k: [...VOWEL.k], energy: 14 })));
    // AA mid-utterance vs AA final (EH is a filler so AA isn't always final).
    const frames = buildFramesFromROMLibrary(
      [{ code: 'AA', stress: 0 }, { code: 'EH', stress: 0 }, { code: ' ', stress: 0 },
       { code: 'EH', stress: 0 }, { code: 'AA', stress: 0 }],
      lib,
      () => null,
    );
    const mid = frames.filter(f => f.k[0] === 5).length;
    // The final AA is the tail run.
    let tail = 0;
    for (let i = frames.length - 1; i >= 0 && frames[i].k[0] === 5; i--) tail++;
    const head = mid - tail;
    expect(tail).toBeGreaterThan(head);
  });
});

describe('word-final release', () => {
  // Measured on 128 ROM words (tools/tms5220-audit/textPathAudit.ts --score):
  // recordings fade over their last frames, spliced runs ended at full level.
  const loud = (energy: number, unvoiced = false): TMS5220Frame => ({ ...VOWEL, energy, unvoiced, pitch: unvoiced ? 0 : 17 });
  const library = new Map<string, TMS5220Frame[]>([
    ['IY', Array.from({ length: 12 }, () => loud(12))],
    ['S*', Array.from({ length: 10 }, () => loud(8, true))],
  ]);
  const build = (codes: string[]) =>
    buildFramesFromROMLibrary(codes.map(code => ({ code, stress: 1 })), library, samToTMS5220);

  it('fades a word that ends in a vowel instead of cutting it at full level', () => {
    const energies = build(['S*', 'IY']).map(f => f.energy);
    expect(energies.slice(-3)).toEqual([9, 8, 6]);
  });

  it('holds a final fricative at the recorded level', () => {
    const energies = build(['IY', 'S*']).map(f => f.energy);
    expect(energies.slice(-4)).toEqual([6, 6, 5, 4]);
  });

  it('leaves sounds inside the word alone', () => {
    const frames = build(['S*', 'IY', 'S*']);
    const firstS = frames.slice(0, 5).map(f => f.energy);
    expect(firstS).toEqual([8, 8, 8, 8, 8]);
    expect(Math.max(...frames.filter(f => !f.unvoiced).map(f => f.energy))).toBe(12);
  });

  it('fades before a pause too, and never raises energy or fills silence', () => {
    const energies = build(['IY', ' ', 'IY']).map(f => f.energy);
    const beforePause = energies.slice(0, energies.indexOf(0)).join(',');
    expect(beforePause).toContain('12,9,8,6');
    const closure: TMS5220Frame[] = [loud(0), loud(3), loud(9)];
    expect(applyWordFinalRelease(closure, 'stop').map(f => f.energy)).toEqual([0, 3, 7]);
  });
});
