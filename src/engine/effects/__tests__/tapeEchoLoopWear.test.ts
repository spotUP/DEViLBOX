/**
 * The tape echo wears its repeats inside the feedback loop: every repeat is a
 * recording of the repeat before it, so it comes back lower, darker and with
 * softer peaks. And the loop is safe: it cannot run away, click or go NaN.
 *
 * Owner, 2026-12-02: "i am not happy with how our tape echo degrades quality it
 * does not sound like a real tape echo."
 * Spec: thoughts/shared/plans/2026-12-02_tape-echo-degradation-spec.md
 * Plan + measured tables: thoughts/shared/plans/2026-12-02_tape-echo-degradation.md
 *
 * The real worklet (public/tapedelay/TapeDelay.worklet.js) runs here block by
 * block on real samples from the repo: a TR-707 snare and a held Casio MT-40 clarinet note.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { tapeEchoOptions, tapeEchoParam, TAPE_ECHO_DEFAULTS, TAPE_ECHO_PARAMS } from '../TapeDelayEffect';
import { TAPE_ECHO_PRESETS } from '@constants/tapeEchoPresets';

const ROOT = resolve(__dirname, '../../../..');
const SR = 44100; // the samples' own rate; the worklet scales everything to it
const BLOCK = 128;

type Proc = {
  port: { onmessage: ((e: { data: unknown }) => void) | null };
  process(i: Float32Array[][], o: Float32Array[][]): boolean;
  _target: { fb: number; lpL: number; lpR: number };
  noise: Int32Array;
  delayTarget: number;
  _targets(): void;
};
let Processor: (new () => Proc) & { CURVES: Float32Array[]; LUT_RANGE: number };

beforeAll(() => {
  const src = readFileSync(resolve(ROOT, 'public/tapedelay/TapeDelay.worklet.js'), 'utf8');
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class { port = { postMessage: () => {}, onmessage: null }; },
    registerProcessor: (_n: string, cls: typeof Processor) => { Processor = cls; },
    sampleRate: SR,
    currentTime: 0,
  };
  new Function(...Object.keys(scope), src)(...Object.values(scope));
});

/** Mono samples of a PCM WAV file (16 or 24 bit), first channel. */
function readWav(path: string): Float32Array {
  const b = readFileSync(resolve(ROOT, path));
  let pos = 12, channels = 1, bits = 16;
  for (;;) {
    const id = b.toString('latin1', pos, pos + 4), size = b.readUInt32LE(pos + 4);
    if (id === 'fmt ') { channels = b.readUInt16LE(pos + 10); bits = b.readUInt16LE(pos + 22); }
    if (id === 'data') {
      const bytes = bits / 8, n = Math.floor(size / (bytes * channels));
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const at = pos + 8 + i * bytes * channels;
        out[i] = bits === 24 ? b.readIntLE(at, 3) / 8388608 : b.readInt16LE(at) / 32768;
      }
      return out;
    }
    pos += 8 + size + (size & 1);
  }
}

type Params = Record<string, number>;
const set = (p: Proc, params: Params): void => {
  for (const [param, value] of Object.entries(params)) p.port.onmessage!({ data: { param, value } });
};

interface Step { atSec: number; params: Params }

/** Run the worklet over `input` (then silence) for `seconds`; optional timed parameter changes. */
function render(params: Params, input: Float32Array | null, seconds: number, steps: Step[] = [], gain = 1, setup?: (p: Proc) => void): { l: Float32Array; r: Float32Array } {
  const p = new Processor();
  set(p, params);
  setup?.(p);
  const total = Math.ceil(seconds * SR / BLOCK) * BLOCK;
  const l = new Float32Array(total), r = new Float32Array(total);
  const x = new Float32Array(BLOCK), oL = new Float32Array(BLOCK), oR = new Float32Array(BLOCK);
  let next = 0;
  for (let pos = 0; pos < total; pos += BLOCK) {
    while (next < steps.length && steps[next].atSec * SR <= pos) set(p, steps[next++].params);
    for (let i = 0; i < BLOCK; i++) x[i] = input ? gain * (input[pos + i] ?? 0) : 0;
    p.process(input ? [[x, x]] : [[]], [[oL, oR]]);
    l.set(oL, pos); r.set(oR, pos);
  }
  return { l, r };
}

