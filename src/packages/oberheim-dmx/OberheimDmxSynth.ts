/**
 * OberheimDmxSynth.ts - plays the DMX: its voice cards, mixer and processor board (dmx-wasm, ported from MAME's driver)
 * behind public/oberheim-dmx/OberheimDMX.worklet.js. One machine per instrument, shared by all tracker channels: a card
 * plays one sound at a time, whoever asks. Without the user's ROM files it is silent. Integration pattern: LemusSynth.
 */
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import type { PackageConfig } from '@engine/registry/SynthDescriptor';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { endWorklet } from '@engine/audio/endWorklet';
import { addWorkletModuleOnce } from '@engine/audio/loadOnce';
import { loadROM } from '@engine/mame/MAMEROMStore';
import { getInstrumentStoreRefOrNull } from '@/stores/storeAccess';
import { PARAMS, at, dmxValues, hitOf, packRam, unpackRam } from './machine';
import { ROM_KEY, hasFirmware, hasSamples } from './romFiles';

const toMidi = (note: number | string): number =>
  typeof note === 'string' ? noteToMidi(note) : Math.round(12 * Math.log2(note / 440) + 69);
const VELOCITY = at('velocity');

/** What the views show of a running machine */
export interface DmxStatus {
  /** Whether the user's ROM files are there; null while the store is asked */
  samples: boolean | null;
  firmware: boolean;
  /** 16 characters */
  display: string;
}
export const DMX_AT_REST: DmxStatus = { samples: null, firmware: false, display: '' };

/** All running machines: they take the same ROM files */
const live = new Set<OberheimDmxSynth>();

export class OberheimDmxSynth implements DevilboxSynth {
  readonly name = 'OberheimDmxSynth';
  readonly output: GainNode;

  status: DmxStatus = DMX_AT_REST;
  private readonly listeners = new Set<() => void>();

  private readonly instrumentId: number | undefined;
  private worklet: AudioWorkletNode | null = null;
  private params: number[];
  /** The buttons as the store has them. The panel holds a button here only, and a write to the store must not let go of it. */
  private storedButtons: number[];
  private state: number[] | undefined;
  private rom: Uint8Array | null = null;
  private isInitialized = false;
  private isDisposed = false;
  private pendingNotes: object[] = [];
  private unsubscribe = (): void => undefined;
  private song = { bpm: 125, isPlaying: false };
  private readonly initPromise: Promise<void>;

  constructor(config: Partial<PackageConfig> = {}, instrumentId?: number) {
    this.instrumentId = instrumentId;
    this.output = getDevilboxAudioContext().createGain();
    this.params = dmxValues(config.params, false);
    this.storedButtons = [...this.params];
    this.state = config.state;
    live.add(this);
    this.initPromise = this.initialize();
  }

  async ensureInitialized(): Promise<void> {
    return this.initPromise;
  }

