/**
 * cmiComputedWaves.ts: the Fairlight waves that fill the whole 16 KB wave RAM.
 *
 * Wave numbers 9 and up (after the eight one-cycle waves and "Wave RAM"). Each is computed here, by additive or
 * string-model synthesis; nothing is taken from the Fairlight sample library. A preset or a saved instrument
 * carries only the wave number, so the recipes below must stay as they are: changing one changes saved songs.
 *
 * The engine plays wave RAM at 14080 Hz on C-4 and repeats it from the loop start to the end. A partial with a
 * whole number of cycles in the looped part repeats without a click, also when it is detuned against its
 * neighbours: that gives the slow beating of a choir or a string section inside one 1.16 second loop.
 */

export const CMI_FIRST_COMPUTED_WAVE = 9;

const N = 16384;          // wave RAM size
const RATE = 14080;       // samples per second on C-4
const K = 304;            // cycles in the RAM for C-4 (261.25 Hz)
const HALF = N / 2;       // loop start of the waves that have an attack: every partial there has an even cycle count
const ONE_SHOT_LOOP = N - 128;  // a silent last page repeats: the sound plays once

export interface CMIComputedWave { data: Float32Array; loopStart: number }

interface Line {
  cycles: number; amp: number; phase: number;
  /** Seconds (on C-4) to fall to 1/e, towards `floor` */
  decay?: number; floor?: number;
  /** Seconds of linear rise */
  rise?: number;
}

/** The same numbers on every machine: Math.random would give every user another wave */
function randomSource(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function addLines(out: Float32Array, lines: Line[]): void {
  for (const line of lines) {
    if (line.cycles <= 0 || line.cycles >= N / 2) continue;  // above half the sample rate
    const w = (2 * Math.PI * line.cycles) / N;
    const floor = line.floor ?? 0;
    for (let i = 0; i < N; i++) {
      const t = i / RATE;
      let a = line.amp;
      if (line.decay) a *= floor + (1 - floor) * Math.exp(-t / line.decay);
      if (line.rise) a *= Math.min(1, t / line.rise);
      out[i] += a * Math.sin(w * i + line.phase);
    }
  }
}

/** Noise around one frequency that repeats after `period` samples without a seam, at RMS 1. */
function bandNoise(period: number, hz: number, r: number, seed: number): Float32Array {
  const random = randomSource(seed);
  const white = Float32Array.from({ length: period }, () => random() * 2 - 1);
  const out = new Float32Array(period);
  const a1 = 2 * r * Math.cos((2 * Math.PI * hz) / RATE);
  const a2 = -r * r;
  let y1 = 0, y2 = 0;
  for (let pass = 0; pass < 2; pass++) {  // the second round starts with the ringing of the first
    for (let i = 0; i < period; i++) {
      const y = white[i] + a1 * y1 + a2 * y2;
      y2 = y1; y1 = y;
      out[i] = y;
    }
  }
  const rms = Math.sqrt(out.reduce((sum, v) => sum + v * v, 0) / period);
  return out.map((v) => v / rms);
}

const rmsOf = (wave: Float32Array) => Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length);

/** Mixes repeating noise in at `level` times the RMS of the tone; `shape` is its level over time. */
function addNoise(out: Float32Array, noise: Float32Array, level: number, shape: (t: number) => number = () => 1): void {
  const gain = level * rmsOf(out);
  for (let i = 0; i < N; i++) out[i] += gain * shape(i / RATE) * noise[i % noise.length];
}

/** Level of a partial at `hz` under a set of resonances [centre, width, gain]. */
function formants(hz: number, peaks: ReadonlyArray<readonly [number, number, number]>): number {
  return peaks.reduce((sum, [centre, width, gain]) => sum + gain * Math.exp(-(((hz - centre) / width) ** 2)), 0);
}

/**
 * Harmonics of C-4, each as several players slightly out of tune (`detunes` in cycles per harmonic number).
 * `even` keeps every line on an even cycle count, for a loop that starts at half the RAM.
 */
function ensemble(count: number, level: (harmonic: number, hz: number) => number, detunes: number[], even: boolean, seed: number, base = K): Line[] {
  const random = randomSource(seed);
  const lines: Line[] = [];
  for (let h = 1; h <= count; h++) {
    for (const detune of detunes) {
      const offset = even ? 2 * Math.round((h * detune) / 2) : Math.round(h * detune);
      const amp = level(h, (h * base * RATE) / N) * (0.6 + 0.4 * random());
      lines.push({ cycles: h * base + offset, amp, phase: 2 * Math.PI * random() });
    }
  }
  return lines;
}

function finish(out: Float32Array, loopStart: number): CMIComputedWave {
  if (loopStart === ONE_SHOT_LOOP) {
    const fade = 1024;
    for (let i = 0; i < fade; i++) out[ONE_SHOT_LOOP - fade + i] *= 1 - i / fade;
    out.fill(0, ONE_SHOT_LOOP);
  }
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  return { data: out.map((v) => v / peak), loopStart };
}

const TWO_PI = 2 * Math.PI;

/** 0 to 1 and back, `times` per turn of the whole wave RAM: movement that a loop from the start repeats without a seam */
const swing = (t: number, times = 1) => 0.5 - 0.5 * Math.cos((TWO_PI * times * t * RATE) / N);

/** A sine that glides from `from` to `to` Hz (on C-4) and dies away: drum skins and effects */
function glide(out: Float32Array, from: number, to: number, bend: number, decay: number, amp = 1, start = 0): void {
  let phase = 0;
  for (let i = Math.round(start * RATE); i < N; i++) {
    const t = i / RATE - start;
    phase += (TWO_PI * (to + (from - to) * Math.exp(-t / bend))) / RATE;
    out[i] += amp * Math.exp(-t / decay) * Math.sin(phase);
  }
}