const db = (v: number): number => (v > 0 ? 20 * Math.log10(v) : -Infinity);
const peak = (y: Float32Array, from = 0, to = y.length): number => {
  let m = 0;
  for (let i = from; i < to; i++) { const a = Math.abs(y[i]); if (a > m) m = a; }
  return m;
};
const rms = (y: Float32Array, from = 0, to = y.length): number => {
  let s = 0;
  for (let i = from; i < to; i++) s += y[i] * y[i];
  return Math.sqrt(s / Math.max(1, to - from));
};
const maxStep = (y: Float32Array, from = 1, to = y.length): number => {
  let m = 0;
  for (let i = Math.max(1, from); i < to; i++) { const a = Math.abs(y[i] - y[i - 1]); if (a > m) m = a; }
  return m;
};
const allFinite = (y: Float32Array): boolean => y.every((v) => Number.isFinite(v));

/**
 * Brightness as one number in Hz: the RMS frequency of the slice (second
 * spectral moment), read from the energy of the first difference against the
 * energy of the signal. A darker repeat reads lower.
 */
function brightnessHz(y: Float32Array, from: number, to: number): number {
  let d = 0, s = 0;
  for (let i = from + 1; i < to; i++) { const v = y[i] - y[i - 1]; d += v * v; s += y[i] * y[i]; }
  return s > 0 ? (SR / Math.PI) * Math.asin(Math.min(1, 0.5 * Math.sqrt(d / s))) : 0;
}

interface Repeat { n: number; peakDb: number; rmsDb: number; brightHz: number; crestDb: number }

/** Repeat n of a sound of `lenSec` that entered at 0 lives at n * delaySec. */
function readRepeats(y: Float32Array, delaySec: number, lenSec: number, count: number): Repeat[] {
  const out: Repeat[] = [];
  for (let n = 1; n <= count; n++) {
    const from = Math.round(n * delaySec * SR), to = from + Math.round(lenSec * SR);
    const pk = peak(y, from, to), r = rms(y, from, to);
    out.push({ n, peakDb: db(pk), rmsDb: db(r), brightHz: brightnessHz(y, from, to), crestDb: db(pk / r) });
  }
  return out;
}

function table(name: string, r: Repeat[]): string {
  return [`[tape-echo-wear] ${name}`, '  repeat  peak dBFS  rms dBFS  brightness Hz  crest dB',
    ...r.map((x) => `  ${x.n}       ${x.peakDb.toFixed(1).padStart(7)}  ${x.rmsDb.toFixed(1).padStart(7)}  ${x.brightHz.toFixed(0).padStart(9)}  ${x.crestDb.toFixed(1).padStart(8)}`)].join('\n');
}

function expectEachRepeatWorn(name: string, r: Repeat[]): void {
  for (let i = 1; i < r.length; i++) {
    const a = r[i - 1], b = r[i];
    expect(b.peakDb, `${name}: repeat ${b.n} peak below repeat ${a.n}`).toBeLessThan(a.peakDb);
    expect(b.brightHz, `${name}: repeat ${b.n} darker than repeat ${a.n}`).toBeLessThan(a.brightHz);
    // Saturation is what flattens peaks, and it bites less as a repeat gets quieter. The loop
    // filters alone move the crest of a noise burst up by under 0.1 dB a pass (measured, plan
    // "Measured tables"), so: clearly softer on the first trip, never sharper after it.
    expect(b.crestDb, `${name}: repeat ${b.n} peaks no sharper than repeat ${a.n}`).toBeLessThan(i === 1 ? a.crestDb : a.crestDb + 0.1);
  }
}

/** The default sound, wet only so a repeat is read without the dry signal. */
const WET: Params = { mix: 1, feedback: 0.6 };
const MAXED: Params = { mix: 1, feedback: 5, saturation: 1, darkness: 1, age: 1, hiss: 1, softness: 1, wow: 1, flutter: 1, curve: 4 };

