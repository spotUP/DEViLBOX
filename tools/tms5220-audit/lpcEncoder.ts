/**
 * lpcEncoder.ts — analyse a recording into Speak & Spell chip frames
 * (energy, pitch, K1 to K10, one frame per 25 ms), quantised to the chip's own tables.
 *
 * The tables are read from the chip source (wasm/chip-players/mame-wasm/tms5220/TMS5220Synth.cpp),
 * the only copy in the repo; a frame can only hold table indices, never a free value.
 * The settings (pre-emphasis, window position, level constants) are not chosen by ear:
 * newWordsTrial.ts fits them so that a ROM word played through the chip and encoded
 * again comes back as its own frames.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import type { TMS5220Frame } from '../../src/engine/speech/tms5220PhonemeMap';
import { FRAME_K_MAX } from '../../src/engine/speech/tms5220FrameBuffer';

const CHIP_SOURCE = join(dirname(fileURLToPath(import.meta.url)), '../../wasm/chip-players/mame-wasm/tms5220/TMS5220Synth.cpp');
export const CHIP_RATE = 8000;
export const FRAME_SAMPLES = 200;
const NOISE_LEVEL = 64; // unvoiced excitation is +0x40 / ~0x3F in the chip source
const MIN_LAG = 30;     // below the pitch table (41), so a too-high voice is seen, not folded
const MAX_LAG = 160;

export interface ChipTables { energy: number[]; pitch: number[]; k: number[][]; chirp: number[] }

export function loadChipTables(): ChipTables {
  const src = readFileSync(CHIP_SOURCE, 'utf8').replace(/\/\/.*$/gm, '');
  const body = (re: RegExp): string => {
    const m = re.exec(src);
    if (!m) throw new Error(`chip table not found: ${re}`);
    return m[1];
  };
  const ints = (s: string): number[] => (s.match(/-?\d+/g) ?? []).map(Number);
  const energy = ints(body(/energy_table\[16\]\s*=\s*\{([^}]*)\}/));
  const pitch = ints(body(/pitch_table\[32\]\s*=\s*\{([^}]*)\}/));
  const k = (body(/ktable\[NUM_K\]\[32\]\s*=\s*\{([\s\S]*?)\n\};/).match(/\{[^}]*\}/g) ?? [])
    .map((row, i) => ints(row).slice(0, FRAME_K_MAX[i] + 1));
  const chirp = (body(/int16_t chirptable\[52\]\s*=\s*\{([\s\S]*?)\};/).match(/0x[0-9a-f]+/gi) ?? [])
    .map(h => { const v = parseInt(h, 16); return v > 127 ? v - 256 : v; });
  if (energy.length !== 16 || pitch.length !== 32 || k.length !== 10 || chirp.length !== 52) {
    throw new Error(`chip tables have the wrong size: ${energy.length} ${pitch.length} ${k.length} ${chirp.length}`);
  }
  return { energy, pitch, k, chirp };
}

/** Windowed-sinc resampler (Hann, 64 zero crossings a side). */
export function resample(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return x;
  const fc = Math.min(1, to / from) * 0.97; // cutoff as a fraction of the input Nyquist
  const half = Math.ceil(64 / fc);
  const out = new Float32Array(Math.floor(x.length * to / from));
  for (let n = 0; n < out.length; n++) {
    const t = n * from / to;
    const i0 = Math.floor(t);
    let acc = 0;
    for (let i = Math.max(0, i0 - half); i <= Math.min(x.length - 1, i0 + half); i++) {
      const d = i - t;
      const a = Math.PI * d * fc;
      acc += x[i] * (d === 0 ? 1 : Math.sin(a) / a) * (0.5 + 0.5 * Math.cos(Math.PI * d / (half + 1)));
    }
    out[n] = acc * fc;
  }
  return out;
}

export interface EncoderSettings {
  /**
   * What the voiced analysis removes first, so that the chip's pulse looks flat to it:
   * chirpOrder > 0 = the inverse of the chip's own pulse, as a filter of that order;
   * chirpOrder 0 = plain first-order pre-emphasis. Unvoiced frames get neither (the chip's noise is flat).
   */
  preEmphasis: number;
  chirpOrder: number;
  /** Analysis window, samples at 8 kHz. */
  windowLen: number;
  /** Where the window centre of frame n sits: n * 200 + centerOffset. */
  centerOffset: number;
  /** Normalised autocorrelation at the pitch lag above which a frame is voiced. */
  voicedThreshold: number;
  /** Residual level to energy table value, voiced and unvoiced. */
  gainVoiced: number;
  gainUnvoiced: number;
}

