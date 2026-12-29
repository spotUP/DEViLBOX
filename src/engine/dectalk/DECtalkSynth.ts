import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';
import type { DevilboxSynth } from '@/types/synth';
import { RetryableStart } from '@engine/wasm/RetryableStart';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useSpeechActivityStore } from '@/stores/useSpeechActivityStore';
import { DECtalkSinger, type SingerConfig } from './DECtalkSinger';

export interface DECtalkConfig {
  text: string;
  voice: number;       // 0-8: Paul, Betty, Harry, Frank, Dennis, Kit, Ursula, Rita, Wendy
  rate: number;        // words per minute (75-600, default 200)
  pitch: number;       // 0-1 normalized playback pitch (0.5 = normal)
  volume: number;      // 0-1
  // Missing in songs saved before DECtalk could sing: those speak
  singMode?: boolean;       // the note is the pitch, and the voice ends with the key
  syllableMode?: boolean;   // with singMode: one syllable a note
  vowelSequence?: string[]; // with singMode: a vowel for each note instead of the words
  vowelLoopSingle?: boolean; // the vowel is held as long as the key
}

export const DECTALK_VOICES = [
  'Paul', 'Betty', 'Harry', 'Frank', 'Dennis', 'Kit', 'Ursula', 'Rita', 'Wendy',
] as const;

export const DEFAULT_DECTALK: DECtalkConfig = {
  text: 'I am DECtalk. I am a speech synthesizer.',
  voice: 0,  // Paul (the Stephen Hawking voice)
  rate: 200,
  pitch: 0.5,
  volume: 0.8,
  singMode: false,
  syllableMode: true,
  vowelSequence: [],
  vowelLoopSingle: true,
};

/** Our single-threaded DECtalkMini WASM build in a worker of its own. */
class DECtalkWorker {
  private worker: Worker | null = null;
  private msgId = 0;
  private readonly pending = new Map<number, { resolve: (wav: Uint8Array) => void; reject: (err: Error) => void }>();

  private getWorker(): Worker {
    if (this.worker) return this.worker;
    console.log('[DECtalk] Creating worker...');
    const worker = new Worker('/dectalk/DECtalk.worker.js', { type: 'module' });
    worker.onerror = (e) => {
      console.error('[DECtalk] Worker error:', e.message, e);
      // It answers nothing any more: tell everyone who waits, and make a new one for the next text.
      worker.terminate();
      this.worker = null;
      for (const p of this.pending.values()) p.reject(new Error('The DECtalk worker did not load'));
      this.pending.clear();
    };
    worker.onmessage = (e) => {
      const { id, wav, error } = e.data;
      const p = this.pending.get(id);
      if (!p) return;
      this.pending.delete(id);
      if (error) p.reject(new Error(error));
      else p.resolve(wav);
    };
    this.worker = worker;
    return worker;
  }

  say(text: string, voice: number, rate: number): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      const id = this.msgId++;
      this.pending.set(id, { resolve, reject });
      this.getWorker().postMessage({ id, text, voice, rate });
    });
  }
}

const speaker = new DECtalkWorker();
/** Phoneme mode stays on in the engine and would change the brackets of a spoken text, so the songs have their own engine. */
const singer = new DECtalkWorker();

export class DECtalkSynth implements DevilboxSynth {
  public readonly name: string = 'DECtalkSynth';
  public readonly output: GainNode;

  private audioContext: AudioContext;
  private _sourceNode: AudioBufferSourceNode | null = null;
  private _playerGain: GainNode;
  private _config: DECtalkConfig;
  private _buffer: AudioBuffer | null = null;
  /** A key waiting for its render: releaseAll waits behind it. Cleared before that runs. */
  private _attack: Promise<void> | null = null;
  private _isPlaying = false;
  private _isRendering = false;
  /** The first render. One that fails is told to whoever waits, and the next wait renders again. */
  private readonly start = new RetryableStart(() => this._render(), () => { /* no worklet node */ });
  private _renderTimer: ReturnType<typeof setTimeout> | null = null;
  private _singer: DECtalkSinger | null = null;

