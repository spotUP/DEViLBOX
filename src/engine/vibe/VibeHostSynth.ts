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
import { useTransportStore } from '@/stores/useTransportStore';
import vibeFirmwareFlags from './vibeFirmwareFlags.json';
import { endWorklet } from '@engine/audio/endWorklet';
import { wakeMaster } from '@engine/audio/masterIdle';
import { addWorkletModuleOnce } from '@engine/audio/loadOnce';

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
  /** SDK 24 Link bytes (parseVibeLink); null when the firmware has no Link */
  link: Uint8Array | null;
  /** SDK 2 rear panel: [CV OUT volts, GATE OUT volts, CV IN volts, IN 1 mode, IN 2 mode, inputs linked]; null before SDK 2 */
  rear: number[] | null;
  changed: [number, number][];
}

/** VIBE ABI event types (vibe_sdk.h). */
export const VIBE_EVENT = { PAD: 1, KEY: 2, BUTTON: 3, ENCODER: 4, PEDAL: 6, CLOCK: 7, TRANSPORT: 8, TOUCH: 16, FADER: 17, SAVE: 18 } as const;

/** What the firmware asked the host for (vibe_host_request, media ops): drives VibeHostIoBar. */
export interface VibeHostRequests {
  /** VIBE_REQ_AUDIO_INPUT: IN 1 / IN 2 are on; connect a source to `input`. */
  audioInput: boolean;
  /** the firmware looked for media (vibe_media_sources): offer a file loader. */
  media: boolean;
  /** bumped on vibe_media_add(1): the firmware's own "add" row asks the user to pick files now. */
  mediaAddSeq: number;
}
const VIBE_REQ_AUDIO_INPUT = 2;

