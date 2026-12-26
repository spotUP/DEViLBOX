/**
 * cmi-dsp-utils.ts — Shared Fairlight CMI DSP computation
 *
 * Single source of truth for waveform generation, harmonic presets,
 * and filter math. Consumed by CMIControls without duplication.
 *
 * All formulas match CMISynth.cpp (the WASM engine) exactly.
 */

import { CMI_COMPUTED_WAVE_NAMES, computedCmiHarmonics } from './cmiComputedWaves';

// ── Constants ──────────────────────────────────────────────────
export const NUM_HARMONICS = 32;
export const WAVE_SAMPLES = 128;
export const MAX_VOICES = 16;

export const WAVE_NAMES = [
  'Sine', 'Sawtooth', 'Square', 'Triangle',
  'Strings', 'Choir', 'Organ', 'Bass',
  'Wave RAM',
  // 9 and up: waves that fill the whole wave RAM (cmiComputedWaves.ts)
  ...CMI_COMPUTED_WAVE_NAMES,
] as const;

// ── Waveform generation ────────────────────────────────────────

/** Generate a 128-sample waveform from harmonic amplitudes (normalized to -1..1) */
export function generateFromHarmonics(harmonics: number[]): Float32Array {
  const out = new Float32Array(WAVE_SAMPLES);
  for (let i = 0; i < WAVE_SAMPLES; i++) {
    let sum = 0;
    for (let h = 0; h < harmonics.length; h++) {
      if (Math.abs(harmonics[h]) > 0.001) {
        sum += harmonics[h] * Math.sin(2 * Math.PI * (h + 1) * i / WAVE_SAMPLES);
      }
    }
    out[i] = sum;
  }
  // Normalize peak to ±1
  let peak = 0;
  for (let i = 0; i < WAVE_SAMPLES; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) for (let i = 0; i < WAVE_SAMPLES; i++) out[i] /= peak;
  return out;
}

/** Get harmonic amplitudes for a built-in waveform bank (matches CMISynth.cpp) */
export function getBuiltinHarmonics(bank: number): number[] {
  if (bank > 8) return computedCmiHarmonics(bank, NUM_HARMONICS);
  const h = new Array(NUM_HARMONICS).fill(0);
  switch (bank) {
    case 0: // Sine
      h[0] = 1;
      break;
    case 1: // Sawtooth — 1/n series
    case 8: // Wave RAM as loaded — CMISynth loads the sawtooth at start
      for (let n = 0; n < NUM_HARMONICS; n++) h[n] = 1 / (n + 1);
      break;
    case 2: // Square — odd harmonics 1/n
      for (let n = 0; n < NUM_HARMONICS; n++) {
        if ((n + 1) % 2 === 1) h[n] = 1 / (n + 1);
      }
      break;
    case 3: // Triangle — odd harmonics 1/n², alternating sign (display as abs)
      for (let n = 0; n < NUM_HARMONICS; n++) {
        if ((n + 1) % 2 === 1) h[n] = 1 / ((n + 1) * (n + 1));
      }
      break;
    case 4: // Strings
      h[0] = 1; h[1] = 0.7; h[2] = 0.5; h[3] = 0.3; h[4] = 0.2;
      break;
    case 5: // Choir (odd harmonics)
      h[0] = 1; h[2] = 0.33; h[4] = 0.2; h[6] = 0.14;
      break;
    case 6: // Organ
      h[0] = 1; h[2] = 0.5; h[4] = 0.3;
      break;
    case 7: // Bass
      h[0] = 1; h[1] = 0.6; h[2] = 0.1;
      break;
  }
  return h;
}

/** Generate built-in waveform samples for a bank index */
export function getBuiltinWaveform(bank: number): Float32Array {
  return generateFromHarmonics(getBuiltinHarmonics(bank));
}

// ── Filter math (from CMI Service Manual p.133) ────────────────

/** Convert raw 0-255 cutoff value to Hz (matches CMISynth.cpp SSM2045 formula) */
export function cutoffToHz(raw: number): number {
  return Math.min(14000, 6410 * Math.pow(1.02162, raw - 256));
}

