/**
 * InstrumentAnalyser - Per-instrument audio analysis wrapper
 * Provides low-latency waveform and FFT data for visualization
 *
 * PERFORMANCE CONSIDERATIONS:
 * - Uses 256 samples for waveform (low latency, ~5.8ms at 44.1kHz)
 * - Uses 1024 bins for FFT (frequency detail)
 * - Lazy-created: only exists when visualization is visible
 * - Disposed when components unmount
 */

import * as Tone from 'tone';
import type { DevilboxSynth } from '@typedefs/synth';
import { isDevilboxSynth } from '@typedefs/synth';
import { getNativeAudioNode } from '@utils/audio-context';
import { computeSpectrum } from '@/lib/audio/SpectralFilter';
import { tapWhileMasterIn } from './audio/masterIdle';

/** Below this peak the tap counts as silent. */
const SILENT_PEAK = 0.0001;

function isSilent(samples: Float32Array): boolean {
  for (let i = 0; i < samples.length; i++) if (Math.abs(samples[i]) > SILENT_PEAK) return false;
  return true;
}

export class InstrumentAnalyser {
  public input: Tone.Gain;
  public output: Tone.Gain;
  public analyser: Tone.Analyser;
  public fft: Tone.FFT;

  private disposed: boolean = false;

  // Cached arrays to avoid allocations during animation frames
  private cachedWaveform: Float32Array | null = null;
  private cachedFFT: Float32Array | null = null;
  /** The longer window of getLongWaveform, made on first use. */
  private long: Tone.Analyser | null = null;
  /** The taps listen only while the master is in (tapWhileMasterIn): each of these takes one off for good. */
  private untaps: Array<() => void> = [];
  private untapLong: (() => void) | null = null;

  /** The instrument's voices in a song a native replayer mixes itself, read while the tap is silent. */
  private readonly songWaveform?: () => Float32Array | null;

  constructor(songWaveform?: () => Float32Array | null) {
    this.songWaveform = songWaveform;

    // Input gain (where instrument connects)
    this.input = new Tone.Gain(1);

    // Output gain (connects to destination/channel)
    this.output = new Tone.Gain(1);

    // Waveform analyser - 256 samples for low latency
    this.analyser = new Tone.Analyser('waveform', 256);

    // FFT analyser - 1024 bins for frequency detail
    this.fft = new Tone.FFT(1024);

    // Connect: input → analyser → fft → output
    this.untaps.push(tapWhileMasterIn(this.input, this.analyser), tapWhileMasterIn(this.input, this.fft));
    this.input.connect(this.output);
  }

  /**
   * Get current waveform data
   * Returns Float32Array of normalized samples (-1 to 1)
   */
  getWaveform(): Float32Array {
    if (this.disposed) {
      return this.cachedWaveform || new Float32Array(256);
    }

    const values = this.analyser.getValue() as Float32Array;

    // Cache the result
    if (!this.cachedWaveform || this.cachedWaveform.length !== values.length) {
      this.cachedWaveform = new Float32Array(values.length);
    }
    this.cachedWaveform.set(values);
    const song = this.songWaveform && isSilent(values) ? this.songWaveform() : null;
    if (song) {
      this.cachedWaveform.fill(0);
      this.cachedWaveform.set(song.subarray(0, values.length));
    }

    return this.cachedWaveform;
  }

  /**
   * The last 4096 samples: room for two cycles of a low note, for a triggered picture. A parallel tap on the same
   * input, no gain of its own; made on the first call and removed by dropLongWaveform.
   */
  getLongWaveform(): Float32Array | null {
    if (this.disposed) return null;
    if (!this.long) {
      this.long = new Tone.Analyser('waveform', 4096);
      this.untapLong = tapWhileMasterIn(this.input, this.long);
    }
    return this.long.getValue() as Float32Array;
  }

  /** Removes the tap of getLongWaveform; a later call makes it again. */
  dropLongWaveform(): void {
    const long = this.long;
    if (!long) return;
    this.long = null;
    this.untapLong?.();
    this.untapLong = null;
    long.dispose();
  }

  /**
   * Get current FFT data
   * Returns Float32Array of dB values (typically -100 to 0)
   */
  getFFT(): Float32Array {
    if (this.disposed) {
      return this.cachedFFT || new Float32Array(1024);
    }

    const values = this.fft.getValue() as Float32Array;

    // Cache the result
    if (!this.cachedFFT || this.cachedFFT.length !== values.length) {
      this.cachedFFT = new Float32Array(values.length);
    }
    this.cachedFFT.set(values);
    const song = this.songWaveform && isSilent(this.analyser.getValue() as Float32Array) ? this.songWaveform() : null;
    if (song && song.length >= 2) {
      const size = 2 ** Math.floor(Math.log2(song.length));
      const spectrum = computeSpectrum(song, size);
      // Fewer bins than the tap's: each one is repeated over the frequencies it covers.
      for (let i = 0; i < values.length; i++) this.cachedFFT[i] = spectrum[Math.floor((i * size) / 2 / values.length)];
    }

    return this.cachedFFT;
  }

  /**
   * Get RMS level (for VU meters)
   * Returns value 0-1
   */
  getLevel(): number {
    if (this.disposed) return 0;

    const waveform = this.getWaveform();
    if (waveform.length === 0) return 0;
    let sum = 0;
    for (let i = 0; i < waveform.length; i++) {
      sum += waveform[i] * waveform[i];
    }
    return Math.sqrt(sum / waveform.length);
  }

  /**
   * Get peak level (for peak meters)
   * Returns value 0-1
   */
  getPeak(): number {
    if (this.disposed) return 0;

    const waveform = this.getWaveform();
    let max = 0;
    for (let i = 0; i < waveform.length; i++) {
      const abs = Math.abs(waveform[i]);
      if (abs > max) max = abs;
    }
    return max;
  }

  /**
   * Check if there's any audio activity
   * Useful for idle detection
   */
  hasActivity(): boolean {
    return this.getPeak() > 0.001;
  }

  /**
   * Connect an instrument to this analyser
   */
  connectInstrument(instrument: Tone.ToneAudioNode | DevilboxSynth): void {
    if (this.disposed) return;
    if (isDevilboxSynth(instrument)) {
      const nativeInput = getNativeAudioNode(this.input);
      if (nativeInput) instrument.output.connect(nativeInput);
    } else {
      instrument.connect(this.input);
    }
  }

  /**
   * Disconnect an instrument from this analyser
   */
  disconnectInstrument(instrument: Tone.ToneAudioNode | DevilboxSynth): void {
    if (this.disposed) return;
    try {
      if (isDevilboxSynth(instrument)) {
        instrument.output.disconnect();
      } else {
        instrument.disconnect(this.input);
      }
    } catch {
      // Ignore disconnect errors
    }
  }

  /**
   * Clean up resources
   */
  dispose(): void {
    if (this.disposed) return;
    this.dropLongWaveform();
    this.disposed = true;
    this.untaps.forEach((untap) => untap());
    this.untaps = [];

    try {
      this.input.disconnect();
      this.analyser.disconnect();
      this.fft.disconnect();
      this.output.disconnect();

      this.input.dispose();
      this.output.dispose();
      this.analyser.dispose();
      this.fft.dispose();
    } catch {
      // Ignore disposal errors
    }

    this.cachedWaveform = null;
    this.cachedFFT = null;
  }
}
