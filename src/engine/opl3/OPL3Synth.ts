/**
 * OPL3 Synth — Nuked OPL3 (YMF262) 18-channel FM (WASM)
 * Thin worklet wrapper. All DSP in WASM.
 */

import type { DevilboxSynth } from '@/types/synth';
import { endWorklet } from '@engine/audio/endWorklet';
import { RetryableStart } from '@engine/wasm/RetryableStart';
import { createWASMAssetsCache, loadWASMAssets } from '@engine/wasm/WASMSingletonBase';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import type { OplVoiceStatus } from './oplVoiceStatus';
import { levelToTotalLevel } from './oplLevel';
import { DEFAULT_OPL3 } from '@/types/instrument/defaults';
import type { OPL3Config } from '@/types/instrument/tonejs';

export class OPL3Synth implements DevilboxSynth {
  readonly name = 'OPL3Synth';
  readonly output: GainNode;

  private workletNode: AudioWorkletNode | null = null;
  private static cache = createWASMAssetsCache();
  /** Every live instance, and who watches their voices (the editor's curve markers). */
  private static instances = new Set<OPL3Synth>();
  private static voiceListeners = new Set<(status: OplVoiceStatus) => void>();

  /**
   * Envelope state of the sounding chip channels (stage and attenuation of both slots), for the editor curves'
   * markers. The worklets report only while somebody is subscribed.
   */
  static subscribeVoiceStatus(cb: (status: OplVoiceStatus) => void): () => void {
    OPL3Synth.voiceListeners.add(cb);
    if (OPL3Synth.voiceListeners.size === 1) for (const s of OPL3Synth.instances) s.send({ type: 'watchVoices', on: true });
    return () => {
      if (!OPL3Synth.voiceListeners.delete(cb)) return;
      if (OPL3Synth.voiceListeners.size === 0) for (const s of OPL3Synth.instances) s.send({ type: 'watchVoices', on: false });
    };
  }

  private audioContext: AudioContext;
  private _disposed = false;
  private readonly start = new RetryableStart(() => this.initWorklet(), () => {
    endWorklet(this.workletNode);
    this.workletNode = null;
  });
  private _ready = false;
  private _pendingMessages: Array<Record<string, unknown>> = [];
  private _channelIndex = -1; // -1 = keyboard mode, 0+ = tracker channel
  private _unmuted = false; // Start muted to prevent transient on preload

  constructor(config?: OPL3Config) {
    // The patch the instrument holds reaches the chip before the first note (a synth built without one plays DEFAULT_OPL3).
    if (config) this.setState(config);
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();
    this.output.gain.value = 0; // Muted until first note trigger
    OPL3Synth.instances.add(this);
    if (OPL3Synth.voiceListeners.size > 0) this.send({ type: 'watchVoices', on: true });
    this.setPatchRegisters(this.packRegisters());
    this.setDetune(config?.detune ?? 0);
    this.start.begin();
  }

  /** Wait until the AudioWorklet + WASM are loaded and ready */
  async ensureInitialized(): Promise<void> {
    await this.start.ready();
  }

  private loadAssets(): Promise<void> {
    return loadWASMAssets(this.audioContext, OPL3Synth.cache, {
      dir: 'opl3', workletFile: 'OPL3.worklet.js', wasmFile: 'OPL3.wasm', jsFile: 'OPL3.js',
      transformJS: (code) => code.replace(/import\.meta\.url/g, "'.'"),
    });
  }

  private async initWorklet(): Promise<void> {
    await this.loadAssets();
    if (this._disposed) return;

    this.workletNode = new AudioWorkletNode(this.audioContext, 'opl3-processor', {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
    });

    this.workletNode.port.onmessage = (e) => {
      if (e.data.type === 'ready') {
        this._ready = true;
        for (const msg of this._pendingMessages) this.workletNode?.port.postMessage(msg);
        this._pendingMessages = [];
        this.start.done();
      } else if (e.data.type === 'voiceStatus') {
        for (const cb of OPL3Synth.voiceListeners) cb({ channels: e.data.channels, lfo: e.data.lfo });
      } else if (e.data.type === 'error') {
        console.error('[OPL3]', e.data.message);
        this.start.fail(new Error(String(e.data.message)));
      }
    };

    this.workletNode.connect(this.output);
    this.workletNode.port.postMessage({
      type: 'init', sampleRate: this.audioContext.sampleRate,
      wasmBinary: OPL3Synth.cache.wasmBinary, jsCode: OPL3Synth.cache.jsCode,
    });
  }

