import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
// @ts-expect-error -- SamJs is a JavaScript library without types
import SamJs from './samjs';
import { useSpeechActivityStore } from '@/stores/useSpeechActivityStore';
import { SungLine, closeScale, type SungToken } from '@engine/speech/sungSyllables';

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
  /** One syllable a note. Missing in songs saved before it existed: there the words run on as one. */
  syllableMode?: boolean;
}

/** A sung syllable: the held vowel is the loop. At the key up `tail` follows from its sample `tailFrom`. */
interface SungBuffer { buffer: AudioBuffer; loop: [start: number, end: number] | null; tail: AudioBuffer | null; tailFrom: number }

const RATE = 22050;
/** The shortest loop of a held vowel, and how much of the wave is compared at its ends. */
const LOOP_SAMPLES = 440;
const MATCH_SAMPLES = 160;

/** The loop inside `from` to `to` whose ends fit best, so that it turns without a click. */
function bestLoop(wave: Float32Array, from: number, to: number): [number, number] | null {
  let best: [number, number] | null = null;
  let least = Infinity;
  for (let start = from; start + LOOP_SAMPLES + MATCH_SAMPLES < to; start += 32) {
    for (let end = start + LOOP_SAMPLES; end + MATCH_SAMPLES < to; end++) {
      let off = 0;
      for (let i = 0; i < MATCH_SAMPLES && off < least; i++) off += Math.abs(wave[start + i] - wave[end + i]);
      if (off < least) { least = off; best = [start, end]; }
    }
  }
  return best;
}

