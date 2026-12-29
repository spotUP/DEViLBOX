/**
 * DECtalk in Sing: each key plays a render of its syllable, its vowel or the words on the key's own pitch, made by
 * DECtalk's phoneme mode (sungPhonemes.ts). The vowel loops until the key up, and the closing sounds follow it.
 * The renders come from a worker, so a key may wait for its sound: keys and key ups wait behind each other in their order,
 * and `warm` renders the notes of a song before it plays.
 * The tracker hands notes over before they sound, so every change is set at the time of the note.
 */
import { CARRY_ON_SEC, CROSS_SEC, FADE_SEC, GLIDE_SEC, bestLoop, type LoopSearch } from '@engine/speech/heldLoop';
import { SungLine, textSyllables, type SungToken, type TextSyllable } from '@engine/speech/sungSyllables';
import { useSpeechActivityStore } from '@/stores/useSpeechActivityStore';
import { CLOSE_FROM_SEC, DECTALK_RATE, HELD_MS, closeText, sungNote, syllableText, wordsText } from './sungPhonemes';

export interface SingerConfig {
  text: string;
  voice: number;
  rate: number;
  pitch: number;
  volume: number;
  singMode: boolean;
  syllableMode: boolean;
  vowelSequence: string[];
  vowelLoopSingle: boolean;
}

/** Times in seconds of the render. */
interface Sung {
  buffer: AudioBuffer;
  startAt: number;
  /** The vowel is reached here, and turns in `loop`. */
  heldFrom: number | null;
  loop: [start: number, end: number] | null;
  tail: AudioBuffer | null;
}
interface Request { key: string; make: () => Promise<Sung>; }
type Kind = 'syllable' | 'vowel' | 'words';

/** Two turns of DECtalk's own vibrato (0.17 s) at least, compared over 40 ms: the loop keeps the vibrato going. */
const LOOP_SEARCH: LoopSearch = { least: Math.round(0.34 * DECTALK_RATE), match: Math.round(0.04 * DECTALK_RATE), step: 256 };
/** The vowel is steady this long after its start, and until this long before its end. */
const SETTLED_SEC = 0.2, BEFORE_END_SEC = 0.1;
/** Renders kept, the longest unused goes first: about 0.25 MB each at 48 kHz. */
const KEPT = 200;

/** The words without DECtalk's commands: "[:np][:rate 100] Daisy" sings "Daisy". */
const wordsOnly = (text: string): string => text.replace(/\[[^\]]*\]/g, ' ').trim();

/** The samples of the 16-bit mono wave file the worker answers with. */
function samplesOf(wav: Uint8Array): Float32Array {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const samples = new Float32Array(Math.max(0, (wav.byteLength - 44) >> 1));
  for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(44 + 2 * i, true) / 32768;
  return samples;
}

/** Where the sound starts, a little before it is heard. */
function firstSound(samples: Float32Array): number {
  const loudest = samples.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  const first = samples.findIndex((v) => Math.abs(v) > 0.01 * loudest);
  return Math.max(0, first / DECTALK_RATE - 0.002);
}

export class DECtalkSinger {
  public readonly output: GainNode;
  private readonly context: AudioContext;
  private readonly say: (text: string, voice: number, rate: number) => Promise<Uint8Array>;
  private config: SingerConfig;

  private readonly line = new SungLine();
  private vowelIndex = 0;
  private sungText: { text: string; words: string; syllables: TextSyllable[] } | null = null;
  private readonly sounds = new Map<string, Promise<Sung>>();
  private readonly ready = new Map<string, Sung>();

  /** Keys that wait for a render, and those behind them. Null: a key sounds at once. */
  private waiting: Promise<void> | null = null;
  /** Counts the stops: what waited before one never sounds. */
  private stops = 0;

  /** The newest source, and every source that sounds or waits for its time. */
  private source: AudioBufferSourceNode | null = null;
  private readonly live = new Map<AudioBufferSourceNode, { fade: GainNode; outAt: number }>();
  private sung: Sung | null = null;
  private kind: Kind | null = null;
  private startedAt = 0;
  /** What the newest key plays at, what it glides from, and from when. */
  private playing = 1;
  private playingFrom = 1;
  private playingAt = 0;
  private velocity = 1;
  /** Up to here a new key carries the sound on. */
  private endsAt = Infinity;
  private newestKey = -1;
  /** The key the sounding render is on: a joined key glides from there. */
  private soundingKey = 60;
  private stopTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(context: AudioContext, config: SingerConfig, say: (text: string, voice: number, rate: number) => Promise<Uint8Array>) {
    this.context = context;
    this.config = config;
    this.say = say;
    this.output = context.createGain();
  }

