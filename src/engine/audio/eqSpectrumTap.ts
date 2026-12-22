/**
 * The signal before and after an equaliser, for the spectrum behind its curve
 * (hooks/useEqSpectrum.ts). The two analysers exist only between tapEq() and
 * release(): Chrome processes a connected analyser every quantum, read or not.
 */

import { getNativeAudioNode } from '@utils/audio-context';

/** Effects whose editor taps itself, so the effect chains build no analysers for them. */
export const SELF_TAPPED_EQ_TYPES: ReadonlySet<string> = new Set([
  'Fil4EQ', 'ParametricEQ', 'EQ5Band', 'EQ8Band', 'EQ12Band', 'GEQ31', 'ZamEQ2', 'DynamicEQ', 'Kuiza',
]);

export const SPECTRUM_POINTS = 120;
const FREQ_MIN = 20;
const FREQ_MAX = 20000;
const DB_FLOOR = -90;
/** Plot height in dB. */
const DB_SPAN = 72;

export interface EqTap {
  /** Read both analysers into `pre` and `post` (0..1 of the plot height). False when both are silent. */
  read(pre: Float32Array, post: Float32Array): boolean;
  release(): void;
}

/** FFT dB data to SPECTRUM_POINTS log-spaced levels, 0..1. Returns false when every level is 0. */
export function spectrumLevels(data: Float32Array, sampleRate: number, out: Float32Array): boolean {
  const binHz = sampleRate / 2 / data.length;
  const last = data.length - 1;
  // Clamped before interpolating: a silent bin is -Infinity.
  const at = (bin: number) => Math.max(DB_FLOOR, data[Math.min(last, bin)]);
  const halfStep = (FREQ_MAX / FREQ_MIN) ** (0.5 / (SPECTRUM_POINTS - 1));
  let any = false;
  for (let i = 0; i < SPECTRUM_POINTS; i++) {
    const pos = (FREQ_MIN * (FREQ_MAX / FREQ_MIN) ** (i / (SPECTRUM_POINTS - 1))) / binHz;
    const lo = Math.floor(pos);
    let db = at(lo) + (at(lo + 1) - at(lo)) * (pos - lo);
    for (let bin = Math.ceil(pos / halfStep); bin <= pos * halfStep; bin++) db = Math.max(db, at(bin));
    out[i] = Math.min(1, (db - DB_FLOOR) / DB_SPAN);
    if (out[i] > 0) any = true;
  }
  return any;
}

/**
 * Tap the real input and output of an equaliser. Several nodes are the copies
 * of one instrument effect, one per playing instance: the taps sum them.
 * Null when no node exposes both ends.
 */
export function tapEq(nodes: readonly object[]): EqTap | null {
  const ends = nodes.flatMap((node) => {
    // The factory's gain compensation wraps the equaliser; tap the equaliser itself.
    const eq = ((node as { _innerEffect?: object })._innerEffect ?? node) as { input?: unknown; output?: unknown };
    const input = eq.input ? getNativeAudioNode(eq.input) : null;
    const output = eq.output ? getNativeAudioNode(eq.output) : null;
    return input && output ? [{ input, output }] : [];
  });
  if (ends.length === 0) return null;

  const context = ends[0].input.context;
  const [pre, post] = [0, 1].map(() => {
    const analyser = context.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0.8;
    return analyser;
  });
  for (const { input, output } of ends) {
    input.connect(pre);
    output.connect(post);
  }
  const data = new Float32Array(pre.frequencyBinCount);

  return {
    read(preLevels, postLevels) {
      pre.getFloatFrequencyData(data);
      const before = spectrumLevels(data, context.sampleRate, preLevels);
      post.getFloatFrequencyData(data);
      const after = spectrumLevels(data, context.sampleRate, postLevels);
      return before || after;
    },
    release() {
      for (const { input, output } of ends) {
        try { input.disconnect(pre); } catch { /* the chain rebuild already disconnected it */ }
        try { output.disconnect(post); } catch { /* same */ }
      }
    },
  };
}
