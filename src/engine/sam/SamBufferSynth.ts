import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
// @ts-expect-error -- SamJs is a JavaScript library without types
import SamJs from './samjs';
import { useSpeechActivityStore } from '@/stores/useSpeechActivityStore';

/** What the vendored SamJs renders with. */
export interface SamOptions {
  pitch: number;
  speed: number;
  mouth: number;
  throat: number;
  singmode: boolean;
  phonetic: boolean;
}

interface SungConfig {
  text: string;
  vowelSequence?: string[];
  vowelLoopSingle?: boolean;
}

/** Time constant of the glide between two joined notes. */
const GLIDE_SEC = 0.06;
const FADE_SEC = 0.05;
/** How long the words wait after a key up for the next key. */
const CARRY_ON_SEC = 0.08;

/**
 * The voice of Sam and of V2 Speech on SAM: a buffer rendered by SamJs, played at the rate of the note.
 * The tracker hands notes over before they sound, so every change of pitch, level and source is set at the time
 * of the note; until then the last note sounds on.
 */
export abstract class SamBufferSynth<C extends SungConfig> implements DevilboxSynth {
  abstract readonly name: string;
  public readonly output: GainNode;

  private audioContext: AudioContext;
  private _playerGain: GainNode;
  protected _config: C;
  private _buffer: AudioBuffer | null = null;
  /** A key waiting for its render: a release waits behind it. Cleared before that release runs. */
  private _attack: Promise<void> | null = null;

  /** The newest source, and every source that sounds or waits for its time. */
  private _source: AudioBufferSourceNode | null = null;
  private readonly _live = new Set<AudioBufferSourceNode>();
  private _isPlaying = false;
  private _startedAt = 0;
  /** The rate of the newest note, the rate it glides from, and from when. */
  private _rate = 1;
  private _rateFrom = 1;
  private _rateAt = 0;
  private _level = 1;
  /** Up to here a new key carries the sound on. */
  private _endsAt = Infinity;

  /** The newest key: the one voice sings its pitch and ends with it. */
  private _key = -1;
  private _fadeTimer: ReturnType<typeof setTimeout> | undefined;
  private _renderTimer: ReturnType<typeof setTimeout> | undefined;
  private _readyPromise: Promise<void>;
  private _readyResolve!: () => void;

  private _vowelIndex = 0;
  /** The vowel that sounds, null for the words. */
  private _vowel: string | null = null;

  constructor(config: C) {
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();
    this._playerGain = this.audioContext.createGain();
    this._playerGain.connect(this.output);
    this._config = config;
    this._readyPromise = new Promise<void>((resolve) => { this._readyResolve = resolve; });
    void this._render();
  }

  /** The SamJs settings of a config. Called while the object is built: it may use nothing but `config`. */
  protected abstract samOptions(config: C): SamOptions;

  private get _sings(): boolean {
    return this.samOptions(this._config).singmode;
  }

  public ready(): Promise<void> {
    return this._readyPromise;
  }

  public ensureInitialized(): Promise<void> {
    return this._readyPromise;
  }

  private _say(text: string, options: SamOptions): AudioBuffer | null {
    try {
      const samples: Float32Array | false = new SamJs(options).buf32(text, options.phonetic);
      if (!samples) return null;
      const buffer = this.audioContext.createBuffer(1, samples.length, 22050);
      buffer.getChannelData(0).set(samples);
      return buffer;
    } catch (e) {
      console.error(`[${this.name}] Render failed:`, e);
      return null;
    }
  }

  private _sayVowel(code: string): AudioBuffer | null {
    return this._say(code, { ...this.samOptions(this._config), singmode: true, phonetic: true });
  }

  private async _render(): Promise<void> {
    const words = this._say(this._config.text, this.samOptions(this._config));
    if (!words) return;
    this._buffer = words;
    this._readyResolve();
    if (this._isPlaying && this._sings && this._endsAt === Infinity) {
      const held = this._vowel === null ? words : this._sayVowel(this._vowel);
      if (held) this._replaceHeld(held);
    }
  }

  /** The held note goes on with a new sound, at the pitch it has now and with the glide still to come. */
  private _replaceHeld(buffer: AudioBuffer): void {
    if (!this._source) return;
    const { _rate: rate, _rateAt: rateAt } = this;
    const at = Math.max(this.audioContext.currentTime, this._startedAt);
    this._startSource(buffer, at, this._rateOn(at), this._source.loop);
    this._glideTo(rate, Math.max(at, rateAt));
  }

  /** The last source sounds until this one starts. */
  private _startSource(buffer: AudioBuffer, at: number, rate: number, loop: boolean): void {
    try { this._source?.stop(at); } catch { /* already stopped */ }
    const source = this.audioContext.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    source.playbackRate.value = rate;
    source.connect(this._playerGain);
    source.onended = () => this._ended(source);
    source.start(at, 0);
    this._live.add(source);
    this._source = source;
    this._isPlaying = true;
    this._startedAt = this._rateAt = at;
    this._rate = this._rateFrom = rate;
    useSpeechActivityStore.getState().speechStart();
  }

