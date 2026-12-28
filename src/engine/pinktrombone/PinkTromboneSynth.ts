import type { DevilboxSynth } from '@/types/synth';
import { endWorklet } from '@engine/audio/endWorklet';
import { wakeMaster } from '@engine/audio/masterIdle';
import { addWorkletModuleOnce } from '@engine/audio/loadOnce';
import { RetryableStart } from '@engine/wasm/RetryableStart';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { STOP_MS, SungLine, startsWithStop } from '@engine/speech/sungSyllables';
import { denormalize, soundsOf, speechSounds } from './PhonemeMap';
import { useSpeechActivityStore } from '@/stores/useSpeechActivityStore';
import { afterVoiceSetup } from '@engine/wasm/afterVoiceSetup';

export interface PinkTromboneConfig {
  tenseness: number;       // 0-1: breathy (0) → harsh (1)
  tongueIndex: number;     // 0-1 normalized → 12-40 actual (back → front)
  tongueDiameter: number;  // 0-1 normalized → 2.05-3.5 actual (open → closed)
  lipDiameter: number;     // 0-1 normalized → 0-1.5 actual (closed → open)
  velum: number;           // 0-1 normalized → 0.01-0.4 actual (closed → nasal)
  constrictionIndex: number; // 0-1 normalized → 1-43 actual (back → front)
  constrictionDiameter: number; // 0-1 normalized → 0-3 actual (tight → open)
  vibratoAmount: number;   // 0-1 normalized → 0-0.05 actual
  preset: string;          // current vowel preset name
  text: string;            // a note says this text; empty: a note sings the vowel
  singMode: boolean;       // on: the words follow the played notes; off: a note speaks them once
  syllableMode?: boolean;  // with singMode: one syllable a note. Missing in songs saved before it existed
  speed: number;           // 0-1: speech speed (0=slow, 1=fast)
  speechPitch: number;     // 0-1: MIDI note for TTS (0=deep bass, 0.5=baritone, 1=soprano)
}