  configure(config: SingerConfig): void {
    const before = this.config.vowelSequence, after = config.vowelSequence;
    if (after.length !== before.length || after.some((v, i) => v !== before[i])) this.vowelIndex = 0;
    if (config.volume !== this.config.volume) this.output.gain.value = config.volume * this.velocity;
    this.config = config;
  }

  private get kindToSing(): Kind {
    if (this.config.vowelSequence.length > 0) return 'vowel';
    return this.config.syllableMode ? 'syllable' : 'words';
  }

  /** The words of the text as they are sung. */
  private get lyrics(): { words: string; syllables: TextSyllable[] } {
    const { text } = this.config;
    if (this.sungText?.text !== text) {
      const words = wordsOnly(text);
      this.sungText = { text, words, syllables: textSyllables(words) };
    }
    return this.sungText;
  }

  /** False: the text has nothing to sing. */
  get canSing(): boolean {
    return this.config.vowelSequence.length > 0 || this.lyrics.syllables.length > 0;
  }

  // ── Renders ──────────────────────────────────────────────────────────

  private async wave(text: string): Promise<{ samples: Float32Array; buffer: AudioBuffer }> {
    const wav = await this.say(text, this.config.voice, this.config.rate);
    const samples = samplesOf(wav);
    return { samples, buffer: await this.context.decodeAudioData(wav.slice().buffer) };
  }

  /** The render without what lies behind its loop. */
  private upTo(buffer: AudioBuffer, seconds: number): AudioBuffer {
    const length = Math.min(buffer.length, Math.ceil(seconds * buffer.sampleRate) + 1);
    const short = this.context.createBuffer(1, length, buffer.sampleRate);
    short.getChannelData(0).set(buffer.getChannelData(0).subarray(0, length));
    return short;
  }

  /** `whole`: the vowel sounds once, to its end. */
  private syllable(tokens: SungToken[], close: SungToken[], note: number, whole = false): Request {
    const { voice, rate } = this.config;
    const { text, heldFrom } = syllableText(tokens, close, note, rate);
    const tail = heldFrom === null ? null : closeText(tokens[tokens.length - 1], close, note, rate);
    return {
      key: JSON.stringify([voice, rate, text, tail, whole]),
      make: async () => {
        const [body, end] = await Promise.all([this.wave(text), tail === null ? null : this.wave(tail)]);
        const at = (seconds: number): number => Math.round(seconds * DECTALK_RATE);
        const loop = heldFrom === null ? null
          : bestLoop(body.samples, at(heldFrom + SETTLED_SEC), at(heldFrom + HELD_MS / 1000 - BEFORE_END_SEC), LOOP_SEARCH);
        return {
          buffer: loop && !whole ? this.upTo(body.buffer, loop[1] / DECTALK_RATE) : body.buffer, startAt: firstSound(body.samples), heldFrom, tail: end?.buffer ?? null,
          loop: loop && !whole ? [loop[0] / DECTALK_RATE, loop[1] / DECTALK_RATE] : null,
        };
      },
    };
  }

  private words(note: number): Request {
    const { voice, rate } = this.config;
    const tokens = this.lyrics.syllables
      .flatMap(({ onset, open, glide, coda }) => [...onset, open, glide, ...coda])
      .flatMap((code): SungToken[] => (code ? [{ code, stress: 0 }] : []));
    const text = wordsText(tokens, note, rate);
    return {
      key: JSON.stringify([voice, rate, text]),
      make: async () => {
        const { samples, buffer } = await this.wave(text);
        const startAt = firstSound(samples);
        let end = samples.length - 1;
        while (end >= 0 && Math.abs(samples[end]) <= 0.001) end--;
        const last = end / DECTALK_RATE;
        // The words start again after a short breath
        return { buffer, startAt, heldFrom: null, loop: [startAt, Math.min(buffer.duration, last + 0.1)], tail: null };
      },
    };
  }

  /** The render of a request, at once when it is there. */
  private render({ key, make }: Request): Sung | Promise<Sung> {
    const there = this.ready.get(key);
    if (there) {
      this.ready.delete(key);
      this.ready.set(key, there);
      return there;
    }
    let sound = this.sounds.get(key);
    if (!sound) {
      sound = make();
      this.sounds.set(key, sound);
      sound.then((sung) => {
        this.ready.set(key, sung);
        if (this.ready.size > KEPT) this.ready.delete(this.ready.keys().next().value!);
      }, () => {}).finally(() => this.sounds.delete(key));
    }
    return sound;
  }

