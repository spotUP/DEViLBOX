/**
 * renderAdditiveSample - Audio Sculpture's additive envelope synth as a sample generator.
 * Sums sine harmonics, each under its own attack/decay envelope (higher harmonics decay faster
 * with Damping), and renders the result into a sample. Editor-time only: the song file holds the PCM.
 */

export const ADDITIVE_SAMPLE_RATE = 22050;
export const ADDITIVE_HARMONICS = 8;

export interface AdditiveSampleOptions {
  /** Level of harmonic 1..8, 0-100. */
  harmonics: number[];
  pitchHz: number;
  lengthMs: number;
  attackMs: number;
  /** Decay time constant of harmonic 1; 0 holds the level for the whole sample. */
  decayMs: number;
  /** 0-100: how much faster each higher harmonic decays. */
  damping: number;
}

export const DEFAULT_ADDITIVE_SAMPLE: AdditiveSampleOptions = {
  harmonics: [100, 50, 33, 25, 0, 0, 0, 0],
  pitchHz: 261.63,
  lengthMs: 500,
  attackMs: 5,
  decayMs: 200,
  damping: 50,
};

/** Mono PCM at ADDITIVE_SAMPLE_RATE, peak 0.95; null when every audible harmonic is at 0. */
export function renderAdditiveSample(o: AdditiveSampleOptions): Float32Array | null {
  const rate = ADDITIVE_SAMPLE_RATE;
  const n = Math.max(1, Math.round((o.lengthMs * rate) / 1000));
  const attack = (o.attackMs * rate) / 1000;
  const out = new Float32Array(n);
  let any = false;
  o.harmonics.forEach((level, idx) => {
    const h = idx + 1;
    const freq = o.pitchHz * h;
    if (level <= 0 || freq >= rate / 2) return;
    any = true;
    const amp = level / 100;
    const tau = o.decayMs > 0 ? ((o.decayMs * rate) / 1000) / (1 + (o.damping / 100) * idx) : Infinity;
    const w = (2 * Math.PI * freq) / rate;
    for (let i = 0; i < n; i++) {
      const env = (attack > 0 && i < attack ? i / attack : 1) * Math.exp(-Math.max(0, i - attack) / tau);
      out[i] += amp * env * Math.sin(w * i);
    }
  });
  if (!any) return null;
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) for (let i = 0; i < n; i++) out[i] *= 0.95 / peak;
  return out;
}
