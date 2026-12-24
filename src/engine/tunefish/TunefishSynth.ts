/**
 * Tunefish 4 Synth Engine
 * TypeScript wrapper for Tunefish WASM synth
 */
import type { DevilboxSynth } from '@/types/synth';
import { endWorklet } from '@engine/audio/endWorklet';
import { RetryableStart } from '@engine/wasm/RetryableStart';
import { createWASMAssetsCache, loadWASMAssets } from '@engine/wasm/WASMSingletonBase';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { WasmVoiceHub, registerVoiceHub } from '@/engine/voiceStatus/wasmVoiceStatus';
import {
  type TunefishInstrumentConfig,
  TunefishParam,
  DEFAULT_TUNEFISH,
  tunefishConfigToParams,
  tunefishEffectSlots,
  TUNEFISH_CONFIG_PARAM,
} from '@typedefs/tunefishInstrument';
import { afterVoiceSetup } from '@engine/wasm/afterVoiceSetup';

export class TunefishSynth implements DevilboxSynth {
  readonly name = 'TunefishSynth';
  readonly output: GainNode;

  private workletNode: AudioWorkletNode | null = null;
  /** Live voice report for the editor curves' markers (wasmVoiceStatus.ts). */
  readonly voiceHub = new WasmVoiceHub((m) => this.workletNode?.port.postMessage(m));
  private readonly unregisterVoiceHub: () => void;
  private static cache = createWASMAssetsCache();

  public config: TunefishInstrumentConfig;
  public audioContext: AudioContext;
  private _disposed: boolean = false;
  private readonly start = new RetryableStart(() => this.initialize(), () => {
    endWorklet(this.workletNode);
    this.workletNode = null;
  });
  private _pendingParams: Array<{ index: number; value: number }> = [];
  private numParams: number = TunefishParam.PARAM_COUNT;
  /** The instrument brought its own config (saved or preset-imported), so it is sent on ready even after the full array. */
  private readonly _hasConfig: boolean;
  /** An imported program chose its effect slots, so the config leaves them alone. */
  private _ownEffectSlots = false;

  constructor(initialConfig?: Partial<TunefishInstrumentConfig>) {
    this.config = { ...DEFAULT_TUNEFISH, ...initialConfig };
    this._hasConfig = initialConfig !== undefined;
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();
    this.unregisterVoiceHub = registerVoiceHub('TunefishSynth', this.voiceHub);

    this.start.begin();
  }

