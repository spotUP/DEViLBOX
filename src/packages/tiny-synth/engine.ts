/**
 * The engine of webaudio-tinysynth 1.1.3 (https://github.com/g200kg/webaudio-tinysynth), copyright g200kg, Apache-2.0
 * (THIRD_PARTY_NOTICES.md), one MIDI channel of it, on plain Web Audio nodes: no worklet, so nothing for endWorklet.
 *
 * Changed from the original: one channel instead of 16; the player, the MIDI file reader and the drawing are left out;
 * a voice ends by a scheduled stop instead of a 60 ms timer, so its tail fades out where the original cut it at 3 %;
 * a note let go inside its attack fades from the level it had reached, also when its release is sent ahead of time
 * (the original jumped to silence); a settings change glides over a few milliseconds.
 */
import { DEFAULT_OPERATOR, DRUMS_FM, DRUMS_SIMPLE, PROGRAMS_FM, PROGRAMS_SIMPLE, type Operator, type Timbre } from './timbres';
import { FIRST_DRUM_KEY } from './names';

/** The units of the original's own calls, but for bend, range and tuning */
export interface TinySynthSettings {
  program: number;
  drums: boolean;
  /** 1: two or more operators, 0: one oscillator */
  quality: number;
  /** MIDI 0 to 127 */
  volume: number; expression: number; modulation: number;
  /** -64 to 63 */
  pan: number;
  /** -1 to 1 of the range */
  bend: number;
  /** Semitones */
  bendRange: number;
  sustain: boolean;
  coarse: number;
  cents: number;
  reverb: number;
  voices: number;
  master: number;
}

interface Voice {
  key: number;
  start: number;
  /** When it counts as silent; a held note has no end yet */
  end: number;
  held: boolean;
  drum: boolean;
  /** Key let go while the pedal is down */
  pedalled: boolean;
  parts: Array<{ source: OscillatorNode | AudioBufferSourceNode; gain: GainNode; level: number; attackEnd: number; release: number }>;
}

/** Time constants until a released voice counts as ended (upstream's releaseRatio), and until its nodes stop (-61 dB) */
const RELEASE_RATIO = 3.5;
const STOP_RATIO = 7;
/** Seconds: a changed setting, and a voice cut to make room */
const GLIDE = 0.005;
const CUT = 0.03;
/** Upstream's bend: a range of 2 semitones is 256, and 127 of it are 100 cents (so 201.6 cents, kept) */
const bendCents = (bend: number, semitones: number): number => (bend * semitones * 128 * 100) / 127;
const square = (v: number): number => (v * v) / (127 * 127);

interface Noises { reverb: AudioBuffer; n0: AudioBuffer; n1: AudioBuffer }

/** The two noises and the reverb's impulse, half a second each, made as upstream makes them */
export function makeNoises(context: BaseAudioContext, random: () => number = Math.random): Noises {
  const length = (context.sampleRate * 0.5) | 0;
  const reverb = context.createBuffer(2, length, context.sampleRate);
  const n0 = context.createBuffer(1, length, context.sampleRate);
  const n1 = context.createBuffer(1, length, context.sampleRate);
  const left = reverb.getChannelData(0), right = reverb.getChannelData(1);
  const white = n0.getChannelData(0), metal = n1.getChannelData(0);
  for (let i = 0; i < length; ++i) {
    if (i / length < random()) {
      left[i] = Math.exp((-3 * i) / length) * (random() - 0.5) * 0.5;
      right[i] = Math.exp((-3 * i) / length) * (random() - 0.5) * 0.5;
    }
    white[i] = random() * 2 - 1;
  }
  for (let j = 0; j < 64; ++j) {
    const r1 = random() * 10 + 1;
    const r2 = random() * 10 + 1;
    for (let i = 0; i < length; ++i) {
      metal[i] += (Math.sin((i / length) * 2 * Math.PI * 440 * r1) * Math.sin((i / length) * 2 * Math.PI * 440 * r2)) / 8;
    }
  }
  return { reverb, n0, n1 };
}

