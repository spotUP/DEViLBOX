import * as Tone from 'tone';
import type { DubSirenConfig } from '@/types/instrument';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, getNativeAudioNode, audioNow, noteToFrequency } from '@/utils/audio-context';
import { createSleepingGraph, echoTailSeconds, type SleepingGraph } from '../tone/sleepingGraph';
import { KeptReverb } from '../tone/keptReverb';

// Safe frequency range for BiquadFilterNode — prevents unstable coefficients
// that produce NaN/Infinity and poison the entire downstream audio graph.
const MIN_FILTER_FREQ = 20;
const MAX_FILTER_FREQ = 18000;

function clampFilterFreq(hz: number): number {
  return Math.max(MIN_FILTER_FREQ, Math.min(MAX_FILTER_FREQ, hz));
}

// Default config values for defensive initialization
const DEFAULT_CONFIG: DubSirenConfig = {
  oscillator: { type: 'sine', frequency: 440 },
  lfo: { enabled: true, type: 'square', rate: 2, depth: 100 },
  delay: { enabled: true, time: 0.3, feedback: 0.4, wet: 0.3 },
  filter: { enabled: true, type: 'lowpass', frequency: 2000, rolloff: -24 },
  reverb: { enabled: true, decay: 1.5, wet: 0.1 },
};

/** Presets name only some sections, also in saved songs and pads. */
const withDefaults = (config?: Partial<DubSirenConfig>): DubSirenConfig => ({
  oscillator: { ...DEFAULT_CONFIG.oscillator, ...config?.oscillator },
  lfo: { ...DEFAULT_CONFIG.lfo, ...config?.lfo },
  delay: { ...DEFAULT_CONFIG.delay, ...config?.delay },
  filter: { ...DEFAULT_CONFIG.filter, ...config?.filter },
  reverb: { ...DEFAULT_CONFIG.reverb, ...config?.reverb },
});

export class DubSirenSynth implements DevilboxSynth {
  readonly name = 'DubSirenSynth';
  readonly output: GainNode;
  readonly ready: Promise<void>;
  private readonly _toneOutput: Tone.Volume;
  private readonly reverb: KeptReverb;
  private readonly graph: SleepingGraph<ReturnType<DubSirenSynth['build']>>;
  /** Every setting, so an edit made while the graph sleeps is in the next build. */
  private readonly live;
  private held = false;

  constructor(config: DubSirenConfig) {
    const cfg = withDefaults(config);

    // Output: native GainNode bridged from Tone.js Volume.
    this.output = getDevilboxAudioContext().createGain();
    this._toneOutput = new Tone.Volume(0);
    const nativeOut = getNativeAudioNode(this._toneOutput);
    if (nativeOut) nativeOut.connect(this.output);

    this.live = {
      oscType: cfg.oscillator.type,
      frequency: cfg.oscillator.frequency,
      lfoEnabled: cfg.lfo.enabled,
      lfoType: cfg.lfo.type,
      lfoRate: cfg.lfo.rate,
      lfoDepth: cfg.lfo.depth,
      delayTime: cfg.delay.time,
      delayFeedback: cfg.delay.feedback,
      delayWet: cfg.delay.enabled ? cfg.delay.wet : 0,
      filterFreq: clampFilterFreq(cfg.filter.frequency),
      filterType: cfg.filter.type,
      rolloff: cfg.filter.rolloff as number,
      reverbWet: cfg.reverb.enabled ? cfg.reverb.wet : 0,
      // Saturation for that "gritty" 555 timer sound
      distortion: 0.1,
    };

    this.reverb = new KeptReverb(cfg.reverb.decay);
    // Expose reverb readiness — the reverb passes no wet audio until its IR is generated
    this.ready = this.reverb.ready;

    this.graph = createSleepingGraph({
      context: this._toneOutput.context,
      build: () => this.build(),
      tail: () => (this.live.delayWet > 0 ? echoTailSeconds(this.live.delayTime, this.live.delayFeedback) : 0)
        + (this.live.reverbWet > 0 ? this.reverb.tail : 0) + 0.25,
      held: () => this.held,
    });
  }

