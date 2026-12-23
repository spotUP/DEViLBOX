/**
 * Generated dub overlays sit UNDER the music, not on top of it.
 *
 * Reported 2026-12-05: "the dub siren, crack, slam and other synth overlays are
 * really loud compared to the music now". Each overlay is rendered here in
 * plain JS along its DIRECT path to the bus output, with the gains `DubBus.ts`
 * gives it, at the level `generatedPeakFor` asks for against a measured
 * programme: pink noise at the level of a loud module. A quieter song gets the
 * same overlays (owner, 2026-12-23: "same loudness always"), so there they stand
 * out more on purpose. The echo/spring tails an overlay also feeds only ADD to
 * this, so these numbers are a floor.
 *
 * Target: overlay RMS about 6 dB under the music's RMS (siren about 3), and its peak never
 * above the music's peak.
 *
 * shortcut: the routing multipliers below are copied from DubBus.ts (return
 * gain, `toReturn` gains, slam's silent-reference scaling); when those change,
 * change them here too.
 */

import { describe, it, expect } from 'vitest';
import { generatedPeakFor, MIN_REFERENCE, SILENT_PROGRAMME_PEAK, type ProgrammeLevel } from '@/lib/dub/programmeLevel';
import { DEFAULT_DUB_BUS } from '../../../types/dub';

const SR = 44100;
const RETURN_GAIN = DEFAULT_DUB_BUS.returnGain;

const db = (v: number): number => 20 * Math.log10(Math.max(v, 1e-12));
const rms = (y: Float32Array): number => Math.sqrt(y.reduce((s, v) => s + v * v, 0) / Math.max(1, y.length));
const peak = (y: Float32Array): number => y.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

/** Seeded white noise in -1..1, like `Math.random() * 2 - 1`. */
function white(n: number, seed = 1): Float32Array {
  const out = new Float32Array(n);
  let s = seed >>> 0;
  for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) >>> 0; out[i] = (s / 4294967296) * 2 - 1; }
  return out;
}

/** Deterministic pink noise (Paul Kellet's economy filter) at the given RMS. */
function pink(n: number, rmsLevel: number): Float32Array {
  const w = white(n, 12345);
  const out = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < n; i++) {
    b0 = 0.99765 * b0 + w[i] * 0.0990460;
    b1 = 0.96300 * b1 + w[i] * 0.2965164;
    b2 = 0.57000 * b2 + w[i] * 1.0526913;
    out[i] = b0 + b1 + b2 + w[i] * 0.1848;
  }
  const k = rmsLevel / rms(out);
  return out.map((v) => v * k);
}

/** Web Audio BiquadFilterNode (RBJ cookbook) for the three types the overlays use. */
function biquad(x: Float32Array, type: 'bandpass' | 'highpass' | 'peaking', f: number, q: number, gainDb = 0): Float32Array {
  const w0 = 2 * Math.PI * f / SR, cs = Math.cos(w0), al = Math.sin(w0) / (2 * q), A = Math.pow(10, gainDb / 40);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (type === 'bandpass') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else if (type === 'highpass') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; }
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

// Clipped at the peak of a loud module: unclipped noise this loud peaks above full scale.
const music = pink(SR * 4, MIN_REFERENCE.rms).map((v) => Math.max(-MIN_REFERENCE.peak, Math.min(MIN_REFERENCE.peak, v)));
const PROGRAMME: ProgrammeLevel = { rms: rms(music), peak: peak(music), lowShare: 0.4, valid: true };
const g = (id: string, intent = 1): number => generatedPeakFor(id, PROGRAMME, intent);
const len = (sec: number): number => Math.round(sec * SR);