describe('tape echo: each repeat is worn by the loop', () => {
  let snare: Float32Array, clarinet: Float32Array;
  beforeAll(() => {
    snare = readWav('public/data/samples/tr707/tr707-snare.wav');
    // One second of the held clarinet note, faded out over its last 50 ms.
    clarinet = readWav('public/data/samples/packs/casio-mt40/leads/clarinet.wav').slice(0, SR);
    for (let i = 0; i < 2205; i++) clarinet[SR - 1 - i] *= i / 2205;
  });

  it('snare hit: every repeat is lower, darker and softer than the one before', () => {
    const len = Math.min(0.3, snare.length / SR);
    const y = render({ ...WET, delayTime: 0.5 }, snare, 3).l;
    const r = readRepeats(y, 0.5, len, 4);
    console.log(table('TR-707 snare, default sound, feedback 0.6, 500 ms', r));
    expectEachRepeatWorn('snare', r);
  });

  it('held clarinet note: every repeat is lower, darker and softer than the one before', () => {
    const y = render({ ...WET, delayTime: 1.2 }, clarinet, 6).l;
    const r = readRepeats(y, 1.2, 1, 4);
    console.log(table('Casio MT-40 clarinet held 1 s, default sound, feedback 0.6, 1200 ms', r));
    expectEachRepeatWorn('clarinet', r);
  });
});

describe('tape echo: the loop is safe', () => {
  let snare: Float32Array, clarinet: Float32Array;
  beforeAll(() => {
    snare = readWav('public/data/samples/tr707/tr707-snare.wav');
    clarinet = readWav('public/data/samples/packs/casio-mt40/leads/clarinet.wav').slice(0, 4 * SR);
  });

  it('feedback is clamped below 1', () => {
    const p = new Processor();
    set(p, { feedback: 5 });
    p._targets();
    expect(p._target.fb).toBeLessThanOrEqual(0.95);
    set(p, { feedback: -3 });
    p._targets();
    expect(p._target.fb).toBe(0);
  });

  it('every curve is bounded and never gains', () => {
    expect(Processor.CURVES.length).toBe(5);
    for (const [c, lut] of Processor.CURVES.entries()) {
      const half = (lut.length - 2) / 2;
      for (let i = 0; i < lut.length; i++) {
        const x = Math.min(Processor.LUT_RANGE, (i - half) * Processor.LUT_RANGE / half);
        expect(Math.abs(lut[i]), `curve ${c} at ${x}`).toBeLessThanOrEqual(Math.abs(x) + 1e-6);
        expect(Math.abs(lut[i]), `curve ${c} at ${x}`).toBeLessThanOrEqual(1.5);
      }
    }
  });

  it('no NaN, bounded and decaying at maximum everything', () => {
    // 4 s of clarinet into a 100 ms loop with every control at its end stop, then silence.
    const { l, r } = render({ ...MAXED, delayTime: 0.1 }, clarinet, 24);
    expect(allFinite(l) && allFinite(r)).toBe(true);
    expect(Math.max(peak(l), peak(r))).toBeLessThanOrEqual(2);
    const whilePlaying = rms(l, 3 * SR, 4 * SR), late = rms(l, 23 * SR, 24 * SR);
    console.log(`[tape-echo-wear] maximum everything: playing ${db(whilePlaying).toFixed(1)} dBFS, 19 s after ${db(late).toFixed(1)} dBFS`);
    expect(db(late)).toBeLessThan(db(whilePlaying) - 60);
  });

  it('a hot input cannot run away', () => {
    // The snare 26 dB over full scale, repeated every 250 ms for 4 s, feedback at maximum.
    const hot = new Float32Array(4 * SR);
    for (let at = 0; at + snare.length < hot.length; at += Math.round(0.25 * SR)) hot.set(snare, at);
    const { l } = render({ mix: 1, feedback: 0.95, saturation: 1, delayTime: 0.25 }, hot, 30, [], 20);
    expect(allFinite(l)).toBe(true);
    expect(peak(l)).toBeLessThanOrEqual(2);
    const late = rms(l, 29 * SR, 30 * SR);
    console.log(`[tape-echo-wear] hot input: peak ${db(peak(l)).toFixed(1)} dBFS, 26 s after ${db(late).toFixed(1)} dBFS`);
    expect(db(late)).toBeLessThan(-60);
  });

  it('long render crosses the buffer end', () => {
    // 2 s delay, 9 s render: the write position wraps the power-of-two buffer.
    const y = render({ mix: 1, feedback: 0.9, delayTime: 2, darkness: 0, saturation: 0, age: 0 }, snare, 9).l;
    expect(allFinite(y)).toBe(true);
    const dryPeakAt = snare.findIndex((v) => Math.abs(v) === peak(snare));
    for (let n = 1; n <= 4; n++) {
      const from = n * 2 * SR, slice = y.subarray(from, from + snare.length);
      const at = slice.findIndex((v) => Math.abs(v) === peak(slice));
      expect(Math.abs(at - dryPeakAt), `repeat ${n} arrives on time`).toBeLessThanOrEqual(0.0005 * SR);
    }
  });

  it('an echo that was fed nothing stays silent', () => {
    const { l, r } = render(MAXED, null, 2);
    expect(peak(l)).toBe(0);
    expect(peak(r)).toBe(0);
  });

  it('sweeps make no clicks', () => {
    // Every control jumps between its end stops every 50 ms while the clarinet plays.
    const steps: Step[] = [];
    const lo: Params = { feedback: 0, mix: 0, darkness: 0, saturation: 0, age: 0, hiss: 0, softness: 0, wow: 0, flutter: 0, delayTime: 0.05, curve: 0 };
    const hi: Params = { ...MAXED, feedback: 0.95, delayTime: 0.4 };
    for (let k = 0; k < 78; k++) steps.push({ atSec: 0.1 + k * 0.05, params: k % 2 ? lo : hi });
    const swept = render({ ...lo }, clarinet, 4, steps).l;
    const inputStep = maxStep(clarinet);
    console.log(`[tape-echo-wear] sweeps: largest step in ${inputStep.toFixed(4)}, out ${maxStep(swept).toFixed(4)}`);
    expect(allFinite(swept)).toBe(true);
    // A click is a jump far above anything in the music itself.
    expect(maxStep(swept)).toBeLessThan(2 * inputStep + 0.02);
  });
});