  private send(msg: Record<string, unknown>) {
    if (this._ready && this.workletNode) this.workletNode.port.postMessage(msg);
    else this._pendingMessages.push(msg);
  }

  private _currentMidiNote = 69;
  /** A tracker effect left the pitch away from its note. */
  private _slid = false;

  triggerAttack(note: string | number, time?: number, velocity = 1) {
    if (!this._unmuted) {
      this.output.gain.value = 1.0;
      this._unmuted = true;
    }
    const midi = typeof note === 'string' ? noteToMidi(note) : note;
    this._currentMidiNote = midi;
    // One bend for every channel: a slide left by another channel must not detune this note
    if (this._slid) this.pitchBend(0);
    this._slid = false;
    if (this._channelIndex >= 0) {
      this.send({ type: 'chNoteOn', ch: this._channelIndex, note: midi, velocity: Math.round(velocity * 127), time });
    } else {
      this.send({ type: 'noteOn', note: midi, velocity: Math.round(velocity * 127), time });
    }
  }

  /** One chip channel's level, so the other channels' notes keep theirs. The key is the chip channel, not a note. */
  setKeyLevel(channel: number, level: number, time: number): void {
    this.send({ type: 'chLevel', ch: channel, velocity: Math.round(level * 127), time });
  }

  /** Stop: every channel. In tracker mode triggerRelease without a note ends only the channel of setChannel. */
  releaseAll(time?: number) {
    this.send({ type: 'allNotesOff', time });
  }

  triggerRelease(note?: string | number, time?: number) {
    if (this._channelIndex >= 0) {
      this.send({ type: 'chNoteOff', ch: this._channelIndex, time });
    } else if (note !== undefined) {
      const midi = typeof note === 'string' ? noteToMidi(note) : note;
      this.send({ type: 'noteOff', note: midi, time });
    } else {
      this.send({ type: 'allNotesOff', time });
    }
  }

  triggerAttackRelease(note: string | number, duration: number, _time?: number, velocity?: number) {
    this.triggerAttack(note, _time, velocity);
    setTimeout(() => this.triggerRelease(note), duration * 1000);
  }

  /** Load an SBI patch file from an ArrayBuffer */
  loadSbi(data: ArrayBuffer) {
    this.send({ type: 'loadSbi', data });
  }

  /** Set patch registers directly (11 OPL2 registers) */
  setPatchRegisters(regs: number[]) {
    if (this._channelIndex >= 0) {
      this.send({ type: 'chSetPatch', ch: this._channelIndex, regs });
    } else {
      this.send({ type: 'setPatch', regs });
    }
  }

  /** Set the OPL channel index for tracker playback (0-17).
   *  When set, noteOn/noteOff/setPatch address that specific OPL voice
   *  instead of using round-robin voice allocation. */
  setChannel(ch: number) {
    this._channelIndex = ch;
  }

  private bendSemitones = 0;
  /** The instrument's own tuning (OPL3Config.detune); the chip has one bend for all its voices, so both are sent as a sum. */
  private detuneCents = 0;

  pitchBend(semitones: number) {
    this.bendSemitones = semitones;
    this.send({ type: 'pitchBend', semitones: semitones + this.detuneCents / 100 });
  }

  private setDetune(cents: number): void {
    if (cents === this.detuneCents) return;
    this.detuneCents = cents;
    this.pitchBend(this.bendSemitones);
  }