/** Time constant of the glide between two joined notes. */
const GLIDE_SEC = 0.06;
const FADE_SEC = 0.05;
/** One source goes over into the next in this time, without a click. */
const CROSS_SEC = 0.008;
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
  private readonly _live = new Map<AudioBufferSourceNode, { fade: GainNode; outAt: number }>();
  /** The syllable of the newest source, null for words and vowels. */
  private _sung: SungBuffer | null = null;
  private _isPlaying = false;
  private _startedAt = 0;
  /** The rate of the newest note, the rate it glides from, and from when. */
  private _rate = 1;
  private _rateFrom = 1;
  private _rateAt = 0;
  private _level = 1;
  /** Gain of the whole voice. `output` holds the instrument volume, so it cannot stand there. */
  protected readonly voiceGain: number = 1;
  /** Up to here a new key carries the sound on. */
  private _endsAt = Infinity;

  /** The newest key: the one voice sings its pitch and ends with it. */
  private _key = -1;
  private _fadeTimer: ReturnType<typeof setTimeout> | undefined;
  private _renderTimer: ReturnType<typeof setTimeout> | undefined;
  private _readyPromise: Promise<void>;
  private _readyResolve!: () => void;

  private readonly _line = new SungLine();
  private readonly _sungBuffers = new Map<string, SungBuffer | null>();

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

  private get _singsSyllables(): boolean {
    return this._sings && !!this._config.syllableMode && !this._config.vowelSequence?.length;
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
      const buffer = this.audioContext.createBuffer(1, samples.length, RATE);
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

  /** The closing sounds behind the end of the held vowel, said fast enough to be over before the next note. */
  private _sayClose(held: string, close: string, options: SamOptions): Pick<SungBuffer, 'tail' | 'tailFrom'> {
    const say = (speed: number): Pick<SungBuffer, 'tail' | 'tailFrom'> => ({
      tail: this._say(held + close, { ...options, speed }), tailFrom: this._say(held, { ...options, speed })?.length ?? 0,
    });
    const said = say(options.speed);
    const scale = closeScale(((said.tail?.length ?? 0) - said.tailFrom) / RATE * 1000);
    return scale < 1 ? say(Math.max(1, Math.floor(options.speed * scale))) : said;
  }

  /** A syllable with its vowel said twice: where the two meet the sound is steady, and there it loops. */
  private _saySyllable(tokens: SungToken[], close: SungToken[]): SungBuffer | null {
    const options = { ...this.samOptions(this._config), singmode: true, phonetic: true };
    const spell = (list: SungToken[]): string => list.map(({ code }) => code.replace('*', '')).join('');
    const held = tokens.slice(-1);
    const key = JSON.stringify([spell(tokens), spell(close), options]);
    const known = this._sungBuffers.get(key);
    if (known !== undefined) return known;
    const vowel = /^[AEIOU]/.test(held[0].code);
    const once = this._say(spell(tokens), options);
    const twice = vowel ? this._say(spell([...tokens, ...held]), options) : null;
    let sung: SungBuffer | null = null;
    if (once && twice) {
      const length = twice.length - once.length;
      const from = Math.max(0, twice.length - Math.round(1.5 * length));
      const loop = bestLoop(twice.getChannelData(0), from, Math.min(twice.length, from + length));
      if (loop) {
        const tail = close.length > 0 ? this._sayClose(spell(held), spell(close), options) : { tail: null, tailFrom: 0 };
        sung = { buffer: twice, loop, ...tail };
      }
    }
    const whole = sung ? null : this._say(spell([...tokens, ...close]), options);
    if (whole) sung = { buffer: whole, loop: null, tail: null, tailFrom: 0 };
    this._sungBuffers.set(key, sung);
    return sung;
  }

  /** The key sings the next syllable. False when the text has none. */
  private _singSyllable(at: number, rate: number, velocity: number): boolean {
    const strike = this._line.strike(this._config.text, at);
    if (!strike) return false;
    const sounds = strike.joined && this._isPlaying && at < this._endsAt;
    if (strike.carry && sounds) {
      this._strike(at, velocity);
      this._glideTo(rate, at);
      return true;
    }
    const sung = this._saySyllable(strike.tokens, strike.close ?? []);
    if (!sung) return false;
    const from = sounds ? this._rateOn(at) : rate;
    this._vowel = null;
    this._strike(at, velocity);
    this._startSource(sung.buffer, at, from, sung.loop !== null, sung);
    if (sounds) this._glideTo(rate, at);
    return true;
  }

  private async _render(): Promise<void> {
    const words = this._say(this._config.text, this.samOptions(this._config));
    if (!words) return;
    this._buffer = words;
    this._readyResolve();
    if (this._isPlaying && this._sings && !this._singsSyllables && this._endsAt === Infinity) {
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

  /** What sounds goes out at `at`, and what waits for a later time never starts. */
  private _fadeOut(at: number, seconds = CROSS_SEC): void {
    for (const [source, voice] of this._live) {
      if (voice.outAt <= at) continue; // fades already
      voice.outAt = at;
      const { gain } = voice.fade;
      gain.cancelScheduledValues(at);
      gain.setValueAtTime(1, at);
      gain.linearRampToValueAtTime(0, at + seconds);
      try { source.stop(at + seconds); } catch { /* already stopped */ }
    }
  }

  /** The last source sounds until this one starts. */
  private _startSource(buffer: AudioBuffer, at: number, rate: number, loop: boolean, sung: SungBuffer | null = null, offset = 0): void {
    this._fadeOut(at);
    const source = this.audioContext.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    if (loop && sung?.loop) [source.loopStart, source.loopEnd] = sung.loop.map((sample) => sample / RATE);
    source.playbackRate.value = rate;
    const fade = this.audioContext.createGain();
    source.connect(fade);
    fade.connect(this._playerGain);
    source.onended = () => this._ended(source);
    source.start(at, offset);
    if (offset > 0) {
      fade.gain.setValueAtTime(0, at);
      fade.gain.linearRampToValueAtTime(1, at + CROSS_SEC);
    }
    this._live.set(source, { fade, outAt: Infinity });
    this._sung = sung;
    this._source = source;
    this._isPlaying = true;
    this._startedAt = this._rateAt = at;
    this._rate = this._rateFrom = rate;
    useSpeechActivityStore.getState().speechStart();
  }

  private _ended(source: AudioBufferSourceNode): void {
    const voice = this._live.get(source);
    if (!voice) return;
    this._live.delete(source);
    source.disconnect();
    voice.fade.disconnect();
    useSpeechActivityStore.getState().speechStop();
    if (this._source !== source) return;
    this._source = null;
    this._isPlaying = false;
  }

  /** Silent at once, notes that wait for their time included. */
  private _stopSource(): void {
    clearTimeout(this._fadeTimer);
    for (const source of [...this._live.keys()]) {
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
    if (this._source && !this._singsSyllables) this._source.loop = is.singmode && (this._vowel === null || !!vowelLoopSingle);

    if (this._config.text !== old.text || (Object.keys(is) as Array<keyof SamOptions>).some((k) => is[k] !== was[k])) {
      this._sungBuffers.clear();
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

    if (this._singsSyllables && this._singSyllable(at, rate, velocity)) return;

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
    this._level = velocity * this.voiceGain;
    this._playerGain.gain.setValueAtTime(this._level, at);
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
    if (this._singsSyllables && this._line.release(at)) {
      const sung = this._sung;
      if (!sung?.loop) return; // said to its end
      // A syllable that has not reached its vowel is sung up to it first
      const from = Math.max(at, this._startedAt + sung.loop[0] / RATE / this._rate);
      if (sung.tail) this._startSource(sung.tail, from, this._rateOn(from), false, null, sung.tailFrom / RATE);
      else this._fadeOut(from, FADE_SEC);
      this._sung = null;
      return;
    }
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
    this._line.rewind();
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
