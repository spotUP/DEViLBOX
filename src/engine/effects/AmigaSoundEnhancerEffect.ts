// src/engine/effects/AmigaSoundEnhancerEffect.ts
/**
 * AmigaSoundEnhancerEffect - the classic "Amiga Sound Enhancer" treble booster
 * (inverting NE5532 resonant Baxandall-style stage), modelled from the circuit
 * simulation in thoughts/shared/research/2026-12-10-amiga-sound-enhancer-response.md.
 *
 * One control, Amount 0..100 %. The circuit pot position x runs the other way:
 *   x = 1 - amount / 100
 * so Amount 0 % = x 1 = flat (pot fully off), Amount 100 % = x 0 = maximum boost
 * (+35 dB resonant peak at 9.7 kHz). Amount 75 % (x 0.25) sits near the A500
 * 4.42 kHz RC low-pass inverse region. The fixed +3..5 dB bass shelf is part of
 * the circuit and stays at every setting.
 *
 * Realisation: native Web Audio biquads in series (lowshelf, peaking, highshelf,
 * all RBJ with shelf slope S = 1, as the Web Audio spec defines them) plus a
 * gain stage. Coefficients were fitted directly against the simulated H(f, x)
 * at 44.1 kHz and 48 kHz for x = 0.00, 0.05 .. 1.00 (max error per step is in the
 * table comments, all within 1 dB from 20 Hz to 18 kHz). Between steps the
 * parameters are interpolated: gains linearly, frequencies and Q in log. 5 % steps,
 * not 10 %: the fitted band sets jump between 10 % steps, so 10 % interpolation
 * missed H by up to 7 dB in between.
 * Ignored on purpose: the stage's polarity inversion and its sub-1 Hz high-pass.
 * No makeup gain or clipper: the master chain ends in the safety limiter
 * (ToneEngine safetyLimiter), which catches the up to +35 dB boost.
 */

import * as Tone from 'tone';
import { getNativeAudioNode } from '@utils/audio-context';

function clamp(v: number, min: number, max: number): number { return Math.max(min, Math.min(max, v)); }

/** [gainDb, lowshelfHz, lowshelfDb, peakHz, peakDb, peakQ, highshelfHz, highshelfDb] */
export type EnhancerBands = readonly [number, number, number, number, number, number, number, number];

// Index k = pot position x * 20 (k 0 = maximum boost, k 20 = flat).
const TABLE_44100: readonly EnhancerBands[] = [
  [-1.51601, 413.182, 5.77708, 9368.04, 35.1251, 0.423332, 12689.4, 13.9176], // x 0.00, max error 0.84 dB
  [-0.898961, 400.68, 5.11211, 9351.95, 33.0109, 0.42834, 12876, 12.7295], // x 0.05, max error 0.76 dB
  [-0.274565, 376.531, 4.45534, 9412.45, 30.7266, 0.427827, 13133.6, 11.6195], // x 0.10, max error 0.69 dB
  [0.180997, 349.324, 3.96527, 9565.23, 28.6275, 0.419343, 13491.7, 10.5577], // x 0.15, max error 0.60 dB
  [0.541538, 319.879, 3.57185, 9804.88, 26.7456, 0.408696, 13955.4, 9.57355], // x 0.20, max error 0.50 dB
  [0.853356, 288.573, 3.23015, 10106.9, 24.9535, 0.397544, 14423.2, 8.68135], // x 0.25, max error 0.39 dB
  [1.11631, 259.319, 2.93157, 10457.1, 23.2688, 0.388174, 14867.8, 7.90466], // x 0.30, max error 0.29 dB
  [1.2622, 240.438, 2.72657, 10839.2, 21.7552, 0.381234, 15247.5, 7.26332], // x 0.35, max error 0.23 dB
  [1.36803, 221.242, 2.56627, 8598.04, 12.4086, 0.339568, 8634.67, 11.247], // x 0.40, max error 0.35 dB
  [1.16323, 232.895, 2.64489, 8768.55, 11.6238, 0.329798, 9032.31, 10.992], // x 0.45, max error 0.27 dB
  [1.08601, 231.503, 2.62735, 8978.7, 11.1932, 0.343604, 9859.48, 10.8448], // x 0.50, max error 0.22 dB
  [1.00174, 230.427, 2.61646, 9375.59, 10.8658, 0.353075, 10823.7, 10.5048], // x 0.55, max error 0.21 dB
  [0.896509, 230.781, 2.62391, 9799.77, 10.0842, 0.349657, 11571.1, 10.2139], // x 0.60, max error 0.22 dB
  [0.784318, 231.631, 2.63757, 8796.6, 7.97976, 0.389841, 11588.9, 11.9083], // x 0.65, max error 0.22 dB
  [0.671065, 232.581, 2.6523, 7487.25, 5.89456, 0.459928, 11101.3, 12.6687], // x 0.70, max error 0.22 dB
  [0.561533, 233.291, 2.664, 6360.71, 4.27115, 0.568608, 10650.5, 12.1163], // x 0.75, max error 0.22 dB
  [0.420682, 236.223, 2.70275, 8398.17, 4.33907, 0.487959, 12636.8, 10.2972], // x 0.80, max error 0.23 dB
  [0.279609, 239.286, 2.74161, 10137.6, 3.84397, 0.460065, 14064.8, 8.02592], // x 0.85, max error 0.23 dB
  [3.38696, 46.2629, -0.279263, 1120.88, -3.32618, 0.192721, 13969.5, 3.02333], // x 0.90, max error 0.12 dB
  [1.77636, 362.763, 1.35557, 1067.78, -1.99943, 0.156306, 14538.3, 1.65297], // x 0.95, max error 0.06 dB
  [-0.439412, 350.409, 2.00319, 34.1761, 1.44875, 0.302807, 11354.2, 1.19471], // x 1.00, max error 0.14 dB
];

