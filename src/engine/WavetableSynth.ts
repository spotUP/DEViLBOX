/**
 * WavetableSynth - Multi-voice wavetable synthesizer with morphing
 *
 * Native Web Audio implementation (no Tone.js dependency).
 *
 * Features:
 * - Wavetable playback with position morphing via PeriodicWave
 * - Unison with voice detuning and stereo spread
 * - BiquadFilter with configurable type/cutoff/resonance
 * - Manual ADSR amplitude envelope via AudioParam scheduling
 */

import type { DevilboxSynth } from '@/types/synth';
import type { WavetableConfig } from '../types/instrument';
import { getDevilboxAudioContext, noteToMidi, noteToFrequency, audioNow, timeToSeconds } from '@/utils/audio-context';
import { getWavetablePreset, getFrameAtPosition } from '../constants/wavetablePresets';
import type { VoiceReadable, VoiceReadout } from './tone/toneVoiceProbe';

export class WavetableSynth implements DevilboxSynth, VoiceReadable {
  readonly name = 'WavetableSynth';
  readonly output: GainNode;

  // Voice management
  private voices: Map<number, WavetableVoice> = new Map();
  private voicePool: WavetableVoice[] = [];

  // Configuration
  private config: WavetableConfig;

  // Audio context
  private audioContext: AudioContext;

  // Output chain
  private filter: BiquadFilterNode;
  private outputGain: GainNode;

  // Current morph position (modulated)
  private baseMorphPosition: number = 0;

  // The voice triggered last: the live curve markers read its gain (envelope level) and the filter cutoff
  private lastVoice: WavetableVoice | null = null;
  private disposed = false;

  constructor(config: WavetableConfig) {
    this.config = config;
    this.audioContext = getDevilboxAudioContext();

    // Create output
    this.output = this.audioContext.createGain();
    this.output.gain.value = 1;

    // Create filter
    this.filter = this.audioContext.createBiquadFilter();
    this.filter.type = config.filter.type as BiquadFilterType;
    this.filter.frequency.value = isFinite(config.filter.cutoff) ? config.filter.cutoff : 8000;
    this.filter.Q.value = isFinite(config.filter.resonance) ? config.filter.resonance / 10 : 1;

    // Output gain with volume boost (wavetable tends to be quiet)
    this.outputGain = this.audioContext.createGain();
    this.outputGain.gain.value = 2;

    // Connect filter -> outputGain -> output
    this.filter.connect(this.outputGain);
    this.outputGain.connect(this.output);

    // Initialize voice pool
    for (let i = 0; i < 8; i++) {
      this.voicePool.push(this.createVoice());
    }

    // Set initial morph position
    this.baseMorphPosition = config.morphPosition / 100;
  }

  /**
   * Create a single voice
   */
  private createVoice(): WavetableVoice {
    return new WavetableVoice(this.config, this.filter, this.audioContext);
  }

  /**
   * Get current morph position with modulation
   * Note: LFO modulation is applied at note trigger time, not continuously
   */
  private getCurrentMorphPosition(): number {
    // For now, return base position
    // Real-time LFO modulation would require audio-rate modulation
    return Math.max(0, Math.min(1, this.baseMorphPosition));
  }

  /** Where the filter envelope peaks. */
  private filterPeak(): number {
    const { cutoff, envelopeAmount } = this.config.filter;
    return Math.min(20000, cutoff + (envelopeAmount / 100) * (20000 - cutoff));
  }

  /** Where the filter stays while a note is held. */
  private filterRest(): number {
    const { cutoff } = this.config.filter;
    return cutoff + (this.filterPeak() - cutoff) * (this.config.filterEnvelope.sustain / 100);
  }

  /** A stopped oscillator never starts again, so a released voice is replaced by a new one once it has rung out. */
  private recycle(voice: WavetableVoice, releasedAt: number): void {
    const wait = Math.max(0, releasedAt - audioNow()) * 1000 + voice.envelopeTimes().release * 1000 + 150;
    setTimeout(() => {
      voice.dispose();
      if (!this.disposed) this.voicePool.push(this.createVoice());
    }, wait);
  }

