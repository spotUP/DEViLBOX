import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
// @ts-expect-error -- SamJs is a JavaScript library without types
import SamJs from '../sam/samjs';
import { useSpeechActivityStore } from '@/stores/useSpeechActivityStore';

export interface V2SpeechConfig {
  text: string;
  speed: number;
  pitch: number;
  formantShift: number;
  singMode: boolean;
  vowelSequence?: string[];
  vowelLoopSingle?: boolean;
}

export class V2SpeechSynth implements DevilboxSynth {
  public readonly name: string = 'V2SpeechSynth';
  public readonly output: GainNode;

  private audioContext: AudioContext;
  private _sourceNode: AudioBufferSourceNode | null = null;
  private _playerGain: GainNode;
  private _sam: InstanceType<typeof SamJs>;
  private _config: V2SpeechConfig;
  private _buffer: AudioBuffer | null = null;
  /** A key waiting for its render: a release waits behind it. Cleared before that release runs. */
  private _attack: Promise<void> | null = null;
  private _isRendering: boolean = false;
  private _isPlaying: boolean = false;
  /** The newest key: the one voice sings it, and only its key-off ends the singing. */
  private _key = -1;
  private _fadeTimer: ReturnType<typeof setTimeout> | undefined;
  private _ready: boolean = false;
  private _readyPromise: Promise<void>;
  private _readyResolve!: () => void;
  private _renderTimer: ReturnType<typeof setTimeout> | null = null;

  // Vowel sequence state
  private _vowelSequence: string[] = [];
  private _vowelLoopSingle = false;
  private _vowelIndex = 0;

  constructor(config?: Partial<V2SpeechConfig>) {
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();
    this._playerGain = this.audioContext.createGain();
    this._playerGain.connect(this.output);
    this._config = {
      text: '!kwIH_k !fAA_ks',
      speed: 64,
      pitch: 64,
      formantShift: 64,
      singMode: true,
      ...config
    };
    // applyConfig only takes a sequence that differs from this config, so a saved one starts here.
    this._vowelSequence = this._config.vowelSequence ?? [];
    this._vowelLoopSingle = this._config.vowelLoopSingle ?? this._vowelLoopSingle;

    this._readyPromise = new Promise<void>((resolve) => {
      this._readyResolve = resolve;
    });

    const samPitch = Math.round((this._config.pitch / 127) * 255);
    const samSpeed = Math.round((this._config.speed / 127) * 255);
    const formantOffset = ((this._config.formantShift - 64) / 64) * 50;
    const mouth = Math.max(0, Math.min(255, 128 + formantOffset));
    const throat = Math.max(0, Math.min(255, 128 - formantOffset));

    this._sam = new SamJs({
      pitch: samPitch,
      speed: samSpeed,
      mouth: Math.round(mouth),
      throat: Math.round(throat),
      singmode: this._config.singMode,
      phonetic: false
    });

    this._render();
  }

  public async ready(): Promise<void> {
    return this._readyPromise;
  }

  async ensureInitialized(): Promise<void> {
    return this._readyPromise;
  }

  private _stopSource(): void {
    if (this._sourceNode) {
      try { this._sourceNode.stop(); } catch { /* already stopped */ }
      this._sourceNode.disconnect();
      this._sourceNode = null;
    }
    if (this._isPlaying) useSpeechActivityStore.getState().speechStop();
    this._isPlaying = false;
  }

  private _startSource(time?: number, offset?: number): void {
    if (!this._buffer) return;
    this._stopSource();

    const source = this.audioContext.createBufferSource();
    source.buffer = this._buffer;
    source.loop = this._config.singMode;
    source.connect(this._playerGain);
    source.onended = () => {
      if (this._sourceNode === source) {
        if (this._isPlaying) useSpeechActivityStore.getState().speechStop();
        this._isPlaying = false;
        this._sourceNode = null;
      }
    };
    this._sourceNode = source;
    source.start(time ?? this.audioContext.currentTime, offset ?? 0);
    this._isPlaying = true;
    useSpeechActivityStore.getState().speechStart();
  }

