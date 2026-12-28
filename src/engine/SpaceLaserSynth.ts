import * as Tone from 'tone';
import { DEFAULT_SPACE_LASER, type SpaceLaserConfig } from '@/types/instrument';
import { deepMerge } from '@/lib/migration';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, getNativeAudioNode, audioNow, noteToFrequency } from '@/utils/audio-context';
import { createSleepingGraph, echoTailSeconds, type SleepingGraph } from './tone/sleepingGraph';
import { KeptReverb } from './tone/keptReverb';

const liveSettings = (config: SpaceLaserConfig) => ({
  fmRatio: config.fm.ratio,
  fmAmount: config.fm.amount,
  cutoff: config.filter.cutoff,
  q: config.filter.resonance / 10,
  noiseGain: config.noise.amount / 100,
  delayTime: config.delay.time,
  delayFeedback: config.delay.feedback,
  delayWet: config.delay.enabled ? config.delay.wet : 0,
  reverbWet: config.reverb.enabled ? config.reverb.wet : 0,
});

export class SpaceLaserSynth implements DevilboxSynth {
  readonly name = 'SpaceLaserSynth';
  readonly output: GainNode;
  readonly ready: Promise<void>;
  private readonly _toneOutput: Tone.Volume;
  private readonly reverb: KeptReverb;
  private readonly graph: SleepingGraph<ReturnType<SpaceLaserSynth['build']>>;
  private config: SpaceLaserConfig;
  /** Every setting a knob can move, so an edit made while the graph sleeps is in the next build. */
  private live: ReturnType<typeof liveSettings>;

  constructor(settings: Partial<SpaceLaserConfig>) {
    // A pad saved from a preset may hold only the fields the preset names
    const config = this.config = deepMerge(DEFAULT_SPACE_LASER, settings);
    this.live = liveSettings(config);

    // Output: native GainNode bridged from Tone.js Volume
    this.output = getDevilboxAudioContext().createGain();
    this._toneOutput = new Tone.Volume(0);
    const nativeOut = getNativeAudioNode(this._toneOutput);
    if (nativeOut) nativeOut.connect(this.output);

    this.reverb = new KeptReverb(config.reverb.decay);
    // Expose reverb readiness — the reverb passes no wet audio until its IR is generated
    this.ready = this.reverb.ready;

    this.graph = createSleepingGraph({
      context: this._toneOutput.context,
      build: () => this.build(),
      // The envelope release (0.1 s), the echoes and the reverb, plus room for the filter to ring out
      tail: () => (this.live.delayWet > 0 ? echoTailSeconds(this.live.delayTime, this.live.delayFeedback) : 0)
        + (this.live.reverbWet > 0 ? this.reverb.tail : 0) + 0.35,
      held: () => false, // every shot releases itself after its sweep
    });
  }

  private build() {
    const { config, live } = this;

    // Effects Chain
    const reverb = this.reverb.createNode(live.reverbWet);

    const delay = new Tone.FeedbackDelay({
      delayTime: live.delayTime,
      feedback: live.delayFeedback,
      wet: live.delayWet
    });

    const filter = new Tone.Filter({
      frequency: live.cutoff,
      type: config.filter.type,
      Q: live.q
    });

    const shotEnvelope = {
      attack: 0.001,
      decay: config.laser.sweepTime / 1000,
      sustain: 0,
      release: 0.1
    };

    // FM Synth for the core metallic sound
    const synth = new Tone.FMSynth({
      harmonicity: live.fmRatio,
      modulationIndex: live.fmAmount,
      oscillator: { type: 'sine' },
      modulation: { type: 'square' },
      envelope: shotEnvelope,
      modulationEnvelope: shotEnvelope
    });

    // Noise for extra grit: it runs while the graph is awake, its envelope lets it through only during a shot
    const noise = new Tone.Noise(config.noise.type);
    const noiseGain = new Tone.Gain(live.noiseGain);
    const noiseEnvelope = new Tone.AmplitudeEnvelope(shotEnvelope);
    noise.chain(noiseGain, noiseEnvelope);

    // Audio Chain
    synth.connect(filter);
    noiseEnvelope.connect(filter);
    filter.connect(delay);
    delay.connect(reverb.input);
    reverb.output.connect(this._toneOutput);

    // Start background nodes
    noise.start(this._toneOutput.context.currentTime);

    return {
      synth, filter, noise, noiseGain, noiseEnvelope, delay, reverb,
      dispose: () => {
        // Stop noise before disposing to ensure clean shutdown
        noise.stop();
        [synth, filter, noise, noiseGain, noiseEnvelope, reverb, delay].forEach((node) => node.dispose());
      },
    };
  }

  /** A longer delay or reverb set during the tail keeps the graph awake for it. */
  private extendTail() {
    if (this.graph.current) this.graph.sleepAfter(this._toneOutput.context.currentTime);
  }