describe('tape echo: softening, hiss and the Age macro', () => {
  let snare: Float32Array;
  beforeAll(() => { snare = readWav('public/data/samples/tr707/tr707-snare.wav'); });
  const reseed = (p: Proc): void => { p.noise[0] = 0x0badf00d; p.noise[1] = 0x00c0ffee; };

  it('softening blunts the attack of every repeat', () => {
    // Sharpness = the steepest sample step against the peak. Crest (peak/RMS) cannot read this
    // on a snare: smoothing strips the noise energy faster than the body peak, so crest rises.
    const lenSec = snare.length / SR, delay = 0.5;
    const sharpness = (softness: number): number[] => {
      const y = render({ ...WET, delayTime: delay, softness, hiss: 0 }, snare, 2.5).l;
      return [1, 2, 3].map((n) => {
        const from = Math.round(n * delay * SR), to = from + Math.round(lenSec * SR);
        return db(maxStep(y, from, to) / peak(y, from, to));
      });
    };
    const sharp = sharpness(0), soft = sharpness(1);
    console.log(`[tape-echo-wear] snare attack sharpness, repeat 1..3: softness 0 ${sharp.map((v) => v.toFixed(1)).join(' / ')} dB, softness 1 ${soft.map((v) => v.toFixed(1)).join(' / ')} dB`);
    for (let i = 0; i < 3; i++) expect(soft[i], `repeat ${i + 1}`).toBeLessThan(sharp[i]);
  });

  it('hiss 0 means zero added noise', () => {
    // With hiss off the noise generator has no way into the sound: another seed, the same samples.
    const off = { ...WET, delayTime: 0.3, hiss: 0, age: 1 };
    expect(render(off, snare, 3, [], 1, reseed).l).toEqual(render(off, snare, 3).l);
    const on = { ...off, hiss: 1 };
    const a = render(on, snare, 3).l, b = render(on, snare, 3, [], 1, reseed).l;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff = Math.max(diff, Math.abs(a[i] - b[i]));
    console.log(`[tape-echo-wear] hiss 1: two seeds differ by up to ${db(diff).toFixed(1)} dBFS`);
    expect(diff).toBeGreaterThan(0);
  });

  it('hiss grows against the signal with every repeat', () => {
    // The gap after each repeat holds only recorded hiss; the repeat falls, the hiss stays.
    const lenSec = snare.length / SR, delay = 0.8;
    const y = render({ ...WET, delayTime: delay, hiss: 1, age: 1 }, snare, 5).l;
    const rel: number[] = [];
    for (let n = 1; n <= 4; n++) {
      const sig = rms(y, Math.round(n * delay * SR), Math.round((n * delay + lenSec) * SR));
      const quiet = rms(y, Math.round((n * delay + lenSec + 0.05) * SR), Math.round(((n + 1) * delay - 0.02) * SR));
      rel.push(db(quiet / sig));
    }
    console.log(`[tape-echo-wear] hiss against repeat 1..4: ${rel.map((v) => v.toFixed(1)).join(' / ')} dB`);
    for (let i = 1; i < rel.length; i++) expect(rel[i]).toBeGreaterThan(rel[i - 1]);
  });

  it('hiss stays bounded at maximum feedback and fades after the echoes', () => {
    const y = render({ ...MAXED, delayTime: 0.3 }, snare, 30).l;
    expect(allFinite(y)).toBe(true);
    expect(peak(y)).toBeLessThanOrEqual(2);
    const early = db(rms(y, SR, 2 * SR)), late = db(rms(y, 29 * SR, 30 * SR));
    console.log(`[tape-echo-wear] maximum hiss and feedback: 1-2 s ${early.toFixed(1)} dBFS, 29-30 s ${late.toFixed(1)} dBFS`);
    expect(late).toBeLessThan(early - 40);
  });

  it('Age does not change time or feedback', () => {
    const coefficients = [0, 0.5, 1].map((age) => {
      const p = new Processor();
      set(p, { delayTime: 0.37, feedback: 0.8, darkness: 0.5, age });
      p._targets();
      return { fb: p._target.fb, delay: p.delayTarget, lp: p._target.lpL };
    });
    for (const c of coefficients) {
      expect(c.fb).toBe(coefficients[0].fb);
      expect(c.delay).toBe(coefficients[0].delay);
    }
    // And it does scale the wear: older tape, lower cutoff coefficient.
    expect(coefficients[1].lp).toBeLessThan(coefficients[0].lp);
    expect(coefficients[2].lp).toBeLessThan(coefficients[1].lp);
  });

  it('Age 0 is a clean repeat: nothing lost but level', () => {
    const lenSec = snare.length / SR;
    const r = readRepeats(render({ ...WET, delayTime: 0.5, age: 0, darkness: 1, softness: 1, hiss: 1 }, snare, 2.5).l, 0.5, lenSec, 3);
    console.log(table('snare, age 0', r));
    expect(Math.abs(r[2].brightHz - r[0].brightHz)).toBeLessThan(0.05 * r[0].brightHz);
  });
});

