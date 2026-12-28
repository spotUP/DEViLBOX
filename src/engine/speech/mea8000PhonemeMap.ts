/**
 * Maps SAM phoneme codes to MEA8000 formant indices.
 *
 * The MEA8000 has the richest formant control of the speech chips:
 * - F1: 32 values (150-1047 Hz)
 * - F2: 32 values (440-3400 Hz)
 * - F3: 8 values (1179-3400 Hz)
 *
 * Vowel formants: the women's averages of Peterson & Barney (1952), mapped to the nearest MEA8000 table indices.
 * Consonants: formants, levels and timing of a formant synthesizer (Klatt 1980), 15 % higher for a woman.
 */

// MEA8000 frequency tables (from C++ MEA8000Synth.cpp)
export const FM1_TABLE = [
  150, 162, 174, 188, 202, 217, 233, 250,
  267, 286, 305, 325, 346, 368, 391, 415,
  440, 466, 494, 523, 554, 587, 622, 659,
  698, 740, 784, 830, 880, 932, 988, 1047,
];

export const FM2_TABLE = [
  440, 466, 494, 523, 554, 587, 622, 659,
  698, 740, 784, 830, 880, 932, 988, 1047,
  1100, 1179, 1254, 1337, 1428, 1528, 1639, 1761,
  1897, 2047, 2214, 2400, 2609, 2842, 3105, 3400,
];

const FM3_TABLE = [1179, 1337, 1528, 1761, 2047, 2400, 2842, 3400];