/** One set for all instances of a context: a song has an instance for each of its channels */
const noisesOf = new WeakMap<BaseAudioContext, Noises>();
function sharedNoises(context: BaseAudioContext): Noises {
  let noises = noisesOf.get(context);
  if (!noises) noisesOf.set(context, noises = makeNoises(context));
  return noises;
}

export const timbreOf = (quality: number, program: number): Timbre => (quality ? PROGRAMS_FM : PROGRAMS_SIMPLE)[program];
export const drumOf = (quality: number, key: number): Timbre | undefined =>
  (quality ? DRUMS_FM[key - FIRST_DRUM_KEY] : null) ?? DRUMS_SIMPLE[key - FIRST_DRUM_KEY];

export class TinySynthEngine {
  private readonly context: BaseAudioContext;
  private readonly noises: Noises;
  private readonly wave: PeriodicWave;
  private readonly channel: GainNode;
  private readonly panner: StereoPannerNode;
  private readonly out: GainNode;
  private readonly convolver: ConvolverNode;
  private readonly reverbGain: GainNode;
  private readonly compressor: DynamicsCompressorNode;
  private readonly lfo: OscillatorNode;
  private readonly modulation: GainNode;
  /** Cents that every oscillator adds: the bend wheel and the slides of the song */
  private readonly pitch: ConstantSourceNode;
  private settings: TinySynthSettings;
  private slide = 0;
  private reverbOn = false;
  private voices: Voice[] = [];

  constructor(context: BaseAudioContext, output: AudioNode, settings: TinySynthSettings, noises: Noises = sharedNoises(context)) {
    this.context = context;
    this.noises = noises;
    this.settings = settings;
    // "w9999": four harmonics of the same strength
    this.wave = context.createPeriodicWave(new Float32Array(5), new Float32Array([0, 9, 9, 9, 9]));
    this.channel = context.createGain();
    this.panner = context.createStereoPanner();
    this.out = context.createGain();
    this.convolver = context.createConvolver();
    this.convolver.buffer = noises.reverb;
    this.reverbGain = context.createGain();
    this.compressor = context.createDynamicsCompressor();
    this.channel.connect(this.panner).connect(this.out).connect(this.compressor).connect(output);
    this.convolver.connect(this.reverbGain).connect(this.compressor);
    this.lfo = context.createOscillator();
    this.lfo.frequency.value = 5;
    this.modulation = context.createGain();
    this.lfo.connect(this.modulation);
    this.lfo.start(0);
    this.pitch = context.createConstantSource();
    this.pitch.start(0);
    this.channel.gain.value = this.channelLevel();
    this.panner.pan.value = settings.pan / 64;
    this.out.gain.value = settings.master;
    this.reverbGain.gain.value = settings.reverb * 8;
    this.modulation.gain.value = (settings.modulation * 100) / 127;
    this.pitch.offset.value = bendCents(settings.bend, settings.bendRange);
    this.switchReverb();
  }

  private channelLevel(): number { return 3 * square(this.settings.volume) * square(this.settings.expression); }

  /** No reverb: the convolver is unplugged and costs nothing */
  private switchReverb(): void {
    const on = this.settings.reverb > 0;
    if (on === this.reverbOn) return;
    this.reverbOn = on;
    if (on) this.out.connect(this.convolver);
    else this.out.disconnect(this.convolver);
  }

  update(settings: TinySynthSettings): void {
    const pedalUp = this.settings.sustain && !settings.sustain;
    this.settings = settings;
    const now = this.context.currentTime;
    const glide = (param: AudioParam, value: number) => { param.setTargetAtTime(value, now, GLIDE); };
    glide(this.channel.gain, this.channelLevel());
    glide(this.panner.pan, settings.pan / 64);
    glide(this.out.gain, settings.master);
    glide(this.reverbGain.gain, settings.reverb * 8);
    glide(this.modulation.gain, (settings.modulation * 100) / 127);
    this.setPitch(GLIDE);
    this.switchReverb();
    if (pedalUp) for (const voice of this.voices) if (voice.pedalled) this.release(voice, now);
  }

