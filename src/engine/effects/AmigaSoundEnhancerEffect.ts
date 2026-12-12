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
 * at 44.1 kHz and 48 kHz at knots x = 0.000, 0.025 .. 1.000 (max error per knot is in
 * the table comments). Between knots the parameters are interpolated: gains
 * linearly, frequencies and Q in log. Checked every 0.05 % of Amount, 20 Hz to
 * 18 kHz: worst 0.84 dB at knots and 0.99 dB between them at 44.1 kHz, 0.69 dB
 * at knots and between them at 48 kHz. Shelf and peak frequencies stay below
 * 0.45 x sample rate. Where the
 * best-fitting band set changes shape (the peak and a shelf swap roles), parameter
 * interpolation cannot follow H, so extra knots sit there and two knots share one x:
 * the band set switches at that point, both sides within 1 dB of H.
 * Ignored on purpose: the stage's polarity inversion and its sub-1 Hz high-pass.
 * No makeup gain or clipper: the master chain ends in the safety limiter
 * (ToneEngine safetyLimiter), which catches the up to +35 dB boost.
 */

import * as Tone from 'tone';
import { getNativeAudioNode } from '@utils/audio-context';

function clamp(v: number, min: number, max: number): number { return Math.max(min, Math.min(max, v)); }

/** [gainDb, lowshelfHz, lowshelfDb, peakHz, peakDb, peakQ, highshelfHz, highshelfDb] */
export type EnhancerBands = readonly [number, number, number, number, number, number, number, number];

