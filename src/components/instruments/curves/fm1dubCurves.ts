/**
 * fm1dubCurves.ts - what the DUB-1 knobs do, as plot lines. Every law is the engine's own
 * (fm1dub-wasm/upstream/amb.c, sbegueria/fm1-dub): cut_base and the stab's state-variable low-pass + its
 * one-pole high-pass (en_chord_cut, svf_coefs), the stab's filter envelope (st_ft, CV table), the FM core
 * (fm_sample, the ping patch of bell_voice, the bass patches FM_PUNCH..FM_GROWL), the kick's falling pitch
 * (KIT table, kick_note) and the noise LFO's wave part (lfo_wave, lfo_amt, en_lfo_wave_part).
 *
 * Inputs are the engine's own integers, read by parameter index (amb.h's enum order).
 * shortcut: master actions, glides, Vary and the drum-lane kit override are left out (values at rest);
 * upgrade if a plot must follow a live performance.
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { ResolvedCurve } from './CurveCanvas';
import { FILTER_DB_MAX, FILTER_DB_MIN, fmtHz, fmtMs, logFrequencies } from './commonCurveModels';
import { linspace } from './wasmSubtractiveModels';

const SR = 44100; // EN_SR
const TWO_PI = 2 * Math.PI;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** Parameter indexes: amb.h's enum, counted by the compiler from the vendored header. */
export const FM1DUB_P = {
  CUTOFF: 12, DECAY: 13, PTONE: 14, ROOT: 19, CVOICE: 22, PVOICE: 33, BVOICE: 34, KIT: 35, CRES: 38, CENV: 39,
  PTON: 40, PRAT: 41, BBITE: 44, KTUNE: 48, KLEN: 49, KPUNCH: 50, PALG: 56, PFRAT: 57, PFB: 58, BALG: 60,
  BFRAT: 61, BFB: 62, CEDEC: 63, NLRATE: 128, NLWAVE: 130, CCUT: 139, NLDEST: 157, MOVE: 165, NLTRIM: 167,
} as const;

/* ------------------------------------------------------------ stab filter --- */

/** CV: the chord voices' attack, decay and filter-envelope depth (octaves). Saws, Keys, Organ, Pad, Bell, Tonewheel, Noise */
const CV_DEC = [1.0, 1.3, 2.5, 4.0, 1.8, 3.0, 0.6];
const CV_FENV = [2.5, 1.4, 0.7, 0.6, 1.1, 0.4, 2.6];

/** en_chord_cut: the stab's cutoff from Cutoff + the Cut page's offset, Hz */
export const stabCutoffHz = (cutoff: number, cutOffset: number): number => 110 * 2 ** ((cutoff + cutOffset) * 0.055);

/** svf damping at rest (no arc, no performance switch): Resonance pulls it down */
export const stabDamping = (res: number): number => clamp(0.8 - 0.55 * res * 0.02, 0.12, 2);

/** The stab's low-pass (TPT state-variable, v2) then its one-pole high-pass (0.0225), dB at `f` */
export function stabFilterDb(fc: number, k: number, f: number): number {
  const g = Math.tan(Math.PI * clamp(clamp(fc, 90, 12000), 40, 16000) / SR);
  const w = Math.tan(Math.PI * Math.min(f, SR * 0.499) / SR) / g;
  const lp = 1 / Math.sqrt((1 - w * w) ** 2 + (k * w) ** 2);
  const a = 0.0225;
  const om = TWO_PI * f / SR;
  // (1-a)(1-z^-1) / (1-(1-a)z^-1) on the unit circle
  const num = (1 - a) * Math.sqrt(2 - 2 * Math.cos(om));
  const den = Math.sqrt(1 + (1 - a) ** 2 - 2 * (1 - a) * Math.cos(om));
  return 20 * Math.log10(Math.max(lp * num / den, 1e-9));
}

/** st_ft: the filter envelope's time to fall 60 dB, seconds */
export const stabEnvSeconds = (decay: number, envDecay: number, voice: number): number =>
  (0.25 * 0.06 * 2 ** (decay * 0.0464) * CV_DEC[clamp(voice, 0, 6)] + 0.02) * 2 ** (envDecay * 0.08);

/** The stab's cutoff `t` seconds after a hit: cut_base * 2^(depth * env) */
export const stabCutoffAt = (base: number, depthOct: number, ft: number, t: number): number =>
  clamp(base * 2 ** (depthOct * Math.exp(-6.9 * t / ft)), 90, 12000);

/* --------------------------------------------------------------------- FM --- */

