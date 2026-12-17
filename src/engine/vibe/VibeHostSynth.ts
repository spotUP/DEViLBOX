/**
 * VibeHostSynth - one generic host for VIBE SDK firmwares (built with the VIBE FM SDK).
 * The firmware wasm comes from public/vibe/fw/<firmwareId>/ (built-in, tools/vibe-build-firmwares.ts) or
 * public/vibe/hub/<firmwareId>/ (hub firmwares, manifest.json); vibeFirmwareUrl picks the path.
 * public/vibe/VibeHost.worklet.js runs it through VibeCore. Plan: thoughts/shared/plans/2026-12-17-vibe-host.md.
 * Integration pattern: LaceSynth.
 */
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { vibeFirmwareUrl } from './vibeFirmwareParams';

export interface VibeHostConfig {
  /** Firmware id: a built-in under public/vibe/fw/ or a hub firmware under public/vibe/hub/. */
  firmwareId: string;
  /** Param values by param index (param_info order). Missing = firmware default. */
  params: Record<number, number>;
  /** Firmware store files (vibe_host_store), base64 by file name. */
  store: Record<string, string>;
}

export const DEFAULT_VIBE_HOST: VibeHostConfig = { firmwareId: 'obervave', params: {}, store: {} };

export interface VibeParamInfo {
  index: number; id: string; name: string; min: number; max: number; def: number;
  unit: string; steps: number; choices: string[] | null; group: string;
}

export interface VibeFrame {
  screen: Uint16Array;
  leds: { padRgb: Uint32Array; padLevel: Float32Array; buttonRgb: Uint32Array; buttonLevel: Float32Array; ring: Float32Array; ringBipolar: Float32Array };
  labels: string[];
  changed: [number, number][];
}

/** VIBE ABI event types (vibe_sdk.h). */
export const VIBE_EVENT = { PAD: 1, KEY: 2, BUTTON: 3, ENCODER: 4, TOUCH: 16, FADER: 17, SAVE: 18 } as const;