  private async _render() {
    if (this._isRendering) return;
    this._isRendering = true;

    try {
      const buf32 = this._sam.buf32(this._config.text, false);
      if (buf32) {
        const audioBuf = this.audioContext.createBuffer(1, buf32.length, 22050);
        audioBuf.getChannelData(0).set(buf32);

        const wasPlaying = this._isPlaying;
        this._buffer = audioBuf;

        if (wasPlaying && this._config.singMode) {
          this._startSource();
        }

        if (!this._ready) {
          this._ready = true;
          this._readyResolve();
        }
      }
    } catch (e) {
      console.error('[V2Speech] Render failed:', e);
    } finally {
      this._isRendering = false;
    }
  }

  public applyConfig(config: Partial<V2SpeechConfig>) {
    const hasTextChanged = config.text !== undefined && config.text !== this._config.text;
    const hasParamsChanged =
      (config.pitch !== undefined && config.pitch !== this._config.pitch) ||
      (config.speed !== undefined && config.speed !== this._config.speed) ||
      (config.formantShift !== undefined && config.formantShift !== this._config.formantShift) ||
      (config.singMode !== undefined && config.singMode !== this._config.singMode);

    // Track vowel sequence changes (shallow array compare — avoids JSON.stringify)
    const newSeq = config.vowelSequence;
    const oldSeq = this._config.vowelSequence;
    const seqChanged = newSeq !== undefined && (
      !oldSeq || newSeq.length !== oldSeq.length || newSeq.some((v, i) => v !== oldSeq[i])
    );

    this._config = { ...this._config, ...config };

    if (config.vowelLoopSingle !== undefined) this._vowelLoopSingle = config.vowelLoopSingle;
    if (seqChanged) {
      this._vowelSequence = config.vowelSequence ?? [];
      this._vowelIndex = 0;
    }

    if (config.singMode !== undefined && this._sourceNode) {
      this._sourceNode.loop = config.singMode;
    }

    if (hasParamsChanged || hasTextChanged) {
      if (this._renderTimer) clearTimeout(this._renderTimer);
      this._renderTimer = setTimeout(() => {
        const samPitch = Math.round((this._config.pitch / 127) * 255);
        const samSpeed = Math.round((this._config.speed / 127) * 255);
        const formantOffset = ((this._config.formantShift - 64) / 64) * 50;
        const mouth = Math.max(0, Math.min(255, 128 + formantOffset));
        const throat = Math.max(0, Math.min(255, 128 - formantOffset));

        this._sam = new SamJs({
          pitch: samPitch,
          speed: samSpeed,
          mouth: Math.round(mouth),
          throat: Math.round(throat),
          singmode: this._config.singMode,
          phonetic: false
        });
        this._render();
      }, 50);
    }
  }

  /** Render a single vowel phoneme and return the buffer */
  private _renderVowel(code: string): AudioBuffer | null {
    const samPitch = Math.round((this._config.pitch / 127) * 255);
    const samSpeed = Math.round((this._config.speed / 127) * 255);
    const formantOffset = ((this._config.formantShift - 64) / 64) * 50;
    const mouth = Math.max(0, Math.min(255, 128 + formantOffset));
    const throat = Math.max(0, Math.min(255, 128 - formantOffset));

    const sam = new SamJs({
      pitch: samPitch,
      speed: samSpeed,
      mouth: Math.round(mouth),
      throat: Math.round(throat),
      singmode: true,
      phonetic: true,
    });
    try {
      const buf32 = sam.buf32(code, true);
      if (!buf32) return null;
      const audioBuf = this.audioContext.createBuffer(1, buf32.length, 22050);
      audioBuf.getChannelData(0).set(buf32);
      return audioBuf;
    } catch {
      return null;
    }
  }