/** Find nearest index in a frequency table */
function freqToIndex(freq: number, table: number[]): number {
  let best = 0;
  let bestDist = Math.abs(freq - table[0]);
  for (let i = 1; i < table.length; i++) {
    const dist = Math.abs(freq - table[i]);
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

export interface MEA8000Frame {
  f1: number;       // F1 index (0-31)
  f2: number;       // F2 index (0-31)
  f3: number;       // F3 index (0-7)
  noise: boolean;   // true = noise excitation
  bw: number;       // Bandwidth index (0-3) of each formant, as the chip packs them: BW1 in bits 7-6 .. BW4 in 1-0
  ampl: number;     // Amplitude index (0-15)
  durationMs: number;
}

const F0 = 8000;
const BW_TABLE = [726, 309, 125, 50];
const AMPL_TABLE = [0, 8, 11, 16, 22, 31, 44, 62, 88, 125, 177, 250, 354, 500, 707, 1000];
export const SPOKEN_NOTE = 57;
const SPOKEN_PITCH = 220;
/** 3 dB under the 16 bit limit: a glide between two frames can pass a louder point than either. */
const CLEAN_PEAK = 23170;
/** What the filters make of a full vowel (rms). Every level below is in dB under it. */
const VOWEL_RMS = 7000;

/** BW1..BW4 in the chip's frame byte */
const bandwidths = (b1: number, b2: number, b3: number, b4: number): number => (b1 << 6) | (b2 << 4) | (b3 << 2) | b4;
const CLEAR = bandwidths(2, 2, 2, 1);
/** For a high second formant: it stands so near the third and fourth that together they drown the first, and the pitch */
const FRONT = bandwidths(2, 1, 0, 0);
const NASAL = bandwidths(2, 0, 0, 0);
const BREATH = bandwidths(0, 1, 1, 1);
const WIDE = bandwidths(0, 0, 0, 0);

/**
 * The amplitude step (14 at most) that brings the sound to `level` dB, below the chip's 16 bit limit. The four filters
 * in a row have no gain control: at one amplitude, two sounds can differ by 40 dB.
 */
function amplitudeFor(f1: number, f2: number, f3: number, bw: number, noise: boolean, level: number): number {
  const filters = [FM1_TABLE[f1], FM2_TABLE[f2], FM3_TABLE[f3], 3500].map((hz, i) => {
    const r = Math.exp(-Math.PI * BW_TABLE[(bw >> (6 - 2 * i)) & 3] / F0);
    return { b: 2 * r * Math.cos(2 * Math.PI * hz / F0), c: r * r, y1: 0, y2: 0 };
  });
  let phase = 0;
  let random = 1;
  let peak = 0;
  let power = 0;
  for (let i = 0; i < 800; i++) {
    phase = (phase + SPOKEN_PITCH) % F0;
    random = (random * 16807) % 2147483647;
    let x = 1024 * (noise ? random / 2147483647 : phase / F0) - 512;
    for (const f of filters) {
      const y = x + f.b * f.y1 - f.c * f.y2;
      f.y2 = f.y1;
      f.y1 = y;
      x = y;
    }
    peak = Math.max(peak, Math.abs(x));
    power += x * x;
  }
  const rms = Math.sqrt(power / 800);
  // Noise peaks at random: over a long sound, higher than these 800 samples show
  const wanted = Math.min(VOWEL_RMS * 10 ** (level / 20) / rms, CLEAN_PEAK / (noise ? 4.5 * rms : peak));
  let index = 14;
  // From step 5 down the chip's integer arithmetic gives silence
  while (index > 6 && Math.floor(AMPL_TABLE[index] / 32) > wanted) index--;
  return index;
}

/** Create an MEA8000 frame from formant frequencies in Hz and a level in dB under a full vowel. */
function makeFrame(
  f1Hz: number, f2Hz: number, f3Hz: number,
  noise: boolean, bw: number, level: number, durationMs: number
): MEA8000Frame {
  const f1 = freqToIndex(f1Hz, FM1_TABLE);
  const f2 = freqToIndex(f2Hz, FM2_TABLE);
  const f3 = freqToIndex(f3Hz, FM3_TABLE);
  return { f1, f2, f3, noise, bw, ampl: amplitudeFor(f1, f2, f3, bw, noise, level), durationMs };
}

const vowel = (f1: number, f2: number, f3: number, ms: number) => makeFrame(f1, f2, f3, false, f2 > 2300 ? FRONT : CLEAR, 0, ms);
const voiced = (f1: number, f2: number, f3: number, level: number, ms: number, bw = CLEAR) => makeFrame(f1, f2, f3, false, bw, level, ms);
const hiss = (f1: number, f2: number, f3: number, level: number, ms: number, bw = BREATH) => makeFrame(f1, f2, f3, true, bw, level, ms);
const silence = (ms: number): MEA8000Frame => ({ ...makeFrame(500, 1500, 2500, false, WIDE, 0, ms), ampl: 0 });

/** The steady sound of each SAM phoneme; for a stop or affricate, the sound of its release. */
const FRAMES: Record<string, MEA8000Frame> = {
  // === Vowels ===
  'IY': vowel(310, 2790, 3310, 140),
  'IH': vowel(430, 2480, 3070, 110),
  'EH': vowel(610, 2330, 2990, 130),
  'AE': vowel(860, 2050, 2850, 190),
  'AA': vowel(850, 1220, 2810, 200),
  'AH': vowel(760, 1400, 2780, 140),
  'AO': vowel(590, 920, 2710, 190),
  'UH': vowel(470, 1160, 2680, 120),
  'AX': vowel(550, 1500, 2800, 80),
  'IX': vowel(430, 2300, 3000, 80),
  'ER': vowel(500, 1640, 1960, 170),
  'UX': vowel(370, 1050, 2670, 120),
  'OH': vowel(590, 920, 2710, 170),

  // === Diphthongs: the vowel they start on ===
  'EY': vowel(530, 2400, 3000, 200),
  'AY': vowel(850, 1400, 2800, 230),
  'OY': vowel(560, 920, 2700, 240),
  'AW': vowel(850, 1400, 2800, 230),
  'OW': vowel(560, 1000, 2700, 200),
  'UW': vowel(370, 950, 2670, 160),

  // === Glides / Liquids ===
  'R*': voiced(360, 1300, 1700, -4, 80),
  'RX': voiced(450, 1400, 1800, -4, 80),
  'L*': voiced(370, 1150, 3000, -5, 80),
  'LX': voiced(420, 950, 3000, -5, 80),
  'W*': voiced(320, 700, 2500, -4, 85),
  'WX': voiced(320, 700, 2500, -4, 70),
  'WH': voiced(320, 700, 2500, -4, 85),
  'Y*': voiced(290, 2700, 3400, -5, 70, FRONT),
  'YX': voiced(290, 2700, 3400, -5, 70, FRONT),

  // === Nasals: a strong low murmur, the rest damped ===
  'M*': voiced(270, 1050, 2400, -7, 90, NASAL),
  'N*': voiced(270, 1750, 2800, -7, 80, NASAL),
  'NX': voiced(270, 2400, 2842, -7, 90, NASAL),

  // === Fricatives ===
  'S*': hiss(200, 2790, 3400, -13, 120, WIDE),
  'SH': hiss(700, 2400, 2842, -8, 120),
  'F*': hiss(700, 1500, 2400, -22, 110, WIDE),
  'TH': hiss(700, 1800, 2842, -24, 100, WIDE),
  '/H': hiss(550, 1500, 2800, -16, 70),
  '/X': hiss(550, 1500, 2800, -16, 70),
  'Z*': hiss(200, 2790, 3400, -16, 90, WIDE),
  'ZH': hiss(700, 2400, 2842, -12, 90),
  'V*': voiced(280, 1250, 2500, -13, 65, NASAL),
  'DH': voiced(300, 1500, 2900, -13, 55, NASAL),

  // === Affricates ===
  'CH': hiss(700, 2400, 2842, -9, 75),
  'J*': hiss(700, 2400, 2842, -12, 50),

  // === Stops: the burst ===
  'B*': hiss(300, 950, 2400, -18, 10, WIDE),
  'D*': hiss(700, 2047, 3400, -14, 12),
  'G*': hiss(300, 1761, 2400, -7, 20),
  'GX': hiss(300, 1761, 2400, -7, 20),
  'P*': hiss(300, 950, 2400, -18, 12, WIDE),
  'T*': hiss(500, 3105, 3400, -8, 18, WIDE),
  'K*': hiss(300, 1761, 2400, -4, 25),
  'KX': hiss(300, 1761, 2400, -4, 25),
  'DX': voiced(300, 2000, 3000, -12, 25, NASAL),

  // === Silence ===
  'Q*': silence(30),
  ' ': silence(80),
};

/** Map a SAM phoneme code to its steady MEA8000 frame. Returns null for unknown phonemes. */
export function samToMEA8000(samCode: string): MEA8000Frame | null {
  return FRAMES[samCode] ?? null;
}

/** The vowel each diphthong ends on; its first vowel stands in the table above. */
const GLIDE_TO: Record<string, string> = { EY: 'IH', AY: 'IH', OY: 'IH', AW: 'UX', OW: 'UX' };

/** The closed mouth before the release: its length and where the formants point (Hz). Voiced ones hum. */
const CLOSURES: Record<string, { ms: number; f: [number, number, number]; hum: boolean }> = {
  'P*': { ms: 65, f: [250, 950, 2400], hum: false },
  'T*': { ms: 55, f: [250, 2000, 3000], hum: false },
  'K*': { ms: 60, f: [250, 1900, 2400], hum: false },
  'KX': { ms: 60, f: [250, 1900, 2400], hum: false },
  'CH': { ms: 50, f: [250, 2000, 2842], hum: false },
  'B*': { ms: 60, f: [250, 950, 2400], hum: true },
  'D*': { ms: 50, f: [250, 2000, 3000], hum: true },
  'G*': { ms: 50, f: [250, 1900, 2400], hum: true },
  'GX': { ms: 50, f: [250, 1900, 2400], hum: true },
  'J*': { ms: 45, f: [250, 2000, 2842], hum: true },
};
/** Stops that let out breath before the voice of the next sound starts */
const BREATHY = new Set(['P*', 'T*', 'K*', 'KX']);
const VELAR = new Set(['K*', 'KX', 'G*', 'GX']);
const isSilent = (f: MEA8000Frame) => f.ampl === 0;

/** One sound of the line. A burst or breath starts at once; other sounds are glided to. */
interface Part { frame: MEA8000Frame; kind: 'sound' | 'closed' | 'release'; glideSteps: number }

function lerpFrame(from: Part, to: Part, t: number): MEA8000Frame {
  const f1 = Math.round(from.frame.f1 + (to.frame.f1 - from.frame.f1) * t);
  const f2 = Math.round(from.frame.f2 + (to.frame.f2 - from.frame.f2) * t);
  const f3 = Math.round(from.frame.f3 + (to.frame.f3 - from.frame.f3) * t);
  // The open sound carries the glide into a closed mouth and out of a release
  const source = to.kind === 'closed' ? from : from.kind === 'sound' && t <= 0.5 ? from : to;
  const { noise, bw, ampl } = source.frame;
  return { f1, f2, f3, noise, bw, ampl: Math.min(ampl, amplitudeFor(f1, f2, f3, bw, noise, 0)), durationMs: GLIDE_STEP_MS };
}
const GLIDE_STEP_MS = 20;

/**
 * Convert SAM PhonemeTokens to MEA8000 frames: stops with a closed mouth, a burst and breath, and formants that glide
 * from each sound to the next. A space between two words is no sound: people do not stop there.
 */
export function phonemesToMEA8000Frames(
  tokens: Array<{ code: string; stress: number }>
): MEA8000Frame[] {
  const known = tokens.filter((t) => FRAMES[t.code]);
  const spoken = known.filter((t) => t.code !== ' ');
  // A line of spaces only is a pause
  if (spoken.length === 0) return known.map((t) => ({ ...FRAMES[t.code] }));

  const parts: Part[] = [];
  const add = (frame: MEA8000Frame, kind: Part['kind'], glideSteps = 2) => parts.push({ frame, kind, glideSteps });
  /** The vowel, glide or liquid beside a consonant colours its burst and breath */
  const open = (i: number): MEA8000Frame | null => {
    const code = spoken[i]?.code;
    return code && !CLOSURES[code] && !FRAMES[code].noise && !isSilent(FRAMES[code]) ? FRAMES[code] : null;
  };
  const breath = (like: MEA8000Frame, level: number, ms: number): MEA8000Frame =>
    ({ ...like, noise: true, bw: BREATH, ampl: amplitudeFor(like.f1, like.f2, like.f3, BREATH, true, level), durationMs: ms });

  spoken.forEach(({ code, stress }, i) => {
    const frame = FRAMES[code];
    const closure = CLOSURES[code];
    if (closure) {
      const closed = makeFrame(...closure.f, false, NASAL, -20, closure.ms);
      add({ ...closed, ampl: closure.hum ? closed.ampl : 0 }, 'closed');
      // Two stops in a row share one release
      if (CLOSURES[spoken[i + 1]?.code]) return;
      const beside = open(i + 1) ?? open(i - 1);
      // The tongue closes for K and G where the vowel beside it is
      add(VELAR.has(code) && beside ? { ...frame, f2: Math.min(27, Math.max(18, beside.f2 + 2)) } : frame, 'release');
      if (BREATHY.has(code) && beside) add(breath(beside, -11, open(i + 1) ? 35 : 25), 'release');
      return;
    }
    if (code === '/H' || code === '/X') {
      add(breath(open(i + 1) ?? frame, -14, frame.durationMs), 'sound');
      return;
    }
    // Stressed syllables and the last one of a line are longer
    const last = !spoken.slice(i + 1).some((_, k) => open(i + 1 + k));
    const durationMs = Math.round(frame.durationMs * (stress >= 4 ? 1.2 : stress >= 2 ? 1.1 : 1) * (last ? 1.2 : 1));
    if (GLIDE_TO[code]) {
      add({ ...frame, durationMs: durationMs / 2 }, 'sound');
      add({ ...FRAMES[GLIDE_TO[code]], durationMs: durationMs / 2 }, 'sound', 4);
    } else {
      add({ ...frame, durationMs }, 'sound');
    }
  });

  const result: MEA8000Frame[] = [];
  parts.forEach((part, i) => {
    const before = parts[i - 1];
    let glideMs = 0;
    if (before && part.kind !== 'release' && !isSilent(before.frame) && !(before.kind === 'closed')) {
      for (let step = 1; step <= part.glideSteps; step++) {
        result.push(lerpFrame(before, part, step / (part.glideSteps + 1)));
        // The glide into a closed mouth belongs to the sound before it
        if (part.kind !== 'closed') glideMs += GLIDE_STEP_MS;
      }
    }
    result.push({ ...part.frame, durationMs: Math.max(part.kind === 'sound' ? 20 : 0, part.frame.durationMs - glideMs) });
  });
  return result;
}