const toBase64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};
const fromBase64 = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export class VibeHostSynth implements DevilboxSynth {
  readonly name = 'VibeHostSynth';
  readonly output: GainNode;
  /** IN 1 / IN 2 of the firmware (stereo); silent until the firmware asks for audio input. */
  readonly input: GainNode;
  private _requests: VibeHostRequests = { audioInput: false, media: false, mediaAddSeq: 0 };
  private _requestListeners = new Set<() => void>();
  /** Files loaded for the media source, sent again when the firmware reloads. */
  private _media: { name: string; bytes: Uint8Array }[] = [];
  private config: VibeHostConfig;
  private _worklet: AudioWorkletNode | null = null;
  private _ready = false;
  /** Keys pressed and released before the firmware runs, in order. */
  private _pending: { type: 'noteOn' | 'noteOff'; note: number; velocity?: number }[] = [];
  private _params: VibeParamInfo[] = [];
  private _frameWaiters: ((f: VibeFrame) => void)[] = [];
  private _saveWaiters: ((files: Record<string, Uint8Array>) => void)[] = [];
  private static wasmCache = new Map<string, Promise<ArrayBuffer>>();
  /** Bumped per firmware load, so a slow load for a firmware the user already left is dropped. */
  private _loadGen = 0;
  /** The tracker is the host transport (a DAW to the plugin): play / stop and its BPM reach VIBE_EV_TRANSPORT. */
  private _unsubTransport = useTransportStore.subscribe((s, prev) => {
    if (s.isPlaying !== prev.isPlaying || (s.isPlaying && s.bpm !== prev.bpm)) this.sendTransport(!prev.isPlaying);
  });

  constructor(config: Partial<VibeHostConfig> = {}) {
    this.config = { ...DEFAULT_VIBE_HOST, ...config };
    this.output = getDevilboxAudioContext().createGain();
    this.input = getDevilboxAudioContext().createGain();
    void this.init();
  }

  private async init(): Promise<void> {
    const gen = ++this._loadGen;
    try {
      const ctx = getDevilboxAudioContext();
      const baseUrl = import.meta.env.BASE_URL || '/';
      await addWorkletModuleOnce(ctx, `${baseUrl}vibe/VibeHost.worklet.js`);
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
      this._worklet = new AudioWorkletNode(ctx, 'vibe-host-processor', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      this._worklet.port.onmessage = (e: MessageEvent) => this.onMessage(e.data);
      const files: Record<string, Uint8Array> = {};
      for (const [name, b64] of Object.entries(this.config.store)) files[name] = fromBase64(b64);
      // keybed-only firmwares (measured by tools/vibe-hub-check.ts) take tracker notes as KEY events, the rest as MIDI notes
      // armPlay: Play-button-and-transport firmwares (drumtonic) get one Play press on the first song play (VibeCore)
      const flags = (vibeFirmwareFlags as Record<string, { noteInput?: 'keys'; armPlay?: boolean }>)[id];
      const noteInput = flags?.noteInput ?? 'midi', armPlay = flags?.armPlay ?? false;
      this._worklet.port.postMessage({ type: 'init', wasmBinary, sampleRate: ctx.sampleRate, files, noteInput, armPlay }, [wasmBinary]);
      this._worklet.connect(this.output);
      this.input.connect(this._worklet);
      if (this._media.length) this.post({ type: 'media', files: this._media.map((f) => ({ name: f.name, bytes: f.bytes.slice() })) });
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
      for (const n of this._pending) this.post(n);
      this._pending = [];
      if (useTransportStore.getState().isPlaying) this.sendTransport(true);
    } else if (msg.type === 'frame') {
      const f = msg as unknown as VibeFrame;
      this._frameWaiters.splice(0).forEach((w) => w(f));
    } else if (msg.type === 'saved') {
      const files = msg.files as Record<string, Uint8Array>;
      this._saveWaiters.splice(0).forEach((w) => w(files));
    } else if (msg.type === 'request') {
      const r = this._requests, what = msg.what;
      this._requests = {
        audioInput: r.audioInput || what === VIBE_REQ_AUDIO_INPUT,
        media: r.media || what === 'media' || what === 'media-add',
        mediaAddSeq: r.mediaAddSeq + (what === 'media-add' ? 1 : 0),
      };
      this._requestListeners.forEach((l) => l());
    } else if (msg.type === 'error') {
      console.error('[VibeHostSynth]', msg.message);
    } else if (msg.type === 'log') {
      console.debug('[VibeHost firmware]', msg.text);
    }
  }

  /** What the firmware asked for so far (a new object on each change, for useSyncExternalStore). */
  get requests(): VibeHostRequests { return this._requests; }
  onRequestsChange(listener: () => void): () => void {
    this._requestListeners.add(listener);
    return () => { this._requestListeners.delete(listener); };
  }

  // shortcut: a play from mid-song starts the firmware's position at beat 0; pass the song position when a firmware needs it
  private sendTransport(fromTop: boolean): void {
    const { isPlaying, bpm } = useTransportStore.getState();
    if (this._ready) this.post({ type: 'transport', playing: isPlaying, bpm: isPlaying ? bpm : 0, fromTop: isPlaying && fromTop });
  }

  /** Raw MIDI to the firmware as VIBE_EV_MIDI (CCs, bend, aftertouch, program change), the way the hub page forwards
   *  Web MIDI; clock, START, CONTINUE and STOP become the firmware's transport (VibeCore.realtime). */
  midiIn(status: number, d1: number, d2: number): void {
    if (this._ready) this.post({ type: 'midi', bytes: [status, d1, d2] });
  }

  /** Pitch wheel -1..1 (pitchWheel.ts default form) as a MIDI pitch-bend message, channel 1. */
  pitchBend(bend: number): void {
    const v = Math.max(0, Math.min(16383, Math.round(8192 + bend * (bend < 0 ? 8192 : 8191))));
    this.midiIn(0xE0, v & 127, v >> 7);
  }

  /** Files (MP3, WAV, ...) for the firmware's media source; the firmware reads and decodes the raw bytes itself. */
  addMediaFiles(files: { name: string; bytes: Uint8Array }[]): void {
    this._media.push(...files);
    this.post({ type: 'media', files: files.map((f) => ({ name: f.name, bytes: f.bytes.slice() })) });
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
    this._requests = { audioInput: false, media: false, mediaAddSeq: 0 };
    this._requestListeners.forEach((l) => l());
    void this.init();
  }

  private stopWorklet(): void {
    try { this.input.disconnect(); } catch { /* not connected yet */ }
    endWorklet(this._worklet);
    this._worklet = null;
  }

  /** Panel input: button, encoder, pad, key, touch (VIBE_EVENT types). */
  sendEvent(eventType: number, id: number, down: boolean, value = 0): void {
    wakeMaster(); // a firmware's keys and PLAY go straight to it: in a silent app the master is out of the graph
    this.post({ type: 'event', eventType, id, down, value });
  }

  /** The voltage at the rear CV IN jack (-5..+5 V), read by the firmware's vibe_cv_in(). */
  setCvIn(volts: number): void {
    this.post({ type: 'cvin', volts });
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
    else this._pending.push({ type: 'noteOn', note, velocity: vel });
    return this;
  }

  triggerRelease(frequency?: number | string, time?: number): this {
    if (frequency === undefined) { this.post({ type: 'allNotesOff', time }); this._pending = []; return this; }
    const note = typeof frequency === 'string' ? noteToMidi(frequency) : Math.round(69 + 12 * Math.log2(frequency / 440));
    if (this._ready) this.post({ type: 'noteOff', note, time });
    else this._pending.push({ type: 'noteOff', note });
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
    this._unsubTransport();
    this.stopWorklet();
    this.output.disconnect();
  }
}