interface FmOp { ratio: number; level: number }
interface FmPatch { alg: number; fb: number; op: readonly [FmOp, FmOp, FmOp, FmOp] }
const FM_ALG2 = 8;
/** FM_CARR: which operators are heard, per algorithm (bit k = operator k+1) */
const FM_CARR = [1, 1, 1, 1, 5, 7, 7, 15, 1];
const op = (ratio: number, level: number): FmOp => ({ ratio, level });
/** BV_PATCH (Sub has none): Punch, Rubber, Pluck, Growl; levels at the note's start */
const BASS_PATCHES: readonly (FmPatch | null)[] = [
  null,
  { alg: 0, fb: 0.12, op: [op(1, 1), op(1, 0.5), op(2, 0.22), op(1, 0.12)] },
  { alg: 4, fb: 0.3, op: [op(1, 1), op(1, 0.3), op(0.5, 0.6), op(1, 0.18)] },
  { alg: FM_ALG2, fb: 0, op: [op(1, 1), op(3, 0.55), op(2, 0.2), op(1, 0.1)] },
  { alg: FM_ALG2, fb: 0, op: [op(1, 1), op(1, 0.44), op(2, 0.2), op(1, 0.1)] },
];
/** PV: the ping voices' modulator ratio (0: by Ping tone) and index. Blip, Marimba, Glass, Wood, Drop */
const PV_RATIO = [0, 4.0, 3.5, 1.41, 1.0];
const PV_IDX = [1.0, 1.2, 0.8, 2.5, 0.6];
const RATIO = [1, 2, 3, 3.5, 4.77];

/** en_tone_at: a base 0..100 moved by a trim -50..50 into the room either side */
const toneAt = (base: number, t: number): number => {
  const b = clamp(base, 0, 100);
  return b + t / 50 * (t > 0 ? 100 - b : b);
};

/** bell_voice's patch for loop 0 at full velocity */
export function pingPatch(get: (i: number) => number): FmPatch {
  const P = FM1DUB_P;
  const pv = clamp(get(P.PVOICE), 0, 4);
  const btone = toneAt(get(P.PTONE), get(P.PTON)) * 0.01;
  const ri = clamp(Math.trunc(Math.round(btone * 100) * 5 / 101), 0, 4);
  const idx = (0.2 + 5 * btone * btone) * PV_IDX[pv] / TWO_PI;
  const r1 = (PV_RATIO[pv] > 0 ? PV_RATIO[pv] : RATIO[ri]) * 2 ** (0.8 * get(P.PRAT) * 0.02);
  return { alg: pv === 2 ? 4 : FM_ALG2, fb: 0, op: [op(1, 1), op(r1, idx), op(2, 0.45), op(pv === 2 ? 5 : 3, idx * 0.3)] };
}

/**
 * Two cycles of the carrier at the note's start (fm_note + fm_ctl + fm_sample): `alg` the algorithm heard,
 * `upper` the ratio multiplier of operators 3-4 (fm_q), `fb` op 4's feedback, `ms` the modulators' scale.
 */
export function fmCycle(pt: FmPatch, alg: number, upper: number, fb: number, ms: number, n = 256): [number, number][] {
  const sine = (ph: number): number => Math.sin(TWO_PI * ph);
  const lv = pt.op.map((o, k) => o.level * ((FM_CARR[alg] >> k & 1) ? 1 : ms));
  const ratio = pt.op.map((o, k) => o.ratio * (k >= 2 ? upper : 1));
  let fb1 = 0;
  let fb2 = 0;
  return linspace(0, 2, n).map((t): [number, number] => {
    const ph = ratio.map((r) => t * r);
    let out: number;
    if (alg === FM_ALG2) {
      const o2 = sine(ph[1] + fb * (fb1 + fb2)) * lv[1];
      fb2 = fb1; fb1 = o2;
      out = sine(ph[0] + o2) * lv[0];
      return [t, out];
    }
    const o4 = sine(ph[3] + fb * (fb1 + fb2)) * lv[3];
    fb2 = fb1; fb1 = o4;
    let o2: number;
    let o3: number;
    switch (alg) {
      case 0: o3 = sine(ph[2] + o4) * lv[2]; o2 = sine(ph[1] + o3) * lv[1]; out = sine(ph[0] + o2) * lv[0]; break;
      case 1: o3 = sine(ph[2]) * lv[2]; o2 = sine(ph[1] + o3 + o4) * lv[1]; out = sine(ph[0] + o2) * lv[0]; break;
      case 2: o3 = sine(ph[2]) * lv[2]; o2 = sine(ph[1] + o3) * lv[1]; out = sine(ph[0] + o2 + o4) * lv[0]; break;
      case 3: o3 = sine(ph[2] + o4) * lv[2]; o2 = sine(ph[1]) * lv[1]; out = sine(ph[0] + o2 + o3) * lv[0]; break;
      case 4: o3 = sine(ph[2] + o4) * lv[2]; o2 = sine(ph[1]) * lv[1]; out = sine(ph[0] + o2) * lv[0] + o3; break;
      case 5: o3 = sine(ph[2] + o4) * lv[2]; o2 = sine(ph[1] + o4) * lv[1]; out = sine(ph[0] + o4) * lv[0] + o2 + o3; break;
      case 6: o3 = sine(ph[2] + o4) * lv[2]; o2 = sine(ph[1]) * lv[1]; out = sine(ph[0]) * lv[0] + o2 + o3; break;
      default: o3 = sine(ph[2]) * lv[2]; o2 = sine(ph[1]) * lv[1]; out = sine(ph[0]) * lv[0] + o2 + o3 + o4; break;
    }
    return [t, out];
  });
}