  constructor(config?: Partial<DECtalkConfig>) {
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();
    this._playerGain = this.audioContext.createGain();
    this._playerGain.connect(this.output);
    this._config = { ...DEFAULT_DECTALK, ...config };

    this.start.begin();
  }

  private get _singerConfig(): SingerConfig {
    const { singMode, syllableMode, vowelSequence, vowelLoopSingle } = DEFAULT_DECTALK as SingerConfig;
    return { singMode, syllableMode, vowelSequence, vowelLoopSingle, ...this._config };
  }

  /** The singing voice, null while the synth speaks or has no words to sing. */
  private _singing(): DECtalkSinger | null {
    if (!this._config.singMode) return null;
    if (!this._singer) {
      this._singer = new DECtalkSinger(this.audioContext, this._singerConfig, (text, voice, rate) => singer.say(text, voice, rate));
      this._singer.output.connect(this.output);
    }
    return this._singer.canSing ? this._singer : null;
  }

  /** Renders the notes a song plays, so that no key of it waits for the worker. */
  public warmUp(notes: readonly string[] = []): void {
    this._singing()?.warm(notes.map((note) => noteToMidi(note))).catch((e: unknown) => console.error('[DECtalk] Warm-up failed:', e));
  }

  public async ready(): Promise<void> {
    return this.start.ready();
  }

  public async ensureInitialized(): Promise<void> {
    return this.start.ready();
  }

  /** Stop the current utterance at `time` (now when omitted). A stop in the future
   *  leaves the node connected so it keeps sounding until then; onended disconnects it. */
  private _stopSource(time?: number): void {
    const source = this._sourceNode;
    if (source) {
      const now = this.audioContext.currentTime;
      const at = time !== undefined && time > now ? time : undefined;
      try { source.stop(at ?? now); } catch { /* already stopped */ }
      if (at === undefined) source.disconnect();
      else source.addEventListener('ended', () => source.disconnect());
      this._sourceNode = null;
    }
    if (this._isPlaying) useSpeechActivityStore.getState().speechStop();
    this._isPlaying = false;
  }

  private _startSource(time?: number, playbackRate: number = 1): void {
    if (!this._buffer) return;
    this._stopSource(time);

    const source = this.audioContext.createBufferSource();
    source.buffer = this._buffer;
    source.loop = false;
    source.playbackRate.value = playbackRate;
    source.connect(this._playerGain);
    source.onended = () => {
      if (this._sourceNode === source) {
        if (this._isPlaying) useSpeechActivityStore.getState().speechStop();
        this._isPlaying = false;
        this._sourceNode = null;
      }
    };
    this._sourceNode = source;
    source.start(time ?? this.audioContext.currentTime);
    this._isPlaying = true;
    useSpeechActivityStore.getState().speechStart();
  }

  private async _render(): Promise<void> {
    if (this._isRendering) return;
    if (!this._config.text.trim()) { this.start.done(); return; } // nothing to say
    this._isRendering = true;

    try {
      const t0 = performance.now();
      const wavData = await speaker.say(
        this._config.text,
        this._config.voice,
        this._config.rate,
      );

      // Decode WAV to AudioBuffer
      const audioBuffer = await this.audioContext.decodeAudioData(wavData.buffer.slice(0) as ArrayBuffer);
      const elapsed = (performance.now() - t0).toFixed(0);
      console.log(`[DECtalk] Rendered "${this._config.text.slice(0, 30)}..." in ${elapsed}ms (${audioBuffer.duration.toFixed(1)}s)`);

      const wasPlaying = this._isPlaying;
      this._buffer = audioBuffer;

      if (wasPlaying) {
        this._startSource();
      }

      // The first sung note wakes the second engine
      await this._singing()?.warm([48]);

      this.start.done();
    } catch (e) {
      console.error('[DECtalk] Render failed:', e);
      this.start.fail(e);
    } finally {
      this._isRendering = false;
    }
  }

