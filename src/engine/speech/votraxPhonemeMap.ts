/**
 * Votrax SC-01 Phoneme codes (64 phonemes)
 * Defined here (not in VotraxSynth.ts) to avoid circular imports.
 */
export const VotraxPhoneme = {
  EH3: 0, EH2: 1, EH1: 2, PA0: 3, DT: 4, A2: 5, A1: 6, ZH: 7,
  AH2: 8, I3: 9, I2: 10, I1: 11, M: 12, N: 13, B: 14, V: 15,
  CH: 16, SH: 17, Z: 18, AW1: 19, NG: 20, AH1: 21, OO1: 22, OO: 23,
  L: 24, K: 25, J: 26, H: 27, G: 28, F: 29, D: 30, S: 31,
  A: 32, AY: 33, Y1: 34, UH3: 35, AH: 36, P: 37, O: 38, I: 39,
  U: 40, Y: 41, T: 42, R: 43, E: 44, W: 45, AE: 46, AE1: 47,
  AW2: 48, UH2: 49, UH1: 50, UH: 51, O2: 52, O1: 53, IU: 54, U1: 55,
  THV: 56, TH: 57, ER: 58, EH: 59, E1: 60, AW: 61, PA1: 62, STOP: 63,
} as const;

/**
 * Maps SAM phoneme codes to Votrax SC-01 allophone sequences.
 *
 * Each SAM phoneme maps to one or more Votrax phoneme codes.
 * Diphthongs (AY, OW, etc.) require multiple allophones played in sequence.
 * The phones are chosen by the example words of the SC-01 data sheet, not by their
 * names: phone A is the vowel of "day", AH that of "mop", AY only the end of "day".
 */
export interface VotraxFrame {
  phone: number;      // Votrax allophone index (0-63)
  durationMs: number; // Approximate duration in milliseconds
  inflection?: number; // 0-3 pitch inflection (0=low, 3=high)
}

/** Phone durations in ms at the 720 kHz clock: SC-01 data sheet, table 1. */
const DUR: Record<number, number> = {
  [VotraxPhoneme.EH3]: 59, [VotraxPhoneme.EH2]: 71, [VotraxPhoneme.EH1]: 121, [VotraxPhoneme.PA0]: 47,
  [VotraxPhoneme.DT]: 47, [VotraxPhoneme.A2]: 71, [VotraxPhoneme.A1]: 103, [VotraxPhoneme.ZH]: 90,
  [VotraxPhoneme.AH2]: 71, [VotraxPhoneme.I3]: 55, [VotraxPhoneme.I2]: 80, [VotraxPhoneme.I1]: 121,
  [VotraxPhoneme.M]: 103, [VotraxPhoneme.N]: 80, [VotraxPhoneme.B]: 71, [VotraxPhoneme.V]: 71,
  [VotraxPhoneme.CH]: 71, [VotraxPhoneme.SH]: 121, [VotraxPhoneme.Z]: 71, [VotraxPhoneme.AW1]: 146,
  [VotraxPhoneme.NG]: 121, [VotraxPhoneme.AH1]: 146, [VotraxPhoneme.OO1]: 103, [VotraxPhoneme.OO]: 185,
  [VotraxPhoneme.L]: 103, [VotraxPhoneme.K]: 80, [VotraxPhoneme.J]: 47, [VotraxPhoneme.H]: 71,
  [VotraxPhoneme.G]: 71, [VotraxPhoneme.F]: 103, [VotraxPhoneme.D]: 55, [VotraxPhoneme.S]: 90,
  [VotraxPhoneme.A]: 185, [VotraxPhoneme.AY]: 65, [VotraxPhoneme.Y1]: 80, [VotraxPhoneme.UH3]: 47,
  [VotraxPhoneme.AH]: 250, [VotraxPhoneme.P]: 103, [VotraxPhoneme.O]: 185, [VotraxPhoneme.I]: 185,
  [VotraxPhoneme.U]: 185, [VotraxPhoneme.Y]: 103, [VotraxPhoneme.T]: 71, [VotraxPhoneme.R]: 90,
  [VotraxPhoneme.E]: 185, [VotraxPhoneme.W]: 80, [VotraxPhoneme.AE]: 185, [VotraxPhoneme.AE1]: 103,
  [VotraxPhoneme.AW2]: 90, [VotraxPhoneme.UH2]: 71, [VotraxPhoneme.UH1]: 103, [VotraxPhoneme.UH]: 185,
  [VotraxPhoneme.O2]: 80, [VotraxPhoneme.O1]: 121, [VotraxPhoneme.IU]: 59, [VotraxPhoneme.U1]: 90,
  [VotraxPhoneme.THV]: 80, [VotraxPhoneme.TH]: 71, [VotraxPhoneme.ER]: 146, [VotraxPhoneme.EH]: 185,
  [VotraxPhoneme.E1]: 121, [VotraxPhoneme.AW]: 250, [VotraxPhoneme.PA1]: 185, [VotraxPhoneme.STOP]: 47,
};

