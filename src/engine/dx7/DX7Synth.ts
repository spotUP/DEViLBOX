/**
 * DX7 Synth — VDX7 cycle-accurate Yamaha DX7 emulation (WASM)
 * Thin worklet wrapper. All DSP in WASM.
 * Requires 16KB firmware ROM to produce audio.
 */

import type { DevilboxSynth } from '@/types/synth';
import { endWorklet } from '@engine/audio/endWorklet';
import { fetchFile, singleLoad } from '@engine/audio/loadOnce';
import { RetryableStart } from '@engine/wasm/RetryableStart';
import { createWASMAssetsCache, loadWASMAssets } from '@engine/wasm/WASMSingletonBase';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { DX7_LIBRARY_DIR } from './dx7Library';
import { packDX7Voice } from './dx7sysex';
import { dx7VoiceTrimDb } from './dx7Loudness';
import type { Dx7VoiceStatus } from './dx7VoiceStatus';

const DX7_ROM_BYTES = 16384;

export interface DX7PatchBank {
  file: string;
  voices: string[];
}

export interface DX7PatchManifest {
  banks: DX7PatchBank[];
}

export class DX7Synth implements DevilboxSynth {
  readonly name = 'DX7Synth';
  readonly output: GainNode;
  /** Evens out the loudness of voices (dx7Loudness.ts); between the worklet and `output`, whose gain the instrument volume owns. */
  private readonly trim: GainNode;
  private _trimTimer: ReturnType<typeof setTimeout> | undefined;

  private workletNode: AudioWorkletNode | null = null;
  private static cache = createWASMAssetsCache();
  private static patchManifest: DX7PatchManifest | null = null;
  private static manifestLoad = singleLoad<DX7PatchManifest>();
  /** The firmware image given in the ROM dialog, for every DX7 of this session. */
  private static uploadedRom: ArrayBuffer | null = null;

  /** Every live instance, and who watches their voices (the editor's curve markers). */
  private static instances = new Set<DX7Synth>();
  private static voiceListeners = new Set<(status: Dx7VoiceStatus) => void>();

  /**
   * Live voice state of every DX7 voice (EG level and segment per operator, voice pitch, LFO), for the editor curves'
   * markers. The worklets report only while somebody is subscribed.
   */
  static subscribeVoiceStatus(cb: (status: Dx7VoiceStatus) => void): () => void {
    DX7Synth.voiceListeners.add(cb);
    if (DX7Synth.voiceListeners.size === 1) for (const s of DX7Synth.instances) s.send({ type: 'watchVoices', on: true });
    return () => {
      if (!DX7Synth.voiceListeners.delete(cb)) return;
      if (DX7Synth.voiceListeners.size === 0) for (const s of DX7Synth.instances) s.send({ type: 'watchVoices', on: false });
    };
  }

  /** Ask the firmware for the voice it is playing (155 VCED bytes); resolves null if it does not answer in time. */
  readVoice(timeoutMs = 400): Promise<Uint8Array | null> {
    return new Promise((resolve) => {
      if (!this.workletNode || !this._ready) { resolve(null); return; }
      const node = this.workletNode;
      const timer = setTimeout(() => { node.port.removeEventListener('message', onMsg); resolve(null); }, timeoutMs);
      const onMsg = (e: MessageEvent) => {
        if (e.data?.type !== 'vced') return;
        clearTimeout(timer);
        node.port.removeEventListener('message', onMsg);
        resolve(new Uint8Array(e.data.values as number[]));
      };
      node.port.addEventListener('message', onMsg);
      this.send({ type: 'getVced' });
    });
  }

  private audioContext: AudioContext;
  private _disposed = false;
  private readonly start = new RetryableStart(() => this.initWorklet(), () => {
    endWorklet(this.workletNode);
    this.workletNode = null;
  });
  private _ready = false;
  private _wasmLoaded = false;
  private _pendingMessages: Array<Record<string, unknown>> = [];
  private _romLoaded = false;
  private _currentBankFile = '';
  private _currentVoice = 0;
  private _onPatchChange: ((bankFile: string, voiceIndex: number, voiceName: string) => void) | null = null;
  private _vcedPresetName: string | undefined;
  /** Single-parameter edits saved with the instrument (config.dx7.vced), by VCED byte offset. */
  private _vcedEditsStart: Record<string, number> | undefined;

  private _libraryStart: { file: string; program: number } | undefined;

