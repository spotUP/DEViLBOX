/**
 * 8-bit dequantize: rebuild the waveform most consistent with an 8-bit sample's
 * quantization. Every output value stays inside the original value's
 * quantization cell (+/- 0.5 LSB), so the stage can only remove the rounding
 * error the 8-bit storage added, never real signal beyond that.
 *
 * Method: alternating projection. A short-time spectral gate (Wiener gain
 * against the known 8-bit rounding noise, q^2/12 per sample) removes what is
 * below the quantization floor, then a clamp puts every sample back into its cell.
 * Smoothness priors (diffusion, curvature) were measured worse than plain
 * rounding: the smoothest in-cell waveform hugs the cell edges (2026-12-12).
 */
import { isWavBuffer, parseWavToAudioBuffer } from './wavParser';
import { bufferToWav } from './SampleProcessing';
import { fft, ifft } from '@lib/audio/SpectralFilter';

/** One 8-bit step in the float scale every importer uses (s8 / 128). */
export const LSB_8BIT = 1 / 128;

/** True when every value sits exactly on the 8-bit grid: the data came from 8-bit PCM. */
export function isEightBitSource(data: Float32Array): boolean {
  if (data.length === 0) return false;
  for (let i = 0; i < data.length; i++) {
    if (!Number.isInteger(data[i] * 128)) return false;
  }
  return true;
}

const FRAME = 256;
const HOP = 64;

export function dequantize8Bit(data: Float32Array, iterations = 2): Float32Array {
  const n = data.length;
  const half = LSB_8BIT / 2;
  // sqrt-Hann analysis and synthesis windows: 75 % overlap, normalised per sample below.
  const win = Float32Array.from({ length: FRAME }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / FRAME)));
  const noisePerBin = (LSB_8BIT ** 2 / 12) * win.reduce((sum, w) => sum + w * w, 0);
  const y = Float32Array.from(data);
  const re = new Float32Array(FRAME), im = new Float32Array(FRAME);
  for (let it = 0; it < iterations; it++) {
    const acc = new Float64Array(n), norm = new Float64Array(n);
    for (let s = HOP - FRAME; s < n; s += HOP) {
      for (let i = 0; i < FRAME; i++) { const j = s + i; re[i] = j >= 0 && j < n ? y[j] * win[i] : 0; im[i] = 0; }
      fft(re, im);
      for (let k = 0; k < FRAME; k++) {
        const p = re[k] * re[k] + im[k] * im[k];
        const g = p > noisePerBin ? 1 - noisePerBin / p : 0;
        re[k] *= g; im[k] *= g;
      }
      ifft(re, im);
      for (let i = 0; i < FRAME; i++) { const j = s + i; if (j >= 0 && j < n) { acc[j] += re[i] * win[i]; norm[j] += win[i] * win[i]; } }
    }
    for (let i = 0; i < n; i++) {
      const v = acc[i] / norm[i];
      // Math.fround keeps the bound inside the cell after float32 rounding.
      const lo = Math.fround(data[i] - half), hi = Math.fround(data[i] + half);
      y[i] = v < lo ? lo : v > hi ? hi : v;
    }
  }
  return y;
}

/**
 * A WAV whose every channel is on the 8-bit grid comes back dequantized (16-bit WAV, same rate);
 * anything else (not a WAV, true 16-bit or float data) is returned unchanged.
 */
export function dequantizeWavIf8Bit(wav: ArrayBuffer): ArrayBuffer {
  if (!isWavBuffer(wav)) return wav;
  const buffer = parseWavToAudioBuffer(wav);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  if (!channels.every(isEightBitSource)) return wav;
  for (const ch of channels) ch.set(dequantize8Bit(ch));
  return bufferToWav(buffer);
}
