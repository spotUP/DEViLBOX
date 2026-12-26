import * as Tone from 'tone';
import type { SynareConfig } from '@/types/instrument';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, getNativeAudioNode, audioNow, noteToFrequency } from '@/utils/audio-context';
import { createSleepingGraph, type SleepingGraph } from './tone/sleepingGraph';

const ATTACK = 0.005;
const RELEASE = 0.1;

/**
 * Synare 3 Percussion Synth Engine
 *
 * Architecture:
 * - Osc 1 & Osc 2 (Square) -> Mix
 * - Noise Generator (White/Pink) -> Mix
 * - Mix -> Resonant Lowpass Filter (24dB), swept per note
 * - Amp Envelope (Decay)
 * - Pitch Sweep per note
 *
 * The parts above the output exist only while a note sounds (see sleepingGraph.ts). `live` holds what they are set to,
 * so an edit made while they are gone is heard on the next note.
 */
export class SynareSynth implements DevilboxSynth {
  readonly name = 'SynareSynth';
  readonly output: GainNode;
  private _toneOutput: Tone.Volume;
  private config: SynareConfig;
  /** The stored settings, where macros or modulators hold `config` away from them for a while. */
  private stored: SynareConfig;
  /** Pitch of the last hit before modulation, and when the sweeps of that hit have ended. */
  private hitPitch: number | null = null;
  private filterFreeAt = 0;
  private pitchFreeAt = 0;
  private live: { osc1: number; osc2: number; osc2Gain: number; noiseGain: number; cutoff: number; q: number; decay: number; sustain: number };
  private held = false;
  private readonly graph: SleepingGraph<ReturnType<SynareSynth['buildGraph']>>;

  constructor(config: SynareConfig) {
    this.config = this.stored = copyOf(config);
    this.live = settingsOf(config);
    this.output = getDevilboxAudioContext().createGain();
    this._toneOutput = new Tone.Volume(0);
    const nativeOut = getNativeAudioNode(this._toneOutput);
    if (nativeOut) nativeOut.connect(this.output);
    this.graph = createSleepingGraph({
      context: this._toneOutput.context,
      build: () => this.buildGraph(),
      tail: () => RELEASE + 0.05,
      held: () => this.held,
    });
  }

  private buildGraph() {
    const { live } = this;
    const osc1 = new Tone.Oscillator({ type: 'square', frequency: live.osc1 });
    const osc2 = new Tone.Oscillator({ type: 'square', frequency: live.osc2 });
    const noise = new Tone.Noise({ type: this.config.noise.type });
    const osc2Gain = new Tone.Gain(live.osc2Gain);
    const noiseGain = new Tone.Gain(live.noiseGain);
    const filter = new Tone.Filter({ frequency: live.cutoff, type: 'lowpass', rolloff: -24, Q: live.q });
    const ampEnv = new Tone.AmplitudeEnvelope({ attack: ATTACK, decay: live.decay, sustain: live.sustain, release: RELEASE });

    osc1.connect(filter);
    osc2.chain(osc2Gain, filter);
    noise.chain(noiseGain, filter);
    filter.chain(ampEnv, this._toneOutput);

    // Tone's own "now" is a little ahead, which would cut the start of a live note.
    const now = this._toneOutput.context.currentTime;
    const sources = [osc1, osc2, noise];
    sources.forEach((source) => source.start(now));
    return {
      osc1, osc2, noise, osc2Gain, noiseGain, filter, ampEnv,
      dispose: () => {
        noise.stop(); // Tone's Noise.dispose() only disconnects its buffer source, which would go on running
        [...sources, osc2Gain, noiseGain, filter, ampEnv].forEach((node) => node.dispose());
      },
    };
  }