// Rows: [pot position x, bands], x ascending (x 0 = maximum boost, x 1 = flat).
const TABLE_44100: readonly (readonly [number, EnhancerBands])[] = [
  [0.0000, [-1.51601, 413.182, 5.77708, 9368.04, 35.1251, 0.423332, 12689.4, 13.9176]], // max error 0.84 dB
  [0.0250, [-1.21666, 408.37, 5.45162, 9350.2, 34.1089, 0.426589, 12771.5, 13.3179]], // max error 0.80 dB
  [0.0500, [-0.898961, 400.68, 5.11211, 9351.95, 33.0109, 0.42834, 12876, 12.7295]], // max error 0.76 dB
  [0.0750, [-0.578563, 389.921, 4.77401, 9372.8, 31.8715, 0.428801, 12998.1, 12.1631]], // max error 0.72 dB
  [0.1000, [-0.274565, 376.531, 4.45534, 9412.45, 30.7266, 0.427827, 13133.6, 11.6195]], // max error 0.69 dB
  [0.1250, [-0.0170264, 362.382, 4.18248, 9474.7, 29.6306, 0.42472, 13291.4, 11.0877]], // max error 0.65 dB
  [0.1500, [0.180997, 349.324, 3.96527, 9565.23, 28.6275, 0.419343, 13491.7, 10.5577]], // max error 0.60 dB
  [0.1750, [0.359458, 335.626, 3.76831, 9678.38, 27.6809, 0.413651, 13724.3, 10.0485]], // max error 0.55 dB
  [0.2000, [0.541538, 319.879, 3.57185, 9804.88, 26.7456, 0.408696, 13955.4, 9.57355]], // max error 0.50 dB
  [0.2250, [0.708606, 303.804, 3.39087, 9946.64, 25.8332, 0.403472, 14183.1, 9.1188]], // max error 0.45 dB
  [0.2500, [0.853356, 288.573, 3.23015, 10106.9, 24.9535, 0.397544, 14423.2, 8.68135]], // max error 0.39 dB
  [0.2750, [0.992353, 273.333, 3.07489, 10277.8, 24.0963, 0.392442, 14656.8, 8.27893]], // max error 0.34 dB
  [0.3000, [1.11631, 259.319, 2.93157, 10457.1, 23.2688, 0.388174, 14867.8, 7.90466]], // max error 0.29 dB
  [0.3250, [1.20667, 248.338, 2.81499, 10646.2, 22.4876, 0.384233, 15065, 7.55855]], // max error 0.26 dB
  [0.3500, [1.2622, 240.438, 2.72657, 10839.2, 21.7552, 0.381234, 15247.5, 7.26332]], // max error 0.23 dB
  [0.3750, [1.28676, 235.076, 2.6638, 11031.6, 21.0642, 0.378778, 15409.3, 7.01332]], // max error 0.22 dB
  [0.4000, [1.36803, 221.242, 2.56627, 8598.04, 12.4086, 0.339568, 8634.67, 11.247]], // max error 0.35 dB
  [0.4250, [1.25454, 229.181, 2.61012, 8680.45, 12.0053, 0.333379, 8810.31, 11.108]], // max error 0.31 dB
  [0.4500, [1.16323, 232.895, 2.64489, 8768.55, 11.6238, 0.329798, 9032.31, 10.992]], // max error 0.27 dB
  [0.4750, [1.11432, 232.978, 2.64482, 8856.69, 11.3142, 0.333017, 9361.32, 10.9214]], // max error 0.23 dB
  [0.5000, [1.08601, 231.503, 2.62735, 8978.7, 11.1932, 0.343604, 9859.48, 10.8448]], // max error 0.22 dB
  [0.5250, [1.04811, 230.677, 2.61822, 9161.55, 11.0824, 0.350795, 10368.6, 10.6891]], // max error 0.21 dB
  [0.5500, [1.00174, 230.427, 2.61646, 9375.59, 10.8658, 0.353075, 10823.7, 10.5048]], // max error 0.21 dB
  [0.5750, [0.950545, 230.505, 2.61893, 9598.57, 10.5305, 0.351948, 11222.9, 10.3308]], // max error 0.21 dB
  [0.6000, [0.896509, 230.781, 2.62391, 9799.77, 10.0842, 0.349657, 11571.1, 10.2139]], // max error 0.22 dB
  [0.6250, [0.840792, 231.177, 2.63039, 9366.17, 9.05623, 0.366002, 11653.3, 11.1284]], // max error 0.22 dB
  [0.6500, [0.784318, 231.631, 2.63757, 8796.6, 7.97976, 0.389841, 11588.9, 11.9083]], // max error 0.22 dB
  [0.6750, [0.727373, 232.124, 2.64519, 8270.96, 7.00599, 0.416627, 11485.8, 12.3383]], // max error 0.22 dB
  [0.7000, [0.671065, 232.581, 2.6523, 7487.25, 5.89456, 0.459928, 11101.3, 12.6687]], // max error 0.22 dB
  [0.7250, [0.630269, 231.976, 2.64608, 5866.29, 4.38083, 0.586803, 10031, 12.8476]], // max error 0.22 dB
  [0.7500, [0.561533, 233.291, 2.664, 6360.71, 4.27115, 0.568608, 10650.5, 12.1163]], // max error 0.22 dB
  [0.7750, [0.490741, 234.775, 2.68369, 7132.28, 4.23307, 0.535999, 11478.2, 11.2923]], // max error 0.22 dB
  [0.8000, [0.420682, 236.223, 2.70275, 8398.17, 4.33907, 0.487959, 12636.8, 10.2972]], // max error 0.23 dB
  [0.8250, [0.351989, 237.598, 2.72064, 9425.52, 4.20568, 0.464516, 13490, 9.17403]], // max error 0.23 dB
  [0.8500, [0.279609, 239.286, 2.74161, 10137.6, 3.84397, 0.460065, 14064.8, 8.02592]], // max error 0.23 dB
  [0.8750, [0.206544, 241.049, 2.76316, 9539.88, 3.0105, 0.53149, 13806.3, 7.14604]], // max error 0.24 dB
  [0.8750, [4.2846, 90.6946, -1.04052, 1007.78, -4.09443, 0.176801, 13700, 3.58533]], // max error 0.13 dB
  [0.9000, [3.38696, 46.2629, -0.279263, 1120.88, -3.32618, 0.192721, 13969.5, 3.02333]], // max error 0.12 dB
  [0.9250, [2.57399, 344.281, 0.626911, 1116.81, -2.64573, 0.178817, 14264.7, 2.33513]], // max error 0.10 dB
  [0.9500, [1.77636, 362.763, 1.35557, 1067.78, -1.99943, 0.156306, 14538.3, 1.65297]], // max error 0.06 dB
  [0.9750, [1.58783, 363.753, 1.49763, 1317.83, -1.92635, 0.12075, 17455.8, 0.888255]], // max error 0.07 dB
  [1.0000, [-0.439412, 350.409, 2.00319, 34.1761, 1.44875, 0.302807, 11354.2, 1.19471]], // max error 0.14 dB
];