const toBase64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};
const fromBase64 = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export class VibeHostSynth implements DevilboxSynth {
  readonly name = 'VibeHostSynth';
  readonly output: GainNode;
  private config: VibeHostConfig;
  private _worklet: AudioWorkletNode | null = null;
  private _ready = false;
  private _pending: { note: number; velocity: number }[] = [];
  private _params: VibeParamInfo[] = [];
  private _frameWaiters: ((f: VibeFrame) => void)[] = [];
  private _saveWaiters: ((files: Record<string, Uint8Array>) => void)[] = [];
  private static workletLoadPromise: Promise<void> | null = null;
  private static wasmCache = new Map<string, Promise<ArrayBuffer>>();
  /** Bumped per firmware load, so a slow load for a firmware the user already left is dropped. */
  private _loadGen = 0;

  constructor(config: Partial<VibeHostConfig> = {}) {
    this.config = { ...DEFAULT_VIBE_HOST, ...config };
    this.output = getDevilboxAudioContext().createGain();
    void this.init();
  }

  private async init(): Promise<void> {
    const gen = ++this._loadGen;
    try {
      const ctx = getDevilboxAudioContext();
      const baseUrl = import.meta.env.BASE_URL || '/';
      VibeHostSynth.workletLoadPromise ??= ctx.audioWorklet.addModule(`${baseUrl}vibe/VibeHost.worklet.js`);
      await VibeHostSynth.workletLoadPromise;
      const id = this.config.firmwareId;
      let wasm = VibeHostSynth.wasmCache.get(id);
      if (!wasm) {
        wasm = fetch(vibeFirmwareUrl(id)).then((r) => {
          if (!r.ok) throw new Error(`VIBE firmware ${id}: HTTP ${r.status}`);
          return r.arrayBuffer();
        });
        VibeHostSynth.wasmCache.set(id, wasm);
        wasm.catch(() => VibeHostSynth.wasmCache.delete(id));
      }
      const buf = await wasm;
      if (gen !== this._loadGen) return;
      const wasmBinary = buf.slice(0);
      this._worklet = new AudioWorkletNode(ctx, 'vibe-host-processor', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      this._worklet.port.onmessage = (e: MessageEvent) => this.onMessage(e.data);
      const files: Record<string, Uint8Array> = {};
      for (const [name, b64] of Object.entries(this.config.store)) files[name] = fromBase64(b64);
      this._worklet.port.postMessage({ type: 'init', wasmBinary, sampleRate: ctx.sampleRate, files }, [wasmBinary]);
      this._worklet.connect(this.output);
      connectKeepalive(this._worklet, ctx);
    } catch (err) {
      console.error('[VibeHostSynth] init failed:', err);
    }
  }

  private onMessage(msg: { type: string; [k: string]: unknown }): void {
    if (msg.type === 'ready') {
      this._params = msg.params as VibeParamInfo[];
      this._ready = true;
      for (const [i, v] of Object.entries(this.config.params)) this.post({ type: 'setParam', index: Number(i), value: v });
      for (const n of this._pending) this.post({ type: 'noteOn', ...n });
      this._pending = [];
    } else if (msg.type === 'frame') {
      const f = msg as unknown as VibeFrame;
      this._frameWaiters.splice(0).forEach((w) => w(f));
    } else if (msg.type === 'saved') {
      const files = msg.files as Record<string, Uint8Array>;
      this._saveWaiters.splice(0).forEach((w) => w(files));
    } else if (msg.type === 'error') {
      console.error('[VibeHostSynth]', msg.message);
    } else if (msg.type === 'log') {
      console.debug('[VibeHost firmware]', msg.text);
    }
  }

  private post(msg: Record<string, unknown>): void { this._worklet?.port.postMessage(msg); }

  get ready(): boolean { return this._ready; }
  /** The firmware's param_info list (empty until ready). */
  get params(): readonly VibeParamInfo[] { return this._params; }

  applyConfig(config: Partial<VibeHostConfig>): void {
    const prev = this.config.params;
    const prevFirmware = this.config.firmwareId;
    this.config = { ...this.config, ...config };
    if (this.config.firmwareId !== prevFirmware) { this.reloadFirmware(); return; }
    if (!this._ready || !config.params) return;
    for (const [i, v] of Object.entries(config.params)) {
      if (prev[Number(i)] !== v) this.post({ type: 'setParam', index: Number(i), value: v });
    }
  }

  /** Swaps the firmware: drops the running worklet and boots the new firmware with the current params and store. */
  private reloadFirmware(): void {
    this.stopWorklet();
    this._ready = false;
    this._params = [];
    void this.init();
  }

  private stopWorklet(): void {
    this.post({ type: 'dispose' });
    this._worklet?.disconnect();
    this._worklet = null;
  }

  /** Panel input: button, encoder, pad, key, touch (VIBE_EVENT types). */
  sendEvent(eventType: number, id: number, down: boolean, value = 0): void {
    this.post({ type: 'event', eventType, id, down, value });
  }

  /** Screen (RGB565 480x320), LEDs, button labels and params the firmware changed since the last frame. */
  requestFrame(): Promise<VibeFrame> {
    return new Promise((resolve) => { this._frameWaiters.push(resolve); this.post({ type: 'frame' }); });
  }

  /** Sends the SAVE event and returns the firmware store as base64 files, for VibeHostConfig.store. */
  async saveStore(): Promise<Record<string, string>> {
    if (!this._ready) return this.config.store;
    const files = await new Promise<Record<string, Uint8Array>>((resolve) => { this._saveWaiters.push(resolve); this.post({ type: 'save' }); });
    const out: Record<string, string> = {};
    for (const [name, data] of Object.entries(files)) out[name] = toBase64(data);
    return out;
  }

  // `time` (AudioContext seconds) travels with the note: the worklet holds a note sent ahead until its frame
  triggerAttack(frequency: number | string, time?: number, velocity?: number): this {
    const note = typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(69 + 12 * Math.log2(frequency / 440));
    const vel = Math.max(1, Math.min(127, Math.round((velocity ?? 0.8) * 127)));
    if (this._ready) this.post({ type: 'noteOn', note, velocity: vel, time });
    else this._pending.push({ note, velocity: vel });
    return this;
  }

  triggerRelease(frequency?: number | string, time?: number): this {
    if (frequency === undefined) { this.post({ type: 'allNotesOff', time }); this._pending = []; return this; }
    const note = typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(69 + 12 * Math.log2(frequency / 440));
    this.post({ type: 'noteOff', note, time });
    return this;
  }

  /** Param by index (`p<index>` or the index as a string), value in the param's own range. */
  set(param: string, value: number): void {
    const index = Number(param.startsWith('p') ? param.slice(1) : param);
    if (!Number.isInteger(index)) return;
    this.applyConfig({ params: { ...this.config.params, [index]: value } });
  }

  dispose(): void {
    this._loadGen++;
    this.stopWorklet();
    this.output.disconnect();
  }
}