  /** `stored` is given when `config` is the stored sound with modulation on it. */
  public applyConfig(config: SynareConfig, stored?: SynareConfig) {
    this.config = copyOf(config);
    this.stored = stored ?? this.config;
    if (stored) {
      this.modulate();
      return;
    }
    this.live = settingsOf(config);
    const graph = this.graph.current;
    if (!graph) return;
    const { live } = this;
    if (graph.noise.type !== config.noise.type) graph.noise.type = config.noise.type;
    graph.osc1.frequency.rampTo(live.osc1, 0.1);
    graph.osc2.frequency.rampTo(live.osc2, 0.1);
    graph.osc2Gain.gain.rampTo(live.osc2Gain, 0.1);
    graph.noiseGain.gain.rampTo(live.noiseGain, 0.1);
    graph.filter.frequency.rampTo(live.cutoff, 0.1);
    graph.filter.Q.rampTo(live.q, 0.1);
    graph.ampEnv.decay = live.decay;
    graph.ampEnv.sustain = live.sustain;
  }

  /** Go to the settings of `config` that moved, and leave the scheduled sweeps of a sounding hit as they are. */
  private modulate(): void {
    const { config, live } = this;
    const next = settingsOf(config);
    next.osc1 = (this.hitPitch ?? this.stored.oscillator.tune) * this.pitchShift();
    next.osc2 = next.osc1 * Math.pow(2, config.oscillator2.detune / 12);
    const graph = this.graph.current;
    if (!graph) {
      this.live = next;
      return;
    }
    const now = this._toneOutput.context.currentTime;
    const glide = (key: keyof typeof live, param: { rampTo(value: number, seconds: number, start: number): unknown }, freeAt = 0) => {
      if (next[key] === live[key] || now < freeAt) return;
      live[key] = next[key];
      param.rampTo(next[key], 0.02, now);
    };
    glide('osc1', graph.osc1.frequency, this.pitchFreeAt);
    glide('osc2', graph.osc2.frequency, this.pitchFreeAt);
    glide('osc2Gain', graph.osc2Gain.gain);
    glide('noiseGain', graph.noiseGain.gain);
    glide('cutoff', graph.filter.frequency, this.filterFreeAt);
    glide('q', graph.filter.Q);
    graph.ampEnv.decay = live.decay = next.decay;
    graph.ampEnv.sustain = live.sustain = next.sustain;
  }

  /** How far modulation of the two tune knobs moves the played note: exactly 1 without it. */
  private pitchShift(): number {
    const [now, stored] = [this.config.oscillator, this.stored.oscillator];
    return (now.tune / stored.tune) * Math.pow(2, ((now.fine ?? 0) - (stored.fine ?? 0)) / 1200);
  }

  triggerAttack(note?: string | number, time?: number, velocity?: number) {
    const t = time || audioNow();
    const { config, live } = this;
    const { osc1, osc2, filter, ampEnv } = this.graph.wake();
    const detune = Math.pow(2, config.oscillator2.detune / 12);

    const modulated = this.stored !== config;
    const pitch = note ? noteToFrequency(note) * (modulated ? this.pitchShift() : 1) : null;
    this.hitPitch = note ? noteToFrequency(note) : null;
    this.pitchFreeAt = config.sweep.enabled ? t + config.sweep.time / 1000 : t;
    this.filterFreeAt = config.filter.envMod > 0 ? t + config.filter.decay / 1000 : t;

    if (pitch !== null) {
      live.osc1 = pitch;
      live.osc2 = live.osc1 * detune;
      if (modulated) for (const osc of [osc1, osc2]) osc.frequency.cancelScheduledValues(t); // a glide still on its way
      osc1.frequency.setValueAtTime(live.osc1, t);
      osc2.frequency.setValueAtTime(live.osc2, t);
    }

    // Trigger Envelopes
    ampEnv.triggerAttack(t, velocity);

    // Filter Sweep
    if (config.filter.envMod > 0) {
      const { cutoff } = config.filter;
      const targetFreq = Math.min(20000, cutoff + (config.filter.envMod * 100));
      filter.frequency.cancelScheduledValues(t);
      filter.frequency.setValueAtTime(cutoff, t);
      filter.frequency.exponentialRampToValueAtTime(targetFreq, t + 0.005);
      filter.frequency.exponentialRampToValueAtTime(cutoff, t + (config.filter.decay / 1000));
      live.cutoff = cutoff; // the sweep ends there
    } else if (modulated && live.cutoff !== config.filter.cutoff) {
      live.cutoff = config.filter.cutoff; // it could not follow while the last hit swept
      filter.frequency.cancelScheduledValues(t);
      filter.frequency.setValueAtTime(live.cutoff, t);
    }

    // Pitch Sweep
    if (config.sweep.enabled) {
      live.osc1 = pitch ?? config.oscillator.tune;
      live.osc2 = live.osc1 * detune;
      const ratio = Math.pow(2, config.sweep.amount / 12);
      for (const [osc, freq] of [[osc1, live.osc1], [osc2, live.osc2]] as const) {
        osc.frequency.cancelScheduledValues(t);
        osc.frequency.setValueAtTime(freq * ratio, t);
        osc.frequency.exponentialRampToValueAtTime(freq, t + (config.sweep.time / 1000));
      }
    }

    // A drum hit often gets no note off: without a sustain level it has ended after its decay.
    this.held = live.sustain > 0;
    if (!this.held) this.graph.sleepAfter(t + ATTACK + live.decay);
  }