  private _sysexStart: Uint8Array | undefined;

  constructor(vcedPreset?: string, library?: { file: string; program: number }, sysex?: Uint8Array, vcedEdits?: Record<string, number>) {
    this.audioContext = getDevilboxAudioContext();
    this._libraryStart = library;
    this._sysexStart = sysex;
    this._vcedEditsStart = vcedEdits;
    this.output = this.audioContext.createGain();
    this.output.gain.value = 1.0;
    this.trim = this.audioContext.createGain();
    this.trim.connect(this.output);
    this._vcedPresetName = vcedPreset;
    DX7Synth.instances.add(this);
    if (DX7Synth.voiceListeners.size > 0) this.send({ type: 'watchVoices', on: true });
    this.start.begin();
  }

  /** Wait for WASM + ROM to be fully initialized */
  async ensureInitialized(): Promise<void> {
    return this.start.ready();
  }

  private loadAssets(): Promise<void> {
    return loadWASMAssets(this.audioContext, DX7Synth.cache, {
      dir: 'dx7', workletFile: 'DX7.worklet.js', wasmFile: 'DX7.wasm', jsFile: 'DX7.js',
      transformJS: (code) => code.replace(/import\.meta\.url/g, "'.'"),
    });
  }

  private async initWorklet(): Promise<void> {
    await Promise.all([this.loadAssets(), DX7Synth.fetchPatchManifest()]);
    if (this._disposed) return;

    this.workletNode = new AudioWorkletNode(this.audioContext, 'dx7-processor', {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
    });

    this.workletNode.port.onmessage = (e) => {
      const data = e.data;
      if (data.type === 'ready') {
        this._ready = true;
        this._romLoaded = true;
        for (const msg of this._pendingMessages) this.workletNode?.port.postMessage(msg);
        this._pendingMessages = [];
        // Load voices + patches, then resolve init when everything is ready
        this._finishInit();
      } else if (data.type === 'wasmLoaded') {
        this._wasmLoaded = true;
        this.tryAutoLoadRom();
      } else if (data.type === 'error') {
        console.error('[DX7]', data.message);
        if (!this._ready) this.start.fail(new Error(String(data.message)));
      } else if (data.type === 'voiceStatus') {
        for (const cb of DX7Synth.voiceListeners) cb({ voices: data.voices, lfo: data.lfo });
      } else if (data.type === 'patchName') {
        console.log(`[DX7] Patch ${data.index}: ${data.name}`);
      } else if (data.type === 'debugInfo') {
        console.log(`[DX7:DEBUG] State dump:`, data);
      } else if (data.type === 'debugLoadResult') {
        console.log(`[DX7:DEBUG] Load+check result:`, data);
      }
    };

    this.workletNode.connect(this.trim);
    this.workletNode.port.postMessage({
      type: 'init', sampleRate: this.audioContext.sampleRate,
      wasmBinary: DX7Synth.cache.wasmBinary, jsCode: DX7Synth.cache.jsCode,
    });
  }

  /** Load first patch bank, then resolve ensureInitialized() */
  private async _finishInit() {
    try {
      // Only load patch bank — dx7LoadSysex in the bridge handles BOTH internal RAM
      // and cartridge sync. Do NOT call loadVoices separately (causes double-load).
      await this.tryAutoLoadFirstPatchBank();
    } catch {
      // Non-fatal — synth works without patches, just silent
    }

    // A library voice saved with the instrument replaces the default first bank
    if (this._libraryStart) {
      await this.loadLibraryBank(this._libraryStart.file, this._libraryStart.program);
    }

    // An imported SysEx voice saved with the instrument (config.dx7.sysex)
    if (this._sysexStart) this.loadVoiceSysex(this._sysexStart);

    // If a VCED preset was requested, load it now
    if (this._vcedPresetName) {
      await this._loadVcedPreset(this._vcedPresetName);
    }

    // The saved edits lie over the voice. A voice load selects its program again after 100 ms (_loadVcedData), which
    // would take the edits away, so they follow after that.
    const edits = Object.entries(this._vcedEditsStart ?? {});
    if (edits.length > 0) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (this._disposed) return;
      for (const [offset, value] of edits) this.setVcedParam(Number(offset), Math.round(value));
    }