  private _ended(source: AudioBufferSourceNode): void {
    if (!this._live.delete(source)) return;
    source.disconnect();
    useSpeechActivityStore.getState().speechStop();
    if (this._source !== source) return;
    this._source = null;
    this._isPlaying = false;
  }

  /** Silent at once, notes that wait for their time included. */
  private _stopSource(): void {
    clearTimeout(this._fadeTimer);
    for (const source of [...this._live]) {
      try { source.stop(); } catch { /* already stopped */ }
      this._ended(source);
    }
  }

  /** The rate at a time, before, in or after the glide. */
  private _rateOn(time: number): number {
    if (time <= this._rateAt) return this._rateFrom;
    return this._rate + (this._rateFrom - this._rate) * Math.exp((this._rateAt - time) / GLIDE_SEC);
  }

  private _glideTo(rate: number, at: number): void {
    const from = this._rateOn(at);
    const param = this._source?.playbackRate;
    param?.cancelScheduledValues(at);
    // Without a value at `at`, node-web-audio-api runs a glide of the future backwards from now
    param?.setValueAtTime(from, at);
    param?.setTargetAtTime(rate, at, GLIDE_SEC);
    this._rateFrom = from;
    this._rate = rate;
    this._rateAt = at;
  }

  public applyConfig(config: Partial<C>): void {
    const old = this._config;
    this._config = { ...old, ...config };
    const { vowelSequence, vowelLoopSingle } = this._config;

    const before = old.vowelSequence ?? [], after = vowelSequence ?? [];
    if (after.length !== before.length || after.some((v, i) => v !== before[i])) this._vowelIndex = 0;

    const was = this.samOptions(old), is = this.samOptions(this._config);
    if (this._source) this._source.loop = is.singmode && (this._vowel === null || !!vowelLoopSingle);

    if (this._config.text !== old.text || (Object.keys(is) as Array<keyof SamOptions>).some((k) => is[k] !== was[k])) {
      clearTimeout(this._renderTimer);
      this._renderTimer = setTimeout(() => void this._render(), 50);
    }
  }

  public triggerAttack(note: string | number, time?: number, velocity: number = 1): void {
    const midi = typeof note === 'string' ? noteToMidi(note) : note;
    this._key = midi;
    clearTimeout(this._fadeTimer); // the last key's fade must not stop this one
    const now = this.audioContext.currentTime;
    const at = Math.max(time ?? now, now);
    const rate = Math.pow(2, (midi - 48) / 12);
    const vowels = this._config.vowelSequence ?? [];

    if (this._sings && vowels.length > 0) {
      const code = vowels[this._vowelIndex++ % vowels.length];
      const buffer = this._sayVowel(code);
      if (!buffer) return;
      this._vowel = code;
      this._strike(at, velocity);
      this._startSource(buffer, at, rate, !!this._config.vowelLoopSingle);
      return;
    }

    if (!this._buffer) {
      this._attack = this._render().then(() => {
        if (this._buffer) this.triggerAttack(note, undefined, velocity);
      }).finally(() => { this._attack = null; });
      return;
    }

    const wordsRun = this._isPlaying && this._vowel === null && at < this._endsAt;
    this._vowel = null;
    this._strike(at, velocity);
    if (!this._sings) this._startSource(this._buffer, at, 1, false);
    else if (wordsRun) this._glideTo(rate, at);
    else this._startSource(this._buffer, at, rate, true);
  }

  /** Takes back the fade of the last key from `at` on. */
  private _strike(at: number, velocity: number): void {
    this._playerGain.gain.cancelScheduledValues(at);
    this._playerGain.gain.setValueAtTime(velocity, at);
    this._level = velocity;
    this._endsAt = Infinity;
  }

  public triggerAttackRelease(note: string | number, _duration: number | string, time?: number, velocity: number = 1): void {
    this.triggerAttack(note, time, velocity);
    // One-shot playback: ignore duration, let buffer play to completion
  }

  public releaseNote(note: string | number, time?: number): void {
    if ((typeof note === 'string' ? noteToMidi(note) : note) === this._key) this.triggerRelease(time);
  }

  public triggerRelease(time?: number): void {
    if (this._attack) { releaseAfterAttack(this._attack, () => this.triggerRelease(time)); return; }
    // Spoken words run to their end
    if (!this._sings || !this._isPlaying) return;
    const now = this.audioContext.currentTime;
    const at = Math.max(time ?? now, now);
    if (this._endsAt <= at + CARRY_ON_SEC) return; // fades already
    this._endsAt = at + CARRY_ON_SEC;
    const { gain } = this._playerGain;
    gain.cancelScheduledValues(at);
    gain.setValueAtTime(this._level, at);
    gain.linearRampToValueAtTime(0, at + FADE_SEC);
    clearTimeout(this._fadeTimer);
    this._fadeTimer = setTimeout(() => this._stopSource(), (this._endsAt - now) * 1000);
  }

  /** Release all / stop playback (panic button, song stop, etc.) */
  public releaseAll(): void {
    if (this._attack) releaseAfterAttack(this._attack, () => this._stopSource());
    this._stopSource();
  }

  public dispose(): void {
    clearTimeout(this._renderTimer);
    this._stopSource();
    this._playerGain.disconnect();
    this.output.disconnect();
  }
}