const TABLE_48000: readonly (readonly [number, EnhancerBands])[] = [
  [0.0000, [-0.205679, 373.658, 4.58668, 9262.26, 32.6549, 0.461438, 11826.5, 12.7969]], // max error 0.68 dB
  [0.0250, [-0.0205391, 365.143, 4.37443, 9229.81, 31.7798, 0.463696, 11865.4, 12.2265]], // max error 0.66 dB
  [0.0500, [0.160886, 355.24, 4.16792, 9216.56, 30.8451, 0.463549, 11928.4, 11.667]], // max error 0.62 dB
  [0.0750, [0.329522, 344.465, 3.97521, 9224.22, 29.8939, 0.461445, 12016.3, 11.1233]], // max error 0.59 dB
  [0.1000, [0.478749, 333.441, 3.80178, 9254.72, 28.9633, 0.457801, 12134, 10.5932]], // max error 0.55 dB
  [0.1250, [0.608876, 322.475, 3.64687, 9309.19, 28.0752, 0.453151, 12287.9, 10.0755]], // max error 0.51 dB
  [0.1500, [0.730831, 311.061, 3.50085, 9384.88, 27.2178, 0.448192, 12472.3, 9.57707]], // max error 0.46 dB
  [0.1750, [0.851572, 298.853, 3.35759, 9477.85, 26.3714, 0.443257, 12670.4, 9.1024]], // max error 0.42 dB
  [0.2000, [0.965117, 286.529, 3.2216, 9589.03, 25.5425, 0.438091, 12877.2, 8.64193]], // max error 0.38 dB
  [0.2250, [1.06048, 275.261, 3.10128, 9725.8, 24.7648, 0.432303, 13120.9, 8.1804]], // max error 0.35 dB
  [0.2500, [1.14265, 264.894, 2.99197, 9886.87, 24.0355, 0.426447, 13410.4, 7.73019]], // max error 0.32 dB
  [0.2750, [1.21885, 255.031, 2.88731, 10058.3, 23.3141, 0.421335, 13691.3, 7.31867]], // max error 0.28 dB
  [0.3000, [1.27758, 246.718, 2.79663, 10237.3, 22.6063, 0.416736, 13944.4, 6.94413]], // max error 0.25 dB
  [0.3250, [1.31405, 240.314, 2.7241, 10418, 21.9107, 0.412667, 14160.3, 6.61577]], // max error 0.23 dB
  [0.3500, [1.32756, 235.749, 2.67071, 10598.8, 21.2295, 0.408601, 14338.3, 6.32202]], // max error 0.23 dB
  [0.3750, [1.31839, 232.87, 2.6366, 10788.6, 20.5759, 0.403217, 14505.3, 6.02488]], // max error 0.22 dB
  [0.4000, [1.2917, 231.237, 2.61756, 10994.2, 19.9457, 0.395881, 14669.5, 5.69873]], // max error 0.22 dB
  [0.4250, [1.25479, 230.317, 2.60737, 11235.4, 19.3431, 0.386584, 14864.5, 5.31787]], // max error 0.21 dB
  [0.4500, [1.21182, 229.815, 2.60247, 11554.1, 18.7979, 0.374651, 15181, 4.82265]], // max error 0.21 dB
  [0.4750, [1.16471, 229.596, 2.60121, 12018.7, 18.3693, 0.358682, 15807.1, 4.12352]], // max error 0.21 dB
  [0.4750, [1.15333, 230.302, 2.61117, 10616.1, 14.1338, 0.330324, 9955.64, 6.67316]], // max error 0.23 dB
  [0.5000, [1.10478, 230.221, 2.61114, 11017.6, 13.9625, 0.324124, 10277.2, 6.10864]], // max error 0.21 dB
  [0.5250, [1.05763, 230.02, 2.61001, 11607.4, 13.9831, 0.315263, 10623.2, 5.21836]], // max error 0.21 dB
  [0.5500, [1.0069, 230.041, 2.61207, 11603.8, 12.9615, 0.310332, 10719.3, 5.7742]], // max error 0.21 dB
  [0.5500, [0.808341, 243.831, 2.78266, 13935.2, 18.5832, 0.274846, 2277.72, -1.11466]], // max error 0.33 dB
  [0.5750, [0.893405, 234.485, 2.66812, 14242.5, 17.5068, 0.287755, 3069.51, -0.705043]], // max error 0.28 dB
  [0.6000, [1.00409, 224.096, 2.5297, 14572.9, 15.2028, 0.327228, 1813.11, 0.910818]], // max error 0.24 dB
  [0.6250, [0.995724, 221.266, 2.4951, 14921.5, 13.919, 0.349474, 2159.51, 1.61146]], // max error 0.20 dB
  [0.6500, [0.965387, 220.026, 2.47946, 15290.5, 12.395, 0.383787, 2346.95, 2.56955]], // max error 0.19 dB
  [0.6750, [0.903452, 220.766, 2.49162, 15664, 11.5897, 0.402591, 2435.94, 2.81639]], // max error 0.19 dB
  [0.7000, [0.833611, 222.015, 2.51073, 16029.9, 10.9664, 0.419249, 2513.73, 2.86071]], // max error 0.20 dB
  [0.7250, [0.759319, 223.562, 2.53376, 16381.7, 10.3763, 0.433403, 2604.45, 2.82229]], // max error 0.20 dB
  [0.7500, [0.681901, 225.333, 2.55952, 16717.4, 9.77129, 0.445881, 2711.6, 2.73077]], // max error 0.20 dB
  [0.7750, [0.602007, 227.296, 2.5874, 17031.1, 9.11565, 0.458195, 2839.59, 2.60372]], // max error 0.21 dB
  [0.8000, [0.519899, 229.446, 2.61716, 17310.4, 8.37944, 0.472684, 2995.5, 2.45266]], // max error 0.21 dB
  [0.8250, [0.435565, 231.793, 2.64878, 17535.2, 7.53736, 0.492824, 3191.02, 2.28575]], // max error 0.22 dB
  [0.8500, [0.348785, 234.367, 2.68241, 17679.3, 6.5714, 0.524251, 3446.12, 2.11053]], // max error 0.22 dB
  [0.8750, [0.259125, 237.215, 2.71839, 17717, 5.47859, 0.576848, 3797.17, 1.93626]], // max error 0.23 dB
  [0.9000, [0.165826, 240.417, 2.7573, 17638.6, 4.28011, 0.670393, 4316.36, 1.77685]], // max error 0.24 dB
  [0.9250, [0.0675219, 244.11, 2.8002, 17497, 3.01856, 0.85095, 5164.83, 1.65553]], // max error 0.25 dB
  [0.9500, [-0.0382248, 248.544, 2.849, 17404.7, 1.73539, 1.34661, 6750.12, 1.62607]], // max error 0.26 dB
  [0.9725, [-0.143685, 253.58, 2.901, 17481.5, 1.58259, 8.22734, 9473.82, 1.67413]], // max error 0.27 dB
  [0.9750, [-0.156235, 254.226, 2.90743, 17593.2, 18.0736, 63.5561, 9848.13, 1.66243]], // max error 0.27 dB
  [0.9750, [2.24949, 383.445, 0.805752, 2089.68, -2.66783, 0.101628, 3207.17, 0.421641]], // max error 0.03 dB
  [1.0000, [1.90375, 393.891, 1.12617, 2954.36, -2.42727, 0.0640035, 7151.73, 0.537549]], // max error 0.06 dB
];