const fmAlgOf = (algKnob: number, pt: FmPatch): number => (algKnob ? clamp(algKnob - 1, 0, 8) : pt.alg);
const fmFb = (fbKnob: number, pt: FmPatch): number => clamp(pt.fb + 0.004 * fbKnob, 0, 0.7);
const fmQ = (v: number): number => 2 ** (v * 0.02);
const algName = (alg: number): string => (alg === FM_ALG2 ? 'two operators' : `algorithm ${alg + 1}`);

/* ------------------------------------------------------------------- kick --- */

/** KIT: start (times the note), fall per sample, t60 (s). Tight, Deep, Punch, Soft, Dusty */
const KIT_START = [2.75, 2.0, 4.0, 1.8, 2.6];
const KIT_FALL = [0.0016, 0.0008, 0.003, 0.0012, 0.0016];
const KIT_T60 = [0.63, 0.7, 0.38, 0.75, 0.6];

/** en_kick_note */
export const kickNote = (root: number): number => {
  const pc = ((root % 12) + 12) % 12;
  return pc >= 5 ? 24 + pc : 24 + pc + 7;
};

export interface KickPitch { startHz: number; endHz: number; perSample: number; t60: number }

/** The kick's pitch law: inc moves toward the note by fall * pend each sample (Soft zone below Punch -50) */
export function kickPitch(get: (i: number) => number): KickPitch {
  const P = FM1DUB_P;
  const kit = clamp(get(P.KIT), 0, 4);
  const endHz = 440 * 2 ** ((kickNote(get(P.ROOT)) + get(P.KTUNE) - 69) / 12);
  const punch = get(P.KPUNCH);
  let pu = punch * 0.02;
  let pend = 1;
  if (punch < -50) {
    const s = (-50 - punch) * 0.001 * (1000 / 40);
    pend = 1 - 0.6 * s;
    pu = s - 1;
  }
  return {
    startHz: endHz * KIT_START[kit] * 2 ** (0.8 * pu), endHz,
    perSample: clamp(KIT_FALL[kit] * pend, 0, 1),
    t60: KIT_T60[kit] * 2 ** (1.2 * get(P.KLEN) * 0.02),
  };
}

export const kickHzAt = (k: KickPitch, t: number): number =>
  k.endHz + (k.startHz - k.endHz) * (1 - k.perSample) ** (t * SR);

/* -------------------------------------------------------------- noise LFO --- */

const NLDEST_NAME = ['Filter', 'Tone', 'Air', 'Pan'];

/** lfo_wave's cycle in sixteenths: rate 0 a bar, each step up doubles it, -1/-2 half and a quarter bar */
export const lfoSixteenths = (rate: number): number => (rate < 0 ? 16 >> -rate : 16 << rate);

/** en_lfo_wave_part for the noise: Wave's share of the reach (lfo_amt: Drift times the trim) */
export const noiseLfoAt = (move: number, trim: number, wave: number, rate: number, s: number): number =>
  (wave / 100) * (move * 0.01) * (trim + 50) * 0.02 * Math.sin(TWO_PI * s / lfoSixteenths(rate));

/* ------------------------------------------------------------------ plots --- */

export interface Fm1DubPlot {
  curve: ResolvedCurve;
  series: CurveSeries[];
  readout?: string;
}

const curve = (label: string, xDomain: readonly [number, number], yDomain: readonly [number, number], height = 72,
  xScale: 'linear' | 'log' = 'linear'): ResolvedCurve => ({ label, xDomain, yDomain, height, xScale, series: () => [] });

/**
 * Every plot of the DUB-1 panel, by the title of the section it sits in. `get(index)` reads a parameter's
 * integer value; `colors[0]` is the line colour, `colors[1]` a second line.
 */