// Vowel presets: tongue/lip positions from phonetics
export const PINK_TROMBONE_PRESETS: Record<string, Partial<PinkTromboneConfig>> = {
  'Default': { tongueIndex: 0.15, tongueDiameter: 0.26, lipDiameter: 0.6, velum: 0, constrictionDiameter: 1, tenseness: 0.6 },
  'AH':      { tongueIndex: 0.21, tongueDiameter: 0.52, lipDiameter: 0.6, velum: 0, constrictionDiameter: 1, tenseness: 0.6 },
  'EE':      { tongueIndex: 0.71, tongueDiameter: 0.1,  lipDiameter: 0.47, velum: 0, constrictionDiameter: 1, tenseness: 0.7 },
  'OH':      { tongueIndex: 0.07, tongueDiameter: 0.66, lipDiameter: 0.33, velum: 0, constrictionDiameter: 1, tenseness: 0.6 },
  'OO':      { tongueIndex: 0.07, tongueDiameter: 0.1,  lipDiameter: 0.2, velum: 0, constrictionDiameter: 1, tenseness: 0.6 },
  'AE':      { tongueIndex: 0.36, tongueDiameter: 0.79, lipDiameter: 0.67, velum: 0, constrictionDiameter: 1, tenseness: 0.7 },
  'ER':      { tongueIndex: 0.29, tongueDiameter: 0.38, lipDiameter: 0.4, velum: 0, constrictionDiameter: 1, tenseness: 0.5 },
  'Whisper': { tongueIndex: 0.29, tongueDiameter: 0.52, lipDiameter: 0.53, velum: 0, constrictionDiameter: 1, tenseness: 0.1, speechPitch: 0.35 },
  'Nasal':   { tongueIndex: 0.29, tongueDiameter: 0.38, lipDiameter: 0.4, velum: 0.8, constrictionDiameter: 1, tenseness: 0.6, speechPitch: 0.35 },
  'Choir':   { tongueIndex: 0.21, tongueDiameter: 0.45, lipDiameter: 0.5, velum: 0.15, constrictionDiameter: 1, tenseness: 0.55, speechPitch: 0.5 },
  // ── Evil Robots ──
  'Terminator': { tongueIndex: 0.35, tongueDiameter: 0.20, lipDiameter: 0.15, velum: 0, constrictionIndex: 0.4, constrictionDiameter: 0.25, tenseness: 1.0, vibratoAmount: 0, speechPitch: 0.05 },
  'HAL 9000':   { tongueIndex: 0.30, tongueDiameter: 0.35, lipDiameter: 0.30, velum: 0.05, constrictionDiameter: 0.6, tenseness: 0.85, vibratoAmount: 0, speechPitch: 0.15, speed: 0.3 },
  'Dalek':      { tongueIndex: 0.50, tongueDiameter: 0.10, lipDiameter: 0.10, velum: 0, constrictionIndex: 0.6, constrictionDiameter: 0.1, tenseness: 1.0, vibratoAmount: 0.4, speechPitch: 0.2 },
  'GLaDOS':     { tongueIndex: 0.55, tongueDiameter: 0.18, lipDiameter: 0.25, velum: 0, constrictionDiameter: 0.35, tenseness: 0.92, vibratoAmount: 0.02, speechPitch: 0.55 },
  'Skynet':     { tongueIndex: 0.40, tongueDiameter: 0.12, lipDiameter: 0.12, velum: 0.1, constrictionIndex: 0.3, constrictionDiameter: 0.15, tenseness: 1.0, vibratoAmount: 0, speechPitch: 0.0 },
  'Cylon':      { tongueIndex: 0.45, tongueDiameter: 0.28, lipDiameter: 0.20, velum: 0.2, constrictionDiameter: 0.3, tenseness: 0.95, vibratoAmount: 0.15, speechPitch: 0.1 },
  'Replicant':  { tongueIndex: 0.25, tongueDiameter: 0.40, lipDiameter: 0.35, velum: 0, constrictionDiameter: 0.5, tenseness: 0.75, vibratoAmount: 0, speechPitch: 0.25 },
  // ── Monsters ──
  'Demon':      { tongueIndex: 0.10, tongueDiameter: 0.85, lipDiameter: 0.20, velum: 0.3, constrictionDiameter: 0.4, tenseness: 0.05, vibratoAmount: 0.3, speechPitch: 0.0 },
  'Growl':      { tongueIndex: 0.14, tongueDiameter: 0.9, lipDiameter: 0.35, velum: 0.1, constrictionDiameter: 0.5, tenseness: 0.05, speechPitch: 0.02 },
  'Darth':      { tongueIndex: 0.10, tongueDiameter: 0.7, lipDiameter: 0.25, velum: 0.3, constrictionDiameter: 0.8, tenseness: 0.15, speechPitch: 0.08 },
  'Alien':      { tongueIndex: 0.9, tongueDiameter: 0.05, lipDiameter: 0.1, velum: 0.6, constrictionDiameter: 0.15, tenseness: 0.8, speechPitch: 0.7 },
  'Siren':      { tongueIndex: 0.5, tongueDiameter: 0.1, lipDiameter: 0.8, velum: 0, constrictionDiameter: 1, tenseness: 0.85, vibratoAmount: 0.8, speechPitch: 0.6 },
};

export const DEFAULT_PINK_TROMBONE: PinkTromboneConfig = {
  tenseness: 0.6,
  tongueIndex: 0.15,
  tongueDiameter: 0.26,
  lipDiameter: 0.6,
  velum: 0,
  constrictionIndex: 0.57,
  constrictionDiameter: 1,
  vibratoAmount: 0.1,
  preset: 'Default',
  text: '',
  singMode: true,
  speed: 0.5,
  speechPitch: 0.3,  // baritone by default
};

export class PinkTromboneSynth implements DevilboxSynth {
  public readonly name: string = 'PinkTromboneSynth';
  public readonly output: GainNode;

  /** Last created instance — used by controls to trigger speech */
  private static _activeInstance: PinkTromboneSynth | null = null;
  public static getActiveInstance(): PinkTromboneSynth | null { return PinkTromboneSynth._activeInstance; }