  /**
   * Trigger attack for a note
   */
  triggerAttack(note: string | number, time?: number, velocity: number = 1): void {
    const now = time ?? audioNow();
    const freq = typeof note === 'string' ? noteToFrequency(note) : note;
    const midiNote = typeof note === 'string'
      ? noteToMidi(note)
      : Math.round(69 + 12 * Math.log2(note / 440));

    // Get a voice from the pool or steal one
    let voice = this.voicePool.pop();
    if (!voice) {
      // Steal oldest voice
      const oldestNote = this.voices.keys().next().value;
      if (oldestNote !== undefined) {
        voice = this.voices.get(oldestNote);
        this.voices.delete(oldestNote);
      }
    }

    if (voice) {
      // Update wavetable position
      const morphPosition = this.getCurrentMorphPosition();
      voice.setMorphPosition(morphPosition);

      // Trigger the voice
      voice.triggerAttack(freq, now, velocity);
      this.voices.set(midiNote, voice);
      this.lastVoice = voice;

      // Filter envelope modulation (manual scheduling)
      if (this.config.filter.envelopeAmount !== 0) {
        const baseFreq = this.config.filter.cutoff;
        const maxFreq = this.filterPeak();
        const filterAttack = this.config.filterEnvelope.attack / 1000;
        const filterDecay = this.config.filterEnvelope.decay / 1000;
        const sustainFreq = this.filterRest();

        this.filter.frequency.cancelScheduledValues(now);
        this.filter.frequency.setValueAtTime(baseFreq, now);
        this.filter.frequency.linearRampToValueAtTime(maxFreq, now + filterAttack);
        this.filter.frequency.linearRampToValueAtTime(sustainFreq, now + filterAttack + filterDecay);
      }
    }
  }

  /**
   * The newest voice as the live curve markers read it: its envelope level (the unison gain AudioParam, which
   * follows the scheduled ramps), its ADSR timings and the filter cutoff as the filter really is now.
   */
  readVoice(): VoiceReadout | null {
    const voice = this.lastVoice;
    if (!voice) return null;
    return { level: voice.level(), env: voice.envelopeTimes(), cutoffHz: this.filter.frequency.value };
  }

  /**
   * Trigger release for a note
   */
  triggerRelease(note: string | number, time?: number): void {
    const now = time ?? audioNow();
    const midiNote = typeof note === 'string'
      ? noteToMidi(note)
      : Math.round(69 + 12 * Math.log2(note / 440));

    const voice = this.voices.get(midiNote);
    if (voice) {
      voice.triggerRelease(now);
      this.voices.delete(midiNote);

      this.recycle(voice, now);
    }
  }

  /**
   * Release all active voices
   */
  releaseAll(): void {
    const now = audioNow();
    for (const [midiNote, voice] of this.voices.entries()) {
      voice.triggerRelease(now);
      this.recycle(voice, now);
      this.voices.delete(midiNote);
    }
  }

  /**
   * Trigger attack and release
   */
  triggerAttackRelease(
    note: string | number,
    duration: number | string,
    time?: number,
    velocity: number = 1
  ): void {
    const now = time ?? audioNow();
    const durationSeconds = typeof duration === 'string'
      ? timeToSeconds(duration)
      : duration;

    this.triggerAttack(note, now, velocity);
    this.triggerRelease(note, now + durationSeconds);
  }

  /**
   * Set morph position (0-1)
   */
  setMorphPosition(position: number): void {
    this.baseMorphPosition = Math.max(0, Math.min(1, position));

    // Update all active voices
    const morphPosition = this.getCurrentMorphPosition();
    this.voices.forEach((voice) => {
      voice.setMorphPosition(morphPosition);
    });
  }

  /**
   * Set morph LFO rate
   */
  setMorphLFORate(rate: number): void {
    this.config.morphLFORate = rate;
  }

  /**
   * Set filter cutoff
   */
  setFilterCutoff(cutoff: number): void {
    this.config.filter.cutoff = cutoff;
    this.filter.frequency.value = cutoff;
  }

  /**
   * Set filter resonance
   */
  setFilterResonance(resonance: number): void {
    this.config.filter.resonance = resonance;
    this.filter.Q.value = resonance / 10;
  }