export function fm1dubPlots(get: (index: number) => number, colors: readonly string[]): Record<string, Fm1DubPlot[]> {
  const P = FM1DUB_P;
  const [line, second] = colors;

  const base = stabCutoffHz(get(P.CUTOFF), get(P.CCUT));
  const k = stabDamping(get(P.CRES));
  const cv = clamp(get(P.CVOICE), 0, 6);
  const depth = CV_FENV[cv] * Math.max(1 + get(P.CENV) * 0.02, 0);
  const ft = stabEnvSeconds(get(P.DECAY), get(P.CEDEC), cv);
  const span = Math.max(0.2, Math.min(4, ft * 1.5));
  const response: Fm1DubPlot = {
    curve: curve('Stab filter response: 20 Hz to 20 kHz', [20, 20000], [FILTER_DB_MIN, FILTER_DB_MAX], 84, 'log'),
    series: [{
      color: line, fill: true,
      points: logFrequencies(128).map((f): [number, number] =>
        [f, clamp(stabFilterDb(base, k, f), FILTER_DB_MIN, FILTER_DB_MAX)]),
    }],
    readout: `${fmtHz(clamp(base, 90, 12000))}  damping ${k.toFixed(2)}`,
  };
  const envelope: Fm1DubPlot = {
    curve: curve(`Stab filter envelope: cutoff over ${fmtMs(span * 1000)}`, [0, span], [0, 12000]),
    series: [{ color: line, fill: true, points: linspace(0, span, 96).map((t): [number, number] => [t, stabCutoffAt(base, depth, ft, t)]) }],
    readout: `+${depth.toFixed(1)} octaves, falls in ${fmtMs(ft * 1000)}`,
  };

  const ping = pingPatch(get);
  const pingAlg = fmAlgOf(get(P.PALG), ping);
  const pingWave: Fm1DubPlot = {
    curve: curve('Ping frequency modulation: two cycles at the hit', [0, 2], [-2.2, 2.2]),
    series: [{ color: line, points: fmCycle(ping, pingAlg, fmQ(get(P.PFRAT)), fmFb(get(P.PFB), ping), 1) }],
    readout: `${algName(pingAlg)}, ratio ${ping.op[1].ratio.toFixed(2)}`,
  };
  const bassPatch = BASS_PATCHES[clamp(get(P.BVOICE), 0, 4)];
  const bite = Math.max(1 + get(P.BBITE) * 0.02, 0);
  const bassAlg = bassPatch ? fmAlgOf(get(P.BALG), bassPatch) : 0;
  const bassWave: Fm1DubPlot = {
    curve: curve('Bass frequency modulation: two cycles at the note', [0, 2], [-2.2, 2.2]),
    series: [{
      color: second ?? line,
      points: bassPatch
        ? fmCycle(bassPatch, bassAlg, fmQ(get(P.BFRAT)), fmFb(get(P.BFB), bassPatch), bite)
        : linspace(0, 2, 256).map((t): [number, number] => [t, Math.sin(TWO_PI * t)]),
    }],
    readout: bassPatch ? `${algName(bassAlg)}, bite ${bite.toFixed(2)}` : 'Sub voice: no frequency modulation',
  };

  const kick = kickPitch(get);
  const kickSpan = 0.25;
  const kickPlot: Fm1DubPlot = {
    curve: curve('Kick pitch: first 250 ms', [0, kickSpan], [0, Math.max(200, kick.startHz * 1.05)]),
    series: [{ color: line, points: linspace(0, kickSpan, 96).map((t): [number, number] => [t, kickHzAt(kick, t)]) }],
    readout: `${fmtHz(kick.startHz)} to ${fmtHz(kick.endHz)}, rings ${fmtMs(kick.t60 * 1000)}`,
  };

  const rate = get(P.NLRATE);
  const cycle = lfoSixteenths(rate);
  const lfoPlot: Fm1DubPlot = {
    curve: curve('Noise LFO: two bars, in sixteenths', [0, 32], [-2, 2]),
    series: [{
      color: line,
      points: linspace(0, 32, 128).map((s): [number, number] =>
        [s, noiseLfoAt(get(P.MOVE), get(P.NLTRIM), get(P.NLWAVE), rate, s)]),
    }],
    readout: `${cycle} sixteenths a cycle, to ${NLDEST_NAME[clamp(get(P.NLDEST), 0, 3)]}`,
  };

  return {
    'Space, Stab Filter and Arrangement': [response, envelope],
    'Sound Pages': [kickPlot],
    'Frequency Modulation Pages': [pingWave, bassWave],
    'Noise, Echo and Throws': [lfoPlot],
  };
}