  public triggerAttack(note: string | number, time?: number, velocity: number = 1) {
    this._key = typeof note === 'string' ? noteToMidi(note) : note;
    clearTimeout(this._fadeTimer); // the last key's fade must not stop this one
    if (this._config.singMode && this._vowelSequence.length > 0) {
      // Vowel sequence mode: render next vowel and play it
      const vowelCode = this._vowelSequence[this._vowelIndex % this._vowelSequence.length];
      this._vowelIndex++;

      const vowelBuf = this._renderVowel(vowelCode);
      if (!vowelBuf) return;

      this._buffer = vowelBuf;

      const midi = typeof note === 'string' ? noteToMidi(note) : note;
      const ratio = Math.pow(2, (midi - 48) / 12);

      this._playerGain.gain.cancelScheduledValues(this.audioContext.currentTime);
      this._playerGain.gain.value = velocity;

      this._stopSource();
      const source = this.audioContext.createBufferSource();
      source.buffer = vowelBuf;
      source.loop = this._vowelLoopSingle;
      source.connect(this._playerGain);
      source.onended = () => {
        if (this._sourceNode === source) {
          if (this._isPlaying) useSpeechActivityStore.getState().speechStop();
          this._isPlaying = false;
          this._sourceNode = null;
        }
      };
      this._sourceNode = source;
      source.playbackRate.value = ratio;
      source.start(time, 0);
      this._isPlaying = true;
      useSpeechActivityStore.getState().speechStart();
      return;
    }

    if (!this._buffer) {
      console.log('[V2Speech] triggerAttack: buffer not ready, rendering first...');
      this._attack = this._render().then(() => {
        if (this._buffer) this.triggerAttack(note, undefined, velocity);
      }).finally(() => { this._attack = null; });
      return;
    }

    if (this._config.singMode) {
      const midi = typeof note === 'string' ? noteToMidi(note) : note;
      const ratio = Math.pow(2, (midi - 48) / 12);

      // Cancel any release fade and restore gain
      this._playerGain.gain.cancelScheduledValues(this.audioContext.currentTime);
      this._playerGain.gain.value = velocity;

      if (this._isPlaying && this._sourceNode) {
        // Glide pitch smoothly (~60ms portamento for natural singing)
        this._sourceNode.playbackRate.cancelScheduledValues(this.audioContext.currentTime);
        this._sourceNode.playbackRate.setTargetAtTime(ratio, this.audioContext.currentTime, 0.06);
      } else {
        this._startSource(time);
        if (this._sourceNode) {
          this._sourceNode.playbackRate.value = ratio;
        }
      }
    } else {
      this._startSource(time);
      this._playerGain.gain.value = velocity;
    }
  }

  public releaseNote(note: string | number, time?: number): void {
    if ((typeof note === 'string' ? noteToMidi(note) : note) === this._key) this.triggerRelease(time);
  }

  public triggerRelease(time?: number) {
    if (this._attack) { releaseAfterAttack(this._attack, () => this.triggerRelease(time)); return; }
    if (this._config.singMode && this._isPlaying) {
      // In sing mode, fade out quickly and stop
      const t = time ?? this.audioContext.currentTime;
      this._playerGain.gain.cancelScheduledValues(t);
      this._playerGain.gain.setValueAtTime(this._playerGain.gain.value, t);
      this._playerGain.gain.linearRampToValueAtTime(0, t + 0.05);
      this._fadeTimer = setTimeout(() => this._stopSource(), 80);
    }
  }

  /**
   * Release all / stop playback (panic button, song stop, etc.)
   */
  public releaseAll(): void {
    if (this._attack) releaseAfterAttack(this._attack, () => this._stopSource());
    this._stopSource();
  }

  public triggerAttackRelease(note: string | number, _duration: number | string, time?: number, velocity: number = 1) {
    this.triggerAttack(note, time, velocity);
    // Player will play until the buffer ends or we stop it
  }

  public dispose(): void {
    if (this._renderTimer) {
      clearTimeout(this._renderTimer);
      this._renderTimer = null;
    }
    this._stopSource();
    this._playerGain.disconnect();
    this.output.disconnect();
  }
}