  private build() {
    const { live } = this;

    // Effects Chain
    const reverb = this.reverb.createNode(live.reverbWet);

    const delay = new Tone.FeedbackDelay({
      delayTime: live.delayTime,
      feedback: live.delayFeedback,
      wet: live.delayWet
    });

    // Cap rolloff at -12 (single biquad). Steeper rolloffs (-24, -48, -96)
    // cascade multiple BiquadFilterNodes which diverge under fast automation
    // ("state is bad" error) and poison the entire downstream audio graph.
    const safeRolloff = Math.max(-12, live.rolloff) as Tone.FilterRollOff;
    const filter = new Tone.Filter({
      frequency: live.filterFreq,
      type: live.filterType,
      rolloff: safeRolloff,
      Q: 1
    });

    const distortion = new Tone.Distortion(live.distortion);

    // Gate for triggering
    const gate = new Tone.Gain(0);

    // Oscillator
    const osc = new Tone.Oscillator({
      type: live.oscType
    });

    // Control Signals
    // Base Frequency Signal
    const signal = new Tone.Signal({
      units: "frequency",
      value: live.frequency,
    });

    // LFO for modulation
    const lfo = new Tone.LFO({
      type: live.lfoType,
      frequency: live.lfoRate,
      amplitude: 1, // Always 1, we control range via min/max
      min: -live.lfoDepth, // Depth in Hz for frequency modulation
      max: live.lfoDepth
    });

    // Connect modulation
    // Note: Tone.js params sum input signals.
    // We set osc frequency to 0 so the signal drives it entirely
    osc.frequency.value = 0;
    signal.connect(osc.frequency);

    // The graph is built by the note that needs it, so its sources start now, without Tone's lookahead
    const now = this._toneOutput.context.currentTime;
    if (live.lfoEnabled) {
      lfo.connect(osc.frequency);
      lfo.start(now);
    }

    // Audio Chain
    // Authentic Dub Path: Osc -> Gate -> Filter -> Distortion -> Delay -> Reverb -> Output
    osc.connect(gate);
    gate.connect(filter);
    filter.connect(distortion);
    distortion.connect(delay);
    delay.connect(reverb.input);
    reverb.output.connect(this._toneOutput);

    // Start oscillator immediately (it's gated)
    osc.start(now);

    return {
      osc, lfo, signal, gate, filter, distortion, delay, reverb,
      dispose: () => {
        // Stop running audio sources before disposing
        try { osc.stop(); } catch { /* ignore */ }
        try { lfo.stop(); } catch { /* ignore */ }
        [osc, gate, filter, distortion, reverb, delay, signal, lfo].forEach((node) => node.dispose());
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
  applyConfig(partial: Partial<DubSirenConfig>) {
    const config = withDefaults(partial);
    this.setOscType(config.oscillator.type);
    this.setFrequency(config.oscillator.frequency);

    this.setLFOType(config.lfo.type);
    this.setLFORate(config.lfo.rate);
    this.setLFODepth(config.lfo.depth);
    this.live.lfoEnabled = config.lfo.enabled;

    this.setDelayTime(config.delay.time);
    this.setDelayFeedback(config.delay.feedback);
    this.setDelayMix(config.delay.enabled ? config.delay.wet : 0);

    this.setFilterFreq(config.filter.frequency);
    this.live.filterType = config.filter.type;
    this.live.rolloff = config.filter.rolloff;

    this.reverb.decay = config.reverb.decay;
    this.setReverbMix(config.reverb.enabled ? config.reverb.wet : 0);

    const awake = this.graph.current;
    if (!awake) return;
    // Toggle LFO connection
    if (config.lfo.enabled) {
      if (awake.lfo.state !== 'started') {
        awake.lfo.start();
        awake.lfo.connect(awake.osc.frequency);
      }
    } else {
      awake.lfo.stop();
      awake.lfo.disconnect();
    }
    awake.filter.type = config.filter.type;
    awake.filter.rolloff = Math.max(-12, config.filter.rolloff) as Tone.FilterRollOff;
  }

  /**
   * Trigger the siren
   * @param note Optional note to set pitch (overrides manual frequency)
   * @param time Scheduling time
   * @param velocity Volume/Velocity
   */
  triggerAttack(note?: string | number, time?: number, velocity?: number) {
    void velocity;
    const t = time || audioNow();
    this.held = true;
    const { signal, gate } = this.graph.wake();

    // Siren frequency is governed by the preset's `oscillator.frequency`
    // (or the real-time Frequency knob). MIDI notes are intentionally
    // IGNORED when the caller passes our "preset default" sentinel — the
    // pad system passes C3 by default, and every other layer of the stack
    // ('48', "48", 0.5 velocity triggers from note repeat) would otherwise
    // override the authored frequency with ~131 Hz.
    //
    // Sentinels covered:
    //   - 'C3' string (pad default for DubSiren presets)
    //   - 48 numeric (MIDI C3)
    //   - '48' stringified numeric (some callers normalize to strings)
    //
    // Any other note is treated as intentional and DOES override the
    // frequency — that's the keyboard-playable siren path.
    const isC3Sentinel =
      note === 'C3' || note === 48 || note === '48';
    if (note !== undefined && note !== null && !isC3Sentinel) {
      const freq = noteToFrequency(note);
      this.live.frequency = freq;
      signal.setValueAtTime(freq, t);
    }

    // Anti-click: 2ms exponential ramp (~6ms to 95%) instead of instant jump
    gate.gain.cancelScheduledValues(t);
    gate.gain.setTargetAtTime(1, t, 0.002);
  }

  /**
   * Stop the siren
   */
  triggerRelease(time?: number) {
    const t = time || audioNow();
    this.held = false;
    const awake = this.graph.current;
    if (!awake) return;
    // Anti-click: 2ms exponential ramp instead of instant jump
    awake.gate.gain.cancelScheduledValues(t);
    awake.gate.gain.setTargetAtTime(0, t, 0.002);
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
    switch (param) {
      case 'frequency': this.setFrequency(100 + value * 900); break;
      case 'lfoRate': this.setLFORate(0.1 + value * 19.9); break;
      case 'lfoDepth': this.setLFODepth(value * 500); break;
      case 'cutoff': this.setFilterFreq(200 * Math.pow(10000 / 200, value)); break;
      case 'delayTime': this.setDelayTime(value); break;
      case 'delayFeedback': this.setDelayFeedback(value); break;
      case 'delayMix': this.setDelayMix(value); break;
      case 'reverbMix': this.setReverbMix(value); break;
      case 'volume': this._toneOutput.volume.rampTo(-40 + value * 40, 0.05); break;
      case 'distortion':
        this.live.distortion = value;
        if (this.graph.current) this.graph.current.distortion.distortion = value;
        break;
    }
  }

  get(param: string): number | undefined {
    switch (param) {
      case 'frequency': return (this.live.frequency - 100) / 900;
      case 'lfoRate': return (this.live.lfoRate - 0.1) / 19.9;
      case 'lfoDepth': return this.live.lfoDepth / 500;
      case 'cutoff': return Math.log(this.live.filterFreq / 200) / Math.log(10000 / 200);
      case 'volume': return (Number(this._toneOutput.volume.value) + 40) / 40;
      default: return undefined;
    }
  }

  // Parameter Setters
  setOscType(type: 'sine' | 'square' | 'sawtooth' | 'triangle') {
    this.live.oscType = type;
    if (this.graph.current) this.graph.current.osc.type = type;
  }

  setFrequency(hz: number) {
    this.live.frequency = hz;
    this.graph.current?.signal.rampTo(hz, 0.1);
  }

  setLFOType(type: 'sine' | 'square' | 'sawtooth' | 'triangle') {
    this.live.lfoType = type;
    if (this.graph.current) this.graph.current.lfo.type = type;
  }

  setLFORate(hz: number) {
    this.live.lfoRate = Math.max(0.01, Math.min(40, hz));
    this.graph.current?.lfo.frequency.rampTo(this.live.lfoRate, 0.1);
  }

  setLFODepth(depth: number) {
    // Depth is in Hz for frequency modulation, min/max control the range
    this.live.lfoDepth = depth;
    const awake = this.graph.current;
    if (!awake) return;
    awake.lfo.min = -depth;
    awake.lfo.max = depth;
  }

  setDelayTime(time: number) {
    // Clamp delay time to valid range [0, 1] to prevent console warnings
    this.live.delayTime = Math.max(0, Math.min(1, time));
    this.graph.current?.delay.delayTime.rampTo(this.live.delayTime, 0.1);
    this.extendTail();
  }

  setDelayFeedback(feedback: number) {
    this.live.delayFeedback = Math.max(0, Math.min(0.95, feedback));
    this.graph.current?.delay.feedback.rampTo(this.live.delayFeedback, 0.1);
    this.extendTail();
  }

  setDelayMix(wet: number) {
    this.live.delayWet = wet;
    this.graph.current?.delay.wet.rampTo(wet, 0.1);
    this.extendTail();
  }

  private setReverbMix(wet: number) {
    this.live.reverbWet = wet;
    this.graph.current?.reverb.wet.rampTo(wet, 0.1);
    this.extendTail();
  }

  setFilterFreq(hz: number) {
    this.live.filterFreq = clampFilterFreq(hz);
    this.graph.current?.filter.frequency.rampTo(this.live.filterFreq, 0.1);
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