/** One analysed frame before quantising. */
export interface RawFrame {
  /** Coefficients and residual level read as a voiced frame, and as an unvoiced one. */
  voiced: { k: number[]; residual: number };
  unvoiced: { k: number[]; residual: number };
  lag: number;
  periodicity: number;
}

function windowed(x: Float32Array, centre: number, len: number): Float64Array {
  const w = new Float64Array(len);
  const start = Math.round(centre - len / 2);
  for (let i = 0; i < len; i++) w[i] = (x[start + i] ?? 0) * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (len - 1)));
  return w;
}

/** Reflection coefficients to the predictor 1, a1 .. ap. */
export function predictor(k: number[]): number[] {
  let a = [1];
  for (let m = 1; m <= k.length; m++) {
    const next = a.slice();
    next[m] = k[m - 1];
    for (let i = 1; i < m; i++) next[i] = a[i] + k[m - 1] * a[m - i];
    a = next;
  }
  return a;
}

/** The filter the voiced analysis runs first (see EncoderSettings.chirpOrder). */
function voicedPrefilter(s: EncoderSettings, t: ChipTables): number[] {
  if (s.chirpOrder <= 0) return [1, -s.preEmphasis];
  return predictor(reflection(Float64Array.from(t.chirp), s.chirpOrder).k);
}

/** Reflection coefficients in the chip's sign (K1 near -1 for a dull sound), and the residual energy. */
export function reflection(w: Float64Array, order = 10): { k: number[]; error: number; r0: number } {
  const r = new Float64Array(order + 1);
  for (let l = 0; l <= order; l++) { let s = 0; for (let i = l; i < w.length; i++) s += w[i] * w[i - l]; r[l] = s; }
  const k: number[] = new Array(order).fill(0);
  if (r[0] <= 1e-12) return { k, error: 0, r0: 0 };
  let a = [1];
  let e = r[0] * (1 + 1e-9);
  for (let m = 1; m <= order; m++) {
    let acc = r[m];
    for (let i = 1; i < m; i++) acc += a[i] * r[m - i];
    const km = -acc / e;
    k[m - 1] = km;
    const next = a.slice();
    next[m] = km;
    for (let i = 1; i < m; i++) next[i] = a[i] + km * a[m - i];
    a = next;
    e *= 1 - km * km;
  }
  return { k, error: e, r0: r[0] };
}

export function analyse(x: Float32Array, s: EncoderSettings, t: ChipTables, withPitch = true): RawFrame[] {
  const pre = voicedPrefilter(s, t);
  const flat = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) { let a = 0; for (let j = 0; j < pre.length && j <= i; j++) a += pre[j] * x[i - j]; flat[i] = a; }
  // Pitch is read from a smoothed copy (two 5-sample averages, nulls at 1.6 kHz).
  const lp = new Float32Array(x.length);
  for (let pass = 0, src = x; pass < 2; pass++, src = lp.slice()) {
    for (let i = 0; i < x.length; i++) { let a = 0; for (let j = -2; j <= 2; j++) a += src[i + j] ?? 0; lp[i] = a / 5; }
  }
  const winGain = (() => { let g = 0; for (let i = 0; i < s.windowLen; i++) g += (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (s.windowLen - 1))) ** 2; return g; })();
  const frames: RawFrame[] = [];
  for (let n = 0; n * FRAME_SAMPLES + s.centerOffset < x.length; n++) {
    const centre = n * FRAME_SAMPLES + s.centerOffset;
    const read = (sig: Float32Array) => {
      const { k, error } = reflection(windowed(sig, centre, s.windowLen));
      return { k, residual: Math.sqrt(Math.max(0, error) / winGain) };
    };
    const voiced = read(flat), unvoiced = read(x);
    if (!withPitch) { frames.push({ voiced, unvoiced, lag: 0, periodicity: 0 }); continue; }
    // Normalised autocorrelation over 2 * MAX_LAG samples around the centre.
    const a0 = Math.round(centre - MAX_LAG);
    let best = 0, bestLag = 0;
    const score: number[] = [];
    for (let lag = MIN_LAG; lag <= MAX_LAG; lag++) {
      let xy = 0, xx = 0, yy = 0;
      for (let i = a0; i < a0 + MAX_LAG; i++) {
        const u = lp[i] ?? 0, v = lp[i + lag] ?? 0;
        xy += u * v; xx += u * u; yy += v * v;
      }
      const c = xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : 0;
      score[lag] = c;
      if (c > best) { best = c; bestLag = lag; }
    }
    // A half or a third of the best lag that is nearly as strong is the real period: no octave drop.
    for (const div of [3, 2]) {
      const lag = Math.round(bestLag / div);
      if (lag >= MIN_LAG && Math.max(score[lag - 1] ?? 0, score[lag], score[lag + 1]) >= 0.85 * best) {
        bestLag = score[lag - 1] > score[lag] ? lag - 1 : score[lag + 1] > score[lag] ? lag + 1 : lag;
        break;
      }
    }
    frames.push({ voiced, unvoiced, lag: bestLag, periodicity: best });
  }
  return frames;
}