  public applyConfig(config: Partial<DECtalkConfig>): void {
    const textChanged = config.text !== undefined && config.text !== this._config.text;
    const voiceChanged = config.voice !== undefined && config.voice !== this._config.voice;
    const rateChanged = config.rate !== undefined && config.rate !== this._config.rate;

    const sang = this._config.singMode;
    this._config = { ...this._config, ...config };
    this._singer?.configure(this._singerConfig);
    if (sang && !this._config.singMode) this._singer?.stop();
    if (!sang && this._config.singMode) {
      this._stopSource();
      this.warmUp(['C3']);
    }

    if (config.volume !== undefined) {
      this._playerGain.gain.value = config.volume;
    }

    if (textChanged || voiceChanged || rateChanged) {
      if (this._renderTimer) clearTimeout(this._renderTimer);
      this._renderTimer = setTimeout(() => this._render(), 100);
    }
  }

  /** Speak the current text — re-renders and plays */
  public async speak(): Promise<void> {
    await this._render();
    if (this._buffer) {
      this._startSource();
    }
  }

  public set(param: string, value: number): void {
    if (param === 'voice') {
      this.applyConfig({ voice: Math.round(value) });
    } else if (param === 'rate') {
      this.applyConfig({ rate: Math.round(value) });
    } else if (param === 'pitch') {
      this.applyConfig({ pitch: value });
    } else if (param === 'volume') {
      this.applyConfig({ volume: value });
    } else if (param === 'singMode' || param === 'syllableMode' || param === 'vowelLoopSingle') {
      this.applyConfig({ [param]: value >= 0.5 });
    }
  }

  public get(param: string): number | undefined {
    const val = (this._config as unknown as Record<string, unknown>)[param];
    return typeof val === 'number' ? val : undefined;
  }

  public triggerAttack(note: string | number, time?: number, velocity: number = 1): void {
    const voice = this._singing();
    if (voice) {
      voice.keyDown(typeof note === 'string' ? noteToMidi(note) : note, time, velocity);
      return;
    }
    if (!this._buffer) {
      console.log('[DECtalk] triggerAttack: buffer not ready, rendering first...');
      this._attack = this._render().then(() => {
        if (this._buffer) this.triggerAttack(note, time, velocity);
      }).finally(() => { this._attack = null; });
      return;
    }

    const midi = typeof note === 'string' ? noteToMidi(note) : note;
    // Map pitch: MIDI 60 = normal, higher = faster/chipmunk, lower = deeper
    const ratio = Math.pow(2, (midi - 60) / 12) * (0.5 + this._config.pitch);

    // Gain and the cut of the previous utterance land at the note's own time, so a
    // note scheduled ahead does not change what is sounding now.
    const at = Math.max(time ?? 0, this.audioContext.currentTime);
    this._playerGain.gain.cancelScheduledValues(at);
    this._playerGain.gain.setValueAtTime(velocity * this._config.volume, at);

    this._startSource(at, ratio);
  }

  /** The key up of a sung note. A spoken text plays to its end. */
  public triggerRelease(time?: number): void {
    this._singing()?.keyUp(null, time);
  }

  public releaseNote(note: string | number, time?: number): void {
    this._singing()?.keyUp(typeof note === 'string' ? noteToMidi(note) : note, time);
  }

  public triggerAttackRelease(note: string | number, _duration: number | string, time?: number, velocity: number = 1): void {
    this.triggerAttack(note, time, velocity);
  }

  public releaseAll(): void {
    this._singer?.stop();
    if (this._attack) releaseAfterAttack(this._attack, () => this._stopSource());
    this._stopSource();
  }

  public dispose(): void {
    this.start.stop();
    if (this._renderTimer) clearTimeout(this._renderTimer);
    this._stopSource();
    this._singer?.dispose();
    this._playerGain.disconnect();
    this.output.disconnect();
  }
}