  /**
   * Set oscillator frequency in Hz for tracker effect commands.
   * Converts to semitone offset for OPL3 pitch bend.
   */
  setFrequency(hz: number, _rampTime?: number, noteHz?: number): void {
    if (hz <= 0) return;
    const currentNoteHz = noteHz ?? 440 * Math.pow(2, (this._currentMidiNote - 69) / 12);
    this._slid = hz !== currentNoteHz;
    const semitoneOffset = 12 * Math.log2(hz / currentNoteHz);
    this.pitchBend(semitoneOffset);
  }

  /**
   * Current patch state (individual parameters).
   * Packed into OPL3 registers when sending to worklet.
   */
  private patchState: Record<keyof typeof DEFAULT_OPL3, number> = { ...DEFAULT_OPL3 } as Record<keyof typeof DEFAULT_OPL3, number>;

  /** Pack current patch state into 11 OPL3 registers */
  private packRegisters(): number[] {
    const s = this.patchState;
    return [
      // 0x20 mod: Tremolo(1) | Vibrato(1) | SustainHold(1) | KSR(1) | Multi(4)
      ((s.op1Tremolo & 1) << 7) | ((s.op1Vibrato & 1) << 6) | ((s.op1SustainHold & 1) << 5) | ((s.op1KSR & 1) << 4) | (s.op1Multi & 0xF),
      // 0x20 car
      ((s.op2Tremolo & 1) << 7) | ((s.op2Vibrato & 1) << 6) | ((s.op2SustainHold & 1) << 5) | ((s.op2KSR & 1) << 4) | (s.op2Multi & 0xF),
      // 0x40 mod: KSL(2) | TL(6) — the config level is 63 = loud, the chip's TL is 0 = loud (oplLevel.ts)
      ((s.op1KSL & 3) << 6) | (levelToTotalLevel(s.op1Level) & 0x3F),
      // 0x40 car
      ((s.op2KSL & 3) << 6) | (levelToTotalLevel(s.op2Level) & 0x3F),
      // 0x60 mod: AR(4) | DR(4)
      ((s.op1Attack & 0xF) << 4) | (s.op1Decay & 0xF),
      // 0x60 car
      ((s.op2Attack & 0xF) << 4) | (s.op2Decay & 0xF),
      // 0x80 mod: SL(4) | RR(4)
      ((s.op1Sustain & 0xF) << 4) | (s.op1Release & 0xF),
      // 0x80 car
      ((s.op2Sustain & 0xF) << 4) | (s.op2Release & 0xF),
      // 0xE0 mod: waveform (0-7)
      s.op1Waveform & 0x7,
      // 0xE0 car: waveform (0-7)
      s.op2Waveform & 0x7,
      // 0xC0: L+R(2) | FB(3) | CNT(1)
      0x30 | ((s.feedback & 0x7) << 1) | (s.connection & 0x1),
    ];
  }

  private setState(params: object) {
    for (const [k, v] of Object.entries(params)) {
      if (k in this.patchState && (typeof v === 'number' || typeof v === 'boolean')) {
        (this.patchState as Record<string, number>)[k] = Math.round(Number(v));
      }
    }
  }

  /** Batch-update all patch parameters and send a single setPatch message */
  applyPatch(params: Record<string, number>) {
    this.setState(params);
    this.setPatchRegisters(this.packRegisters());
    this.setDetune(params.detune ?? 0);
  }

  /** The instrument's `opl3` config (the store's edit path, updateComplexSynthParameters, calls this on every knob and preset change). */
  applyConfig(config: unknown) {
    this.applyPatch((config ?? {}) as Record<string, number>);
  }

  set(param: string, value: number) {
    if (param in this.patchState) {
      (this.patchState as Record<string, number>)[param] = Math.round(value);
      this.setPatchRegisters(this.packRegisters());
    }
  }

  get(param: string): number | undefined {
    if (param in this.patchState)
      return (this.patchState as Record<string, number>)[param];
    return undefined;
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.start.stop();
    OPL3Synth.instances.delete(this);
    if (this.workletNode) {
      endWorklet(this.workletNode);
      this.workletNode = null;
    }
    this.output.disconnect();
  }
}