    this.start.done();
  }

  /** Load a named VCED preset (156-byte single-voice patch) */
  private async _loadVcedPreset(name: string): Promise<void> {
    if (this._disposed) return;
    await import('./dx7presets').then(({ DX7_VCED_PRESETS }) => {
      if (this._disposed) return;
      const preset = DX7_VCED_PRESETS.find(p => p.name === name);
      if (preset && preset.data.length === 156) {
        this._loadVcedData(preset.data.subarray(0, 155));
        console.log(`[DX7] Loaded VCED preset: ${name}`);
      } else {
        console.warn(`[DX7] VCED preset not found: ${name}`);
      }
    }).catch(err => {
      console.error(`[DX7] Failed to load VCED preset:`, err);
    });
  }

  /** An imported SysEx voice: a 4104-byte 32-voice bulk dump, or a 155-byte single voice (VCED). */
  loadVoiceSysex(bytes: Uint8Array) {
    if (bytes.length > 200) this.loadSysex(bytes.slice().buffer);
    else this._loadVcedData(bytes);
  }

  /** Load raw VCED data (155 bytes unpacked) via 32-voice bulk dump sysex.
   *  Places the packed voice at slot 0. The bridge's dx7LoadSysex handles
   *  writing to BOTH internal RAM and cartridge, plus sends program change 0. */
  _loadVcedData(vced: Uint8Array) {
    const packed = DX7Synth.vcedToVmem(vced);
    // Build 4104-byte bulk dump: voice 0 = our preset, voices 1-31 = init patch
    const sysex = new Uint8Array(4104);
    sysex[0] = 0xF0;
    sysex[1] = 0x43; // Yamaha
    sysex[2] = 0x00; // Channel 0
    sysex[3] = 0x09; // Format 9 = 32-voice bulk dump
    sysex[4] = 0x20; // Byte count MSB (4096)
    sysex[5] = 0x00; // Byte count LSB
    sysex.set(packed, 6); // Voice 0 at offset 6
    // Checksum
    let sum = 0;
    for (let i = 6; i < 4102; i++) sum += sysex[i];
    sysex[4102] = (-sum) & 0x7F;
    sysex[4103] = 0xF7;
    // Bridge dx7LoadSysex: memcpy to 0x1000, cartridge update, setBank(0),
    // and program change 0 via serial. The serial PC needs firmware CPU cycles
    // to process — send a redundant PC after 100ms to ensure EGS reloads.
    this.loadSysex(sysex.buffer);
    setTimeout(() => { if (!this._disposed) this.selectVoice(0); }, 100);
    console.log(`[DX7] _loadVcedData: sent 4104-byte bulk dump`);
  }

  /** Convert VCED (155 bytes unpacked) to VMEM (128 bytes packed) */
  static vcedToVmem(vced: Uint8Array): Uint8Array {
    return packDX7Voice(vced);
  }

  /** Load a VCED preset by name (public API for preset switching) */
  loadVcedPreset(name: string) {
    if (this._ready) {
      this._loadVcedPreset(name);
    } else {
      this._vcedPresetName = name;
    }
  }

  /** The uploaded ROM, else one from the well-known paths. Without a ROM the start fails, so nobody waits for its sound. */
  private async tryAutoLoadRom() {
    if (DX7Synth.uploadedRom) { this.loadFirmware(DX7Synth.uploadedRom); return; }
    const baseUrl = import.meta.env.BASE_URL || '/';
    const romPaths = [
      `${baseUrl}roms/dx7/DX7-V1-8.OBJ`,
      `${baseUrl}roms/dx7/dx7_rom.bin`,
      `${baseUrl}roms/dx7/DX7_ROM.bin`,
      `${baseUrl}roms/dx7/firmware.bin`,
      `${baseUrl}roms/gearmulator/extracted/dx7.bin`,
    ];

    for (const path of romPaths) {
      try {
        const resp = await fetch(path);
        if (resp.ok) {
          const data = await resp.arrayBuffer();
          if (data.byteLength === DX7_ROM_BYTES) {
            console.log(`[DX7] Auto-loaded ROM from ${path}`);
            this.loadFirmware(data);
            return;
          }
        }
      } catch { /* try next */ }
    }
    if (this._disposed) return;
    this.start.fail(new Error('The DX7 firmware ROM is missing'));
    this.romMissing = true;
    await DX7Synth.requestRom('loaded');
  }

  /** Set when no firmware ROM was found; a played note asks for it. */
  private romMissing = false;

  /** Ask for the ROM of the song's DX7 instrument: noted while loading, the app's "ROM Required" dialog on a played note. */
  private static async requestRom(reason: 'loaded' | 'played'): Promise<void> {
    try {
      const [{ useInstrumentStore }, { showRomDialogForInstrument }] = await Promise.all([
        import('@/stores/useInstrumentStore'), import('@/stores/useRomDialogStore'),
      ]);
      // One firmware image serves every DX7 of the session, so every DX7 of the song misses it: noted on the first
      // one only, the editor of a second DX7 said nothing of a ROM.
      for (const instrument of useInstrumentStore.getState().instruments) {
        if (instrument.synthType === 'DX7') showRomDialogForInstrument(instrument.id, instrument.synthType, reason);
      }
    } catch (err) {
      console.warn('[DX7] The ROM dialog did not open:', err);
    }
  }

  /** The image is there for every DX7: none of them is noted as missing its ROM any more. */
  private static async romArrived(): Promise<void> {
    try {
      const [{ useInstrumentStore }, { useRomDialogStore }] = await Promise.all([
        import('@/stores/useInstrumentStore'), import('@/stores/useRomDialogStore'),
      ]);
      for (const instrument of useInstrumentStore.getState().instruments) {
        if (instrument.synthType === 'DX7') useRomDialogStore.getState().romArrived(instrument.id);
      }
    } catch { /* the notes stay until the page is left */ }
  }

  /** The ROM dialog's upload (ToneEngine.loadSynthROM): keep the image and start again. */
  loadROM(_bank: number, data: Uint8Array): void {
    if (data.byteLength !== DX7_ROM_BYTES) throw new Error(`A DX7 firmware ROM has ${DX7_ROM_BYTES} bytes, this file has ${data.byteLength}`);
    DX7Synth.uploadedRom = data.slice().buffer;
    this.romMissing = false;
    void DX7Synth.romArrived();
    this.start.ready().catch(() => { /* logged by RetryableStart */ });
  }

  /** Auto-load the first patch bank from manifest */
  private async tryAutoLoadFirstPatchBank() {
    const manifest = await DX7Synth.fetchPatchManifest();
    if (manifest && manifest.banks.length > 0) {
      // Load rom1a.syx first if available, otherwise first bank
      const preferred = manifest.banks.find(b => b.file === 'rom1a.syx') ?? manifest.banks[0];
      await this.loadPatchBank(preferred.file, 0);
    }
  }

  /** Fetch patch manifest (cached, shared across instances) */
  static async fetchPatchManifest(): Promise<DX7PatchManifest | null> {
    if (DX7Synth.patchManifest) return DX7Synth.patchManifest;
    return DX7Synth.manifestLoad(async () => {
      const baseUrl = import.meta.env.BASE_URL || '/';
      const resp = await fetchFile(`${baseUrl}roms/dx7/Patches/manifest.json`);
      const data = await resp.json() as DX7PatchManifest;
      DX7Synth.patchManifest = data;
      console.log(`[DX7] Loaded patch manifest: ${data.banks.length} banks, ${data.banks.length * 32} voices`);
      return data;
    }).catch(() => null);
  }

  /** Get available patch banks (from manifest) */
  static getPatchManifest(): DX7PatchManifest | null {
    return DX7Synth.patchManifest;
  }

  /** Load a sysex patch bank by filename and optionally select a voice */
  async loadPatchBank(bankFile: string, voiceIndex = 0, dir = 'roms/dx7/Patches/') {
    const baseUrl = import.meta.env.BASE_URL || '/';
    try {
      const resp = await fetch(`${baseUrl}${dir}${bankFile}`);
      if (!resp.ok) throw new Error(`Failed to fetch ${bankFile}`);
      const data = await resp.arrayBuffer();
      console.log(`[DX7] loadPatchBank: ${bankFile} (${data.byteLength} bytes), voiceIndex=${voiceIndex}`);
      this.loadSysex(data);
      this._currentBankFile = bankFile;
      await new Promise<void>(resolve => setTimeout(() => {
        this.selectVoice(voiceIndex);
        resolve();
      }, 100));
    } catch (err) {
      console.error(`[DX7] Failed to load patch bank ${bankFile}:`, err);
    }
  }

  /** Load a bank from the curated library (public/data/sysex/dx7) and select a voice. */
  async loadLibraryBank(bankFile: string, voiceIndex = 0) {
    await this.loadPatchBank(bankFile, voiceIndex, DX7_LIBRARY_DIR);
  }

  /** Select a voice within the currently loaded bank (0-31) */
  selectVoice(index: number) {
    const voiceIndex = Math.max(0, Math.min(31, Math.round(index)));
    this._currentVoice = voiceIndex;
    this.send({ type: 'programChange', program: voiceIndex });
    this.scheduleTrim();
    // Notify listener
    if (this._onPatchChange) {
      const manifest = DX7Synth.patchManifest;
      const bank = manifest?.banks.find(b => b.file === this._currentBankFile);
      const voiceName = bank?.voices[voiceIndex] ?? `Voice ${voiceIndex + 1}`;
      this._onPatchChange(this._currentBankFile, voiceIndex, voiceName);
    }
  }

  /** Register callback for patch changes */
  onPatchChange(cb: (bankFile: string, voiceIndex: number, voiceName: string) => void) {
    this._onPatchChange = cb;
  }

  get currentBankFile(): string { return this._currentBankFile; }
  get currentVoice(): number { return this._currentVoice; }

  /** Load 16KB firmware ROM */
  loadFirmware(data: ArrayBuffer) {
    if (this._wasmLoaded && this.workletNode) {
      this.workletNode.port.postMessage({ type: 'loadFirmware', data });
    }
  }

  /** Load factory voice banks (multiples of 4096 bytes) */
  loadVoices(data: ArrayBuffer) {
    this.send({ type: 'loadVoices', data });
  }

  /** Load DX7 sysex data (4104 bytes for 32-voice bulk dump) */
  loadSysex(data: ArrayBuffer) {
    this.send({ type: 'loadSysex', data });
    this.scheduleTrim();
  }

  /**
   * After a voice load, once the firmware has processed it: read the voice it now plays and set the output trim that gives
   * it the level of the default voice. Computed once per distinct voice; a knob edit (setVcedParam) does not come here, so
   * tweaking a sound never moves its level underneath the hand.
   */
  private scheduleTrim(delayMs = 250) {
    clearTimeout(this._trimTimer);
    this._trimTimer = setTimeout(async () => {
      if (this._disposed) return;
      const bytes = await this.readVoice();
      if (!bytes || this._disposed) return;
      this.trim.gain.value = Math.pow(10, dx7VoiceTrimDb(bytes) / 20);
    }, delayMs);
  }

  /** Set a single VCED voice parameter via SysEx parameter change message.
   *  paramNum: 0-155 (VCED byte offset), value: 0-99 (or max for that param).
   *  This sends a DX7 SysEx parameter change: F0 43 10 gg pp dd F7 */
  setVcedParam(paramNum: number, value: number) {
    const group = paramNum > 127 ? 0x01 : 0x00; // pp bits for params 128-155
    const paramByte = paramNum > 127 ? paramNum - 128 : paramNum;
    const sysex = new Uint8Array([0xF0, 0x43, 0x10, group, paramByte, value & 0x7F, 0xF7]);
    this.send({ type: 'loadSysex', data: sysex.buffer });
  }

  private send(msg: Record<string, unknown>) {
    if (this._ready && this.workletNode) this.workletNode.port.postMessage(msg);
    else this._pendingMessages.push(msg);
  }

  private _currentMidiNote = 69;
  /** A tracker effect left the pitch away from its note. */
  private _slid = false;

  // `time` (AudioContext seconds) travels with the note: the worklet holds a note sent ahead until its frame,
  // so a main-thread stall that delivers rows late and bunched does not move them.
  triggerAttack(note: string | number, time?: number, velocity = 1) {
    const midi = typeof note === 'string' ? noteToMidi(note) : note;
    this._currentMidiNote = midi;
    if (this.romMissing) void DX7Synth.requestRom('played');
    // One bend for every channel: a slide left behind must not detune this note
    if (this._slid) this.sendSlide(0);
    // velocity is 0..1; the bridge's velocity table has 128 entries, so a stray value above 1 must not reach it
    this.send({ type: 'noteOn', note: midi, velocity: Math.max(0, Math.min(127, Math.round(velocity * 127))), time });
  }

  triggerRelease(note?: string | number, time?: number) {
    if (note !== undefined) {
      const midi = typeof note === 'string' ? noteToMidi(note) : note;
      this.send({ type: 'noteOff', note: midi, time });
    } else {
      this.send({ type: 'allNotesOff', time });
    }
  }

  triggerAttackRelease(note: string | number, duration: number, time?: number, velocity?: number) {
    const start = time ?? this.audioContext.currentTime;
    this.triggerAttack(note, start, velocity);
    this.triggerRelease(note, start + duration);
  }

  /** Select voice bank (0-7) */
  setBank(bank: number) {
    this.send({ type: 'setBank', bank });
  }

  /** Select program within current bank (0-31) */
  programChange(program: number) {
    this.send({ type: 'programChange', program });
    this.scheduleTrim();
  }

  pitchBend(value: number) {
    // Convert -1..1 range to 0..127 MIDI MSB
    const msb = Math.round((value + 1) * 63.5);
    this.send({ type: 'pitchBend', value: msb });
  }

  /** Tracker slides and arpeggio, counted from the note of their own channel; wheel and bend range stay as they are. */
  setFrequency(hz: number, _rampTime?: number, noteHz?: number): void {
    if (hz <= 0) return;
    this.sendSlide(12 * Math.log2(hz / (noteHz ?? 440 * Math.pow(2, (this._currentMidiNote - 69) / 12))));
  }

  private sendSlide(semitones: number): void {
    this._slid = semitones !== 0;
    this.send({ type: 'slide', semitones });
  }

  modWheel(value: number) {
    this.send({ type: 'modWheel', value: Math.round(value * 127) });
  }

  set(param: string, value: number) {
    switch (param) {
      case 'volume': this.send({ type: 'setVolume', volume: value }); break;
      case 'bank': {
        // Bank index maps to sysex files from the manifest
        const manifest = DX7Synth.patchManifest;
        if (manifest && manifest.banks.length > 0) {
          const idx = Math.max(0, Math.min(manifest.banks.length - 1, Math.round(value)));
          const bank = manifest.banks[idx];
          if (bank.file !== this._currentBankFile) {
            this.loadPatchBank(bank.file, 0);
          }
        } else {
          this.setBank(value);
        }
        break;
      }
      case 'program': this.selectVoice(value); break;
      // NKS automation params → VCED SysEx (operator 6 comes first in a voice; output level is byte 16 of its 21)
      case 'op1Level': this.setVcedParam(5 * 21 + 16, Math.round(value)); break;
      case 'op2Level': this.setVcedParam(4 * 21 + 16, Math.round(value)); break;
      case 'op3Level': this.setVcedParam(3 * 21 + 16, Math.round(value)); break;
      case 'op4Level': this.setVcedParam(2 * 21 + 16, Math.round(value)); break;
      case 'op5Level': this.setVcedParam(1 * 21 + 16, Math.round(value)); break;
      case 'op6Level': this.setVcedParam(0 * 21 + 16, Math.round(value)); break;
      case 'algorithm': this.setVcedParam(134, Math.round(value)); break;
      case 'feedback': this.setVcedParam(135, Math.round(value)); break;
      case 'lfoSpeed': this.setVcedParam(137, Math.round(value)); break;
      case 'lfoDelay': this.setVcedParam(138, Math.round(value)); break;
      case 'lfoPMD': this.setVcedParam(139, Math.round(value)); break;
      case 'lfoAMD': this.setVcedParam(140, Math.round(value)); break;
      case 'lfoWaveform': this.setVcedParam(142, Math.round(value)); break;
      case 'transpose': this.setVcedParam(144, Math.round(value)); break;
    }
  }

  get(param: string): number | undefined {
    switch (param) {
      case 'bank': {
        const manifest = DX7Synth.patchManifest;
        if (manifest) {
          const idx = manifest.banks.findIndex(b => b.file === this._currentBankFile);
          return idx >= 0 ? idx : 0;
        }
        return 0;
      }
      case 'program': return this._currentVoice;
      default: return undefined;
    }
  }

  get isReady(): boolean { return this._ready; }
  get hasRom(): boolean { return this._romLoaded; }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.start.stop();
    DX7Synth.instances.delete(this);
    clearTimeout(this._trimTimer);
    if (this.workletNode) {
      endWorklet(this.workletNode);
      this.workletNode = null;
    }
    this.trim.disconnect();
    this.output.disconnect();
  }

  /** Debug: dump internal state to console */
  debug() {
    this.send({ type: 'debug' });
  }

  /** Debug: load sysex and check if EGS registers change */
  debugLoadAndCheck(data: ArrayBuffer) {
    if (this._ready && this.workletNode) {
      this.workletNode.port.postMessage({ type: 'debugLoadAndCheck', data });
    }
  }
}
