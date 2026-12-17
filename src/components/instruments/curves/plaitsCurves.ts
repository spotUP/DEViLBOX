/**
 * plaitsCurves.ts - what the Plaits Low Pass Gate knobs do, as plot lines. Every law is upstream's own
 * (plaits-wasm/upstream/plaits, Mutable Instruments Plaits 1.2 by Emilie Gillet, MIT):
 * - dsp/voice.cc Render: short_decay = (200 * kBlockSize / kSampleRate) * 2^(-96 * decay / 12); the internal decay
 *   envelope runs at short_decay * 2; decay_tail = (20 * kBlockSize / kSampleRate) * 2^((-72 * decay + 12 * colour) / 12)
 *   - short_decay. LEVEL patched: ProcessLP(level); else ProcessPing(attack = NoteToFrequency(note) * kBlockSize * 2).
 *   Neither TRIGGER nor LEVEL patched: the gate is bypassed.
 * - dsp/envelope.h DecayEnvelope (value *= 1 - decay per block) and LPGEnvelope (vactrol: rise coefficient 0.6,
 *   fall short_decay + (1 - state^4) * decay_tail; gain = state, frequency = 0.003 + 0.3 * state^4 + colour * 0.04).
 * - dsp/fx/low_pass_gate.h: the frequency is the SVF cutoff as a fraction of the 48 kHz rate.
 * - dsp/engine/engine.h NoteToFrequency: a0 * 0.25 * 2^((note - 9) / 12), a0 = 55 / 47872.34.
 * One point per 12-sample block, as the module computes it.
 */
import type { CurveSeries } from '@/types/synthPanel';
import type { PlaitsConfig } from '@/engine/plaits/PlaitsSynth';
import type { ResolvedCurve } from './CurveCanvas';
import { fmtHz, fmtMs } from './commonCurveModels';

const SAMPLE_RATE = 48000;
const BLOCK = 12;
const BLOCK_SECONDS = BLOCK / SAMPLE_RATE;
const A0 = 55 / 47872.34;
const MAX_SECONDS = 8;
const POINTS = 240;

const semis = (s: number): number => 2 ** (s / 12);
const noteToFrequency = (note: number): number => A0 * 0.25 * semis(Math.min(127, Math.max(-128, note - 9)));

export interface PlaitsGateTrace {
  /** Block times in seconds. */
  t: number[];
  /** Internal decay envelope (drives the drum, pluck and FM engines' own envelopes). */
  envelope: number[];
  /** Low pass gate gain (vactrol state). */
  gain: number[];
  /** Low pass gate cutoff in Hz. */
  cutoffHz: number[];
  bypassed: boolean;
}

/**
 * One note through the gate, block by block. `holdSeconds` is how long LEVEL stays high when LEVEL is patched
 * (the shim holds it while the key is down); a pinged gate ignores it.
 */
export function plaitsGateTrace(
  config: Pick<PlaitsConfig, 'decay' | 'lpgColour' | 'triggerPatched' | 'levelPatched'>,
  note = 60,
  holdSeconds = 0.25,
): PlaitsGateTrace {
  const decay = Math.min(1, Math.max(0, config.decay));
  const hf = Math.min(1, Math.max(0, config.lpgColour));
  const levelPatched = config.levelPatched >= 0.5;
  const bypassed = !levelPatched && config.triggerPatched < 0.5;
  const shortDecay = (200 * BLOCK) / SAMPLE_RATE * semis(-96 * decay);
  const decayTail = (20 * BLOCK) / SAMPLE_RATE * semis(-72 * decay + 12 * hf) - shortDecay;
  const attack = noteToFrequency(note) * BLOCK * 2;

  const out: PlaitsGateTrace = { t: [], envelope: [], gain: [], cutoffHz: [], bypassed };
  let env = 1;
  let state = 0;
  let rampUp = true;
  const blocks = Math.round(MAX_SECONDS / BLOCK_SECONDS);
  for (let b = 0; b < blocks; b++) {
    env *= 1 - shortDecay * 2;
    let level: number;
    if (levelPatched) {
      level = b * BLOCK_SECONDS < holdSeconds ? 1 : 0;
    } else {
      if (rampUp) {
        state += attack;
        if (state >= 1) { state = 1; rampUp = false; }
      }
      level = rampUp ? state : 0;
    }
    const s4 = state ** 4;
    const err = level - state;
    state += (err > 0 ? 0.6 : shortDecay + (1 - s4) * decayTail) * err;
    const s4n = state ** 4;
    out.t.push(b * BLOCK_SECONDS);
    out.envelope.push(env);
    out.gain.push(bypassed ? 1 : state);
    out.cutoffHz.push(bypassed ? SAMPLE_RATE / 2 : (0.003 + 0.3 * s4n + hf * 0.04) * SAMPLE_RATE);
    // Stop once both have faded out (keeps the time axis on the part that sounds).
    if (b * BLOCK_SECONDS > holdSeconds && env < 0.001 && (bypassed || state < 0.001)) break;
  }
  return out;
}

/** Time to fall below -60 dB (0.001), or the trace length. */
const fadeTime = (t: number[], v: number[]): number => {
  const i = v.findIndex((x, k) => k > 0 && x < 0.001 && v[k - 1] >= 0.001);
  return i < 0 ? t[t.length - 1] : t[i];
};

const thin = (t: number[], v: number[]): Array<[number, number]> => {
  const step = Math.max(1, Math.floor(t.length / POINTS));
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < t.length; i += step) pts.push([t[i], v[i]]);
  pts.push([t[t.length - 1], v[v.length - 1]]);
  return pts;
};

export interface PlaitsPlot { curve: ResolvedCurve; series: CurveSeries[]; readout?: string }

const curve = (label: string, xDomain: [number, number], yDomain: [number, number]): ResolvedCurve =>
  ({ label, xDomain, yDomain, height: 72, xScale: 'linear', series: () => [] });

/** Low Pass Gate section plots: internal envelope with the gate level over it, and the gate cutoff over time. */
export function plaitsPlots(config: PlaitsConfig, colors: readonly string[]): PlaitsPlot[] {
  const c = (i: number) => colors[i % colors.length];
  const trace = plaitsGateTrace(config);
  const end = Math.max(0.05, trace.t[trace.t.length - 1]);
  const cutoffLog = trace.cutoffHz.map((hz) => Math.log10(hz));
  const peakHz = Math.max(...trace.cutoffHz);
  return [
    {
      curve: curve('Envelope and Gate Level', [0, end], [0, 1.05]),
      series: [
        { points: thin(trace.t, trace.envelope), color: c(1) },
        { points: thin(trace.t, trace.gain), color: c(0), fill: true },
      ],
      readout: trace.bypassed
        ? `Gate bypassed / Envelope ${fmtMs(fadeTime(trace.t, trace.envelope) * 1000)}`
        : `Envelope ${fmtMs(fadeTime(trace.t, trace.envelope) * 1000)} / Gate ${fmtMs(fadeTime(trace.t, trace.gain) * 1000)}`,
    },
    {
      // y is log10(Hz): 100 Hz .. 24 kHz
      curve: curve('Gate Cutoff', [0, end], [2, Math.log10(SAMPLE_RATE / 2)]),
      series: [{ points: thin(trace.t, cutoffLog), color: c(0) }],
      readout: trace.bypassed ? 'Bypassed' : `${fmtHz(Math.min(...trace.cutoffHz))} to ${fmtHz(peakHz)}`,
    },
  ];
}