  private vowel(code: string, note: number): Request {
    return this.syllable([{ code, stress: 0 }], [], note, !this.config.vowelLoopSingle);
  }

  /** Renders what keys on these notes will sing, as far as it is kept. */
  async warm(midis: readonly number[]): Promise<void> {
    const notes = [...new Set(midis.map((midi) => sungNote(midi, this.size).note))];
    const kind = this.kindToSing;
    const requests = notes.flatMap((note): Request[] => {
      if (kind === 'vowel') return this.config.vowelSequence.map((code) => this.vowel(code, note));
      if (kind === 'words') return [this.words(note)];
      return this.strikes(0.5).map(({ tokens, close }) => this.syllable(tokens, close, note));
    });
    // Notes without a key up between them sing the last closing sounds too
    if (kind === 'syllable') requests.push(...notes.flatMap((note) => this.strikes(1).map(({ tokens, close }) => this.syllable(tokens, close, note))));
    await Promise.all([...new Map(requests.map((request) => [request.key, request])).values()].slice(0, KEPT).map((request) => this.render(request)));
  }

  /** Every note of the text: a note is 1 long, and its key goes up after `length`. */
  private strikes(length: number): Array<{ tokens: SungToken[]; close: SungToken[] }> {
    const line = new SungLine(), { words, syllables } = this.lyrics;
    const notes = syllables.reduce((sum, { holds }) => sum + 1 + holds, 0);
    return Array.from({ length: notes + 1 }, (_, n) => {
      const { tokens, close } = line.strike(words, n)!;
      line.release(n + length);
      return { tokens, close: close ?? [] };
    });
  }

  // ── Keys ─────────────────────────────────────────────────────────────

  /** How much faster than rendered the voice runs: the Pitch knob makes the head smaller or larger, the note stays. */
  private get size(): number {
    return 0.5 + this.config.pitch;
  }

  private at(time: number | undefined): number {
    return Math.max(time ?? 0, this.context.currentTime);
  }

  /** Runs `action` now, or behind the keys that wait. */
  private inOrder<T>(value: T | Promise<T>, action: (value: T) => void): void {
    if (!this.waiting && !(value instanceof Promise)) { action(value); return; }
    const { stops } = this;
    const turn = Promise.all([value, this.waiting])
      .then(([got]) => { if (stops === this.stops) action(got); })
      .catch((e: unknown) => console.error('[DECtalk] A sung note failed:', e))
      .finally(() => { if (this.waiting === turn) this.waiting = null; });
    this.waiting = turn;
  }

  /** Resolves when no key waits for its render. */
  async settled(): Promise<void> {
    while (this.waiting) await this.waiting;
  }

  keyDown(midi: number, time: number | undefined, velocity: number): void {
    this.newestKey = midi;
    const at = this.at(time);
    const { note, rate } = sungNote(midi, this.size);
    const kind = this.kindToSing;
    if (kind === 'vowel') {
      const { vowelSequence } = this.config;
      this.inOrder(this.render(this.vowel(vowelSequence[this.vowelIndex++ % vowelSequence.length], note)), (sung) => {
        const now = this.at(at);
        this.strike(now, velocity);
        this.start(sung, kind, now, rate);
      });
      return;
    }
    if (kind === 'words') {
      this.inOrder(this.render(this.words(note)), (sung) => {
        const now = this.at(at);
        const runs = this.source !== null && this.kind === 'words' && now < this.endsAt;
        this.strike(now, velocity);
        // The words run on in the render of their first note, in tune with this one
        if (runs) this.glideTo(this.playing * 2 ** ((midi - this.soundingKey) / 12), now);
        else this.start(sung, kind, now, rate);
        this.soundingKey = midi;
      });
      return;
    }
    const strike = this.line.strike(this.lyrics.words, at);
    if (!strike) return;
    this.inOrder(this.render(this.syllable(strike.tokens, strike.close ?? [], note)), (sung) => {
      const now = this.at(at);
      const carries = strike.carry && this.source !== null && now < this.endsAt;
      this.strike(now, velocity);
      if (carries) this.glideTo(this.playing * 2 ** ((midi - this.soundingKey) / 12), now);
      else this.start(sung, kind, now, rate);
      this.soundingKey = midi;
    });
  }

  /** The key up. Without `midi`: of whatever key is down. */
  keyUp(midi: number | null, time?: number): void {
    if (midi !== null && midi !== this.newestKey) return;
    const at = this.at(time);
    const closes = this.kindToSing === 'syllable' && this.line.release(at) !== null;
    this.inOrder(null, () => this.release(closes, this.at(at)));
  }

