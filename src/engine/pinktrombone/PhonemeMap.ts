/**
 * Text to the sounds of speech as shapes of the Pink Trombone tract.
 *
 * The text becomes phonemes with the reciter of the speech chips (src/engine/speech/Reciter.ts). Each phoneme is a
 * shape in the 0-1 space of PinkTromboneConfig. Every value here is measured on this tract, not taken from a chart:
 * vowels by their first two formants against a man's voice (Peterson and Barney), a hiss by its band, a stop by its
 * closure, its burst and the time before the voice starts.
 */

import { textToTokensSmart } from '@engine/speech/Reciter';

interface TractShape {
  tongueIndex: number;       // 0-1: back → front
  tongueDiameter: number;    // 0-1: closed (high) → open (low)
  lipDiameter: number;       // 0-1: closed → open
  velum: number;             // 0-1: closed → nasal
  constrictionIndex: number; // 0-1: back → front
  constrictionDiameter: number; // 0-1: tight → open
  tenseness: number;         // 0-1: breathy → tense
  durationMs: number;        // how long this phoneme lasts at normal speed
  voicing: number;           // 0 none, 1 full; less under a hiss and behind a closed mouth
  breath: number;            // 1 is the breath of a sung note, 8 an H
  hiss: number;              // noise at the constriction, 0 for none
  bright: number;            // 0: the low hiss of SH, 1: the high hiss of S
  free: boolean;             // tongue and lips are those of the vowel beside it, as a mouth does
}

// Default open tract (schwa-like neutral position)
const NEUTRAL: TractShape = {
  tongueIndex: 0.29, tongueDiameter: 0.38,
  lipDiameter: 0.5, velum: 0,
  constrictionIndex: 0.5, constrictionDiameter: 1,
  tenseness: 0.6, durationMs: 80, voicing: 1, breath: 1, hiss: 0, bright: 0, free: false,
};

function vowel(tongueIndex: number, tongueDiameter: number, lipDiameter: number, durationMs: number): TractShape {
  return { ...NEUTRAL, tongueIndex, tongueDiameter, lipDiameter, durationMs };
}

/** `segment` is one of the 44 of the tract: 22 soft palate, 32 behind the gum ridge, 36 gum ridge, 38 teeth, 40 lips. */
function consonant(segment: number, constrictionDiameter: number, voicing: number, durationMs: number, more?: Partial<TractShape>): TractShape {
  return { ...NEUTRAL, constrictionIndex: (segment - 0.5) / 42, constrictionDiameter, voicing, tenseness: voicing ? 0.6 : 0.4, durationMs, free: true, ...more };
}

function nasal(segment: number, durationMs: number): TractShape {
  return consonant(segment, 0, 0.6, durationMs, { velum: 0.8 });
}

/** A glide or liquid: a tongue and lips of its own, no closure. */
function glide(tongueIndex: number, tongueDiameter: number, lipDiameter: number, more?: Partial<TractShape>): TractShape {
  return { ...NEUTRAL, tongueIndex, tongueDiameter, lipDiameter, durationMs: 75, ...more };
}