  /**
   * Apply a full configuration to the synth
   */
  applyConfig(settings: Partial<SpaceLaserConfig>) {
    const config = this.config = deepMerge(DEFAULT_SPACE_LASER, settings);
    const live = this.live = liveSettings(config);
    this.reverb.decay = config.reverb.decay;

    const awake = this.graph.current;
    if (!awake) return;
    awake.synth.harmonicity.value = live.fmRatio;
    awake.synth.modulationIndex.value = live.fmAmount;

    awake.synth.envelope.decay = config.laser.sweepTime / 1000;
    awake.synth.modulationEnvelope.decay = config.laser.sweepTime / 1000;

    awake.noiseEnvelope.decay = config.laser.sweepTime / 1000;

    awake.noise.type = config.noise.type;
    awake.noiseGain.gain.rampTo(live.noiseGain, 0.1);

    awake.filter.type = config.filter.type;
    awake.filter.frequency.rampTo(live.cutoff, 0.1);
    awake.filter.Q.rampTo(live.q, 0.1);

    awake.delay.delayTime.rampTo(live.delayTime, 0.1);
    awake.delay.feedback.rampTo(live.delayFeedback, 0.1);
    awake.delay.wet.rampTo(live.delayWet, 0.1);
    awake.reverb.wet.rampTo(live.reverbWet, 0.1);
    this.extendTail();
  }

  /**
   * Trigger the space laser
   */
  triggerAttack(note?: string | number, time?: number, velocity: number = 1) {
    const t = time || audioNow();
    const duration = this.config.laser.sweepTime / 1000;

    // Use note if provided, otherwise start frequency
    const startFreq = note ? noteToFrequency(note) : this.config.laser.startFreq;
    const endFreq = this.config.laser.endFreq;

    const { synth, noiseEnvelope } = this.graph.wake();

    // Trigger envelope and set initial frequency (triggerAttack sets frequency internally)
    synth.triggerAttack(startFreq, t, velocity);
    noiseEnvelope.triggerAttack(t, velocity);

    // PITCH SWEEP - The "Pew Pew"
    // Schedule the frequency ramp AFTER triggerAttack sets the initial frequency
    synth.frequency.cancelScheduledValues(t + 0.001);
    if (this.config.laser.sweepCurve === 'exponential') {
      synth.frequency.exponentialRampToValueAtTime(endFreq, t + duration);
    } else {
      synth.frequency.linearRampToValueAtTime(endFreq, t + duration);
    }

    // Auto-release after duration
    synth.triggerRelease(t + duration);
    noiseEnvelope.triggerRelease(t + duration);
    this.graph.sleepAfter(t + duration);
  }

  /**
   * Manual release — note param is ignored (SpaceLaser is monophonic)
   */
  triggerRelease(_note?: string | number, time?: number) {
    const t = time === null || time === undefined ? audioNow() : time;
    if (!this.graph.current) return;
    this.graph.current.synth.triggerRelease(t);
    this.graph.current.noiseEnvelope.triggerRelease(t);
    this.graph.sleepAfter(t);
  }

  /**
   * Release all voices (panic button, song stop, etc.)
   */
  releaseAll(): void {
    this.triggerRelease();
  }

  /**
   * Set a named parameter (for automation). Values are 0-1 normalized.
   */
  set(param: string, value: number): void {
    const awake = this.graph.current;
    switch (param) {
      case 'fmRatio': this.live.fmRatio = 0.5 + value * 15.5; awake?.synth.harmonicity.rampTo(this.live.fmRatio, 0.05); break;
      case 'fmAmount': this.live.fmAmount = value * 100; awake?.synth.modulationIndex.rampTo(this.live.fmAmount, 0.05); break;
      case 'cutoff': this.live.cutoff = 200 * Math.pow(10000 / 200, value); awake?.filter.frequency.rampTo(this.live.cutoff, 0.05); break;
      case 'resonance': this.live.q = value * 10; awake?.filter.Q.rampTo(this.live.q, 0.05); break;
      case 'noiseAmount': this.live.noiseGain = value; awake?.noiseGain.gain.rampTo(this.live.noiseGain, 0.05); break;
      case 'delayTime': this.live.delayTime = value; awake?.delay.delayTime.rampTo(this.live.delayTime, 0.1); break;
      case 'delayFeedback': this.live.delayFeedback = value; awake?.delay.feedback.rampTo(this.live.delayFeedback, 0.1); break;
      case 'delayMix': this.live.delayWet = value; awake?.delay.wet.rampTo(this.live.delayWet, 0.1); break;
      case 'reverbMix': this.live.reverbWet = value; awake?.reverb.wet.rampTo(this.live.reverbWet, 0.1); break;
      case 'volume': this._toneOutput.volume.rampTo(-40 + value * 40, 0.05); break;
    }
    this.extendTail();
  }

  get(param: string): number | undefined {
    switch (param) {
      case 'fmRatio': return (this.live.fmRatio - 0.5) / 15.5;
      case 'fmAmount': return this.live.fmAmount / 100;
      case 'cutoff': return Math.log(this.live.cutoff / 200) / Math.log(10000 / 200);
      case 'volume': return (Number(this._toneOutput.volume.value) + 40) / 40;
      default: return undefined;
    }
  }

  dispose(): void {
    this.graph.dispose();
    this._toneOutput.dispose();
    this.output.disconnect();
  }

  get volume() {
    return this._toneOutput.volume;
  }
}
