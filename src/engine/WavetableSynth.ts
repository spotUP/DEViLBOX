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
  /** The filter envelope as it was last scheduled; null while the envelope does not move the filter. */
  private filterContour: { at: number; env: EnvelopeTimes; from: number; to: number } | null = null;
  private filterReleaseAt = 0;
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

    // The `volume` parameter; a boost here made a four-note chord clip
    this.outputGain = this.audioContext.createGain();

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

  /** The position knob; each voice adds the movement of its own LFO or envelope. */
  private getCurrentMorphPosition(): number {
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

  /** Close the filter from where it is at `time`. All voices share it, so it stays open until the last key is up. */
  private releaseFilter(time: number): void {
    if (!this.filterContour || this.voices.size > 0) return;
    this.filterReleaseAt = time;
    const { from, to } = this.filterContour;
    holdContour(this.filter.frequency, this.filterContour, time, from, to);
    this.filter.frequency.linearRampToValueAtTime(this.config.filter.cutoff, time + this.config.filterEnvelope.release / 1000);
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

    // The same key again: its held voice would lose its only handle and sound for ever.
    if (this.voices.has(midiNote)) this.triggerRelease(note, now);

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
      this.filterContour = null;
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
        this.filterContour = {
          at: now, from: baseFreq, to: maxFreq,
          env: { attack: filterAttack, decay: filterDecay, sustain: this.config.filterEnvelope.sustain / 100 },
        };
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
      this.releaseFilter(now);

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
    this.releaseFilter(now);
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
    this.applyConfig({ morphLFORate: rate });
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
      case 'volume': this.outputGain.gain.setValueAtTime(value, this.audioContext.currentTime); break;
    }
  }

  get(param: string): number | undefined {
    switch (param) {
      case 'morphPosition': return this.baseMorphPosition;
      case 'cutoff': return Math.log(this.filter.frequency.value / 200) / Math.log(8000 / 200);
      case 'resonance': return this.config.filter.resonance / 100;
      case 'volume': return this.outputGain.gain.value;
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
      this.filterContour = {
        at: -Infinity, from: filter.cutoff, to: this.filterPeak(),
        env: { attack: 0, decay: 0, sustain: this.config.filterEnvelope.sustain / 100 },
      };
      // The sequencer scheduled this release ahead, and the line above took it away.
      if (this.filterReleaseAt > now) this.releaseFilter(this.filterReleaseAt);
    }
    // A voice is wired for its unison count and for a moving or a still table; held notes keep theirs.
    if (this.config.unison.voices !== was.unison.voices || this.config.morphModSource !== was.morphModSource
      || this.config.wavetableId !== was.wavetableId) {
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
  /** Sums the unison oscillators at the loudness of one, whatever their number. */
  private mix: GainNode;
  private morph: MorphMotion | null = null;
  /** When the envelope of the note started, and the times it was scheduled with. */
  private contour: { at: number; env: EnvelopeTimes } | null = null;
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
    this.mix = audioContext.createGain();
    this.mix.gain.value = 1 / Math.sqrt(numVoices);
    this.mix.connect(output);
    const frames = getWavetablePreset(config.wavetableId)?.frames.length ?? 1;
    // A PeriodicWave cannot move, so a moving table is a crossfade between oscillators, one per frame.
    if (config.morphModSource !== 'none' && frames > 1) this.morph = new MorphMotion(audioContext, frames, config);

    for (let i = 0; i < numVoices; i++) {
      // Create gain (for envelope)
      const gain = audioContext.createGain();
      gain.gain.value = 0;

      // Create panner
      const panner = audioContext.createStereoPanner();

      // Connect: osc -> (frame level ->) gain -> panner -> output
      for (let frame = 0; frame < (this.morph ? frames : 1); frame++) {
        const osc = audioContext.createOscillator();
        if (this.morph) this.morph.level(osc).connect(gain);
        else osc.connect(gain);
        this.oscillators.push(osc);
      }
      gain.connect(panner);
      panner.connect(this.mix);

      this.gains.push(gain);
      this.panners.push(panner);
    }

    this.applyConfig(config);

    // Initialize wavetable
    if (this.morph) this.setFrames(this.morph);
    this.setMorphPosition(config.morphPosition / 100);
  }

  /** Envelope times (config is in ms / percent) and the spread of the unison oscillators this voice has. */
  applyConfig(config: WavetableConfig): void {
    const newTable = config.wavetableId !== this.config.wavetableId;
    this.config = config;
    if (newTable && this.morph) this.setFrames(this.morph);
    this.attackTime = config.envelope.attack / 1000;
    this.decayTime = config.envelope.decay / 1000;
    this.sustainLevel = config.envelope.sustain / 100;
    this.releaseTime = config.envelope.release / 1000;
    const last = this.panners.length - 1;
    const perVoice = this.oscillators.length / this.panners.length;
    this.panners.forEach((panner, i) => {
      const place = last > 0 ? (i / last) * 2 - 1 : 0;
      for (let k = 0; k < perVoice; k++) this.oscillators[i * perVoice + k].detune.value = place * config.unison.detune;
      panner.pan.value = place * (config.unison.stereoSpread / 100);
    });
    this.morph?.applyConfig(config);
  }

  /** One frame position of the table per oscillator of each unison voice. */
  private setFrames(morph: MorphMotion): void {
    const table: Float32Array<ArrayBuffer>[] = [];
    for (let k = 0; k < morph.frames; k++) {
      const partials = this.partialsAt(k / (morph.frames - 1));
      if (!partials) return;
      table.push(partials);
    }
    const waves = table.map((partials) => this.waveOf(partials));
    this.oscillators.forEach((osc, i) => { osc.setPeriodicWave(waves[i % morph.frames]); });
    morph.setCurves(morphCurves(this.config.wavetableId, table));
  }

  /**
   * Set wavetable morph position using PeriodicWave
   */
  setMorphPosition(position: number): void {
    if (this.morph) { this.morph.setPosition(position); return; }
    const partials = this.partialsAt(position);
    if (!partials) return;
    const wave = this.waveOf(partials);
    this.oscillators.forEach((osc) => { osc.setPeriodicWave(wave); });
  }

  /** The sine partials at `position` (0-1) of the table. */
  private partialsAt(position: number): Float32Array<ArrayBuffer> | null {
    const preset = getWavetablePreset(this.config.wavetableId);
    if (!preset) return null;

    const frame = getFrameAtPosition(preset, position);

    // Take first 32 partials for performance
    const numPartials = Math.min(32, frame.imag.length);
    const imag = new Float32Array(numPartials + 1);

    // DC component (index 0) stays at 0
    for (let i = 1; i < numPartials; i++) {
      imag[i + 1 - 1] = frame.imag[i]; // sine partials go in imaginary
    }

    return imag;
  }

  private waveOf(partials: Float32Array<ArrayBuffer>): PeriodicWave {
    return this.audioContext.createPeriodicWave(new Float32Array(partials.length), partials, { disableNormalization: false });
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
    this.morph?.attack(time, this.envelopeTimes());

    // Anti-click: quick fade-out from current level before ADSR ramp-up
    const fadeOut = 0.003;
    this.contour = { at: time + fadeOut, env: this.envelopeTimes() };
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
  envelopeTimes(): EnvelopeTimes & { release: number } {
    return { attack: this.attackTime, decay: this.decayTime, sustain: this.sustainLevel, release: this.releaseTime };
  }

  /**
   * Trigger release with manual envelope scheduling
   */
  triggerRelease(time: number): void {
    // Schedule release ramp on each gain node
    this.gains.forEach((g) => {
      const param = g.gain;
      holdContour(param, this.contour, time);
      param.linearRampToValueAtTime(0, time + this.releaseTime);
    });

    // Stop oscillators after release completes
    const stopTime = time + this.releaseTime + 0.1;
    this.oscillators.forEach((osc) => {
      osc.stop(stopTime);
    });
    this.morph?.release(time, this.releaseTime, stopTime);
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
    this.mix.disconnect();
    this.morph?.dispose();
  }
}

/** Seconds and level (0-1). */
interface EnvelopeTimes { attack: number; decay: number; sustain: number }

/**
 * Stop the envelope in `param`, which moves between `from` and `to`, at the level it has at `time`. That level is worked out, not read: a sequencer schedules
 * the release ahead, when `param.value` is still the level before the note.
 */
function holdContour(param: AudioParam, contour: { at: number; env: EnvelopeTimes } | null, time: number, from = 0, to = 1): void {
  if (!contour) return;
  const { attack, decay, sustain } = contour.env;
  const t = time - contour.at;
  const level = t <= 0 ? 0 : t < attack ? t / attack : t < attack + decay ? 1 + (sustain - 1) * ((t - attack) / decay) : sustain;
  param.cancelScheduledValues(time);
  param.linearRampToValueAtTime(from + (to - from) * level, time);
}

/** Curve points between two neighbouring frames. */
const CURVE_STEPS = 32;
const curveCache = new Map<string, Float32Array<ArrayBuffer>[]>();

/**
 * The level of each frame over the whole table, so that the mix is the still wave at every position: the browser brings
 * each frame to a peak of 1, so its own peak is put back, and the mix (its frames can cancel) is brought to 1 instead.
 */
function morphCurves(wavetableId: string, table: Float32Array[]): Float32Array<ArrayBuffer>[] {
  const key = `${wavetableId}/${table.length}`;
  const known = curveCache.get(key);
  if (known) return known;
  const samples = 512;
  const cycles = table.map((partials) => Array.from({ length: samples }, (_, i) =>
    partials.reduce((sum, level, n) => sum + level * Math.sin((2 * Math.PI * n * i) / samples), 0)));
  const peaks = cycles.map((cycle) => Math.max(...cycle.map(Math.abs)));
  const curves = table.map(() => new Float32Array((table.length - 1) * CURVE_STEPS + 1));
  for (let point = 0; point < curves[0].length; point++) {
    const share = table.map((_, k) => Math.max(0, 1 - Math.abs(point / CURVE_STEPS - k)));
    let peak = 0;
    for (let i = 0; i < samples; i++) peak = Math.max(peak, Math.abs(share.reduce((sum, w, k) => sum + w * cycles[k][i], 0)));
    share.forEach((w, k) => { curves[k][point] = (w * peaks[k]) / (peak || 1); });
  }
  curveCache.set(key, curves);
  return curves;
}

/** Seconds a turned morph knob takes to reach a held note. */
const MORPH_SMOOTHING = 0.01;

/**
 * The moving table position of one voice: the position knob plus an LFO or the note's envelope, turned into the level of
 * each frame's oscillator. `setCurves` says how loud each frame is at each position.
 */
class MorphMotion {
  readonly frames: number;
  private readonly context: AudioContext;
  /** The position as a signal: -1 is the first frame, 1 the last. */
  private readonly position: ConstantSourceNode;
  private readonly mover: OscillatorNode | ConstantSourceNode;
  private readonly depth: GainNode;
  private shapers: WaveShaperNode[] = [];
  private readonly levels: GainNode[] = [];
  private started = false;
  private contour: { at: number; env: EnvelopeTimes } | null = null;

  constructor(context: AudioContext, frames: number, config: WavetableConfig) {
    this.context = context;
    this.frames = frames;
    this.position = context.createConstantSource();
    this.position.offset.value = config.morphPosition / 50 - 1;
    this.depth = context.createGain();
    this.depth.gain.value = config.morphModAmount / 50;
    if (config.morphModSource === 'lfo') {
      this.mover = context.createOscillator();
      this.mover.frequency.value = config.morphLFORate;
    } else {
      this.mover = context.createConstantSource();
      this.mover.offset.value = 0;
    }
    this.mover.connect(this.depth);
  }

  /** The level of each frame over the positions. A shaper takes a curve only once, so another table gets new ones. */
  setCurves(curves: Float32Array<ArrayBuffer>[]): void {
    this.position.disconnect();
    this.depth.disconnect();
    this.shapers.forEach((shaper) => shaper.disconnect());
    this.shapers = curves.map((curve) => {
      const shaper = this.context.createWaveShaper();
      shaper.curve = curve;
      this.position.connect(shaper);
      this.depth.connect(shaper);
      return shaper;
    });
    this.levels.forEach((level, i) => { this.shapers[i % this.frames].connect(level.gain); });
  }

  /** `source` at the level of the next frame; call it frame by frame, for each unison voice. */
  level(source: AudioNode): AudioNode {
    const level = this.context.createGain();
    level.gain.value = 0;
    source.connect(level);
    this.levels.push(level);
    return level;
  }

  private glide(param: AudioParam, value: number): void {
    if (this.started) param.setTargetAtTime(value, this.context.currentTime, MORPH_SMOOTHING);
    else param.value = value;
  }

  setPosition(position: number): void { this.glide(this.position.offset, position * 2 - 1); }

  applyConfig(config: WavetableConfig): void {
    this.glide(this.depth.gain, config.morphModAmount / 50);
    if ('frequency' in this.mover) this.glide(this.mover.frequency, config.morphLFORate);
  }

  attack(time: number, { attack, decay, sustain }: EnvelopeTimes): void {
    if (!this.started) { this.position.start(time); this.mover.start(time); }
    this.started = true;
    if (!('offset' in this.mover)) return;
    const { offset } = this.mover;
    offset.cancelScheduledValues(time);
    offset.setValueAtTime(0, time);
    const rise = Math.max(0.003, attack);
    this.contour = { at: time, env: { attack: rise, decay, sustain } };
    offset.linearRampToValueAtTime(1, time + rise);
    offset.linearRampToValueAtTime(sustain, time + rise + decay);
  }

  release(time: number, seconds: number, stopTime: number): void {
    if ('offset' in this.mover) {
      holdContour(this.mover.offset, this.contour, time);
      this.mover.offset.setTargetAtTime(0, time, Math.max(0.001, seconds / 3));
    }
    this.position.stop(stopTime);
    this.mover.stop(stopTime);
  }

  dispose(): void {
    for (const source of [this.position, this.mover]) {
      try { source.stop(); } catch { /* never started */ }
    }
    [this.position, this.mover, this.depth, ...this.shapers, ...this.levels].forEach((node) => node.disconnect());
  }
}