/** Noise at its own level (addNoise measures it against a tone, which drums and effects do not have) */
function addBurst(out: Float32Array, noise: Float32Array, amp: number, shape: (t: number) => number = () => 1): void {
  for (let i = 0; i < N; i++) out[i] += amp * shape(i / RATE) * noise[i % noise.length];
}

/** Soft limit: lifts the body of a drum against its first peak */
function drive(out: Float32Array, amount: number): void {
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  for (let i = 0; i < N; i++) out[i] = Math.tanh((amount * out[i]) / peak);
}

/**
 * One player: harmonics with a vibrato of 5.2 Hz (three turns in half the RAM) that comes in after the attack.
 * `scoop` bends the start of the note, in radians of the first harmonic (positive starts flat).
 */
function soloTone(out: Float32Array, level: (harmonic: number, hz: number) => number, count: number, depth: number, attack: number, scoop = 0): void {
  const levels = Array.from({ length: count }, (_, h) => level(h + 1, ((h + 1) * K * RATE) / N));
  for (let i = 0; i < N; i++) {
    const t = i / RATE;
    const bend = depth * Math.min(1, Math.max(0, (t - 0.1) / 0.3)) * Math.sin((TWO_PI * 6 * i) / N) + scoop * Math.exp(-t / 0.06);
    const turn = (TWO_PI * K * i) / N + bend;
    const a = Math.min(1, t / attack);
    for (let h = 0; h < count; h++) out[i] += a * levels[h] * Math.sin((h + 1) * turn);
  }
}

/** A struck or plucked string for a loop from half the RAM: each harmonic falls from its strike level to the share it keeps */
function struck(count: number, level: (h: number) => number, decay: (h: number) => number, keep: (h: number) => number, seed: number): Line[] {
  const random = randomSource(seed);
  return Array.from({ length: count }, (_, i) => (
    { cycles: (i + 1) * K, amp: level(i + 1), phase: TWO_PI * random(), decay: decay(i + 1), floor: keep(i + 1) }
  ));
}

/** Harmonics whose levels change over time; `spread` makes two players of each, out of tune by that many cycles per harmonic */
function moving(out: Float32Array, count: number, level: (harmonic: number, hz: number, t: number) => number, spread = 0): void {
  const random = randomSource(1000 + count);
  for (let h = 1; h <= count; h++) {
    const hz = (h * K * RATE) / N;
    for (const offset of spread ? [-Math.round(h * spread), Math.round(h * spread)] : [0]) {
      const w = (TWO_PI * (h * K + offset)) / N, phase = TWO_PI * random();
      for (let i = 0; i < N; i++) out[i] += level(h, hz, i / RATE) * Math.sin(w * i + phase);
    }
  }
}

const VOICE_AH = [[700, 130, 1], [1100, 150, 0.6], [2600, 250, 0.35], [3400, 300, 0.2]] as const;
const VOICE_OO = [[350, 110, 1], [750, 130, 0.35], [2400, 250, 0.1]] as const;
const VOICE_OH = [[450, 110, 1], [800, 130, 0.5], [2600, 250, 0.2]] as const;
const VOICE_EE = [[300, 90, 1], [2300, 250, 0.7], [3000, 300, 0.5]] as const;
const VOICE_EH = [[550, 100, 1], [1800, 200, 0.6], [2500, 250, 0.3]] as const;