  private release(closes: boolean, at: number): void {
    if (!this.source || this.endsAt <= at + CARRY_ON_SEC) return; // ends already
    if (closes) {
      const { sung } = this;
      this.sung = null;
      if (!sung?.loop || sung.heldFrom === null) return; // said to its end
      // A syllable that has not reached its vowel is sung up to it first
      const from = Math.max(at, this.startedAt + (sung.heldFrom + 0.03 - sung.startAt) / this.playing);
      if (sung.tail) this.play(sung.tail, CLOSE_FROM_SEC, from, this.rateOn(from), null, true);
      else this.fadeOut(from, FADE_SEC);
      return;
    }
    this.endsAt = at + CARRY_ON_SEC;
    const { gain } = this.output;
    gain.cancelScheduledValues(at);
    gain.setValueAtTime(this.velocity * this.config.volume, at);
    gain.linearRampToValueAtTime(0, at + FADE_SEC);
    clearTimeout(this.stopTimer);
    this.stopTimer = setTimeout(() => this.silence(), (this.endsAt - this.context.currentTime) * 1000);
  }

  /** Silent at once, notes that wait included. The next key sings the first syllable. */
  stop(): void {
    this.stops++;
    this.waiting = null;
    this.line.rewind();
    this.silence();
  }

  dispose(): void {
    this.stop();
    this.output.disconnect();
  }

  // ── Sources ──────────────────────────────────────────────────────────

  /** Takes back the fade of the last key from `at` on. */
  private strike(at: number, velocity: number): void {
    clearTimeout(this.stopTimer);
    this.velocity = velocity;
    this.endsAt = Infinity;
    this.output.gain.cancelScheduledValues(at);
    this.output.gain.setValueAtTime(velocity * this.config.volume, at);
  }

  private start(sung: Sung, kind: Kind, at: number, rate: number): void {
    this.play(sung.buffer, sung.startAt, at, rate, sung.loop, false);
    this.sung = sung;
    this.kind = kind;
  }

  /** The last source sounds until this one starts. `cross`: it starts inside a sound, not in the silence before one. */
  private play(buffer: AudioBuffer, from: number, at: number, rate: number, loop: [number, number] | null, cross: boolean): void {
    this.fadeOut(at, CROSS_SEC);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    if (loop) {
      source.loop = true;
      [source.loopStart, source.loopEnd] = loop;
    }
    source.playbackRate.value = rate;
    const fade = this.context.createGain();
    if (cross) {
      fade.gain.setValueAtTime(0, at);
      fade.gain.linearRampToValueAtTime(1, at + CROSS_SEC);
    }
    source.connect(fade);
    fade.connect(this.output);
    source.onended = () => this.ended(source);
    source.start(at, from);
    this.live.set(source, { fade, outAt: Infinity });
    this.source = source;
    this.startedAt = this.playingAt = at;
    this.playing = this.playingFrom = rate;
    useSpeechActivityStore.getState().speechStart();
  }

  /** What sounds goes out at `at`, and what waits for a later time never starts. */
  private fadeOut(at: number, seconds: number): void {
    for (const [source, voice] of this.live) {
      if (voice.outAt <= at) continue; // fades already
      voice.outAt = at;
      const { gain } = voice.fade;
      gain.cancelScheduledValues(at);
      gain.setValueAtTime(1, at);
      gain.linearRampToValueAtTime(0, at + seconds);
      try { source.stop(at + seconds); } catch { /* already stopped */ }
    }
  }

  private ended(source: AudioBufferSourceNode): void {
    const voice = this.live.get(source);
    if (!voice) return;
    this.live.delete(source);
    source.disconnect();
    voice.fade.disconnect();
    useSpeechActivityStore.getState().speechStop();
    if (this.source === source) this.source = null;
  }

  private silence(): void {
    clearTimeout(this.stopTimer);
    for (const source of [...this.live.keys()]) {
      try { source.stop(); } catch { /* already stopped */ }
      this.ended(source);
    }
  }

  /** The playback rate at a time, before, in or after the glide. */
  private rateOn(time: number): number {
    if (time <= this.playingAt) return this.playingFrom;
    return this.playing + (this.playingFrom - this.playing) * Math.exp((this.playingAt - time) / GLIDE_SEC);
  }

  private glideTo(rate: number, at: number): void {
    const from = this.rateOn(at);
    const param = this.source?.playbackRate;
    param?.cancelScheduledValues(at);
    param?.setValueAtTime(from, at);
    param?.setTargetAtTime(rate, at, GLIDE_SEC);
    this.playingFrom = from;
    this.playing = rate;
    this.playingAt = at;
  }
}