function speak(...phones: Array<keyof typeof VotraxPhoneme>): VotraxFrame[] {
  return phones.map((name) => ({ phone: VotraxPhoneme[name], durationMs: DUR[VotraxPhoneme[name]] }));
}

/**
 * Map a SAM phoneme code to a sequence of Votrax allophones.
 * Returns null for unknown phonemes.
 */
export function samToVotrax(samCode: string): VotraxFrame[] | null {
  const map: Record<string, VotraxFrame[]> = {
    // === Vowels ===
    'IY': speak('E'),
    'IH': speak('I'),
    'EH': speak('EH'),
    'AE': speak('AE'),
    'AA': speak('AH'),
    'AH': speak('UH1'),
    'AO': speak('AW'),
    'UH': speak('OO'),
    'AX': speak('UH2'),
    'IX': speak('I1'),
    'ER': speak('ER'),
    'UX': speak('U'),
    'OH': speak('O'),

    // === Diphthongs ===
    'EY': speak('A', 'AY'),
    'AY': speak('AH1', 'Y'),
    'OY': speak('O1', 'Y'),
    'AW': speak('AH1', 'U1'),
    'OW': speak('O1', 'U1'),
    'UW': speak('U'),

    // === Glides / Liquids ===
    'R*': speak('R'),
    'RX': speak('R'),
    'L*': speak('L'),
    'LX': speak('L'),
    'W*': speak('W'),
    'WX': speak('W'),
    'WH': speak('W'),
    'Y*': speak('Y'),
    'YX': speak('Y'),

    // === Nasals ===
    'M*': speak('M'),
    'N*': speak('N'),
    'NX': speak('NG'),

    // === Fricatives ===
    'S*': speak('S'),
    'SH': speak('SH'),
    'F*': speak('F'),
    'TH': speak('TH'),
    '/H': speak('H'),
    '/X': speak('H'),
    'Z*': speak('Z'),
    'ZH': speak('ZH'),
    'V*': speak('V'),
    'DH': speak('THV'),

    // === Affricates ===
    'CH': speak('T', 'CH'),
    'J*': speak('D', 'J'),

    // === Stops ===
    'B*': speak('B'),
    'D*': speak('D'),
    'G*': speak('G'),
    'GX': speak('G'),
    'P*': speak('P'),
    'T*': speak('T'),
    'K*': speak('K'),
    'KX': speak('K'),

    // === Other ===
    'DX': speak('DT'),
    'Q*': speak('PA0'),

    // === Pauses ===
    ' ': speak('PA0'),
  };

  const frames = map[samCode];
  if (!frames) return null;
  // Add default inflection (overridden by phonemesToVotraxFrames based on stress)
  return frames.map(f => ({ ...f, inflection: f.inflection ?? 1 }));
}

/** Phones that end with a closed mouth */
const STOP_PHONES: ReadonlySet<number> = new Set([
  VotraxPhoneme.B, VotraxPhoneme.D, VotraxPhoneme.G, VotraxPhoneme.K, VotraxPhoneme.P, VotraxPhoneme.T,
]);

/**
 * Convert a full array of SAM PhonemeTokens to a flat Votrax frame sequence.
 */
export function phonemesToVotraxFrames(
  tokens: Array<{ code: string; stress: number }>,
  question = false
): VotraxFrame[] {
  const frames: VotraxFrame[] = [];
  for (const token of tokens) {
    const mapped = samToVotrax(token.code);
    if (mapped) {
      // Prosody: map SAM stress (0-8) to Votrax inflection (0-3)
      const inflection = token.stress >= 6 ? 3 : token.stress >= 4 ? 2 : token.stress >= 2 ? 1 : 0;
      for (const f of mapped) {
        frames.push({ ...f, inflection });
      }
    }
  }

  // A stop sounds when the mouth opens again, on the next phone. At the end of a line only a pause can open it.
  const lastPhone = frames[frames.length - 1]?.phone;
  if (lastPhone !== undefined && STOP_PHONES.has(lastPhone)) frames.push(...(samToVotrax('Q*') ?? []));

  // Sentence-level pitch contour using inflection
  if (frames.length > 0) {
    const len = frames.length;
    for (let i = 0; i < len; i++) {
      const pos = i / len;
      if (question) {
        // Questions: raise inflection in last 30%
        if (pos > 0.7) frames[i].inflection = 3;
      } else {
        // Statements: lower inflection in last 30%
        if (pos > 0.7) frames[i].inflection = Math.min(frames[i].inflection ?? 1, 0);
      }
    }
  }

  return frames;
}