const TABLE_48000: readonly EnhancerBands[] = [
  [-0.205679, 373.658, 4.58668, 9262.26, 32.6549, 0.461438, 11826.5, 12.7969], // x 0.00, max error 0.68 dB
  [0.160886, 355.24, 4.16792, 9216.56, 30.8451, 0.463549, 11928.4, 11.667], // x 0.05, max error 0.62 dB
  [0.478749, 333.441, 3.80178, 9254.72, 28.9633, 0.457801, 12134, 10.5932], // x 0.10, max error 0.55 dB
  [0.730831, 311.061, 3.50085, 9384.88, 27.2178, 0.448192, 12472.3, 9.57707], // x 0.15, max error 0.46 dB
  [0.965117, 286.529, 3.2216, 9589.03, 25.5425, 0.438091, 12877.2, 8.64193], // x 0.20, max error 0.38 dB
  [1.14265, 264.894, 2.99197, 9886.87, 24.0355, 0.426447, 13410.4, 7.73019], // x 0.25, max error 0.32 dB
  [1.27758, 246.718, 2.79663, 10237.3, 22.6063, 0.416736, 13944.4, 6.94413], // x 0.30, max error 0.25 dB
  [1.32756, 235.749, 2.67071, 10598.8, 21.2295, 0.408601, 14338.3, 6.32202], // x 0.35, max error 0.23 dB
  [1.2917, 231.237, 2.61756, 10994.2, 19.9457, 0.395881, 14669.5, 5.69873], // x 0.40, max error 0.22 dB
  [1.21182, 229.815, 2.60247, 11554.1, 18.7979, 0.374651, 15181, 4.82265], // x 0.45, max error 0.21 dB
  [0.409462, 269.645, 3.22219, 13382.2, 21.7763, 0.23571, 1542.27, -2.76115], // x 0.50, max error 0.42 dB
  [0.808341, 243.831, 2.78266, 13935.2, 18.5832, 0.274846, 2277.72, -1.11466], // x 0.55, max error 0.33 dB
  [1.00409, 224.096, 2.5297, 14572.9, 15.2028, 0.327228, 1813.11, 0.910818], // x 0.60, max error 0.24 dB
  [0.965387, 220.026, 2.47946, 15290.5, 12.395, 0.383787, 2346.95, 2.56955], // x 0.65, max error 0.19 dB
  [0.833611, 222.015, 2.51073, 16029.9, 10.9664, 0.419249, 2513.73, 2.86071], // x 0.70, max error 0.20 dB
  [0.681901, 225.333, 2.55952, 16717.4, 9.77129, 0.445881, 2711.6, 2.73077], // x 0.75, max error 0.20 dB
  [0.519899, 229.446, 2.61716, 17310.4, 8.37944, 0.472684, 2995.5, 2.45266], // x 0.80, max error 0.21 dB
  [0.348785, 234.367, 2.68241, 17679.3, 6.5714, 0.524251, 3446.12, 2.11053], // x 0.85, max error 0.22 dB
  [0.165826, 240.417, 2.7573, 17638.6, 4.28011, 0.670393, 4316.36, 1.77685], // x 0.90, max error 0.24 dB
  [-0.0382248, 248.544, 2.849, 17404.7, 1.73539, 1.34661, 6750.12, 1.62607], // x 0.95, max error 0.26 dB
  [1.90375, 393.891, 1.12617, 2954.36, -2.42727, 0.0640035, 7151.73, 0.537549], // x 1.00, max error 0.06 dB
];

/**
 * Band parameters for an Amount (0..100 %) at a sample rate.
 * shortcut: only 44.1 kHz and 48 kHz tables exist; other rates use the nearer
 * table (frequencies above Nyquist get clamped). Fit a table per rate if 88.2/96 kHz contexts appear.
 */