/** SAM phoneme code → tract shape. Lengths are for clear speech, about 0.8 of Klatt's inherent lengths. */
const SHAPES: Record<string, TractShape> = {
  // ── Vowels ──────────────────────────────────────────────
  'IY': vowel(0.49, 0.00, 1.00, 130),  // iː (beet)
  'IH': vowel(0.84, 0.80, 0.50, 100),  // ɪ (bit)
  'EH': vowel(0.49, 0.60, 0.80, 110),  // ɛ (bet)
  'AE': vowel(0.00, 1.00, 0.80, 160),  // æ (bat)
  'AA': vowel(0.07, 0.20, 0.80, 160),  // ɑ (father)
  'AH': vowel(0.14, 0.40, 0.65, 100),  // ʌ (but)
  'AO': vowel(0.14, 0.10, 0.50, 160),  // ɔ (bought)
  'UH': vowel(0.35, 0.20, 0.50, 110),  // ʊ (book)
  'UX': vowel(0.42, 0.10, 0.35, 150),  // uː (boot)
  'AX': vowel(0.00, 0.70, 0.50, 70),   // ə (about)
  'ER': vowel(0.42, 0.60, 0.50, 140),  // ɜ (bird)

  // ── Stops: the closure; P T K get their burst and breath in RELEASE ──
  'P*': consonant(40, 0, 0, 70),
  'B*': consonant(40, 0, 0.5, 60),
  'T*': consonant(36, 0, 0, 60),
  'D*': consonant(36, 0, 0.5, 55),
  'K*': consonant(22, 0, 0, 70),
  'G*': consonant(22, 0, 0.5, 60),
  'DX': consonant(36, 0, 0.5, 30),     // flap
  'Q*': { ...NEUTRAL, voicing: 0, durationMs: 30, free: true }, // ʔ — glottal stop

  // ── Fricatives ──────────────────────────────────────────
  'F*': consonant(41, 0.15, 0, 100, { hiss: 1.5, bright: 0.3 }),
  'V*': consonant(41, 0.15, 0.5, 60, { hiss: 1, bright: 0.3 }),
  'TH': consonant(38, 0.15, 0, 100, { hiss: 1.5, bright: 0.3 }),
  'DH': consonant(38, 0.15, 0.5, 50, { hiss: 1, bright: 0.3 }),
  'S*': consonant(36, 0.12, 0, 110, { hiss: 4, bright: 0.2 }),
  'Z*': consonant(36, 0.12, 0.4, 80, { hiss: 3, bright: 0.2 }),
  'SH': consonant(32, 0.15, 0, 110, { hiss: 5 }),
  'ZH': consonant(32, 0.15, 0.4, 80, { hiss: 4 }),
  '/H': { ...NEUTRAL, voicing: 0, breath: 8, tenseness: 0.15, durationMs: 70, free: true },

  // ── Nasals ──────────────────────────────────────────────
  'M*': nasal(40, 70),
  'N*': nasal(36, 65),
  'NX': nasal(22, 80),

  // ── Liquids / Glides ────────────────────────────────────
  'L*': glide(0.10, 0.60, 0.35, { constrictionIndex: 35.5 / 42, constrictionDiameter: 0.25 }),
  'R*': glide(-0.05, 0.10, 0.35, { constrictionIndex: 29.5 / 42, constrictionDiameter: 0.5 / 3 }),
  'W*': glide(-0.05, -0.10, 0.30),
  'Y*': glide(0.65, 0.20, 0.50),

  // ── Pause between words ─────────────────────────────────
  ' ':  { ...NEUTRAL, tenseness: 0, durationMs: 50, voicing: 0, breath: 0, free: true },
};

/** Convert 0-1 normalized values to actual parameter ranges */
export function denormalize(key: string, value: number): { key: string; value: number } {
  switch (key) {
    case 'tongueIndex':         return { key: 'tongueIndex', value: 12 + value * 28 };        // 12-40
    case 'tongueDiameter':      return { key: 'tongueDiameter', value: 2.05 + value * 1.45 }; // 2.05-3.5
    case 'lipDiameter':         return { key: 'lipDiameter', value: value * 1.5 };             // 0-1.5
    case 'velum':               return { key: 'velumTarget', value: 0.01 + value * 0.39 };     // 0.01-0.4
    case 'constrictionIndex':   return { key: 'constrictionIndex', value: 1 + value * 42 };    // 1-43
    case 'constrictionDiameter': return { key: 'constrictionDiameter', value: value * 3 };     // 0-3
    case 'vibratoAmount':       return { key: 'vibratoAmount', value: value * 0.05 };          // 0-0.05
    case 'tenseness':           return { key, value };                                          // 0-1 (native)
    default:                    return { key, value };
  }
}

const SHAPE_KEYS = [
  'tongueIndex', 'tongueDiameter', 'lipDiameter', 'velum',
  'constrictionIndex', 'constrictionDiameter', 'tenseness',
] as const;

/** One sound of the words as the worklet plays it. */
export interface SpeechSound {
  /** The phoneme, for a reader of the list. */
  code: string;
  params: Record<string, number>;
  voicing: number;
  breath: number;
  /** Hiss at the constriction, 0 for none, and how high it lies. */
  noise: number;
  bright: number;
  /** Semitones from the spoken pitch: the sentence falls and a stressed vowel rises. Sung words leave it out. */
  pitch: number;
  /** A sung word is held here. */
  vowel: boolean;
  seconds: number;
}

/** Sounds that move while they last: the two parts, the length and the share of it the first part takes. */
const MOVING: Record<string, [first: string, second: string, ms: number, share: number]> = {
  'EY': ['EH', 'IY', 180, 0.6], 'AY': ['AA', 'IY', 220, 0.55], 'OY': ['AO', 'IY', 230, 0.55],
  'AW': ['AA', 'UH', 220, 0.55], 'OW': ['AO', 'UH', 190, 0.6],
  'CH': ['T*', 'SH', 130, 0.45], 'J*': ['D*', 'ZH', 110, 0.45],
};