/**
 * Band parameters for an Amount (0..100 %) at a sample rate.
 * shortcut: only 44.1 kHz and 48 kHz tables exist; other rates use the nearer
 * table (frequencies above Nyquist get clamped). Fit a table per rate if 88.2/96 kHz contexts appear.
 */
/** Highest Amount the control offers: above 40 % the boost distorts (owner, 2026-12-12). */
export const AMIGA_ENHANCER_MAX_AMOUNT = 40;
export const AMIGA_ENHANCER_DEFAULT_AMOUNT = 30;

export function amigaEnhancerBands(amount: number, sampleRate: number): EnhancerBands {
  const table = Math.abs(sampleRate - 44100) < Math.abs(sampleRate - 48000) ? TABLE_44100 : TABLE_48000;
  const x = 1 - clamp(amount, 0, 100) / 100;
  let i = 0;
  while (i < table.length - 2 && table[i + 1][0] <= x) i++;
  const a = table[i][1];
  const b = table[i + 1][1];
  const span = table[i + 1][0] - table[i][0];
  const t = span > 0 ? clamp((x - table[i][0]) / span, 0, 1) : 0;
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
    this._amount = clamp(options.amount ?? AMIGA_ENHANCER_DEFAULT_AMOUNT, 0, AMIGA_ENHANCER_MAX_AMOUNT);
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

  setAmount(v: number): void { this._amount = clamp(v, 0, AMIGA_ENHANCER_MAX_AMOUNT); this.applyAmount(); }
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