export function amigaEnhancerBands(amount: number, sampleRate: number): EnhancerBands {
  const table = Math.abs(sampleRate - 44100) < Math.abs(sampleRate - 48000) ? TABLE_44100 : TABLE_48000;
  const x = 1 - clamp(amount, 0, 100) / 100;
  const pos = x * 20;
  const k = Math.min(19, Math.floor(pos));
  const t = pos - k;
  const a = table[k];
  const b = table[k + 1];
  const lin = (i: number): number => a[i] + (b[i] - a[i]) * t;
  const lg = (i: number): number => Math.exp(Math.log(a[i]) + (Math.log(b[i]) - Math.log(a[i])) * t);
  return [lin(0), lg(1), lin(2), lg(3), lin(4), lg(5), lg(6), lin(7)];
}

export interface AmigaSoundEnhancerOptions {
  amount?: number; wet?: number;
}

export class AmigaSoundEnhancerEffect extends Tone.ToneAudioNode {
  readonly name = 'AmigaSoundEnhancer';
  readonly input: Tone.Gain;
  readonly output: Tone.Gain;

  private dryGain: Tone.Gain;
  private wetGain: Tone.Gain;
  private makeup: Tone.Gain;
  private _wetPathGain = 1;
  private lowShelf: BiquadFilterNode;
  private peak: BiquadFilterNode;
  private highShelf: BiquadFilterNode;
  private _amount: number;
  private _wet: number;

  constructor(options: AmigaSoundEnhancerOptions = {}) {
    super();
    this._amount = clamp(options.amount ?? 75, 0, 100);
    this._wet = clamp(options.wet ?? 1, 0, 1);

    this.input = new Tone.Gain(1);
    this.output = new Tone.Gain(1);
    this.dryGain = new Tone.Gain(1 - this._wet);
    this.wetGain = new Tone.Gain(this._wet);
    this.makeup = new Tone.Gain(1);

    const raw = Tone.getContext().rawContext as BaseAudioContext;
    this.lowShelf = raw.createBiquadFilter(); this.lowShelf.type = 'lowshelf';
    this.peak = raw.createBiquadFilter(); this.peak.type = 'peaking';
    this.highShelf = raw.createBiquadFilter(); this.highShelf.type = 'highshelf';

    this.input.connect(this.dryGain);
    this.dryGain.connect(this.output);
    getNativeAudioNode(this.input)!.connect(this.lowShelf);
    this.lowShelf.connect(this.peak);
    this.peak.connect(this.highShelf);
    this.highShelf.connect(getNativeAudioNode(this.makeup)!);
    this.makeup.connect(this.wetGain);
    this.wetGain.connect(this.output);

    this.applyAmount(true);
  }

  private applyAmount(immediate = false): void {
    const sr = this.context.sampleRate;
    const [g, lsF, lsG, pkF, pkG, pkQ, hsF, hsG] = amigaEnhancerBands(this._amount, sr);
    const ny = sr / 2 * 0.999;
    const now = this.context.currentTime;
    const set = (p: AudioParam, v: number): void => {
      if (immediate) p.value = v;
      else p.setTargetAtTime(v, now, 0.01);
    };
    set(this.lowShelf.frequency, clamp(lsF, 10, ny)); set(this.lowShelf.gain, lsG);
    set(this.peak.frequency, clamp(pkF, 10, ny)); set(this.peak.gain, pkG); set(this.peak.Q, pkQ);
    set(this.highShelf.frequency, clamp(hsF, 10, ny)); set(this.highShelf.gain, hsG);
    this.makeup.gain.rampTo(Math.pow(10, g / 20), immediate ? 0 : 0.01);
  }

  setAmount(v: number): void { this._amount = clamp(v, 0, 100); this.applyAmount(); }
  get amount(): number { return this._amount; }

  setWetPathGain(gain: number): void {
    this._wetPathGain = gain;
    this.wetGain.gain.value = this._wet * this._wetPathGain;
  }

  get wet(): number { return this._wet; }
  set wet(value: number) { this._wet = clamp(value, 0, 1); this.wetGain.gain.value = this._wet * this._wetPathGain; this.dryGain.gain.value = 1 - this._wet; }

  setParam(param: string, value: number): void {
    switch (param) {
      case 'amount': this.setAmount(value); break;
      case 'wet': this.wet = value; break;
    }
  }

  dispose(): this {
    this.lowShelf.disconnect(); this.peak.disconnect(); this.highShelf.disconnect();
    this.makeup.dispose(); this.dryGain.dispose(); this.wetGain.dispose();
    this.input.dispose(); this.output.dispose();
    super.dispose();
    return this;
  }
}