/** 4th-order Butterworth magnitude response in dB at a given frequency */
export function filterResponseDb(freq: number, cutoffHz: number): number {
  const ratio = freq / cutoffHz;
  // Two cascaded 2nd-order sections = 4th-order
  const mag = 1 / Math.sqrt(1 + Math.pow(ratio, 8));
  return 20 * Math.log10(Math.max(mag, 1e-6));
}

/** Format cutoff Hz for display */
export function formatCutoffHz(raw: number): string {
  const fc = cutoffToHz(raw);
  return fc >= 1000 ? `${(fc / 1000).toFixed(1)}k` : `${Math.round(fc)}`;
}

// ── Envelope math ──────────────────────────────────────────────

/** Envelope clock speed of the Env Rate control (matches CMISynth.cpp): 1x at the default 200, 0.1x at 0, 10x at 255 */
export function envelopeSpeed(rate: number): number {
  return Math.pow(10, (rate - 200) / (rate < 200 ? 200 : 55));
}

/** Generate envelope curve points for display (normalized 0..1 x/y) */
export function generateEnvelopeCurve(
  attack: number,    // 0-255
  release: number,   // 0-255
  rate: number,      // 0-255
  mode: number,      // 0 gate, 1 trigger, 2 loop
  numPoints: number = 100,
): { x: number; y: number }[] {
  const speed = envelopeSpeed(rate);
  const aW = 0.35 * Math.max(0.01, attack / 255) / speed;
  const rW = 0.35 * Math.max(0.01, release / 255) / speed;
  const hold = mode === 0 ? 0.3 : 0;
  const cycle = aW + hold + rW;
  const total = mode === 2 ? cycle * 3 : Math.max(cycle, 0.3);

  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i <= numPoints; i++) {
    const x = i / numPoints;
    const t = mode === 2 ? (x * total) % cycle : x * total;
    const y = t < aW ? t / aW : 1 - (t - aW - hold) / rW;
    pts.push({ x, y: Math.max(0, Math.min(1, y)) });
  }
  return pts;
}

// ── Wave RAM conversion ────────────────────────────────────────

/** Convert Float32 (-1..1) waveform to 8-bit unsigned PCM (0x80 = center) */
export function floatToUint8PCM(samples: Float32Array): Uint8Array {
  const out = new Uint8Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = Math.max(0, Math.min(255, Math.round(samples[i] * 127 + 128)));
  }
  return out;
}

/** Below this peak the output counts as silent. */
const CMI_SILENT_PEAK = 0.001;

/**
 * The part of an output window that makes a standing picture: two periods, from the rising zero crossing before the
 * highest point. The period is the first lag at which the window repeats (average magnitude difference), so a wave with
 * several zero crossings per cycle stands still too. No period (noise, or a note with fewer than three cycles in the
 * window): an eighth of the window from the same trigger. Silent: null.
 */
export function cmiTriggeredWindow(signal: Float32Array): Float32Array | null {
  const n = signal.length, lags = Math.floor(n / 3);
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(signal[i]));
  if (peak < CMI_SILENT_PEAK || lags < 4) return null;

  const difference = new Float32Array(lags);
  let low = Infinity, high = 0;
  for (let lag = 1; lag < lags; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < n && i < 2 * lags; i += 4) sum += Math.abs(signal[i] - signal[i + lag]);
    difference[lag] = sum;
    low = Math.min(low, sum); high = Math.max(high, sum);
  }
  // past the first rise (neighbouring samples are always alike), the first dip is the period
  let period = 0, lag = 1;
  while (lag < lags && difference[lag] < (low + high) / 2) lag++;
  while (lag < lags && difference[lag] > low + (high - low) * 0.15) lag++;
  if (lag < lags) {
    while (lag + 1 < lags && difference[lag + 1] < difference[lag]) lag++;
    // a flat window (a steady offset) has no period, and noise never repeats: its dips stay near its heights
    if (lag >= 4 && difference[lag] < high * 0.4) period = lag;
  }

  const span = period ? 2 * period : n >> 3, back = period || n >> 3;
  let top = back;
  for (let i = back; i <= n - span; i++) if (signal[i] > signal[top]) top = i;
  let start = top;
  while (start > top - back + 1 && !(signal[start - 1] < 0 && signal[start] >= 0)) start--;
  return signal.subarray(start, start + span);
}