  /**
   * Set a named parameter (for automation). Values are 0-1 normalized.
   */
  set(param: string, value: number): void {
    switch (param) {
      case 'morphPosition': this.setMorphPosition(value); break;
      case 'cutoff': this.setFilterCutoff(200 * Math.pow(8000 / 200, value)); break;
      case 'resonance': this.setFilterResonance(value * 100); break;
      case 'attack': this.config.envelope.attack = value * 2000; break;
      case 'decay': this.config.envelope.decay = value * 2000; break;
      case 'sustain': this.config.envelope.sustain = value * 100; break;
      case 'release': this.config.envelope.release = value * 2000; break;
      case 'volume': this.outputGain.gain.setValueAtTime(value * 2, this.audioContext.currentTime); break;
    }
  }

  get(param: string): number | undefined {
    switch (param) {
      case 'morphPosition': return this.baseMorphPosition;
      case 'cutoff': return Math.log(this.filter.frequency.value / 200) / Math.log(8000 / 200);
      case 'resonance': return this.config.filter.resonance / 100;
      case 'volume': return this.outputGain.gain.value / 2;
      default: return undefined;
    }
  }

  /**
   * Update configuration
   */
  updateConfig(updates: Partial<WavetableConfig>): void {
    this.config = { ...this.config, ...updates };

    if (updates.filter) {
      if (updates.filter.type) {
        this.filter.type = updates.filter.type as BiquadFilterType;
      }
      if (updates.filter.cutoff !== undefined) {
        this.filter.frequency.value = updates.filter.cutoff;
      }
      if (updates.filter.resonance !== undefined) {
        this.filter.Q.value = updates.filter.resonance / 10;
      }
    }
  }

  /** The whole sound while it plays: held notes follow tone and filter, envelopes and unison voices count from the next note. */
  applyConfig(next: Partial<WavetableConfig>): void {
    const was = this.config;
    const unison = { ...was.unison, ...next.unison };
    this.config = {
      ...was, ...next,
      unison: { ...unison, voices: Math.max(1, Math.round(unison.voices)) },
      envelope: { ...was.envelope, ...next.envelope },
      filter: { ...was.filter, ...next.filter },
      filterEnvelope: { ...was.filterEnvelope, ...next.filterEnvelope },
    };
    const { filter } = this.config;
    if (filter.type !== was.filter.type) this.filter.type = filter.type as BiquadFilterType;
    if (filter.resonance !== was.filter.resonance) this.filter.Q.value = filter.resonance / 10;
    if (filter.cutoff !== was.filter.cutoff || filter.envelopeAmount !== was.filter.envelopeAmount
      || this.config.filterEnvelope.sustain !== was.filterEnvelope.sustain) {
      const now = this.audioContext.currentTime;
      this.filter.frequency.cancelScheduledValues(now);
      this.filter.frequency.setValueAtTime(this.filterRest(), now);
    }
    if (this.config.unison.voices !== was.unison.voices) {
      this.voicePool = this.voicePool.map((voice) => { voice.dispose(); return this.createVoice(); });
    }
    [...this.voices.values(), ...this.voicePool].forEach((voice) => voice.applyConfig(this.config));
    if (this.config.morphPosition !== was.morphPosition || this.config.wavetableId !== was.wavetableId) {
      this.setMorphPosition(this.config.morphPosition / 100);
    }
  }

  /**
   * Clean up
   */
  dispose(): void {
    this.disposed = true;
    this.voices.forEach((voice) => voice.dispose());
    this.voicePool.forEach((voice) => voice.dispose());

    this.filter.disconnect();
    this.outputGain.disconnect();
    this.output.disconnect();
  }
}

/**
 * Single wavetable voice with unison oscillators
 */
class WavetableVoice {
  private oscillators: OscillatorNode[] = [];
  private gains: GainNode[] = [];
  private panners: StereoPannerNode[] = [];
  private config: WavetableConfig;
  private audioContext: AudioContext;

  // ADSR envelope parameters (in seconds)
  private attackTime = 0;
  private decayTime = 0;
  private sustainLevel = 0;
  private releaseTime = 0;