const nearest = (table: number[], value: number, from = 0): number => {
  let bi = from;
  for (let i = from; i < table.length; i++) if (Math.abs(table[i] - value) < Math.abs(table[bi] - value)) bi = i;
  return bi;
};

/** Level of the chip's excitation per unit of energy: the pulse once per pitch period, or noise. */
export function excitationRms(t: ChipTables, pitchIndex: number): number {
  if (pitchIndex === 0) return NOISE_LEVEL;
  const period = t.pitch[pitchIndex];
  let s = 0; for (let i = 0; i < Math.min(period, t.chirp.length); i++) s += t.chirp[i] * t.chirp[i];
  return Math.sqrt(s / period);
}

/**
 * Raw frames to table indices. `level` scales the recording (its loudness is arbitrary);
 * 1 for chip output. Frames below the lowest sounding energy become silence (energy 0).
 */
export function quantise(raw: RawFrame[], s: EncoderSettings, t: ChipTables, level = 1): TMS5220Frame[] {
  return raw.map((f) => {
    const voiced = f.periodicity >= s.voicedThreshold;
    const pitch = voiced ? nearest(t.pitch, f.lag, 1) : 0;
    const part = voiced ? f.voiced : f.unvoiced;
    const value = part.residual * level * (voiced ? s.gainVoiced : s.gainUnvoiced) / excitationRms(t, pitch);
    // Index 0 is silence, 1 has table value 0, 15 is the stop code: sounding frames use 2 to 14.
    const energy = value < 0.5 ? 0 : nearest(t.energy.slice(0, 15), value, 2);
    const k = part.k.map((v, i) => nearest(t.k[i], v * 512));
    return { k, energy, pitch, unvoiced: !voiced, durationMs: 25 };
  });
}

/** The energy value (not index) a frame would get at level 1; used to set the level of a recording. */
export function energyValue(f: RawFrame, s: EncoderSettings, t: ChipTables): number {
  const voiced = f.periodicity >= s.voicedThreshold;
  return (voiced ? f.voiced.residual * s.gainVoiced : f.unvoiced.residual * s.gainUnvoiced) / excitationRms(t, voiced ? nearest(t.pitch, f.lag, 1) : 0);
}

/** Drop silent frames at both ends. */
export function trimFrames(frames: TMS5220Frame[]): TMS5220Frame[] {
  let a = 0, b = frames.length;
  while (a < b && frames[a].energy === 0) a++;
  while (b > a && frames[b - 1].energy === 0) b--;
  return frames.slice(a, b);
}

/** Size in the ROM's own bit format: silence 4 bits, unvoiced 29, voiced 50, repeat 11, stop 4. */
export function romBytes(frames: TMS5220Frame[]): number {
  let bits = 4, prev: number[] | null = null;
  for (const f of frames) {
    if (f.energy === 0) { bits += 4; continue; }
    const n = f.unvoiced ? 4 : 10;
    const same = prev !== null && prev.length === n && f.k.slice(0, n).every((v, i) => v === prev![i]);
    bits += same ? 11 : f.unvoiced ? 29 : 50;
    prev = f.k.slice(0, n);
  }
  return Math.ceil(bits / 8);
}