describe('tape echo: songs saved before the wear chain still load', () => {
  it('maps the old parameter names', () => {
    expect(tapeEchoParam('toneFreq', 16000)).toEqual(['darkness', 0]);
    expect(tapeEchoParam('toneFreq', 2000)![1]).toBeCloseTo(3 / 4.5, 6);
    expect(tapeEchoParam('drive', 0.3)).toEqual(['saturation', 0.3]);
    expect(tapeEchoParam('wowDepth', 0.2)).toEqual(['wow', 0.2]);
    expect(tapeEchoParam('flutterDepth', 0.1)).toEqual(['flutter', 0.1]);
    expect(tapeEchoParam('nonsense', 1)).toBeNull();
  });

  it('an old record keeps its controls and gets no hiss or softening', () => {
    // The stored "Tape Delay Machine" preset (src/constants/fxPresets.ts).
    const o = tapeEchoOptions({ delayTime: 0.375, feedback: 0.5, mix: 0.5, toneFreq: 3000, drive: 0.3, wowRate: 0.5, wowDepth: 0.15, flutterRate: 5, flutterDepth: 0.1 });
    expect(o).toMatchObject({ delayTime: 0.375, feedback: 0.5, mix: 0.5, saturation: 0.3, wow: 0.15, flutter: 0.1, hiss: 0, softness: 0 });
    expect(o.darkness).toBeCloseTo(Math.log2(16000 / 3000) / 4.5, 6);
    for (const k of Object.keys(o)) expect(k in TAPE_ECHO_PARAMS, k).toBe(true);
  });

  it('a new name wins over an old one in the same record', () => {
    // A knob moved on an old record stores the new name next to the old ones.
    expect(tapeEchoOptions({ toneFreq: 2000, darkness: 0.1, hiss: 0.4 })).toEqual({ darkness: 0.1, hiss: 0.4, softness: 0 });
    expect(tapeEchoOptions({ darkness: 0.1 })).toEqual({ darkness: 0.1 });
  });
});