  triggerRelease(time?: number) {
    const graph = this.graph.current;
    if (!graph) return;
    const t = typeof time === 'number' && time > 0 ? time : audioNow(); // the key preview passes a note name
    graph.ampEnv.triggerRelease(t);
    this.held = false;
    this.graph.sleepAfter(Math.max(t, this._toneOutput.context.currentTime));
  }

  /**
   * Release all / stop playback (panic button, song stop, etc.)
   */
  releaseAll(): void {
    this.triggerRelease();
  }

  /**
   * Set a named parameter (for automation). Values are 0-1 normalized.
   */
  set(param: string, value: number): void {
    const { live, config } = this;
    const graph = this.graph.current;
    switch (param) {
      case 'tune':
        live.osc1 = 20 + value * 2000;
        graph?.osc1.frequency.rampTo(live.osc1, 0.05);
        break;
      case 'cutoff':
        live.cutoff = 200 * Math.pow(10000 / 200, value);
        graph?.filter.frequency.rampTo(live.cutoff, 0.05);
        break;
      case 'resonance':
        live.q = value * 10;
        graph?.filter.Q.rampTo(live.q, 0.05);
        break;
      case 'decay':
        live.decay = 0.01 + value * 2;
        if (graph) graph.ampEnv.decay = live.decay;
        break;
      case 'noiseMix':
        live.noiseGain = value;
        graph?.noiseGain.gain.rampTo(value, 0.05);
        break;
      case 'osc2Mix':
        live.osc2Gain = value;
        graph?.osc2Gain.gain.rampTo(value, 0.05);
        break;
      case 'sweepAmount': config.sweep.amount = value * 48 - 24; break;
      case 'sweepTime': config.sweep.time = 10 + value * 990; break;
      case 'volume': this._toneOutput.volume.rampTo(-40 + value * 40, 0.05); break;
    }
  }

  get(param: string): number | undefined {
    switch (param) {
      case 'cutoff': return Math.log(this.live.cutoff / 200) / Math.log(10000 / 200);
      case 'resonance': return this.live.q / 10;
      case 'decay': return (this.live.decay - 0.01) / 2;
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

/** The sweep is written by set(), and the object given may be the store's own. */
const copyOf = (config: SynareConfig): SynareConfig => ({ ...config, sweep: { ...config.sweep } });

const settingsOf = (config: SynareConfig) => ({
  osc1: config.oscillator.tune,
  osc2: config.oscillator.tune * Math.pow(2, config.oscillator2.detune / 12),
  osc2Gain: config.oscillator2.enabled ? config.oscillator2.mix : 0,
  noiseGain: config.noise.enabled ? config.noise.mix : 0,
  cutoff: config.filter.cutoff,
  q: config.filter.resonance / 10, // Map 0-100 to 0-10
  decay: config.envelope.decay / 1000,
  sustain: config.envelope.sustain,
});