  private async initialize(): Promise<void> {
    const ctx = this.audioContext;

    const { cache } = TunefishSynth;
    await loadWASMAssets(ctx, cache, {
      dir: 'tunefish', workletFile: 'Tunefish.worklet.js', wasmFile: 'TunefishSynth.wasm',
      jsFile: 'TunefishSynth.js', transformJS: (code) => code,
    });
    if (this._disposed) return;

    // Create worklet node
    this.workletNode = new AudioWorkletNode(ctx, 'tunefish-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });

    // Handle messages from worklet
    this.workletNode.port.onmessage = (e) => {
      if (this.voiceHub.handleMessage(e.data)) return;
      const { type, error, numParams } = e.data;
      if (type === 'ready') {
        this.voiceHub.resume();
        if (numParams) {
          this.numParams = numParams;
        }

        // Send pending params (from XRNS import or early setParameters calls)
        const hadFullArray = this._pendingParams.length >= this.numParams;
        this._prevParams = {}; // the engine drops what was sent before it was ready
        // Single changes made while the engine loaded go on top of the config, not instead of it
        if (!hadFullArray) this.applyConfig(this.config);
        for (const { index, value } of this._pendingParams) {
          this.workletNode?.port.postMessage({
            type: 'setParameter',
            data: { index, value },
          });
        }
        this._pendingParams = [];

        // The full array (XRNS / preset xrns.parameters) beats the default config, never an instrument's own config
        if (hadFullArray && this._hasConfig) {
          this.applyConfig(this.config);
        }

        this.start.done();
      } else if (type === 'error') {
        console.error('[TunefishSynth] WASM error:', error);
        this.start.fail(new Error(String(error)));
      }
    };

    // Connect to output
    this.workletNode.connect(this.output);

    this.workletNode.port.postMessage({
      type: 'init',
      data: {
        wasmBytes: { wasmBinary: cache.wasmBinary, jsCode: cache.jsCode },
      },
    });
  }

  async ready(): Promise<void> {
    return this.start.ready();
  }

  /** Alias for ready() - used by InstrumentFactory */
  async ensureInitialized(): Promise<void> {
    return this.ready();
  }

  /** Set a parameter by index (for XRNS parameter arrays) */
  setParameter(index: number, value: number): void {
    if (index < 0 || index >= this.numParams) return;
    if (index >= TunefishParam.EFFECT_1 && index <= TunefishParam.EFFECT_10) this._ownEffectSlots = true;

    if (this.workletNode) {
      this.workletNode.port.postMessage({
        type: 'setParameter',
        data: { index, value },
      });
    } else {
      this._pendingParams.push({ index, value });
    }
  }

  /** Set all parameters from array (for XRNS import) */
  setParameters(params: number[]): void {
    if (params.length > TunefishParam.EFFECT_1) this._ownEffectSlots = true;
    const paramsObj: Record<number, number> = {};
    for (let i = 0; i < Math.min(params.length, this.numParams); i++) {
      paramsObj[i] = params[i];
    }

    if (this.workletNode) {
      this.workletNode.port.postMessage({
        type: 'setParameters',
        data: { params: paramsObj },
      });
    } else {
      for (let i = 0; i < Math.min(params.length, this.numParams); i++) {
        this._pendingParams.push({ index: i, value: params[i] });
      }
    }
  }

  /** Map parameter name to the engine's parameter index */
  private getParamIndex(paramName: keyof TunefishInstrumentConfig): number {
    return TUNEFISH_CONFIG_PARAM[paramName] ?? -1;
  }

  /** Set a single parameter by name (DevilboxSynth interface) */
  set(paramName: string, value: number): void {
    const key = paramName as keyof TunefishInstrumentConfig;
    if (this.getParamIndex(key) < 0) return;
    this.setParams({ [key]: value });
  }

  /** Set multiple parameters at once */
  setParams(updates: Partial<TunefishInstrumentConfig>): void {
    const params: Record<number, number> = {};
    for (const [key, value] of Object.entries(updates)) {
      const typedKey = key as keyof TunefishInstrumentConfig;
      const index = this.getParamIndex(typedKey);
      if (index >= 0 && typeof value === 'number') {
        this.config[typedKey] = value;
        params[index] = value;
      }
    }

    if (Object.keys(params).length > 0) {
      if (!this._ownEffectSlots) Object.assign(params, tunefishEffectSlots(this.config));
      Object.assign(this._prevParams, params); // else applyConfig takes a value set here for unchanged
      if (this.workletNode) {
        this.workletNode.port.postMessage({
          type: 'setParameters',
          data: { params },
        });
      } else {
        for (const [index, value] of Object.entries(params)) {
          this._pendingParams.push({ index: parseInt(index), value });
        }
      }
    }
  }

  private _prevParams: Record<number, number> = {};

  applyConfig(config: TunefishInstrumentConfig): void {
    this.config = { ...config };
    const params = { ...tunefishConfigToParams(config), ...(this._ownEffectSlots ? {} : tunefishEffectSlots(config)) };
    // Only send what changed: redundant messages glitch the audio, and the first call sends everything
    const changed: Record<number, number> = {};
    let any = false;
    for (const [index, value] of Object.entries(params)) {
      if (this._prevParams[Number(index)] !== value) { changed[Number(index)] = value; any = true; }
    }
    if (!any) return;
    this._prevParams = { ...params };
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'setParameters', data: { params: changed } });
    } else {
      for (const [index, value] of Object.entries(changed)) this._pendingParams.push({ index: parseInt(index), value });
    }
  }

  private _currentMidiNote = 69;

  /** Posts a key's message, or holds it in order until the engine has started: one posted before then is lost. */
  private postKey(message: Record<string, unknown>): void {
    const post = () => this.workletNode?.port.postMessage(message);
    if (this.start.isDone) post();
    else afterVoiceSetup(this.start.ready(), () => !this._disposed, post);
  }

  noteOn(note: string | number, velocity: number = 1, time?: number): void {
    const midi = typeof note === 'string' ? this.noteToMidi(note) : note;
    this._currentMidiNote = midi;
    const vel = Math.round(velocity * 127);
    this.postKey({
      type: 'noteOn',
      data: { note: midi, velocity: vel, time },
    });
  }

  noteOff(note: string | number, time?: number): void {
    const midi = typeof note === 'string' ? this.noteToMidi(note) : note;
    this.postKey({
      type: 'noteOff',
      data: { note: midi, time },
    });
  }

  allNotesOff(time?: number): void {
    this.postKey({
      type: 'allNotesOff',
      data: { time },
    });
  }

  pitchBend(semitones: number, cents: number = 0): void {
    this.workletNode?.port.postMessage({
      type: 'pitchBend',
      data: { semitones, cents },
    });
  }

  /**
   * Set oscillator frequency in Hz for tracker effect commands.
   * Converts to semitone offset for Tunefish pitch bend.
   */
  setFrequency(hz: number): void {
    if (hz <= 0) return;
    const currentNoteHz = 440 * Math.pow(2, (this._currentMidiNote - 69) / 12);
    const semitoneOffset = 12 * Math.log2(hz / currentNoteHz);
    const wholeSemitones = Math.trunc(semitoneOffset);
    const cents = (semitoneOffset - wholeSemitones) * 100;
    this.pitchBend(wholeSemitones, cents);
  }

  modWheel(amount: number): void {
    this.workletNode?.port.postMessage({
      type: 'modWheel',
      data: { amount },
    });
  }

  private noteToMidi(note: string): number {
    const match = note.match(/^([A-Ga-g])([#b]?)(-?\d+)$/);
    if (!match) return 60;
    const [, letter, accidental, octaveStr] = match;
    const noteNames: Record<string, number> = {
      C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11,
    };
    let midi = noteNames[letter.toUpperCase()] ?? 0;
    if (accidental === '#') midi += 1;
    if (accidental === 'b') midi -= 1;
    midi += (parseInt(octaveStr) + 1) * 12;
    return midi;
  }

  // (note, time, velocity) is the DevilboxSynth order every caller uses
  triggerAttack(note: string | number, time?: number, velocity: number = 1): void {
    this.noteOn(note, velocity, time);
  }

  triggerRelease(note?: string | number, time?: number): void {
    if (note === undefined) this.allNotesOff(time);
    else this.noteOff(note, time);
  }

  triggerAttackRelease(
    note: string | number,
    duration: number | string,
    _time?: number,
    velocity: number = 1
  ): void {
    this.noteOn(note, velocity);
    const durationMs = typeof duration === 'string' ? parseFloat(duration) * 1000 : duration * 1000;
    setTimeout(() => {
      this.noteOff(note);
    }, durationMs);
  }

  connect(destination: AudioNode): void {
    this.output.connect(destination);
  }

  disconnect(): void {
    this.output.disconnect();
  }

  dispose(): void {
    this.unregisterVoiceHub();
    if (this._disposed) return;
    this._disposed = true;
    this.start.stop();

    if (this.workletNode) {
      endWorklet(this.workletNode);
      this.workletNode = null;
    }
    this.output.disconnect();
  }

  get isInitialized(): boolean {
    return this.workletNode !== null;
  }

  get disposed(): boolean {
    return this._disposed;
  }
}

export default TunefishSynth;