/** P, T and K open with a burst of hiss at their place: its level and how high it lies. Then breath before the voice. */
const RELEASE: Record<string, [hiss: number, bright: number]> = { 'P*': [1.5, 0.3], 'T*': [4, 0.3], 'K*': [4, 0] };
const BURST_MS = 20;
const BREATH_MS = 35;

/** The codes of SAM that are another sound said in passing. */
const SAME_AS: Record<string, string> = {
  'UW': 'UX', 'IX': 'IH', 'OH': 'AO', 'RX': 'R*', 'LX': 'L*', 'WX': 'W*', 'YX': 'Y*', 'WH': 'W*', '/X': '/H', 'GX': 'G*', 'KX': 'K*',
};

const isVowel = (code: string) => /^[AEIOU]/.test(code);

interface Piece { code: string; shape: TractShape; ms: number; stress: number; vowel: boolean }

/** The sounds of a text, with the silence that ends it. Empty when the text has nothing to say. Speed 0 to 1, 0.5 is normal. */
export function speechSounds(text: string, speed: number): SpeechSound[] {
  return soundsOf(textToTokensSmart(text) ?? [], speed);
}

/** The same for sounds that are already known, as the syllables of a sung text are. */
export function soundsOf(said: ReadonlyArray<{ code: string; stress: number }>, speed: number): SpeechSound[] {
  const tokens = said
    .map((t) => ({ ...t, code: SAME_AS[t.code] ?? t.code }))
    .filter((t, i, all) => (SHAPES[t.code] || MOVING[t.code]) && (t.code !== ' ' || (i > 0 && all[i - 1].code !== ' ')));
  while (tokens.at(-1)?.code === ' ') tokens.pop();
  if (tokens.length === 0) return [];

  const lastVowel = tokens.map((t) => isVowel(t.code)).lastIndexOf(true);
  const pieces = tokens.flatMap(({ code, stress }, i): Piece[] => {
    // A stressed vowel and the last vowel before the end last longer
    const long = (isVowel(code) && stress >= 4 ? 1.2 : 1) * (i === lastVowel ? 1.3 : 1);
    const piece = (c: string, ms: number, more?: Partial<TractShape>): Piece =>
      ({ code: c, shape: { ...SHAPES[c], ...more }, ms: ms * long, stress, vowel: isVowel(c) });
    const moving = MOVING[code];
    if (moving) {
      const [first, second, ms, share] = moving;
      // A sung word is held on the first part and closes with the second
      return [piece(first, ms * share), { ...piece(second, ms * (1 - share)), vowel: false }];
    }
    const closure = piece(code, SHAPES[code].durationMs);
    const release = RELEASE[code];
    if (!release) return [closure];
    const burst = piece(code, BURST_MS, { constrictionDiameter: 0.15, hiss: release[0], bright: release[1] });
    // After S a stop has no breath ("stop", "sky")
    return tokens[i - 1]?.code === 'S*' ? [closure, burst] : [closure, burst, piece('/H', BREATH_MS)];
  });

  const total = pieces.reduce((sum, p) => sum + p.ms, 0);
  let at = 0;
  const sounds = pieces.map(({ code, shape, ms, stress, vowel: held }, i) => {
    let mouth = shape;
    if (shape.free) {
      // The vowel of the same word: the one that follows, else the one before
      let v = i;
      while (pieces[v] && pieces[v].code !== ' ' && !isVowel(pieces[v].code)) v++;
      if (!isVowel(pieces[v]?.code ?? ' ')) { v = i; while (pieces[v] && pieces[v].code !== ' ' && !isVowel(pieces[v].code)) v--; }
      const beside = isVowel(pieces[v]?.code ?? ' ') ? pieces[v].shape : NEUTRAL;
      mouth = { ...shape, tongueIndex: beside.tongueIndex, tongueDiameter: beside.tongueDiameter, lipDiameter: beside.lipDiameter };
    }
    const pitch = 1 - 3 * (at / total) + (held && stress >= 4 ? 1.5 : 0);
    at += ms;
    return {
      code, params: denormalizeAll(mouth), voicing: shape.voicing, breath: shape.breath, noise: shape.hiss, bright: shape.bright,
      pitch, vowel: held, seconds: ms * (1.5 - speed) / 1000,
    };
  });
  return [...sounds, { code: ' ', params: denormalizeAll({ ...NEUTRAL, tenseness: 0 }), voicing: 0, breath: 0, noise: 0, bright: 0, pitch: -2, vowel: false, seconds: 0.1 }];
}

function denormalizeAll(shape: TractShape): Record<string, number> {
  const params: Record<string, number> = {};
  for (const key of SHAPE_KEYS) {
    const d = denormalize(key, shape[key]);
    params[d.key] = d.value;
  }
  return params;
}