  constructor(config: WavetableConfig, output: AudioNode, audioContext: AudioContext) {
    this.config = config;
    this.audioContext = audioContext;

    // Create unison voices
    const numVoices = config.unison.voices;

    for (let i = 0; i < numVoices; i++) {
      // Create oscillator
      const osc = audioContext.createOscillator();

      // Create gain (for envelope)
      const gain = audioContext.createGain();
      gain.gain.value = 0;

      // Create panner
      const panner = audioContext.createStereoPanner();

      // Connect: osc -> gain -> panner -> output
      osc.connect(gain);
      gain.connect(panner);
      panner.connect(output);

      this.oscillators.push(osc);
      this.gains.push(gain);
      this.panners.push(panner);
    }

    this.applyConfig(config);

    // Initialize wavetable
    this.setMorphPosition(config.morphPosition / 100);
  }

  /** Envelope times (config is in ms / percent) and the spread of the unison oscillators this voice has. */
  applyConfig(config: WavetableConfig): void {
    this.config = config;
    this.attackTime = config.envelope.attack / 1000;
    this.decayTime = config.envelope.decay / 1000;
    this.sustainLevel = config.envelope.sustain / 100;
    this.releaseTime = config.envelope.release / 1000;
    const last = this.oscillators.length - 1;
    this.oscillators.forEach((osc, i) => {
      const place = last > 0 ? (i / last) * 2 - 1 : 0;
      osc.detune.value = place * config.unison.detune;
      this.panners[i].pan.value = place * (config.unison.stereoSpread / 100);
    });
  }

  /**
   * Set wavetable morph position using PeriodicWave
   */
  setMorphPosition(position: number): void {
    const preset = getWavetablePreset(this.config.wavetableId);
    if (!preset) return;

    const frame = getFrameAtPosition(preset, position);

    // Build PeriodicWave from frame data
    // Take first 32 partials for performance
    const numPartials = Math.min(32, frame.imag.length);
    const real = new Float32Array(numPartials + 1);
    const imag = new Float32Array(numPartials + 1);

    // DC component (index 0) stays at 0
    for (let i = 1; i < numPartials; i++) {
      imag[i + 1 - 1] = frame.imag[i]; // sine partials go in imaginary
    }

    const wave = this.audioContext.createPeriodicWave(real, imag, { disableNormalization: false });

    // Apply to all oscillators
    this.oscillators.forEach((osc) => {
      osc.setPeriodicWave(wave);
    });
  }

  /**
   * Trigger attack with manual ADSR envelope scheduling
   */
  triggerAttack(frequency: number, time: number, velocity: number): void {
    void velocity;
    this.oscillators.forEach((osc) => {
      osc.frequency.setValueAtTime(frequency, time);
      try { osc.start(time); } catch { /* already started — voice reuse */ }
    });

    // Anti-click: quick fade-out from current level before ADSR ramp-up
    const fadeOut = 0.003;
    this.gains.forEach((g) => {
      const param = g.gain;
      param.cancelScheduledValues(time);
      param.setValueAtTime(param.value, time);
      param.linearRampToValueAtTime(0, time + fadeOut);
      param.linearRampToValueAtTime(1, time + fadeOut + this.attackTime);
      param.linearRampToValueAtTime(this.sustainLevel, time + fadeOut + this.attackTime + this.decayTime);
    });
  }

  /** Current envelope level (the first unison gain follows the scheduled ramps). */
  level(): number {
    return this.gains[0]?.gain.value ?? 0;
  }

  /** The ADSR this voice plays, in seconds (sustain 0..1). */
  envelopeTimes(): { attack: number; decay: number; sustain: number; release: number } {
    return { attack: this.attackTime, decay: this.decayTime, sustain: this.sustainLevel, release: this.releaseTime };
  }

  /**
   * Trigger release with manual envelope scheduling
   */
  triggerRelease(time: number): void {
    // Schedule release ramp on each gain node
    this.gains.forEach((g) => {
      const param = g.gain;
      param.cancelScheduledValues(time);
      param.setValueAtTime(param.value, time); // hold current value
      param.linearRampToValueAtTime(0, time + this.releaseTime);
    });

    // Stop oscillators after release completes
    const stopTime = time + this.releaseTime + 0.1;
    this.oscillators.forEach((osc) => {
      osc.stop(stopTime);
    });
  }

  /**
   * Clean up
   */
  dispose(): void {
    this.oscillators.forEach((osc) => {
      try { osc.stop(); } catch { /* may already be stopped */ }
      osc.disconnect();
    });
    this.gains.forEach((gain) => gain.disconnect());
    this.panners.forEach((panner) => panner.disconnect());
  }
}