  /** Cents away from the keys, for the slides of the song; the next note starts without it */
  setSlide(cents: number, glide = GLIDE): void {
    this.slide = cents;
    this.setPitch(Math.max(GLIDE, glide / 3));
  }

  private setPitch(glide: number): void {
    this.pitch.offset.setTargetAtTime(bendCents(this.settings.bend, this.settings.bendRange) + this.slide, this.context.currentTime, glide);
  }

  noteOn(key: number, velocity: number, at?: number): void {
    const { drums, quality, program } = this.settings;
    const timbre = drums ? drumOf(quality, key) : timbreOf(quality, program);
    if (!timbre || velocity <= 0) return;
    const t = Math.max(at ?? 0, this.context.currentTime);
    if (this.slide !== 0) {
      this.slide = 0;
      this.pitch.offset.cancelScheduledValues(t);
      this.pitch.offset.setValueAtTime(bendCents(this.settings.bend, this.settings.bendRange), t);
    }
    if (!drums) this.makeRoom(t);
    this.voices.push(this.play(key, velocity, timbre.map((o) => ({ ...DEFAULT_OPERATOR, ...o })), t, drums));
  }

  private play(key: number, velocity: number, operators: readonly Operator[], t: number, drum: boolean): Voice {
    const { context } = this;
    const { coarse, cents } = this.settings;
    const note = 440 * 2 ** ((key - 69 + coarse + cents / 100) / 12);
    const frequencies: number[] = [];
    const voice: Voice = { key, start: t, end: Infinity, held: !drum, drum, pedalled: false, parts: [] };
    for (const op of operators) {
      let target: AudioNode | AudioParam;
      let scale = 1;
      let base = note;
      if (op.g === 0) {
        target = this.channel;
        scale = (velocity * velocity) / 16384;
      } else if (op.g > 10) {
        target = voice.parts[op.g - 11].gain.gain;
        base = frequencies[op.g - 11];
      } else {
        const carrier = voice.parts[op.g - 1].source;
        base = frequencies[op.g - 1];
        const noise = 'playbackRate' in carrier;
        target = noise ? carrier.playbackRate : carrier.frequency;
        scale = noise ? base / 440 : base;
      }
      const frequency = base * op.t + op.f;
      frequencies.push(frequency);
      const source = this.source(op, frequency, t);
      this.modulation.connect(source.detune);
      this.pitch.connect(source.detune);
      const gain = context.createGain();
      source.connect(gain);
      if (target instanceof AudioParam) gain.connect(target);
      else gain.connect(target);
      const level = scale * op.v * (op.k ? 2 ** (((key - 60) / 12) * op.k) : 1);
      if (op.a) {
        gain.gain.value = 0;
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(level, t + op.a);
      } else {
        gain.gain.setValueAtTime(level, t);
      }
      approach(gain.gain, op.s * level, t + op.a + op.h, op.d);
      source.start(t);
      voice.parts.push({ source, gain, level, attackEnd: t + op.a, release: op.r });
    }
    if (drum) {
      voice.end = t + operators[0].d * RELEASE_RATIO;
      for (const { source } of voice.parts) source.stop(voice.end);
    }
    voice.parts[0].source.onended = () => { this.drop(voice); };
    return voice;
  }