describe('tape echo: wow, flutter, stereo and the tape profiles', () => {
  let snare: Float32Array, hat: Float32Array;
  beforeAll(() => {
    snare = readWav('public/data/samples/tr707/tr707-snare.wav');
    hat = readWav('public/data/samples/tr707/tr707-hihat-closed.wav');
  });

  it('shortest time with full wow and flutter: the read stays valid and the loop decays', () => {
    const { l, r } = render({ mix: 1, feedback: 5, delayTime: 0, wow: 1, flutter: 1, age: 1, wowRate: 99, flutterRate: 99 }, snare, 20);
    expect(allFinite(l) && allFinite(r)).toBe(true);
    expect(Math.max(peak(l), peak(r))).toBeLessThanOrEqual(2);
    const early = db(rms(l, 0, SR)), late = db(rms(l, 19 * SR, 20 * SR));
    console.log(`[tape-echo-wear] 10 ms, full wow and flutter, maximum feedback: first second ${early.toFixed(1)} dBFS, 19-20 s ${late.toFixed(1)} dBFS`);
    expect(late).toBeLessThan(early - 40);
  });

  it('wow and flutter move the repeats; at depth 0 the rates do nothing', () => {
    const steady = { ...WET, delayTime: 0.4, wow: 0, flutter: 0, hiss: 0 };
    const a = render({ ...steady, wowRate: 0.1, flutterRate: 3 }, snare, 2).l;
    const b = render({ ...steady, wowRate: 1.5, flutterRate: 12 }, snare, 2).l;
    expect(peak(a.map((v, i) => v - b[i]))).toBe(0);
    const moved = render({ ...steady, wow: 1, flutter: 1 }, snare, 2).l;
    expect(peak(moved.map((v, i) => v - a[i]))).toBeGreaterThan(0.01);
  });

  it('left and right wear differently: the right channel is darker', () => {
    const { l, r } = render({ ...WET, delayTime: 0.5, hiss: 0 }, snare, 2.5);
    const len = Math.min(0.3, snare.length / SR);
    const left = readRepeats(l, 0.5, len, 3), right = readRepeats(r, 0.5, len, 3);
    console.log(table('snare, left', left));
    console.log(table('snare, right', right));
    for (let i = 0; i < 3; i++) expect(right[i].brightHz, `repeat ${i + 1}`).toBeLessThan(left[i].brightHz);
  });

  it('six profiles; Warm Tape is the default sound', () => {
    expect(TAPE_ECHO_PRESETS.map((p) => p.name)).toEqual(['Clean Digital', 'Warm Tape', 'Old Tape', 'Damaged Tape', 'Dub Echo', 'Lo-Fi Cassette']);
    expect(TAPE_ECHO_PRESETS[1].params).toEqual(TAPE_ECHO_DEFAULTS);
    for (const preset of TAPE_ECHO_PRESETS) {
      expect(Object.keys(preset.params).sort(), preset.name).toEqual(Object.keys(TAPE_ECHO_PARAMS).sort());
      for (const [key, value] of Object.entries(preset.params)) {
        const [min, max] = TAPE_ECHO_PARAMS[key as keyof typeof TAPE_ECHO_PARAMS];
        expect(value, `${preset.name} ${key}`).toBeGreaterThanOrEqual(min);
        expect(value, `${preset.name} ${key}`).toBeLessThanOrEqual(max);
      }
    }
  });

  it('every profile renders safely; every profile but Clean Digital darkens its repeats', () => {
    for (const preset of TAPE_ECHO_PRESETS) {
      const { l, r } = render(preset.params, hat, 4);
      expect(allFinite(l) && allFinite(r), preset.name).toBe(true);
      expect(Math.max(peak(l), peak(r)), preset.name).toBeLessThanOrEqual(2);
      // Wet only and without hiss, so the reading is the repeat itself.
      const delay = preset.params.delayTime;
      const rep = readRepeats(render({ ...preset.params, mix: 1, hiss: 0, wow: 0, flutter: 0 }, hat, 4).l, delay, Math.min(0.15, hat.length / SR), 3);
      console.log(table(`closed hi-hat, ${preset.name}`, rep));
      expect(rep[2].peakDb, preset.name).toBeLessThan(rep[0].peakDb);
      if (preset.name === 'Clean Digital') expect(Math.abs(rep[2].brightHz - rep[0].brightHz), preset.name).toBeLessThan(0.05 * rep[0].brightHz);
      else expect(rep[2].brightHz, preset.name).toBeLessThan(rep[1].brightHz);
    }
  });
});