  private async initialize(): Promise<void> {
    const context = getDevilboxAudioContext();
    const base = `${import.meta.env.BASE_URL || '/'}oberheim-dmx/OberheimDMX`;
    const stored = loadROM(ROM_KEY).catch(() => null); // no store, no ROM
    await addWorkletModuleOnce(context, `${base}.worklet.js`);
    if (this.isDisposed) return;

    // On use: the registry loads this file at start, and the store would bring Tone.js with it
    const { useTransportStore } = await import('@stores/useTransportStore');
    if (this.isDisposed) return;
    this.song = useTransportStore.getState();
    this.unsubscribe = useTransportStore.subscribe((now, before) => {
      this.song = now;
      if (now.bpm !== before.bpm || now.isPlaying !== before.isPlaying) this.sendTransport();
    });

    const [wasm, js] = await Promise.all([fetch(`${base}.wasm`), fetch(`${base}.js`)]);
    if (!wasm.ok) throw new Error(`Failed to load OberheimDMX.wasm: ${wasm.status}`);
    if (!js.ok) throw new Error(`Failed to load OberheimDMX.js: ${js.status}`);
    const [wasmBinary, code, rom] = await Promise.all([wasm.arrayBuffer(), js.text(), stored]);
    if (this.isDisposed) return;
    this.rom ??= rom;

    // The worklet scope has no URL; Emscripten only needs it to exist
    const jsCode = `if(typeof URL==="undefined"){globalThis.URL=class{constructor(p,b){this.href=(b||"")+p;this.pathname=p;}};}\n${code}`;
    const worklet = new AudioWorkletNode(context, 'oberheim-dmx-processor', { outputChannelCount: [2], numberOfOutputs: 1 });
    this.worklet = worklet;
    const ready = new Promise<void>((resolve) => {
      worklet.port.onmessage = ({ data }) => {
        if (data.type === 'ready') { this.start(); resolve(); }
        else if (data.type === 'display') this.show({ display: String.fromCharCode(...data.text) });
        else if (data.type === 'ram') this.keepRam(data.data);
        else if (data.type === 'error') { console.error('DMX error:', data.message); resolve(); }
      };
    });
    worklet.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: context.sampleRate });
    worklet.connect(this.output);
    try { connectKeepalive(worklet, context); } catch { /* keepalive failed */ }
    await ready;
  }

  /** The engine runs: give it the memory, the ROM files, the controls and the notes that waited */
  private start(): void {
    if (this.isDisposed) return;
    this.isInitialized = true;
    if (this.state?.length) this.post({ type: 'loadRam', data: unpackRam(this.state) });
    this.sendRom();
    this.post({ type: 'setParams', values: this.params });
    this.sendTransport();
    for (const message of this.pendingNotes) this.post(message);
    this.pendingNotes = [];
    const id = this.instrumentId;
    // On use: the dialog store asks the registry, which is being made while this file loads
    if (!this.status.samples && id !== undefined) void import('@stores/useRomDialogStore').then((m) => { m.showRomDialogForInstrument(id, 'OberheimDMX', 'loaded'); });
  }

  /** A played note asks for the missing sound ROMs (once: Skip is remembered for the session). */
  private askForRomOnPlay(): void {
    const id = this.instrumentId;
    if (this.isInitialized && !this.status.samples && id !== undefined) void import('@stores/useRomDialogStore').then((m) => { m.showRomDialogForInstrument(id, 'OberheimDMX', 'played'); });
  }

  private post(message: object): void {
    if (this.isInitialized) this.worklet?.port.postMessage(message);
  }

  private sendRom(): void {
    const samples = hasSamples(this.rom), firmware = samples && hasFirmware(this.rom);
    this.show({ samples, firmware, display: '' });
    if (samples) this.post({ type: 'rom', data: this.rom, firmware });
  }

  private sendTransport(): void {
    this.post({ type: 'transport', bpm: this.song.bpm, playing: this.song.isPlaying });
  }

  /** The firmware's memory has settled after a button: it goes into the song */
  private keepRam(ram: Uint8Array): void {
    if (this.instrumentId === undefined) return;
    this.state = packRam(ram);
    const store = getInstrumentStoreRefOrNull()?.getState();
    const stored = store?.instruments.find((i) => i.id === this.instrumentId)?.oberheimDmx;
    store?.updateInstrumentRealtime(this.instrumentId, { oberheimDmx: { ...stored, params: stored?.params ?? this.params, state: this.state } });
  }

  private show(change: Partial<DmxStatus>): void {
    this.status = { ...this.status, ...change };
    for (const listener of this.listeners) listener();
  }

  /** For the views: called when `status` is another one */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** ROM files from the upload dialog: every running DMX takes them */
  loadROM(_bank: number, data: Uint8Array): void {
    for (const synth of live) {
      synth.rom = data;
      synth.sendRom();
    }
  }

  applyConfig(config: Partial<PackageConfig>): void {
    // `state` is the machine's own memory, which it wrote itself: read once, at the start
    if (!config.params) return;
    dmxValues(config.params).forEach((value, index) => {
      if (PARAMS[index].button && value === this.storedButtons[index]) return;
      this.storedButtons[index] = value;
      this.setRow(index, value);
    });
  }

  /** One row at once. The panel's buttons come this way: two store writes in one frame become one, and a tap would be lost. */
  setRow(index: number, value: number): void {
    if (value === this.params[index]) return;
    this.params[index] = value;
    this.post({ type: 'setParam', index, value });
  }

  // `time` (AudioContext seconds) travels with the note: the worklet holds a note sent ahead until its frame
  triggerAttack(note: number | string, time?: number, velocity = 1): this {
    const hit = hitOf(toMidi(note), Math.min(1, Math.max(0, velocity)), this.params[VELOCITY] > 0.5);
    if (!hit) return this;
    this.askForRomOnPlay();
    const message = { type: 'noteOn', ...hit };
    if (this.isInitialized) this.post({ ...message, time });
    else if (!this.isDisposed) this.pendingNotes.push(message);
    return this;
  }

  /** A struck drum rings out, as on the unit. A release of no key in particular (Stop) drops the notes sent ahead. */
  triggerRelease(note?: number | string, time?: number): this {
    if (note === undefined) {
      this.pendingNotes = [];
      this.post({ type: 'allNotesOff', time });
    }
    return this;
  }

  /** A volume command of the channel that struck the drum */
  setKeyLevel(key: number, level: number, time: number): void {
    const hit = hitOf(key, level, false);
    if (hit && this.params[VELOCITY] <= 0.5) this.post({ type: 'level', card: hit.card, level: hit.level, time });
  }

  /** `param` is a table key (e.g. 'bass_volume'), value in the control's own units */
  set(param: string, value: number): void {
    const index = PARAMS.findIndex((p) => p.key === param);
    if (index >= 0) this.setRow(index, value);
  }

  get(param: string): number | undefined {
    return this.params[PARAMS.findIndex((p) => p.key === param)];
  }

  dispose(): void {
    this.isDisposed = true;
    live.delete(this);
    this.unsubscribe();
    if (this.worklet) endWorklet(this.worklet);
    this.worklet = null;
    this.isInitialized = false;
  }
}