/** Each overlay at the bus output, direct path only. */
const OVERLAYS: Record<string, () => Float32Array> = {
  // fireNoiseBurst(80, 1.0): bp 3.5k -> hp 1.5k -> 1 ms attack, tau = dur/3; toReturn 1.0.
  crack: () => {
    const n = len(0.08), p = g('noiseBurst', 1);
    const y = biquad(biquad(white(n, 7), 'bandpass', 3500, 0.7), 'highpass', 1500, 0.5);
    return y.map((v, i) => { const t = i / SR; return v * p * (t < 0.001 ? t / 0.001 : Math.exp(-(t - 0.001) / (0.08 / 3))) * RETURN_GAIN; });
  },
  // startSiren: the level gain brings the synth's own peak to generatedPeak('siren').
  // Modelled as a square at that peak (its loudest shape); also feeds the input.
  siren: () => {
    const p = g('siren');
    return new Float32Array(len(1)).map((_, i) => (Math.sin(2 * Math.PI * 600 * i / SR) >= 0 ? p : -p) * RETURN_GAIN);
  },
  // slamSpring(1.0): 55 Hz thump x slamRef*0.85 plus bp/peaking shang x slamRef*0.6.
  slam: () => {
    const slamRef = g('springSlam') / SILENT_PROGRAMME_PEAK;
    const n = len(0.3), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      out[i] = Math.sin(2 * Math.PI * 54 * t) * Math.min(1, t / 0.003) * Math.exp(-t / 0.08) * slamRef * 0.85;
    }
    const sn = len(0.15), atk = SR * 0.003;
    const shang = white(sn, 3).map((v, i) => v * Math.min(1, i / atk) * Math.exp(-Math.max(0, i - atk) / (sn * 0.22)));
    const bp = biquad(shang, 'bandpass', 2500, 0.8), br = biquad(shang, 'peaking', 5500, 2, 9);
    for (let i = 0; i < sn; i++) out[i] += (bp[i] + br[i]) * slamRef * 0.6;
    return out.map((v) => v * RETURN_GAIN);
  },
  // firePing(1000, 200, 0.8): sine, 5 ms attack, exponential to 1% over 200 ms, into the
  // bus input only — counted at unity through the echo (its trim is unity).
  sonarPing: () => {
    const n = len(0.2), p = g('sonarPing', 0.8), k = Math.log(0.01) / (0.2 - 0.005);
    return new Float32Array(n).map((_, i) => {
      const t = i / SR;
      return Math.sin(2 * Math.PI * 1000 * t) * p * (t < 0.005 ? t / 0.005 : Math.exp(k * (t - 0.005))) * RETURN_GAIN;
    });
  },
  // fireRadioRiser(200, 5000, 1.2, 0.7): noise through a rising bandpass, linear swell; toReturn 0.5.
  radioRiser: () => {
    const n = len(1.2), p = g('radioRiser', 0.7);
    const y = biquad(white(n, 5), 'bandpass', 1000, 1);
    return y.map((v, i) => v * p * (i / n) * 0.5 * RETURN_GAIN);
  },
  // fireSubSwell(55, 400, 0.8): sine, 20 ms attack, hold to 70%, decay; straight to the return.
  subSwell: () => {
    const n = len(0.4), p = g('subSwell', 0.8);
    return new Float32Array(n).map((_, i) => {
      const t = i / SR, e = t < 0.02 ? t / 0.02 : t < 0.28 ? 1 : Math.pow(0.001, (t - 0.28) / 0.12);
      return Math.sin(2 * Math.PI * 55 * t) * p * e * RETURN_GAIN;
    });
  },
  // startOscBass(55, 0.9): held sine at min(0.6, generatedPeak), soft clip, to the return.
  oscBass: () => {
    const p = Math.min(0.6, g('oscBass', 0.9));
    return new Float32Array(len(1)).map((_, i) => Math.sin(2 * Math.PI * 55 * i / SR) * p * RETURN_GAIN);
  },
};

describe('generated overlays sit under the music', () => {
  const musicRmsDb = db(PROGRAMME.rms), musicPeakDb = db(PROGRAMME.peak);
  for (const [name, render] of Object.entries(OVERLAYS)) {
    it(`${name}: RMS under the music, peak not above it`, () => {
      const y = render();
      const r = db(rms(y)) - musicRmsDb, p = db(peak(y)) - musicPeakDb;
      console.log(`[overlay level] ${name.padEnd(10)} rms ${r.toFixed(1)} dB  peak ${p.toFixed(1)} dB  (vs music)`);
      // The siren may stand 3 dB higher: owner, 2026-12-23, "it can be louder". At +2.7 it was too loud.
      expect(r, `${name} RMS vs music RMS`).toBeLessThanOrEqual(name === 'siren' ? -2.5 : -4.5);
      // The ping and riser reach the output mostly through the echo, which this
      // direct-path model does not render, so they get no floor here.
      // A held sound is judged by its RMS, a short hit by its peak (see programmeLevel.ts).
      if (name === 'crack' || name === 'slam') expect(p, `${name} still audible`).toBeGreaterThanOrEqual(-6);
      else if (name !== 'sonarPing' && name !== 'radioRiser') expect(r, `${name} still audible`).toBeGreaterThanOrEqual(-10);
      expect(p, `${name} peak vs music peak`).toBeLessThanOrEqual(0);
    });
  }
});
