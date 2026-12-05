/**
 * BeatSliceAnalyzer
 *
 * Automatic beat/transient detection using spectral flux analysis.
 * Supports three modes:
 * - Transient: Automatic detection using spectral flux with adaptive threshold
 * - Grid: Even divisions based on tempo
 * - Manual: User-placed markers (handled by UI)
 */

import type {
  BeatSlice,
  BeatSliceConfig,
  TransientAnalysisResult,
  BreakAnalysis,
  SliceHitClass,
} from '../../types/beatSlicer';
import { classifyHit } from '../../engine/uprough/chopRules';

/**
 * Analysis frame and hop in samples for this rate: 46 ms frames, 11.6 ms hops (2048 / 512
 * at 44.1 kHz). Fixed sample counts made an 11 kHz sampler break hop 46 ms and miss hits.
 */
function frameSizes(sampleRate: number): { fftSize: number; hop: number } {
  const hop = 2 ** Math.max(5, Math.round(Math.log2(sampleRate * (512 / 44100))));
  return { fftSize: hop * 4, hop };
}

/**
 * Generate unique ID for slices
 */
function generateSliceId(): string {
  return `slice_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Compute the magnitude spectrum from FFT data
 */
function computeMagnitudeSpectrum(real: Float32Array, imag: Float32Array): Float32Array {
  const magnitude = new Float32Array(real.length);
  for (let i = 0; i < real.length; i++) {
    magnitude[i] = Math.sqrt(real[i] * real[i] + imag[i] * imag[i]);
  }
  return magnitude;
}

/**
 * Apply Hann window to audio frame
 */
export function applyHannWindow(frame: Float32Array): Float32Array {
  const windowed = new Float32Array(frame.length);
  for (let i = 0; i < frame.length; i++) {
    const multiplier = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (frame.length - 1)));
    windowed[i] = frame[i] * multiplier;
  }
  return windowed;
}

/**
 * Simple in-place FFT implementation
 * Uses Cooley-Tukey algorithm
 */
export function fft(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  if (n <= 1) return;

  // Bit-reversal permutation
  let j = 0;
  for (let i = 0; i < n - 1; i++) {
    if (i < j) {
      [real[i], real[j]] = [real[j], real[i]];
      [imag[i], imag[j]] = [imag[j], imag[i]];
    }
    let k = n >> 1;
    while (k <= j) {
      j -= k;
      k >>= 1;
    }
    j += k;
  }

  // Cooley-Tukey FFT
  for (let len = 2; len <= n; len <<= 1) {
    const halfLen = len >> 1;
    const angle = (-2 * Math.PI) / len;
    const wReal = Math.cos(angle);
    const wImag = Math.sin(angle);

    for (let i = 0; i < n; i += len) {
      let uReal = 1;
      let uImag = 0;

      for (let jj = 0; jj < halfLen; jj++) {
        const evenIdx = i + jj;
        const oddIdx = i + jj + halfLen;

        const tReal = uReal * real[oddIdx] - uImag * imag[oddIdx];
        const tImag = uReal * imag[oddIdx] + uImag * real[oddIdx];

        real[oddIdx] = real[evenIdx] - tReal;
        imag[oddIdx] = imag[evenIdx] - tImag;
        real[evenIdx] = real[evenIdx] + tReal;
        imag[evenIdx] = imag[evenIdx] + tImag;

        const newUReal = uReal * wReal - uImag * wImag;
        uImag = uReal * wImag + uImag * wReal;
        uReal = newUReal;
      }
    }
  }
}

/** Band edges of the onset detector and of the hit classifier (Hz). */
const LOW_BAND_HZ = 200;
const HIGH_BAND_HZ = 4000;
/** Magnitude gain before log1p: full-scale hits sit well inside the log part. */
const LOG_GAIN = 10;

/**
 * Three-band spectral flux (below 200 Hz, 200 Hz to 4 kHz, above 4 kHz) of the
 * log-compressed magnitude, half-wave rectified. Log compression lets a ghost snare
 * 20 dB under the backbeat make a peak; each band is normalised by its own peak before
 * the bands are summed, so a kick under a loud ride makes one too. The result peaks at 1.
 *
 * Method after librosa `onset.onset_strength_multi` (ISC licence), re-implemented
 * from the published description, not a line port.
 */
function computeOnsetEnvelope(monoData: Float32Array, sampleRate: number, numFrames: number): Float32Array {
  const { fftSize: FFT_SIZE, hop: HOP_SIZE } = frameSizes(sampleRate);
  const bins = FFT_SIZE / 2;
  const binHz = sampleRate / FFT_SIZE;
  const lowEnd = Math.max(1, Math.ceil(LOW_BAND_HZ / binHz));
  const highStart = Math.min(bins, Math.floor(HIGH_BAND_HZ / binHz));
  const bands = [new Float32Array(numFrames), new Float32Array(numFrames), new Float32Array(numFrames)];
  let previousSpectrum = new Float32Array(bins);

  for (let frameIdx = 0; frameIdx < numFrames; frameIdx++) {
    const startSample = frameIdx * HOP_SIZE;
    const frame = new Float32Array(FFT_SIZE);
    for (let i = 0; i < FFT_SIZE && startSample + i < monoData.length; i++) {
      frame[i] = monoData[startSample + i];
    }
    const real = applyHannWindow(frame);
    const imag = new Float32Array(FFT_SIZE);
    fft(real, imag);
    const spectrum = computeMagnitudeSpectrum(real.subarray(0, bins), imag.subarray(0, bins));
    for (let i = 0; i < bins; i++) spectrum[i] = Math.log1p(LOG_GAIN * spectrum[i]);

    for (let i = 0; i < bins; i++) {
      const diff = spectrum[i] - previousSpectrum[i];
      if (diff > 0) bands[i < lowEnd ? 0 : i < highStart ? 1 : 2][frameIdx] += diff;
    }
    previousSpectrum = new Float32Array(spectrum);
  }

  const envelope = new Float32Array(numFrames);
  for (const band of bands) {
    let peak = 0;
    for (let i = 0; i < numFrames; i++) if (band[i] > peak) peak = band[i];
    if (peak <= 0) continue;
    for (let i = 0; i < numFrames; i++) envelope[i] += band[i] / peak;
  }
  let peak = 0;
  for (let i = 0; i < numFrames; i++) if (envelope[i] > peak) peak = envelope[i];
  if (peak > 0) for (let i = 0; i < numFrames; i++) envelope[i] /= peak;
  return envelope;
}

/**
 * Convert mono audio buffer to Float32Array
 */
function getMonoData(audioBuffer: AudioBuffer): Float32Array {
  if (audioBuffer.numberOfChannels === 1) {
    return audioBuffer.getChannelData(0);
  }

  // Mix stereo to mono
  const left = audioBuffer.getChannelData(0);
  const right = audioBuffer.getChannelData(1);
  const mono = new Float32Array(audioBuffer.length);

  for (let i = 0; i < audioBuffer.length; i++) {
    mono[i] = (left[i] + right[i]) * 0.5;
  }

  return mono;
}

/**
 * The first sample of the hit in the analysis frame at `start` (the flux peak only says which
 * frame holds the hit). The attack is where the energy rises most in RELATIVE terms: the 2 ms
 * after a sample over the 10 ms before it. 10 ms spans a full cycle of a 100 Hz drum body, so a
 * later cycle of the same hit scores near 1 and a soft hit scores as high as a loud one (the
 * largest absolute rise sat 7 to 20 ms inside bass-heavy hits). Two bands: the signal without
 * its local mean, and its first difference (a hat over a kick body only rises there). Then back
 * to where that rise begins, so the boundary sits before the attack, never inside it.
 * A hit starts at least 10 ms after `notBefore` (the sample after the previous boundary);
 * with no room for that, or with no new hit in the frame (see below), the result is
 * `notBefore - 1`, which the caller drops.
 */
function refineOnset(monoData: Float32Array, start: number, length: number, sampleRate: number, notBefore = 0): number {
  const ms = sampleRate / 1000;
  const post = Math.max(4, Math.round(2 * ms));
  const pre = Math.max(8, Math.round(10 * ms));
  const lo = Math.max(0, start, notBefore + pre);
  const hi = Math.min(monoData.length - 1, start + length);
  if (hi <= lo) return notBefore - 1;

  const from = Math.max(0, lo - 3 * pre);
  const count = Math.min(monoData.length, hi + post) - from;
  // The sums reach 10 ms past the frame: the new-hit check below reads 5 ms after the attack.
  const reach = Math.min(monoData.length, hi + pre) - from;
  let mean = 0;
  for (let i = 0; i < count; i++) mean += monoData[from + i];
  mean /= count;
  const band = (k: number, i: number): number => (k === 0 ? monoData[i] - mean : i > 0 ? monoData[i] - monoData[i - 1] : 0);
  // Running energy sums per band, so every window mean below costs two reads.
  const sums = [new Float64Array(reach + 1), new Float64Array(reach + 1)];
  for (let k = 0; k < 2; k++) for (let i = 0; i < reach; i++) sums[k][i + 1] = sums[k][i] + band(k, from + i) ** 2;
  const energy = (k: number, a: number, b: number): number => {
    const x = Math.max(0, a - from), y = Math.min(reach, b - from);
    return y > x ? (sums[k][y] - sums[k][x]) / (y - x) : 0;
  };
  // 30 dB under the frame's own level counts as silence: noise after a gap is no attack.
  const floor = [sums[0][count] / count * 1e-3 + 1e-12, sums[1][count] / count * 1e-3 + 1e-12];

  let best = lo, bestBand = 0, bestRise = -Infinity;
  for (let at = lo; at <= hi; at++) {
    for (let k = 0; k < 2; k++) {
      const rise = (energy(k, at, at + post) + floor[k]) / (energy(k, at - pre, at) + floor[k]);
      if (rise > bestRise) { bestRise = rise; best = at; bestBand = k; }
    }
  }

  // A soft or slow attack peaks a few ms after it starts. Walk back while any 1 ms of the last
  // 3 ms before the boundary sits over 2x the mean of the 10 ms before them: that rise is the
  // start of this hit, so the slice before must not keep it. At most 10 ms back.
  const block = Math.max(2, Math.round(ms));
  const step = Math.max(1, Math.round(ms / 4));
  const rising = (at: number): boolean => {
    const quiet = energy(bestBand, at - 13 * block, at - 3 * block) * 2 + floor[bestBand];
    for (let b = 1; b <= 3; b++) if (energy(bestBand, at - b * block, at - (b - 1) * block) > quiet) return true;
    return false;
  };
  const limit = Math.max(notBefore, from + 13 * block, best - pre);
  let at = best;
  while (at - step >= limit && rising(at)) at -= step;

  // One hit, one slice: a new hit raises the level for more than a moment. In neither band does
  // the median 1 ms of the 5 ms from `best` reach 2x the 20 ms before `at`: no new hit, only a
  // click or a step inside the sounding body (a sampler ROM splice cut an Amen kick in two at
  // 70 ms). A median ignores up to two loud blocks, so a one-sample click cannot pass, while a
  // ghost note's body holds for longer than 3 ms and does.
  const quietBefore = (k: number): number => energy(k, at - 2 * pre, at) * 2 + floor[k];
  const bodyAfter = (k: number): number => {
    const blocks = [0, 1, 2, 3, 4].map((b) => energy(k, best + b * block, best + (b + 1) * block));
    return blocks.sort((p, q) => p - q)[2];
  };
  if (bodyAfter(0) <= quietBefore(0) && bodyAfter(1) <= quietBefore(1)) return notBefore - 1;
  return at;
}

/** The zero crossing at or before `frame` (within `radius`), so a cut never moves into the attack after it. */
export function zeroCrossingAtOrBefore(audioData: Float32Array, frame: number, radius = 256): number {
  for (let i = Math.min(frame, audioData.length - 1); i > Math.max(0, frame - radius); i--) {
    if ((audioData[i - 1] < 0) !== (audioData[i] < 0)) return i;
  }
  return frame;
}

/**
 * Detect transients using spectral flux analysis
 */
export function detectTransients(
  audioBuffer: AudioBuffer,
  config: BeatSliceConfig
): TransientAnalysisResult {
  const sampleRate = audioBuffer.sampleRate;
  const monoData = getMonoData(audioBuffer);
  const totalFrames = audioBuffer.length;
  const { fftSize: FFT_SIZE, hop: HOP_SIZE } = frameSizes(sampleRate);

  // Calculate number of analysis frames
  const numFrames = Math.floor((totalFrames - FFT_SIZE) / HOP_SIZE) + 1;
  if (numFrames < 2) {
    return {
      slices: [],
      spectralFlux: new Float32Array(0),
      threshold: new Float32Array(0),
      peaks: [],
    };
  }

  const spectralFlux = computeOnsetEnvelope(monoData, sampleRate, numFrames);

  // Adaptive threshold: local median of the envelope plus a margin. The median follows
  // a snare tail or a ride wash without being lifted by the hits around it, as mean + k * std was.
  // Margin in units of the loudest onset: sensitivity 0 -> 0.18, default 0.65 -> 0.07, 1 -> 0.01.
  // On the repo Amen hit steps peak at 0.15 and up, empty steps at 0.09 and under, over a median near 0.06.
  const margin = 0.18 - config.sensitivity * 0.17;
  const half = Math.max(1, Math.round((MEDIAN_WINDOW_S / 2) * sampleRate / HOP_SIZE));
  const threshold = new Float32Array(numFrames);
  const window: number[] = [];
  for (let i = 0; i < numFrames; i++) {
    window.length = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(numFrames - 1, i + half); j++) window.push(spectralFlux[j]);
    window.sort((x, y) => x - y);
    threshold[i] = window[window.length >> 1] + margin;
  }

  // Peak picking with minimum distance constraint
  const minDistanceFrames = Math.floor(
    (config.minSliceMs / 1000) * sampleRate / HOP_SIZE
  );
  const peaks: number[] = [];

  for (let i = 1; i < numFrames - 1; i++) {
    // Check if this is a local maximum above threshold
    if (
      spectralFlux[i] > threshold[i] &&
      spectralFlux[i] > spectralFlux[i - 1] &&
      spectralFlux[i] >= spectralFlux[i + 1]
    ) {
      // Check minimum distance from last peak
      if (peaks.length === 0 || i - peaks[peaks.length - 1] >= minDistanceFrames) {
        peaks.push(i);
      }
    }
  }

  // Max Slices: keep the strongest onsets (slice 0 is always there), back in time order.
  if (config.maxSlices !== undefined && peaks.length > config.maxSlices - 1) {
    const strongest = [...peaks].sort((a, b) => spectralFlux[b] - spectralFlux[a]).slice(0, Math.max(0, config.maxSlices - 1));
    peaks.length = 0;
    peaks.push(...strongest.sort((a, b) => a - b));
  }

  // Convert peaks to sample frames and create slices
  const slices: BeatSlice[] = [];

  // Always start with a slice at the beginning
  // One boundary per hit, shared by the previous slice's end and this slice's start.
  // Zero-crossing snap only moves back, so a boundary never lands inside the attack.
  const peakFrames = [0];
  const keptPeaks: number[] = [];
  for (const p of peaks) {
    let frame = refineOnset(monoData, p * HOP_SIZE, FFT_SIZE, sampleRate, peakFrames[peakFrames.length - 1] + 1);
    // Snap at most 1 ms back: a bass-heavy dip can hold no crossing for 2 ms, and a longer
    // reach lands in the previous hit's tail (Amen slice 18 flam: 112 frames back).
    if (config.snapToZeroCrossing) frame = zeroCrossingAtOrBefore(monoData, frame, Math.round(sampleRate * 0.001));
    if (frame > peakFrames[peakFrames.length - 1]) { peakFrames.push(frame); keptPeaks.push(p); }
  }

  for (let i = 0; i < peakFrames.length; i++) {
    const startFrame = peakFrames[i];
    const endFrame = i < peakFrames.length - 1 ? peakFrames[i + 1] : totalFrames;

    // Calculate confidence based on spectral flux magnitude
    let confidence = 1.0;
    if (i > 0) {
      const peakIdx = keptPeaks[i - 1];
      const fluxValue = spectralFlux[peakIdx];
      const threshValue = threshold[peakIdx];
      // Normalize confidence: how much above threshold
      confidence = Math.min(1, Math.max(0, (fluxValue - threshValue) / threshValue + 0.5));
    }

    slices.push({
      id: generateSliceId(),
      startFrame,
      endFrame,
      startTime: startFrame / sampleRate,
      endTime: endFrame / sampleRate,
      confidence,
    });
  }

  return {
    slices,
    spectralFlux,
    threshold,
    peaks,
  };
}

/** The Max Slices cap Detect uses: the typed value, else the song's free sample slots (at least 1); undefined = no cap. */
export function sliceCap(typed: number | undefined, room: { free: number } | null): number | undefined {
  return typed ?? (room ? Math.max(1, room.free) : undefined);
}

/**
 * Generate evenly-spaced grid slices based on tempo
 */
export function generateGridSlices(
  audioBuffer: AudioBuffer,
  bpm: number,
  division: number,
  config: BeatSliceConfig
): BeatSlice[] {
  const sampleRate = audioBuffer.sampleRate;
  const totalFrames = audioBuffer.length;
  const monoData = getMonoData(audioBuffer);

  // Calculate slice duration in samples
  const beatsPerSecond = bpm / 60;
  const slicesPerBeat = division / 4; // division=4 means quarter notes, 16 means 16th notes
  const slicesPerSecond = beatsPerSecond * slicesPerBeat;
  const framesPerSlice = Math.floor(sampleRate / slicesPerSecond);

  // Minimum frames per slice
  const minFrames = Math.floor((config.minSliceMs / 1000) * sampleRate);
  // Max Slices: longer even slices, so the cap still covers the whole sample.
  const capFrames = config.maxSlices ? Math.ceil(totalFrames / config.maxSlices) : 0;
  const effectiveFramesPerSlice = Math.max(minFrames, framesPerSlice, capFrames);

  const slices: BeatSlice[] = [];
  let currentFrame = 0;

  while (currentFrame < totalFrames) {
    let startFrame = currentFrame;
    let endFrame = Math.min(currentFrame + effectiveFramesPerSlice, totalFrames);

    // Snap to a zero crossing at most 1 ms back, never forward: a forward snap can land in a hit
    if (config.snapToZeroCrossing) {
      if (currentFrame > 0) {
        startFrame = zeroCrossingAtOrBefore(monoData, startFrame, Math.round(sampleRate * 0.001));
      }
      if (endFrame < totalFrames) {
        endFrame = zeroCrossingAtOrBefore(monoData, endFrame, Math.round(sampleRate * 0.001));
      }
    }

    slices.push({
      id: generateSliceId(),
      startFrame,
      endFrame,
      startTime: startFrame / sampleRate,
      endTime: endFrame / sampleRate,
      confidence: 1.0, // Grid slices always have full confidence
    });

    currentFrame += effectiveFramesPerSlice;
  }

  return slices;
}

/**
 * Add a manual slice at a specific frame position
 */
export function addManualSlice(
  existingSlices: BeatSlice[],
  framePosition: number,
  audioBuffer: AudioBuffer,
  config: BeatSliceConfig
): BeatSlice[] {
  const sampleRate = audioBuffer.sampleRate;
  const totalFrames = audioBuffer.length;
  void totalFrames; // Available for bounds validation
  const monoData = getMonoData(audioBuffer);

  // Snap to zero crossing if enabled
  let sliceFrame = framePosition;
  if (config.snapToZeroCrossing) {
    sliceFrame = zeroCrossingAtOrBefore(monoData, framePosition, Math.round(sampleRate * 0.001));
  }

  // Find which existing slice this position falls within
  const sliceIdx = existingSlices.findIndex(
    s => sliceFrame >= s.startFrame && sliceFrame < s.endFrame
  );

  if (sliceIdx === -1) {
    // Position is outside all slices, just return existing
    return existingSlices;
  }

  const targetSlice = existingSlices[sliceIdx];

  // Don't split if too close to existing boundaries
  const minFrames = Math.floor((config.minSliceMs / 1000) * sampleRate);
  if (
    sliceFrame - targetSlice.startFrame < minFrames ||
    targetSlice.endFrame - sliceFrame < minFrames
  ) {
    return existingSlices;
  }

  // Split the slice
  const newSlices = [...existingSlices];

  // Modify existing slice to end at new position
  newSlices[sliceIdx] = {
    ...targetSlice,
    endFrame: sliceFrame,
    endTime: sliceFrame / sampleRate,
  };

  // Insert new slice from position to original end
  const newSlice: BeatSlice = {
    id: generateSliceId(),
    startFrame: sliceFrame,
    endFrame: targetSlice.endFrame,
    startTime: sliceFrame / sampleRate,
    endTime: targetSlice.endTime,
    confidence: 1.0,
  };

  newSlices.splice(sliceIdx + 1, 0, newSlice);

  return newSlices;
}

/**
 * Remove a slice and merge with previous
 */
export function removeSlice(
  slices: BeatSlice[],
  sliceId: string
): BeatSlice[] {
  const idx = slices.findIndex(s => s.id === sliceId);
  if (idx === -1 || slices.length <= 1) {
    return slices;
  }

  const newSlices = [...slices];
  const removedSlice = newSlices[idx];

  if (idx > 0) {
    // Merge with previous slice
    newSlices[idx - 1] = {
      ...newSlices[idx - 1],
      endFrame: removedSlice.endFrame,
      endTime: removedSlice.endTime,
    };
  } else if (idx < newSlices.length - 1) {
    // First slice - extend next slice backwards
    newSlices[idx + 1] = {
      ...newSlices[idx + 1],
      startFrame: removedSlice.startFrame,
      startTime: removedSlice.startTime,
    };
  }

  newSlices.splice(idx, 1);
  return newSlices;
}

/**
 * Estimate BPM from transient positions
 * Uses inter-onset interval (IOI) histogram method
 */
export function estimateBPM(
  slices: BeatSlice[],
  sampleRate: number
): number {
  if (slices.length < 3) {
    return 120; // Default BPM
  }

  // Calculate all inter-onset intervals
  const intervals: number[] = [];
  for (let i = 1; i < slices.length; i++) {
    const interval = (slices[i].startFrame - slices[i - 1].startFrame) / sampleRate;
    if (interval > 0.1 && interval < 2) {
      // Only consider intervals between 100ms and 2s
      intervals.push(interval);
    }
  }

  if (intervals.length === 0) {
    return 120;
  }

  // Find median interval (more robust than mean)
  intervals.sort((a, b) => a - b);
  const medianInterval = intervals[Math.floor(intervals.length / 2)];

  // Convert to BPM, assuming intervals represent beat divisions
  const beatsPerSecond = 1 / medianInterval;
  let bpm = beatsPerSecond * 60;

  // Normalize to reasonable BPM range (60-200)
  while (bpm < 60) bpm *= 2;
  while (bpm > 200) bpm /= 2;

  return Math.round(bpm);
}

/** Span of a slice's attack the hit classifier reads (s); 4096 frames at 44.1 kHz. */
const ATTACK_S = 0.093;
/**
 * A snare below this share of the loudest snare's peak is a ghost note or a ride
 * the classifier took for a snare (repo Amen: ride on step 8 and ghosts on 7 / 9
 * peak at 0.42..0.59 of the backbeat snares; NAS KAN Apache / Funky Drummer alike).
 */
const GHOST_SNARE_SHARE = 0.6;
/** Span of the local median the onset threshold rides on (s). */
const MEDIAN_WINDOW_S = 0.25;
/** Centre and width (octaves) of the tempo prior: breaks sit between about 90 and 175 BPM. */
const TEMPO_PRIOR_BPM = 135;
const TEMPO_PRIOR_OCTAVES = 0.9;
/** A hit up to this share of a step early belongs to the next step; later hits (swing) stay on their step. */
const STEP_EARLY_TOLERANCE = 0.35;

/**
 * Whole bars in a break loop. A break loop is 1, 2, 4, 8 or 16 bars, so each count
 * gives one exact tempo (`bars * 240 / duration`); the count wins whose beat period
 * the onset envelope repeats at, weighted by a log-normal tempo prior.
 *
 * Tempo prior and onset autocorrelation after Ellis, "Beat Tracking by Dynamic
 * Programming" (2007), as in librosa `beat.tempo` (ISC licence); re-implemented.
 */
function estimateLoopBars(monoData: Float32Array, sampleRate: number): number {
  const duration = monoData.length / sampleRate;
  const { fftSize: FFT_SIZE, hop: HOP_SIZE } = frameSizes(sampleRate);
  const numFrames = Math.floor((monoData.length - FFT_SIZE) / HOP_SIZE) + 1;
  const envelope = numFrames >= 2 ? computeOnsetEnvelope(monoData, sampleRate, numFrames) : new Float32Array(0);
  const autocorrelation = (lag: number): number => {
    if (lag >= envelope.length) return 0;
    let sum = 0;
    for (let i = 0; i + lag < envelope.length; i++) sum += envelope[i] * envelope[i + lag];
    return sum / (envelope.length - lag);
  };
  const energy = autocorrelation(0);

  let best = 1;
  let bestScore = -1;
  for (const bars of [1, 2, 4, 8, 16]) {
    const bpm = (bars * 240) / duration;
    const beatLag = Math.round(((60 / bpm) * sampleRate) / HOP_SIZE);
    const repeat = energy > 0 ? autocorrelation(beatLag) / energy : 0;
    const octaves = Math.log2(bpm / TEMPO_PRIOR_BPM) / TEMPO_PRIOR_OCTAVES;
    const score = (0.5 + repeat) * Math.exp(-0.5 * octaves * octaves);
    if (score > bestScore) { bestScore = score; best = bars; }
  }
  return best;
}

/** Typed loop length in 4/4 bars, on eighth-bar steps (two 16th steps: 0.875 = one 7/8 bar). */
export function snapLoopBars(bars: number): number {
  return Math.max(0.125, Math.round(bars * 8) / 8);
}

/** A typed bar count: "4.5", "0.75" or a fraction like "7/8"; null when not a positive number. */
export function parseLoopBars(text: string): number | null {
  const [num, den] = text.trim().split('/');
  const value = den === undefined ? Number(num) : Number(num) / Number(den);
  return Number.isFinite(value) && value > 0 ? snapLoopBars(value) : null;
}

/** Loop length in bars for a typed tempo: the inverse of `bpm = bars * 240 / duration`. */
export function loopBarsForTempo(bpm: number, durationS: number): number {
  return snapLoopBars((bpm * durationS) / 240);
}

/**
 * Move the marker at the start of slice `index` (index >= 1) to `frame`: the previous slice
 * ends there and this one starts there. Clamped so neither slice gets shorter than `minFrames`.
 */
export function moveSliceMarker(
  slices: BeatSlice[], index: number, frame: number, sampleRate: number, minFrames: number,
): BeatSlice[] {
  if (index < 1 || index >= slices.length) return slices;
  const prev = slices[index - 1];
  const cur = slices[index];
  const lo = prev.startFrame + minFrames;
  const hi = cur.endFrame - minFrames;
  if (lo > hi) return slices;
  const f = Math.round(Math.max(lo, Math.min(hi, frame)));
  if (f === cur.startFrame) return slices;
  const next = [...slices];
  next[index - 1] = { ...prev, endFrame: f, endTime: f / sampleRate };
  next[index] = { ...cur, startFrame: f, startTime: f / sampleRate };
  return next;
}

/**
 * A hand-set hit type survives a new detection only when its marker survives: a new slice
 * that starts within `toleranceFrames` of an old one takes that slice's hit type.
 */
export function carryHitClasses(oldSlices: BeatSlice[], newSlices: BeatSlice[], toleranceFrames: number): BeatSlice[] {
  const typed = oldSlices.filter((s) => s.hitClass);
  if (typed.length === 0) return newSlices;
  return newSlices.map((slice) => {
    const match = typed.find((o) => Math.abs(o.startFrame - slice.startFrame) <= toleranceFrames);
    return match ? { ...slice, hitClass: match.hitClass } : slice;
  });
}

/**
 * Detect: slices of `audioBuffer` by `config` (Max Slices capped as sliceCap), with the hand-set hit
 * types of `oldSlices` kept on the markers found again (within about 0.7 ms). One path for the
 * slicer panel and the MCP slice_instrument tool.
 */
export function detectSlices(
  audioBuffer: AudioBuffer, config: BeatSliceConfig, bpm: number, oldSlices: BeatSlice[], room: { free: number } | null,
): BeatSlice[] {
  const maxSlices = sliceCap(config.maxSlices, room);
  return carryHitClasses(oldSlices, new BeatSliceAnalyzer(audioBuffer).analyze({ ...config, maxSlices }, bpm), 32);
}

/** Hand-set hit type of slice `index`; undefined goes back to the analysis guess. */
export function setSliceHitClass(slices: BeatSlice[], index: number, hitClass: SliceHitClass | undefined): BeatSlice[] {
  return slices.map((slice, i) => {
    if (i !== index) return slice;
    const next = { ...slice };
    if (hitClass) next.hitClass = hitClass; else delete next.hitClass;
    return next;
  });
}

/**
 * What a sliced break is made of: bars and tempo of the loop, and per slice its
 * drum class and its place on the 16-step grid. Reads the slices as they are now,
 * so manual add / remove / nudge always count.
 */
export function analyzeBreak(audioBuffer: AudioBuffer, slices: BeatSlice[], typedBars?: number): BreakAnalysis {
  const sampleRate = audioBuffer.sampleRate;
  const monoData = getMonoData(audioBuffer);
  const bars = typedBars && typedBars > 0 ? snapLoopBars(typedBars) : estimateLoopBars(monoData, sampleRate);
  const stepFrames = monoData.length / (bars * 16);
  // Power of two for the FFT, so the attack spans the same time at any sample rate.
  const ATTACK_FRAMES = 2 ** Math.round(Math.log2(ATTACK_S * sampleRate));
  const binHz = sampleRate / ATTACK_FRAMES;

  const features = slices.map((slice) => {
    const end = Math.min(slice.endFrame, monoData.length);
    let amp = 0;
    for (let i = slice.startFrame; i < end; i++) amp = Math.max(amp, Math.abs(monoData[i]));

    const real = new Float32Array(ATTACK_FRAMES);
    real.set(monoData.subarray(slice.startFrame, Math.min(end, slice.startFrame + ATTACK_FRAMES)));
    const imag = new Float32Array(ATTACK_FRAMES);
    fft(real, imag);
    let total = 0, sub = 0, hi = 0, weighted = 0;
    for (let bin = 1; bin < ATTACK_FRAMES / 2; bin++) {
      // Power, not magnitude: under a ride the kick's sub share is 0.2 by magnitude and 0.7 by power (repo Amen).
      const magnitude = real[bin] * real[bin] + imag[bin] * imag[bin];
      const hz = bin * binHz;
      total += magnitude;
      weighted += magnitude * hz;
      if (hz < LOW_BAND_HZ) sub += magnitude;
      else if (hz > HIGH_BAND_HZ) hi += magnitude;
    }
    return {
      durationS: (end - slice.startFrame) / sampleRate, amp,
      sub: total > 0 ? sub / total : 0, hi: total > 0 ? hi / total : 0, centroid: total > 0 ? weighted / total : 0,
    };
  });
  const loudest = features.reduce((max, f) => Math.max(max, f.amp), 0);
  const classes = features.map((f) => classifyHit({ ...f, loudest }));
  const loudestSnare = features.reduce((max, f, i) => (classes[i] === 'snare' ? Math.max(max, f.amp) : max), 0);
  for (let i = 0; i < classes.length; i++) {
    if (classes[i] === 'snare' && features[i].amp < GHOST_SNARE_SHARE * loudestSnare) classes[i] = 'ghost';
  }
  // A hit type set by hand wins over the guess.
  slices.forEach((slice, i) => { if (slice.hitClass) classes[i] = slice.hitClass; });

  return {
    bars,
    bpm: (bars * 240 * sampleRate) / Math.max(1, monoData.length),
    slices: slices.map((slice, i) => {
      const gridStep = Math.min(Math.round(bars * 16) - 1, Math.floor(slice.startFrame / stepFrames + STEP_EARLY_TOLERANCE));
      return {
        ...slice,
        hitClass: classes[i],
        bar: Math.floor(gridStep / 16),
        step: gridStep % 16,
        amp: features[i].amp,
      };
    }),
  };
}

/**
 * Extract audio data for a single slice
 */
export function extractSliceAudio(
  audioBuffer: AudioBuffer,
  slice: BeatSlice,
  options?: { fadeInMs?: number; fadeOutMs?: number; normalize?: boolean }
): AudioBuffer {
  const { fadeInMs = 0, fadeOutMs = 0, normalize = false } = options || {};

  const numChannels = audioBuffer.numberOfChannels;
  const sampleRate = audioBuffer.sampleRate;
  const sliceLength = slice.endFrame - slice.startFrame;

  // Create new AudioBuffer for the slice
  // Note: This requires an AudioContext, so we use OfflineAudioContext
  const offlineCtx = new OfflineAudioContext(numChannels, sliceLength, sampleRate);
  const sliceBuffer = offlineCtx.createBuffer(numChannels, sliceLength, sampleRate);

  // Calculate fade samples
  const fadeInSamples = Math.floor((fadeInMs / 1000) * sampleRate);
  const fadeOutSamples = Math.floor((fadeOutMs / 1000) * sampleRate);

  // Find peak for normalization
  let peak = 0;
  if (normalize) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sourceData = audioBuffer.getChannelData(ch);
      for (let i = slice.startFrame; i < slice.endFrame; i++) {
        peak = Math.max(peak, Math.abs(sourceData[i]));
      }
    }
  }
  const normalizationGain = normalize && peak > 0 ? 1 / peak : 1;

  // Copy and process audio data
  for (let ch = 0; ch < numChannels; ch++) {
    const sourceData = audioBuffer.getChannelData(ch);
    const destData = sliceBuffer.getChannelData(ch);

    for (let i = 0; i < sliceLength; i++) {
      let sample = sourceData[slice.startFrame + i] * normalizationGain;

      // Apply fade in
      if (fadeInSamples > 0 && i < fadeInSamples) {
        sample *= i / fadeInSamples;
      }

      // Apply fade out
      const samplesFromEnd = sliceLength - i - 1;
      if (fadeOutSamples > 0 && samplesFromEnd < fadeOutSamples) {
        sample *= samplesFromEnd / fadeOutSamples;
      }

      destData[i] = sample;
    }
  }

  return sliceBuffer;
}

/**
 * Main analyzer class for beat slicing
 */
export class BeatSliceAnalyzer {
  private audioBuffer: AudioBuffer | null = null;

  constructor(audioBuffer?: AudioBuffer) {
    this.audioBuffer = audioBuffer || null;
  }

  setAudioBuffer(buffer: AudioBuffer): void {
    this.audioBuffer = buffer;
  }

  /**
   * Analyze the audio buffer and return slices based on config
   */
  analyze(config: BeatSliceConfig, bpm?: number): BeatSlice[] {
    if (!this.audioBuffer) {
      return [];
    }

    switch (config.mode) {
      case 'transient': {
        const result = detectTransients(this.audioBuffer, config);
        return result.slices;
      }

      case 'grid': {
        const effectiveBpm = bpm || 120;
        return generateGridSlices(
          this.audioBuffer,
          effectiveBpm,
          config.gridDivision,
          config
        );
      }

      case 'manual':
        // Manual mode starts with single slice covering whole sample
        return [{
          id: generateSliceId(),
          startFrame: 0,
          endFrame: this.audioBuffer.length,
          startTime: 0,
          endTime: this.audioBuffer.length / this.audioBuffer.sampleRate,
          confidence: 1.0,
        }];

      default:
        return [];
    }
  }

  /**
   * Get detailed analysis results (for visualization)
   */
  analyzeWithDetails(config: BeatSliceConfig): TransientAnalysisResult | null {
    if (!this.audioBuffer || config.mode !== 'transient') {
      return null;
    }
    return detectTransients(this.audioBuffer, config);
  }

  /**
   * Estimate BPM from current slices
   */
  estimateBPM(slices: BeatSlice[]): number {
    if (!this.audioBuffer) return 120;
    return estimateBPM(slices, this.audioBuffer.sampleRate);
  }

  /**
   * Extract a single slice as a new AudioBuffer
   */
  extractSlice(
    slice: BeatSlice,
    options?: { fadeInMs?: number; fadeOutMs?: number; normalize?: boolean }
  ): AudioBuffer | null {
    if (!this.audioBuffer) return null;
    return extractSliceAudio(this.audioBuffer, slice, options);
  }
}

export default BeatSliceAnalyzer;