  private audioContext: AudioContext;
  private _workletNode: AudioWorkletNode | null = null;
  private _config: PinkTromboneConfig;
  private readonly start = new RetryableStart(() => this._initWorklet(), () => {
    endWorklet(this._workletNode);
    this._workletNode = null;
  });
  private _disposed = false;
  private _isSpeaking = false;
  /** The place in the sung text, and the key that sings it. */
  private _line?: SungLine;
  private _sungKey: number | null = null;

  constructor(config?: Partial<PinkTromboneConfig>) {
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();
    this._config = { ...DEFAULT_PINK_TROMBONE, ...config };

    PinkTromboneSynth._activeInstance = this;

    this.start.begin();
  }

  private async _initWorklet(): Promise<void> {
    await addWorkletModuleOnce(this.audioContext, `${import.meta.env.BASE_URL || '/'}pinktrombone/PinkTrombone.worklet.js`);
    if (this._disposed) return;

    this._workletNode = new AudioWorkletNode(this.audioContext, 'pink-trombone-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });

    this._workletNode.port.onmessage = (e) => {
      if (e.data.type === 'ready') {
        this.start.done();
        this._applyAllParams();
      } else if (e.data.type === 'speaking' && !this._disposed) {
        this._setSpeaking(e.data.on);
      }
    };

    this._workletNode.connect(this.output);
  }

  public async ready(): Promise<void> {
    return this.start.ready();
  }

  public async ensureInitialized(): Promise<void> {
    return this.start.ready();
  }

  private _applyAllParams(): void {
    if (!this._workletNode) return;
    const params: Record<string, number> = {};
    for (const [key, value] of Object.entries(this._config)) {
      if (key === 'preset' || key === 'text' || key === 'speed' || key === 'speechPitch' || typeof value !== 'number') continue;
      const d = denormalize(key, value);
      params[d.key] = d.value;
    }
    this._workletNode.port.postMessage({ type: 'params', params });
  }

  /** The mouth of the VJ head moves while words sound. */
  private _setSpeaking(on: boolean): void {
    if (on === this._isSpeaking) return;
    this._isSpeaking = on;
    const { speechStart, speechStop } = useSpeechActivityStore.getState();
    if (on) speechStart(); else speechStop();
  }

  /** Sends the words to the voice. False when the text has nothing to say. */
  private _say(text: string | undefined, key: number, velocity: number, sing: boolean, time?: number): boolean {
    const frames = speechSounds(text ?? '', this._config.speed);
    if (frames.length === 0) return false;
    // Spoken words sound at the pitch knob: 0-1 is MIDI 30-72 (deep bass to soprano)
    const note = sing ? key : Math.round(30 + this._config.speechPitch * 42);
    this._workletNode?.port.postMessage({ type: 'speak', note, key, velocity, time, sing, frames });
    return true;
  }

  /** The key sings the next syllable. False when that is off or the text has none. */
  private _sing(note: number, velocity: number, time?: number): boolean {
    if (!this._config.singMode || !this._config.syllableMode) return false;
    this._line ??= new SungLine();
    const strike = this._line.strike(this._config.text, time ?? this.audioContext.currentTime);
    if (!strike) return false;
    this._sungKey = note;
    const { speed } = this._config;
    // The sound before the closing silence is the held one
    const holdAt = soundsOf(strike.tokens, speed).length - 2;
    const frames = soundsOf([...strike.tokens, ...(strike.close ?? [])], speed);
    if (startsWithStop(strike.tokens)) frames[0].seconds = STOP_MS / 1000;
    this._workletNode?.port.postMessage({
      type: 'speak', note, key: note, velocity, time, sing: true, frames, holdAt, goesOn: strike.close === null,
    });
    return true;
  }

  /** The newest key ends its syllable. */
  private _keyUp(note: number | null, time?: number): void {
    if (this._sungKey === null || (note !== null && note !== this._sungKey)) return;
    this._sungKey = null;
    this._line?.release(time ?? this.audioContext.currentTime);
  }

  /** Speak a text once at the speech pitch (the Speak button) */
  public async speak(text: string): Promise<void> {
    if (!text.trim()) return;
    wakeMaster(); // the Speak button keys no note: in a silent app the master is out of the graph
    this.whenStarted(() => this._say(text, -1, 0.8, false));
  }

  /** Stop speech playback */
  public stopSpeech(): void {
    this.releaseAll();
  }

  /** Whether speech is currently playing */
  public get isSpeaking(): boolean {
    return this._isSpeaking;
  }

  public applyConfig(config: Partial<PinkTromboneConfig>): void {
    // Apply preset values first if preset changed
    if (config.preset && config.preset !== this._config.preset) {
      const presetValues = PINK_TROMBONE_PRESETS[config.preset];
      if (presetValues) {
        this._config = { ...this._config, ...presetValues, preset: config.preset };
      }
    }

    // Apply individual overrides
    const { preset: _, ...numericConfig } = config;
    this._config = { ...this._config, ...numericConfig };
    if (config.preset) this._config.preset = config.preset;

    this._applyAllParams();
  }

  public set(param: string, value: number): void {
    if (param in this._config && param !== 'preset') {
      (this._config as unknown as Record<string, number | string>)[param] = value;
      if (this._workletNode) {
        const d = denormalize(param, value);
        this._workletNode.port.postMessage({ type: 'param', key: d.key, value: d.value });
      }
    }
  }

  public get(param: string): number | undefined {
    const val = (this._config as unknown as Record<string, number | string>)[param];
    return typeof val === 'number' ? val : undefined;
  }

  /** Runs a key's action now, or in order once the engine has started. */
  private whenStarted(action: () => void): void {
    if (this.start.isDone) action();
    else afterVoiceSetup(this.start.ready(), () => !this._disposed, action);
  }

  public triggerAttack(note: string | number, time?: number, velocity: number = 1): void {
    this.whenStarted(() => this.attack(note, time, velocity));
  }

  private attack(note: string | number, time: number | undefined, velocity: number): void {
    if (!this._workletNode) return;
    const midi = typeof note === 'string' ? noteToMidi(note) : note;
    if (this._sing(midi, velocity, time)) return;
    if (this._say(this._config.text, midi, velocity, this._config.singMode, time)) return;
    // Scale tenseness with velocity for expressive playing
    const tenseness = this._config.tenseness * (0.5 + 0.5 * velocity);
    this._workletNode.port.postMessage({
      type: 'noteOn',
      note: midi,
      velocity,
      time,
    });
    // Update tenseness based on velocity
    if (this._workletNode) {
      const d = denormalize('tenseness', tenseness);
      this._workletNode.port.postMessage({ type: 'param', key: d.key, value: d.value });
    }
  }

  public releaseNote(note: string | number, time?: number): void {
    const midi = typeof note === 'string' ? noteToMidi(note) : note;
    this.whenStarted(() => {
      this._keyUp(midi, time);
      this._workletNode?.port.postMessage({ type: 'noteOff', note: midi, time });
    });
  }

  public triggerRelease(time?: number): void {
    // Engine calls triggerRelease(time) with no note — release all voices. Spoken words run to their end
    this.whenStarted(() => {
      this._keyUp(null, time);
      this._workletNode?.port.postMessage({ type: 'allNotesOff', time, keyUp: true });
    });
  }

  public triggerAttackRelease(note: string | number, _duration: number | string, _time?: number, velocity: number = 1): void {
    this.triggerAttack(note, _time, velocity);
    // Let note ring until explicit release
  }

  public releaseAll(): void {
    this.whenStarted(() => {
      this._sungKey = null;
      this._line?.rewind();
      this._workletNode?.port.postMessage({ type: 'allNotesOff' });
    });
  }

  public dispose(): void {
    this._disposed = true;
    this.start.stop();
    if (PinkTromboneSynth._activeInstance === this) PinkTromboneSynth._activeInstance = null;
    this._setSpeaking(false);
    if (this._workletNode) {
      this._workletNode.port.postMessage({ type: 'allNotesOff' });
      endWorklet(this._workletNode);
      this._workletNode = null;
    }
    this.output.disconnect();
  }
}