const RECIPES: ReadonlyArray<{ name: string; build: () => CMIComputedWave }> = [
  {
    name: 'Breathy Choir',
    build: () => {
      const out = new Float32Array(N);
      addLines(out, ensemble(22, (h, hz) => formants(hz, VOICE_AH) + (h <= 2 ? 0.5 : 0.03), [-1.7, -0.6, 0.5, 1.8], false, 11));
      addNoise(out, bandNoise(N, 3000, 0.9, 12), 0.3);
      return finish(out, 0);
    },
  },
  {
    name: 'Soft Voices',
    build: () => {
      const out = new Float32Array(N);
      addLines(out, ensemble(14, (h, hz) => formants(hz, VOICE_OO) + (h === 1 ? 0.6 : 0.01), [-1.4, -0.4, 0.6, 1.5], false, 21));
      addNoise(out, bandNoise(N, 2200, 0.92, 22), 0.1);
      return finish(out, 0);
    },
  },
  {
    name: 'Orchestra Stab',
    build: () => {
      const out = new Float32Array(N);
      // Octaves and a fifth, each a small detuned section; the high harmonics die first
      for (const [ratio, level, seed] of [[0.5, 0.8, 31], [1, 1, 32], [1.5, 0.45, 33], [2, 0.7, 34], [4, 0.3, 35]] as const) {
        const lines = ensemble(12, (h) => level / h, [-1.6, 0.2, 1.9], false, seed, K * ratio);
        lines.forEach((line, i) => { line.decay = 0.45 / (1 + 0.15 * (Math.floor(i / 3) + 1)); line.rise = 0.012; });
        addLines(out, lines);
      }
      addNoise(out, bandNoise(N, 2000, 0.6, 36), 0.6, (t) => Math.exp(-t / 0.05));
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Plucked String',
    build: () => {
      // A string model: a burst of noise goes round a delay of one period and loses its top on every round
      const out = new Float32Array(N);
      const period = RATE / 261.63 - 0.5;  // the two-point average below is half a sample long
      const whole = Math.floor(period), part = period - whole;
      const random = randomSource(41);
      const line = new Float32Array(whole + 2);  // line[at] is the oldest sample, whole + 2 back
      let last = 0;
      for (let i = 0; i < line.length; i++) { last = 0.5 * last + 0.5 * (random() * 2 - 1); line[i] = last; }
      let at = 0;
      for (let i = 0; i < N; i++) {
        const a = line[(at + 2) % line.length], b = line[(at + 1) % line.length], c = line[at];
        const read = (1 - part) * a + part * b;   // `period` back
        const before = (1 - part) * b + part * c; // one sample earlier
        out[i] = read;
        line[at] = 0.997 * 0.5 * (read + before);
        at = (at + 1) % line.length;
      }
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Bowed Strings',
    build: () => {
      const out = new Float32Array(N);
      const lines = ensemble(24, (h, hz) => (1 / h) * (1 + formants(hz, [[500, 300, 0.8], [2800, 600, 0.6]])), [-1.4, 0, 1.6], true, 51);
      lines.forEach((line) => { line.rise = 0.08; });
      addLines(out, lines);
      addNoise(out, bandNoise(HALF, 3500, 0.8, 52), 0.05);
      return finish(out, HALF);
    },
  },
  {
    name: 'Glass Bells',
    build: () => {
      const out = new Float32Array(N);
      const random = randomSource(61);
      const partials = [[1, 1, 0], [2, 0.5, 0], [3.01, 0.35, 0.09], [4.2, 0.3, 0.08], [5.43, 0.22, 0.06], [6.8, 0.16, 0.05], [8.2, 0.1, 0.04]];
      const lines: Line[] = [];
      for (const [ratio, amp, decay] of partials) {
        const cycles = 2 * Math.round((K * ratio) / 2);
        // The two lowest ring on and beat slowly; the rest are the strike
        for (const twin of decay ? [0] : [0, 2]) {
          lines.push({ cycles: cycles + twin, amp: decay ? amp * 2 : amp, phase: 2 * Math.PI * random(), decay: decay || undefined });
        }
      }
      addLines(out, lines);
      return finish(out, HALF);
    },
  },
  {
    name: 'Digital Flute',
    build: () => {
      const out = new Float32Array(N);
      // Even harmonics and much breath: far from a plain sine and from a square
      const levels = [1, 0.5, 0.12, 0.2, 0.03, 0.06];
      for (let i = 0; i < N; i++) {
        const t = i / RATE;
        // Vibrato of 5.2 Hz (6 cycles in the RAM) that comes in after the attack
        const depth = 0.25 * Math.min(1, Math.max(0, (t - 0.1) / 0.3));
        const vibrato = depth * Math.sin((2 * Math.PI * 6 * i) / N);
        levels.forEach((level, h) => { out[i] += level * Math.sin((h + 1) * ((2 * Math.PI * K * i) / N + vibrato)); });
      }
      addNoise(out, bandNoise(HALF, 2500, 0.85, 71), 0.35, (t) => 1 + 4 * Math.exp(-t / 0.03));
      return finish(out, HALF);
    },
  },
  {
    name: 'Blown Bottle',
    build: () => {
      const out = new Float32Array(N);
      addLines(out, [{ cycles: K, amp: 1, phase: 0 }, { cycles: 3 * K, amp: 0.08, phase: 1 }]);
      const tone = rmsOf(out);
      // As much air as tone: with less it is a sine wave
      const wind = bandNoise(N, 261.25, 0.985, 81), air = bandNoise(N, 3500, 0.6, 82);
      for (let i = 0; i < N; i++) out[i] += tone * (0.8 * wind[i] + 0.7 * air[i]);
      return finish(out, 0);
    },
  },
  {
    name: 'Sampled Bass',
    build: () => {
      const out = new Float32Array(N);
      const random = randomSource(91);
      const lines: Line[] = [];
      for (let h = 1; h <= 20; h++) {
        // Played two octaves down the times are four times longer: a bright pick that settles into a round tone
        lines.push({ cycles: h * K, amp: 1 / h ** 0.8, phase: 2 * Math.PI * random(), decay: 0.05 / (1 + 0.2 * h), floor: 1 / (1 + 0.1 * h * h) });
      }
      lines.push({ cycles: K + 2, amp: 0.3, phase: 0 });
      addLines(out, lines);
      return finish(out, HALF);
    },
  },
  {
    name: 'Brass Stab',
    build: () => {
      const out = new Float32Array(N);
      const lines = ensemble(16, (h, hz) => Math.exp(-(((hz - 900) / 1400) ** 2)) + 0.15 / h, [-1.2, 0, 1.4], true, 101);
      // The top comes in later than the bottom, as when a section leans into a note
      lines.forEach((line, i) => { line.rise = 0.015 + 0.008 * (Math.floor(i / 3) + 1); });
      addLines(out, lines);
      return finish(out, HALF);
    },
  },
  {
    name: 'Wooden Percussion',
    build: () => {
      const out = new Float32Array(N);
      addLines(out, [
        { cycles: K, amp: 1, phase: 0, decay: 0.25 },
        { cycles: Math.round(K * 3.93), amp: 0.5, phase: 0, decay: 0.06 },
        { cycles: Math.round(K * 9.6), amp: 0.25, phase: 0, decay: 0.025 },
      ]);
      addNoise(out, bandNoise(N, 1800, 0.5, 111), 2.5, (t) => Math.exp(-t / 0.004));
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Metal Percussion',
    build: () => {
      const out = new Float32Array(N);
      const random = randomSource(121);
      const lines = [1, 1.47, 1.83, 2.31, 2.77, 3.39, 4.07, 5.21, 6.63].map((ratio, i) => (
        { cycles: Math.round(K * 1.5 * ratio), amp: 1 / (1 + 0.15 * i), phase: 2 * Math.PI * random(), decay: 0.3 / (1 + 0.35 * i) }
      ));
      addLines(out, lines);
      addNoise(out, bandNoise(N, 4500, 0.5, 122), 1.2, (t) => Math.exp(-t / 0.02));
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Evolving Pad',
    build: () => {
      const out = new Float32Array(N);
      const random = randomSource(131);
      for (let h = 1; h <= 16; h++) {
        // Every harmonic swells and fades at its own pace, one to three times per loop
        const pace = 1 + (h % 3), turn = 2 * Math.PI * random();
        for (const detune of [-0.6, 0.6]) {
          const w = (2 * Math.PI * (h * K + Math.round(h * detune))) / N, phase = 2 * Math.PI * random();
          for (let i = 0; i < N; i++) {
            const swell = (0.5 + 0.5 * Math.sin((2 * Math.PI * pace * i) / N + turn)) ** 1.5;
            out[i] += (swell / h ** 0.7) * Math.sin(w * i + phase);
          }
        }
      }
      return finish(out, 0);
    },
  },
  {
    name: 'Glass Pad',
    build: () => {
      const out = new Float32Array(N);
      const levels: Array<[number, number]> = [[1, 1], [2, 0.15], [3, 0.5], [5, 0.3], [7, 0.2], [9, 0.12], [12, 0.1], [16, 0.05]];
      addLines(out, ensemble(16, (h) => levels.find(([n]) => n === h)?.[1] ?? 0, [-0.5, 0.4, 1.1], false, 141));
      return finish(out, 0);
    },
  },
  // ── Wave 23 and up (2026-12-25). Added at the end only: the numbers above are in saved songs ──
  {
    name: 'Orchestra Hit',
    build: () => {
      const out = new Float32Array(N);
      // Four octaves of a brassy section and the thud of the hall
      [[0.25, 0.5], [0.5, 1], [1, 0.9], [2, 0.6], [3, 0.35], [4, 0.25]].forEach(([ratio, level], n) => {
        const lines = ensemble(8, (h, hz) => (level / h) * (1 + formants(hz, [[1200, 900, 1.2]])), [-2.2, 0.3, 2.4], false, 201 + n, K * ratio);
        lines.forEach((line, i) => { line.decay = 0.22 / (1 + 0.1 * Math.floor(i / 3)); line.rise = 0.015; });
        addLines(out, lines);
      });
      addNoise(out, bandNoise(N, 900, 0.5, 207), 1, (t) => Math.exp(-t / 0.09));
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Minor Chord Stab',
    build: () => {
      const out = new Float32Array(N);
      // A whole minor chord on one key
      [1, 2 ** (3 / 12), 2 ** (7 / 12), 2].forEach((ratio, n) => {
        const lines = ensemble(10, (h) => 1 / h, [-1.2, 1.3], false, 211 + n, Math.round(K * ratio));
        lines.forEach((line, i) => { line.decay = 0.4 / (1 + 0.12 * Math.floor(i / 2)); line.rise = 0.008; });
        addLines(out, lines);
      });
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Pizzicato Strings',
    build: () => {
      const out = new Float32Array(N);
      const lines = ensemble(22, (h, hz) => (1 / h ** 0.8) * (1 + formants(hz, [[500, 300, 0.8], [2800, 600, 0.6]])), [-1.5, 0.1, 1.7], false, 221);
      lines.forEach((line, i) => { line.decay = 0.14 / (1 + 0.1 * Math.floor(i / 3)); });
      addLines(out, lines);
      addNoise(out, bandNoise(N, 1500, 0.5, 222), 0.8, (t) => Math.exp(-t / 0.006));
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Deep Choir',
    build: () => {
      const out = new Float32Array(N);
      // An octave below the key, as men sing it
      addLines(out, ensemble(30, (h, hz) => formants(hz, VOICE_OH) + (h <= 2 ? 0.4 : 0.02), [-0.9, -0.3, 0.4, 1.0], false, 231, K / 2));
      addNoise(out, bandNoise(N, 2400, 0.9, 232), 0.12);
      return finish(out, 0);
    },
  },
  {
    name: 'Bright Voices',
    build: () => {
      const out = new Float32Array(N);
      addLines(out, ensemble(22, (h, hz) => formants(hz, VOICE_EE) + (h === 1 ? 0.5 : 0.02), [-1.5, -0.5, 0.7, 1.6], false, 241));
      addNoise(out, bandNoise(N, 3500, 0.9, 242), 0.15);
      return finish(out, 0);
    },
  },
  {
    name: 'Whisper Choir',
    build: () => {
      const out = new Float32Array(N);
      addLines(out, ensemble(16, (_h, hz) => formants(hz, VOICE_AH), [-1.1, 0.9], false, 251));
      const tone = rmsOf(out);
      // More breath than tone, through the same mouth
      ([[700, 0.97, 1.2], [1150, 0.97, 0.9], [2600, 0.96, 0.7], [3400, 0.95, 0.5]] as const).forEach(([hz, r, level], n) => {
        addBurst(out, bandNoise(N, hz, r, 252 + n), tone * level);
      });
      return finish(out, 0);
    },
  },
  {
    name: 'Vocal Stab',
    build: () => {
      const out = new Float32Array(N);
      const lines = ensemble(22, (_h, hz) => formants(hz, VOICE_EH) + 0.03, [-0.8, 0.9], true, 261);
      lines.forEach((line) => { line.rise = 0.012; line.decay = 0.07; line.floor = 0.55; });
      addLines(out, lines);
      addNoise(out, bandNoise(HALF, 1600, 0.7, 262), 0.25, (t) => 1 + 5 * Math.exp(-t / 0.035));
      return finish(out, HALF);
    },
  },
  {
    name: 'Harp',
    build: () => {
      const out = new Float32Array(N);
      addLines(out, struck(18, (h) => 1 / h ** 1.1, (h) => 0.09 / (1 + 0.08 * h), (h) => 1 / (1 + 0.6 * h * h), 271));
      addNoise(out, bandNoise(HALF, 2200, 0.5, 272), 0.5, (t) => Math.exp(-t / 0.004));
      return finish(out, HALF);
    },
  },
  {
    name: 'Solo Cello',
    build: () => {
      const out = new Float32Array(N);
      soloTone(out, (h, hz) => (1 / h) * (0.15 + formants(hz, [[300, 160, 1.2], [700, 220, 1.2], [2400, 500, 0.9]])), 30, 0.3, 0.07);
      addNoise(out, bandNoise(HALF, 3000, 0.7, 281), 0.15);
      return finish(out, HALF);
    },
  },
  {
    name: 'Tremolo Strings',
    build: () => {
      const out = new Float32Array(N);
      addLines(out, ensemble(12, (h) => 1 / h ** 0.6, [-1.5, 0.2, 1.7], false, 291));
      addLines(out, ensemble(6, (h) => 0.6 / h ** 0.6, [-2.6, 3.1], false, 292, 2 * K));
      // Bows shaking 11 times a second: 13 turns in the RAM
      for (let i = 0; i < N; i++) out[i] *= 0.55 + 0.45 * Math.sin((TWO_PI * 13 * i) / N);
      return finish(out, 0);
    },
  },
  {
    name: 'Buzzing String',
    build: () => {
      const out = new Float32Array(N);
      // The bridge keeps the top alive after the pluck, over a drone a fourth below
      addLines(out, struck(26, (h) => (1 / h ** 0.3) * (0.3 + formants(h * 261, [[1900, 900, 1]])), (h) => 0.1 / (1 + 0.02 * h), () => 0.55, 301));
      addLines(out, [{ cycles: 0.75 * K, amp: 0.25, phase: 0 }]);
      return finish(out, HALF);
    },
  },
  {
    name: 'Soft Horns',
    build: () => {
      const out = new Float32Array(N);
      const lines = ensemble(12, (h, hz) => Math.exp(-(((hz - 420) / 380) ** 2)) + 0.05 / h, [-0.7, 0.1, 0.8], true, 311);
      lines.forEach((line, i) => { line.rise = 0.06 + 0.012 * Math.floor(i / 3); });
      addLines(out, lines);
      return finish(out, HALF);
    },
  },
  {
    name: 'Solo Trumpet',
    build: () => {
      const out = new Float32Array(N);
      soloTone(out, (h, hz) => Math.exp(-(((hz - 1300) / 1100) ** 2)) + 0.3 / h, 22, 0.25, 0.03);
      return finish(out, HALF);
    },
  },
  {
    name: 'Low Brass',
    build: () => {
      const out = new Float32Array(N);
      const lines = ensemble(34, (h, hz) => Math.exp(-(((hz - 450) / 650) ** 2)) + 0.25 / h, [-0.5, 0.5], true, 331, K / 2);
      lines.forEach((line, i) => { line.rise = 0.03 + 0.004 * Math.floor(i / 2); });
      addLines(out, lines);
      return finish(out, HALF);
    },
  },
  {
    name: 'Pan Pipes',
    build: () => {
      const out = new Float32Array(N);
      // A stopped pipe: odd harmonics, and a puff of air in front
      soloTone(out, (h) => [1, 0.02, 0.12, 0, 0.03][h - 1], 5, 0.1, 0.05);
      addNoise(out, bandNoise(HALF, 2600, 0.6, 341), 0.3, (t) => 1 + 2 * Math.exp(-t / 0.05));
      return finish(out, HALF);
    },
  },
  {
    name: 'Bamboo Flute',
    build: () => {
      const out = new Float32Array(N);
      soloTone(out, (h) => [1, 0.6, 0.3, 0.25, 0.1, 0.08][h - 1], 6, 0.4, 0.06, 3.4);
      addNoise(out, bandNoise(HALF, 1800, 0.8, 351), 0.8, (t) => 1 + 3 * Math.exp(-t / 0.08));
      return finish(out, HALF);
    },
  },
  {
    name: 'Pipe Organ',
    build: () => {
      const out = new Float32Array(N);
      const lines: Line[] = [];
      // Six ranks of pipes, the low ones slower to speak
      for (const [ratio, level] of [[0.5, 0.7], [1, 1], [2, 0.8], [3, 0.5], [4, 0.6], [8, 0.35]]) {
        for (let k = 1; k <= 4; k++) lines.push({ cycles: ratio * k * K, amp: level / k ** 1.5, phase: k + 2 * ratio, rise: 0.02 * (1 + 1 / ratio) });
      }
      addLines(out, lines);
      addNoise(out, bandNoise(HALF, 2000, 0.8, 361), 0.08, (t) => 1 + 10 * Math.exp(-t / 0.04));
      return finish(out, HALF);
    },
  },
  {
    name: 'Clarinet',
    build: () => {
      const out = new Float32Array(N);
      // Odd harmonics below, the even ones join higher up, and the reed's own band near 1500 Hz
      soloTone(out, (h, hz) => (h % 2 ? 1 / h ** 0.9 : h < 6 ? 0.04 : 0.5 / h) * (0.5 + formants(hz, [[1500, 400, 1.6], [3200, 600, 1]])), 20, 0.08, 0.03);
      addNoise(out, bandNoise(HALF, 2500, 0.8, 371), 0.08);
      return finish(out, HALF);
    },
  },
  {
    name: 'Accordion',
    build: () => {
      const out = new Float32Array(N);
      // Three reeds per note, tuned apart on purpose
      addLines(out, ensemble(22, (h, hz) => ((h % 2 ? 1 : 0.6) / h ** 0.6) * (0.5 + formants(hz, [[1500, 700, 1]])), [-5, 0, 6], false, 381));
      return finish(out, 0);
    },
  },
  {
    name: 'Church Bell',
    build: () => {
      const out = new Float32Array(N);
      const random = randomSource(391);
      const lines: Line[] = [];
      // Hum, prime and minor third ring on and beat; the rest is the stroke
      for (const [ratio, amp, decay] of [[0.5, 0.5, 0], [1, 1, 0], [1.2, 0.7, 0], [1.5, 0.35, 0.1], [2, 0.6, 0.1], [2.5, 0.3, 0.08], [2.67, 0.25, 0.08], [3, 0.3, 0.06], [4, 0.25, 0.05], [5.33, 0.15, 0.04]]) {
        const cycles = 2 * Math.round((K * ratio) / 2);
        for (const twin of decay ? [0] : [0, 2]) {
          lines.push({ cycles: cycles + twin, amp: decay ? amp * 2.5 : amp, phase: TWO_PI * random(), decay: decay || undefined });
        }
      }
      addLines(out, lines);
      return finish(out, HALF);
    },
  },
  {
    name: 'Rubbed Glass',
    build: () => {
      const out = new Float32Array(N);
      addLines(out, [
        { cycles: K, amp: 1, phase: 0 }, { cycles: K + 1, amp: 0.5, phase: 1 }, { cycles: 2 * K, amp: 0.08, phase: 2 },
        { cycles: 3 * K + 1, amp: 0.12, phase: 3 }, { cycles: Math.round(5.4 * K), amp: 0.04, phase: 4 },
      ]);
      addNoise(out, bandNoise(N, 5200, 0.9, 401), 0.1, (t) => 0.2 + 0.8 * swing(t, 7));
      return finish(out, 0);
    },
  },
  {
    name: 'Gong',
    build: () => {
      const out = new Float32Array(N);
      const random = randomSource(411);
      const lines: Line[] = [];
      // The high partials bloom after the stroke
      [1, 1.32, 1.71, 2.04, 2.45, 2.92, 3.37, 3.96, 4.61, 5.3, 6.1, 7.2, 8.5].forEach((ratio, i) => {
        const cycles = 2 * Math.round((K * 0.5 * ratio) / 2);
        for (const twin of [0, 2]) lines.push({ cycles: cycles + twin, amp: 1 / (1 + 0.12 * i), phase: TWO_PI * random(), rise: i < 3 ? undefined : 0.045 * i });
      });
      addLines(out, lines);
      return finish(out, HALF);
    },
  },
  {
    name: 'Steel Drum',
    build: () => {
      const out = new Float32Array(N);
      addLines(out, [
        { cycles: K, amp: 1, phase: 0, decay: 0.45 }, { cycles: 2 * K + 1, amp: 0.7, phase: 1, decay: 0.35 },
        { cycles: 3 * K, amp: 0.2, phase: 2, decay: 0.2 }, { cycles: 4 * K - 2, amp: 0.35, phase: 3, decay: 0.25 },
        { cycles: Math.round(5.7 * K), amp: 0.3, phase: 4, decay: 0.05 }, { cycles: Math.round(8.3 * K), amp: 0.2, phase: 5, decay: 0.03 },
      ]);
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Vibraphone',
    build: () => {
      const out = new Float32Array(N);
      addLines(out, [
        { cycles: K, amp: 1, phase: 0 }, { cycles: 4 * K, amp: 0.25, phase: 1, decay: 0.09, floor: 0.25 },
        { cycles: 2 * Math.round((9.9 * K) / 2), amp: 0.2, phase: 2, decay: 0.04 },
      ]);
      // The motor: 5.2 turns a second, three in the loop
      for (let i = 0; i < N; i++) out[i] *= 0.75 + 0.25 * Math.sin((TWO_PI * 6 * i) / N);
      return finish(out, HALF);
    },
  },
  {
    name: 'Timpani',
    build: () => {
      const out = new Float32Array(N);
      addLines(out, [
        { cycles: K, amp: 1, phase: 0, decay: 0.5 }, { cycles: Math.round(1.5 * K), amp: 0.6, phase: 1, decay: 0.35 },
        { cycles: 2 * K - 1, amp: 0.4, phase: 2, decay: 0.25 }, { cycles: Math.round(2.44 * K), amp: 0.25, phase: 3, decay: 0.2 },
        { cycles: Math.round(2.9 * K), amp: 0.15, phase: 4, decay: 0.15 },
      ]);
      glide(out, 180, 95, 0.02, 0.05, 0.8);
      addNoise(out, bandNoise(N, 300, 0.7, 431), 1.2, (t) => Math.exp(-t / 0.012));
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Electric Piano',
    build: () => {
      const out = new Float32Array(N);
      addLines(out, struck(8, (h) => [1, 0.5, 0.3, 0.2, 0.12, 0.08, 0.05, 0.03][h - 1], () => 0.12, (h) => (h === 1 ? 0.9 : 0.6 / h), 441));
      addLines(out, [{ cycles: 2 * Math.round((7.1 * K) / 2), amp: 0.35, phase: 0, decay: 0.035 }]);  // the tine
      return finish(out, HALF);
    },
  },
  {
    name: 'Harpsichord',
    build: () => {
      const out = new Float32Array(N);
      // Plucked a ninth of the way along the string
      addLines(out, struck(26, (h) => Math.abs(Math.sin((Math.PI * h) / 9)) / h ** 0.35 + 0.05, (h) => 0.1 / (1 + 0.04 * h), (h) => 0.4 / (1 + 0.015 * h * h), 451));
      addNoise(out, bandNoise(HALF, 3500, 0.4, 452), 0.7, (t) => Math.exp(-t / 0.003));
      return finish(out, HALF);
    },
  },
  {
    name: 'Kick Drum',
    build: () => {
      const out = new Float32Array(N);
      glide(out, 170, 48, 0.035, 0.2);
      addBurst(out, bandNoise(N, 3000, 0.4, 461), 0.25, (t) => Math.exp(-t / 0.003));
      drive(out, 2.5);
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Snare Drum',
    build: () => {
      const out = new Float32Array(N);
      glide(out, 260, 185, 0.02, 0.09);
      glide(out, 420, 330, 0.02, 0.06, 0.5);
      addBurst(out, bandNoise(N, 3200, 0.35, 471), 0.5, (t) => Math.exp(-t / 0.1));
      drive(out, 2);
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Tom Drum',
    build: () => {
      const out = new Float32Array(N);
      glide(out, 220, 125, 0.07, 0.28);
      glide(out, 330, 190, 0.07, 0.1, 0.3);
      addBurst(out, bandNoise(N, 1200, 0.5, 481), 0.15, (t) => Math.exp(-t / 0.01));
      drive(out, 1.5);
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Hand Clap',
    build: () => {
      const out = new Float32Array(N);
      // Three pairs of hands a hundredth of a second apart, then the room
      addBurst(out, bandNoise(N, 1300, 0.75, 491), 1, (t) => (t < 0.033 ? Math.exp(-(t % 0.011) / 0.004) : Math.exp(-(t - 0.033) / 0.09)));
      drive(out, 1.5);
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Hand Drum',
    build: () => {
      const out = new Float32Array(N);
      glide(out, 330, 245, 0.015, 0.22);
      glide(out, 575, 545, 0.01, 0.07, 0.35);
      addBurst(out, bandNoise(N, 2500, 0.5, 501), 0.3, (t) => Math.exp(-t / 0.008));
      drive(out, 1.5);
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Crash Cymbal',
    build: () => {
      const out = new Float32Array(N);
      const random = randomSource(511);
      addLines(out, Array.from({ length: 30 }, () => (
        { cycles: Math.round(2800 + 5000 * random()), amp: 0.5 + random(), phase: TWO_PI * random(), decay: 0.15 + 0.4 * random() }
      )));
      addBurst(out, bandNoise(N, 5500, 0.3, 512), 2, (t) => Math.exp(-t / 0.3));
      drive(out, 1.5);
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Fretless Bass',
    build: () => {
      const out = new Float32Array(N);
      // The finger slides up into the note
      soloTone(out, (h, hz) => (1 / h ** 1.5) * (1 + formants(hz, [[750, 350, 1.5]])), 20, 0.2, 0.012, 2.5);
      return finish(out, HALF);
    },
  },
  {
    name: 'Slap Bass',
    build: () => {
      const out = new Float32Array(N);
      // Bottom and top with the middle scooped out
      addLines(out, struck(26, (h) => (1 / h ** 0.5) * (1 - 0.8 * Math.exp(-(((h * 261 - 700) / 350) ** 2))), () => 0.035, (h) => 0.6 / (1 + 0.02 * h * h), 531));
      addNoise(out, bandNoise(HALF, 3000, 0.4, 532), 1.5, (t) => Math.exp(-t / 0.003));
      return finish(out, HALF);
    },
  },
  {
    name: 'Resonant Bass',
    build: () => {
      const out = new Float32Array(N);
      // A filter peak that falls from the top to the first harmonic and stays there
      moving(out, 24, (h, hz, t) => (1 / h) * (0.35 + 3 * Math.exp(-(((hz - 260 - 2600 * Math.exp(-t / 0.11)) / 260) ** 2))));
      return finish(out, HALF);
    },
  },
  {
    name: 'Sweeping Pad',
    build: () => {
      const out = new Float32Array(N);
      // A peak that travels three octaves up and back once per loop
      moving(out, 24, (h, hz, t) => (1 / h) * (0.3 + 2.5 * Math.exp(-(((hz - 400 * 8 ** swing(t)) / (150 + 0.15 * hz)) ** 2))), 0.7);
      return finish(out, 0);
    },
  },
  {
    name: 'Shimmer Pad',
    build: () => {
      const out = new Float32Array(N);
      // A quiet floor, and high octaves and fifths that glint one after the other
      moving(out, 20, (h, _hz, t) => (h <= 2 ? 0.8 / h : [3, 4, 6, 8, 12, 16, 20].includes(h) ? 0.5 * swing(t + 0.17 * h, 1 + (h % 3)) ** 2 : 0), 0.5);
      return finish(out, 0);
    },
  },
  {
    name: 'Morphing Voices',
    build: () => {
      const out = new Float32Array(N), bright = new Float32Array(N), dark = new Float32Array(N);
      // The same singers (same seed) on two vowels, and the mouth moves from one to the other
      addLines(bright, ensemble(22, (_h, hz) => formants(hz, VOICE_EE) + 0.02, [-1.2, 0.3, 1.4], false, 571));
      addLines(dark, ensemble(22, (h, hz) => formants(hz, VOICE_OH) + (h === 1 ? 0.3 : 0.02), [-1.2, 0.3, 1.4], false, 571));
      const a = 1 / rmsOf(bright), b = 1 / rmsOf(dark);
      for (let i = 0; i < N; i++) { const m = swing(i / RATE); out[i] = (1 - m) * a * bright[i] + m * b * dark[i]; }
      return finish(out, 0);
    },
  },
  {
    name: 'Warm Pad',
    build: () => {
      const out = new Float32Array(N);
      addLines(out, ensemble(40, (h) => 1 / h ** 1.7, [-0.9, -0.3, 0.3, 0.9], false, 581, K / 2));
      addLines(out, ensemble(6, (h) => 0.5 / h ** 2, [-1.3, 1.2], false, 582));
      return finish(out, 0);
    },
  },
  {
    name: 'Digital Rain',
    build: () => {
      const out = new Float32Array(N);
      const random = randomSource(591);
      const notes = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16], step = N / 32;
      // 32 short notes from the harmonics of the key; every fourth is the key itself or its octave
      for (let n = 0; n < 32; n++) {
        const h = n % 4 === 0 ? 1 + ((n / 4) % 2) : notes[Math.floor(random() * notes.length)];
        const w = (TWO_PI * h * K) / N;
        for (let i = 0; i < step; i++) {
          out[n * step + i] = Math.min(1, i / 16, (step - i) / 16) * Math.exp(-i / 140) * Math.sin(w * (n * step + i));
        }
      }
      return finish(out, 0);
    },
  },
  {
    name: 'Overtone Sweep',
    build: () => {
      const out = new Float32Array(N);
      // One harmonic at a time whistles up to the sixteenth and back, over the key note
      moving(out, 20, (h, _hz, t) => (h === 1 ? 0.5 : 0) + Math.exp(-(((h - 2 - 14 * swing(t)) / 0.9) ** 2)));
      return finish(out, 0);
    },
  },
  {
    name: 'Ring Modulator',
    build: () => {
      const out = new Float32Array(N);
      const a = (TWO_PI * K) / N, b = (TWO_PI * Math.round(2.76 * K)) / N, c = (TWO_PI * Math.round(3.52 * K)) / N;
      for (let i = 0; i < N; i++) out[i] = Math.sin(a * i) * Math.sin(b * i) + 0.6 * Math.sin(2 * a * i) * Math.sin(c * i) + 0.3 * Math.sin(a * i);
      return finish(out, 0);
    },
  },
  {
    name: 'Sync Sweep',
    build: () => {
      const out = new Float32Array(N);
      // A second oscillator restarted by the first, its own pitch going up and down
      for (let i = 0; i < N; i++) {
        const p = ((K * i) / N) % 1;
        out[i] = Math.sin(TWO_PI * (1.5 + 4 * swing(i / RATE)) * p) * (1 - p);
      }
      return finish(out, 0);
    },
  },
  {
    name: 'Wind',
    build: () => {
      const out = new Float32Array(N);
      ([[350, 0.985, 0], [800, 0.98, 0.33], [1700, 0.97, 0.66]] as const).forEach(([hz, r, turn], n) => {
        addBurst(out, bandNoise(N, hz, r, 631 + n), 1, (t) => 0.15 + swing(t + (turn * N) / RATE) ** 2);
      });
      return finish(out, 0);
    },
  },
  {
    name: 'Laser Zap',
    build: () => {
      const out = new Float32Array(N);
      glide(out, 3600, 180, 0.08, 0.28);
      glide(out, 5200, 260, 0.08, 0.2, 0.5);
      drive(out, 1.5);
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Explosion',
    build: () => {
      const out = new Float32Array(N);
      addBurst(out, bandNoise(N, 110, 0.8, 651), 1, (t) => Math.exp(-t / 0.4));
      addBurst(out, bandNoise(N, 900, 0.3, 652), 0.6, (t) => Math.exp(-t / 0.09));
      glide(out, 95, 38, 0.1, 0.3, 2);
      drive(out, 2.5);
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Water Drops',
    build: () => {
      const out = new Float32Array(N);
      const random = randomSource(661);
      for (let n = 0; n < 9; n++) {
        const hz = 700 + 1100 * random();
        glide(out, hz, hz * 1.7, 0.04, 0.05, 0.6 + 0.4 * random(), n * 0.115 + 0.03 * random());
      }
      return finish(out, ONE_SHOT_LOOP);
    },
  },
  {
    name: 'Breaking Glass',
    build: () => {
      const out = new Float32Array(N);
      const random = randomSource(671);
      addBurst(out, bandNoise(N, 5000, 0.3, 672), 1, (t) => Math.exp(-t / 0.04));
      // The crash, then splinters that ring as they land
      for (let n = 0; n < 28; n++) {
        const hz = 2200 + 4300 * random();
        glide(out, hz, hz, 1, 0.03 + 0.08 * random(), 0.3 + 0.5 * random(), 0.7 * random() ** 1.5);
      }
      drive(out, 1.5);
      return finish(out, ONE_SHOT_LOOP);
    },
  },
];

export const CMI_COMPUTED_WAVE_NAMES: readonly string[] = RECIPES.map((r) => r.name);

const built = new Map<number, CMIComputedWave>();

/** The wave of a wave number from 9 up, or null for the one-cycle waves and Wave RAM. Computed once. */
export function computedCmiWave(wave: number): CMIComputedWave | null {
  const recipe = RECIPES[wave - CMI_FIRST_COMPUTED_WAVE];
  if (!recipe) return null;
  let made = built.get(wave);
  if (!made) { made = recipe.build(); built.set(wave, made); }
  return made;
}

/** Levels of the first harmonics of C-4 in a computed wave, for the harmonic page (highest = 1). */
export function computedCmiHarmonics(wave: number, count: number): number[] {
  const data = computedCmiWave(wave)?.data;
  const levels = new Array<number>(count).fill(0);
  if (!data) return levels;
  for (let h = 1; h <= count && h * K < N / 2; h++) {
    let re = 0, im = 0;
    const w = (2 * Math.PI * h * K) / N;
    for (let i = 0; i < N; i++) { re += data[i] * Math.cos(w * i); im += data[i] * Math.sin(w * i); }
    levels[h - 1] = Math.hypot(re, im);
  }
  const top = Math.max(...levels) || 1;
  return levels.map((v) => v / top);
}