  private source(op: Operator, frequency: number, t: number): OscillatorNode | AudioBufferSourceNode {
    if (op.w[0] === 'n') {
      const noise = this.context.createBufferSource();
      noise.buffer = op.w === 'n1' ? this.noises.n1 : this.noises.n0;
      noise.loop = true;
      noise.playbackRate.value = frequency / 440;
      if (op.p !== 1) approach(noise.playbackRate, (frequency / 440) * op.p, t, op.q);
      return noise;
    }
    const oscillator = this.context.createOscillator();
    oscillator.frequency.value = frequency;
    if (op.p !== 1) approach(oscillator.frequency, frequency * op.p, t, op.q);
    if (op.w[0] === 'w') oscillator.setPeriodicWave(this.wave);
    else oscillator.type = op.w as OscillatorType;
    return oscillator;
  }

  noteOff(key: number, at?: number): void {
    const t = Math.max(at ?? 0, this.context.currentTime);
    for (const voice of this.voices) {
      if (voice.key !== key || !voice.held || voice.start > t) continue;
      voice.held = false;
      if (this.settings.sustain) voice.pedalled = true;
      else this.release(voice, t);
    }
  }

  /** Ends every note, pedal or not, and takes back the ones sent ahead */
  allNotesOff(at?: number): void {
    const t = Math.max(at ?? 0, this.context.currentTime);
    for (const voice of [...this.voices]) {
      if (voice.start >= t && voice.start > this.context.currentTime) this.cut(voice, voice.start);
      else if (voice.held || voice.pedalled) this.release(voice, t);
    }
  }

  private release(voice: Voice, t: number): void {
    voice.held = false;
    voice.pedalled = false;
    for (const { source, gain, level, attackEnd, release } of voice.parts) {
      gain.gain.cancelScheduledValues(t);
      // Inside the attack the ramp was taken away with the rest: it ends here, at the level it had reached
      if (t < attackEnd) gain.gain.linearRampToValueAtTime((level * (t - voice.start)) / (attackEnd - voice.start), t);
      else if (t === attackEnd) gain.gain.setValueAtTime(level, t);
      approach(gain.gain, 0, t, release);
      source.stop(t + voice.parts[0].release * STOP_RATIO);
    }
    voice.end = t + voice.parts[0].release * RELEASE_RATIO;
  }

  /** At the limit a released voice goes first, else the oldest */
  private makeRoom(t: number): void {
    const sounding = this.voices.filter((v) => !v.drum && v.end > t);
    for (let over = sounding.length - this.settings.voices + 1; over > 0; over--) {
      const next = sounding.reduce((a, b) => (Number(b.held) - Number(a.held) || b.end - a.end || b.start - a.start) < 0 ? b : a);
      sounding.splice(sounding.indexOf(next), 1);
      this.cut(next, t);
    }
  }

  private cut(voice: Voice, t: number): void {
    voice.held = false;
    voice.pedalled = false;
    voice.end = t;
    for (const { source, gain } of voice.parts) {
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0, t, GLIDE);
      source.stop(voice.start >= t ? t : t + CUT);
    }
  }

  private drop(voice: Voice): void {
    this.voices = this.voices.filter((v) => v !== voice);
    for (const { source, gain } of voice.parts) {
      this.modulation.disconnect(source.detune);
      this.pitch.disconnect(source.detune);
      source.disconnect();
      gain.disconnect();
    }
  }

  dispose(): void {
    for (const voice of this.voices) {
      for (const { source, gain } of voice.parts) {
        source.onended = null;
        source.stop();
        source.disconnect();
        gain.disconnect();
      }
    }
    this.voices = [];
    this.lfo.stop();
    this.pitch.stop();
    for (const node of [this.lfo, this.pitch, this.modulation, this.channel, this.panner, this.out, this.convolver, this.reverbGain, this.compressor]) node.disconnect();
  }
}

/** Towards `value` from `at` on; a time constant of 0 is a jump */
function approach(param: AudioParam, value: number, at: number, constant: number): void {
  if (constant !== 0) param.setTargetAtTime(value, at, constant);
  else param.setValueAtTime(value, at);
}
