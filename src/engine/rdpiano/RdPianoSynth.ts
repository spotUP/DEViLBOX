/**
 * RdPianoSynth - Roland SA-synthesis Digital Piano
 *
 * Cycle-accurate emulation of MKS-20 and MK-80 digital pianos via WebAssembly.
 * Based on librdpiano by Giulio Zausa.
 *
 * Features:
 * - 16 patches (8 MKS-20 + 8 MK-80)
 * - Space-D BBD chorus, Phaser
 * - Tremolo, midEQ
 * - Runtime ROM loading from public/rdpiano/roms/
 */

import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi } from '@utils/audio-context';
import {
  createWASMAssetsCache,
  loadWASMAssets,
  type WASMAssetsCache,
} from '@/engine/wasm/WASMSingletonBase';
import { endWorklet } from '@engine/audio/endWorklet';
import { RDPIANO_ROM_CONFIG } from '@engine/mame/MAMEROMLoader';
import { loadROM as loadStoredROM } from '@engine/mame/MAMEROMStore';

// Parameter IDs (must match C++ enum)
const PARAM = {
  CHORUS_ENABLED: 0,
  CHORUS_RATE: 1,
  CHORUS_DEPTH: 2,
  EFX_ENABLED: 3,
  PHASER_RATE: 4,
  PHASER_DEPTH: 5,
  TREMOLO_ENABLED: 6,
  TREMOLO_RATE: 7,
  TREMOLO_DEPTH: 8,
  VOLUME: 9,
} as const;

// ROM set definitions
const ROM_SETS = [
  { // MKS-20 A
    ic5: 'mks20_15179738.BIN',
    ic6: 'mks20_15179737.BIN',
    ic7: 'mks20_15179736.BIN',
    ic18: 'mks20_15179757.BIN',
  },
  { // MKS-20 B
    ic5: 'mks20_15179741.BIN',
    ic6: 'mks20_15179740.BIN',
    ic7: 'mks20_15179739.BIN',
    ic18: 'mks20_15179757.BIN',
  },
  { // MK-80
    ic5: 'MK80_IC5.bin',
    ic6: 'MK80_IC6.bin',
    ic7: 'MK80_IC7.bin',
    ic18: 'MK80_IC18.bin',
  },
];

const PROGRAM_ROM = 'RD200_B.bin';

// Patch definitions (must match C++ PATCHES array)
export const RDPIANO_PATCHES = [
  { name: 'MKS-20: Piano 1',     romSet: 0 },
  { name: 'MKS-20: Piano 2',     romSet: 0 },
  { name: 'MKS-20: Piano 3',     romSet: 0 },
  { name: 'MKS-20: Harpsichord', romSet: 1 },
  { name: 'MKS-20: Clavi',       romSet: 1 },
  { name: 'MKS-20: Vibraphone',  romSet: 1 },
  { name: 'MKS-20: E-Piano 1',   romSet: 1 },
  { name: 'MKS-20: E-Piano 2',   romSet: 1 },
  { name: 'MK-80: Classic',      romSet: 2 },
  { name: 'MK-80: Special',      romSet: 2 },
  { name: 'MK-80: Blend',        romSet: 2 },
  { name: 'MK-80: Contemporary', romSet: 2 },
  { name: 'MK-80: A. Piano 1',   romSet: 2 },
  { name: 'MK-80: A. Piano 2',   romSet: 2 },
  { name: 'MK-80: Clavi',        romSet: 2 },
  { name: 'MK-80: Vibraphone',   romSet: 2 },
] as const;

export interface RdPianoConfig {
  patch?: number;
  chorusEnabled?: boolean;
  chorusRate?: number;
  chorusDepth?: number;
  efxEnabled?: boolean;
  phaserRate?: number;
  phaserDepth?: number;
  tremoloEnabled?: boolean;
  tremoloRate?: number;
  tremoloDepth?: number;
  volume?: number;
}

export class RdPianoSynth implements DevilboxSynth {
  readonly name = 'RdPianoSynth';
  readonly output: GainNode;
  private audioContext: AudioContext;

  private _worklet: AudioWorkletNode | null = null;
  private config: RdPianoConfig;
  private isInitialized = false;
  /** Keys pressed and released before the synth is ready, in order. */
  private pendingNotes: Array<{ type: 'noteOn' | 'noteOff'; note: number; velocity?: number }> = [];
  private loadedRomSets = new Set<number>();
  private currentPatch = 0;
  private romLoadError = false;
  private _initPromise!: Promise<void>;

  // Static caches shared across instances
  private static romCache = new Map<string, ArrayBuffer>();
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  /**
   * RdPiano's Emscripten glue needs a slightly different transform than the
   * default — notably it substitutes `import.meta.url` with the actual base
   * URL (so inline Emscripten URL resolution still lands inside `public/
   * rdpiano/`) and strips the `ENVIRONMENT_IS_NODE` fs-import block.
   */
  private static transformRdPianoGlue(code: string): string {
    const baseUrl = import.meta.env.BASE_URL || '/';
    return code
      .replace(/import\.meta\.url/g, `"${baseUrl}rdpiano/"`)
      .replace(/export\s+default\s+\w+;?\s*$/, '')
      .replace(/if\s*\(ENVIRONMENT_IS_NODE\)\s*\{[^}]*await\s+import\([^)]*\)[^}]*\}/g, '')
      .replace(/(wasmMemory\s*=\s*wasmExports\[['"][\w]+['"]\])/, '$1;Module["wasmMemory"]=wasmMemory')
      .replace(/new\s+URL\(([^,]+),\s*([^)]+)\)\.href/g, '($2 + $1)');
  }

  constructor(config: Partial<RdPianoConfig> = {}) {
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();
    this.config = {
      patch: 0,
      chorusEnabled: true,
      chorusRate: 5,
      chorusDepth: 14,
      efxEnabled: false,
      phaserRate: 0.4,
      phaserDepth: 0.8,
      tremoloEnabled: false,
      tremoloRate: 6,
      tremoloDepth: 6,
      volume: 1.0,
      ...config,
    };
    this._initPromise = this.initialize();
  }

  public async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  private async initialize(): Promise<void> {
    try {
      await loadWASMAssets(this.audioContext, RdPianoSynth.cache, {
        dir: 'rdpiano',
        workletFile: 'RdPiano.worklet.js',
        wasmFile: 'RdPiano.wasm',
        jsFile: 'RdPiano.js',
        transformJS: RdPianoSynth.transformRdPianoGlue,
        workletCacheBust: true,
      });

      if (!RdPianoSynth.cache.wasmBinary || !RdPianoSynth.cache.jsCode) {
        throw new Error('Failed to load RdPiano WASM assets');
      }

      // Create AudioWorklet node
      this._worklet = new AudioWorkletNode(this.audioContext, 'rdpiano-processor');

      // Set up message handler
      this._worklet.port.onmessage = (event: MessageEvent) => {
        const { type } = event.data;
        if (type === 'wasmReady') {
          // WASM loaded, now load ROMs
          void this.loadROMs();
        } else if (type === 'ready') {
          // MCU initialized, synth is ready to play
          this.isInitialized = true;
          this.applyConfig();
          // Also patch 0: the ROM set loaded first may belong to a patch chosen earlier
          void this.selectPatch(this.config.patch ?? 0);
          // Replay pending notes
          for (const message of this.pendingNotes) this._worklet?.port.postMessage(message);
          this.pendingNotes = [];
          console.log('[RdPiano] Synth ready');
        } else if (type === 'error') {
          console.error('[RdPiano] Error:', event.data.error);
        }
      };

      // Send WASM init
      this._worklet.port.postMessage({
        type: 'init',
        wasmBinary: RdPianoSynth.cache.wasmBinary,
        jsCode: RdPianoSynth.cache.jsCode,
      });

      // Connect to output
      this._worklet.connect(this.output);

    } catch (error) {
      console.error('[RdPiano] Initialization error:', error);
    }
  }

  /** ROM image from the upload dialog, laid out as RDPIANO_ROM_CONFIG. */
  loadROM(_bank: number, image: Uint8Array): void {
    RdPianoSynth.cacheImage(image);
    const wasWaiting = this.romLoadError;
    this.romLoadError = false;
    if (this.isInitialized) void this.selectPatch(this.config.patch ?? 0);
    else if (wasWaiting) void this.loadROMs();
  }

  private static romUrl(name: string): string {
    return `${import.meta.env.BASE_URL || '/'}rdpiano/roms/${name}`;
  }

  private static cacheImage(image: Uint8Array): void {
    for (const { name, offset, size = 0 } of RDPIANO_ROM_CONFIG.files) {
      const part = image.slice(offset, offset + size);
      // A file the archive did not hold is all zeros in the image: keep it missing
      if (part.length === size && part.some((byte) => byte !== 0)) RdPianoSynth.romCache.set(RdPianoSynth.romUrl(name), part.buffer);
    }
  }

  /** Tell the user why the synth is silent: the same upload dialog the other ROM chips open. */
  private askForRom(): void {
    void Promise.all([import('@stores/useInstrumentStore'), import('@stores/useRomDialogStore')])
      .then(([{ useInstrumentStore }, { showRomDialogForInstrument }]) => {
        const inst = useInstrumentStore.getState().instruments.find((i) => i.synthType === 'MAMERSA');
        if (inst) showRomDialogForInstrument(inst.id, 'MAMERSA');
      }).catch(() => {});
  }

  private async loadROMs(): Promise<void> {
    try {
      const baseUrl = import.meta.env.BASE_URL || '/';
      const romsUrl = `${baseUrl}rdpiano/roms/`;

      // Load program ROM
      const progRom = await this.fetchROM(romsUrl + PROGRAM_ROM);
      if (!progRom) {
        this.romLoadError = true;
        console.error('[RdPiano] Failed to load program ROM. Place ROM files in public/rdpiano/roms/');
        this.askForRom();
        return;
      }

      // Send program ROM to worklet
      this._worklet?.port.postMessage({
        type: 'loadProgramROM',
        romData: progRom,
      });

      // Wait for program ROM to be processed
      await new Promise(resolve => setTimeout(resolve, 50));

      // Load ROM set for initial patch
      const initialPatch = this.config.patch || 0;
      const romSetIdx = RDPIANO_PATCHES[initialPatch].romSet;
      if (!await this.loadROMSet(romSetIdx)) {
        this.romLoadError = true;
        return;
      }

      // Wait for ROM set to be processed before calling initMCU
      await new Promise(resolve => setTimeout(resolve, 100));

      // Send initMCU - may fail due to WASM bug, but worklet handles it gracefully now
      this._worklet?.port.postMessage({ type: 'initMCU' });

    } catch (error) {
      this.romLoadError = true;
      console.error('[RdPiano] ROM loading error:', error);
    }
  }

  private async loadROMSet(setIndex: number): Promise<boolean> {
    if (this.loadedRomSets.has(setIndex)) return true;
    if (setIndex < 0 || setIndex > 2) return false;

    const baseUrl = import.meta.env.BASE_URL || '/';
    const romsUrl = `${baseUrl}rdpiano/roms/`;
    const romSet = ROM_SETS[setIndex];

    // Fetch all 4 files in parallel
    const [ic5, ic6, ic7, ic18] = await Promise.all([
      this.fetchROM(romsUrl + romSet.ic5),
      this.fetchROM(romsUrl + romSet.ic6),
      this.fetchROM(romsUrl + romSet.ic7),
      this.fetchROM(romsUrl + romSet.ic18),
    ]);

    if (!ic5 || !ic6 || !ic7 || !ic18) {
      console.error(`[RdPiano] Failed to load ROM set ${setIndex}`);
      this.askForRom();
      return false;
    }

    this._worklet?.port.postMessage({
      type: 'loadROMSet',
      setIndex,
      ic5,
      ic6,
      ic7,
      ic18,
    });

    this.loadedRomSets.add(setIndex);
    return true;
  }

  private async fetchROM(url: string): Promise<ArrayBuffer | null> {
    // Check cache first
    const cached = RdPianoSynth.romCache.get(url);
    if (cached) return cached.slice(0); // Return copy

    try {
      const response = await fetch(url);
      // A host without the file may answer with the app's own page
      if (!response.ok || (response.headers?.get('content-type') ?? '').includes('text/html')) {
        // An earlier upload is kept in the browser
        const stored = await loadStoredROM(RDPIANO_ROM_CONFIG.chipName).catch(() => null);
        if (stored) RdPianoSynth.cacheImage(stored);
        const kept = RdPianoSynth.romCache.get(url);
        if (kept) return kept.slice(0);
        console.warn(`[RdPiano] ROM not found: ${url} (${response.status})`);
        return null;
      }
      const buffer = await response.arrayBuffer();
      RdPianoSynth.romCache.set(url, buffer);
      return buffer.slice(0); // Return copy, keep original in cache
    } catch (error) {
      console.warn(`[RdPiano] Failed to fetch ROM: ${url}`, error);
      return null;
    }
  }

  private applyConfig(): void {
    if (!this._worklet || !this.isInitialized) return;

    if (this.config.chorusEnabled != null) {
      this.setParameter(PARAM.CHORUS_ENABLED, this.config.chorusEnabled ? 1 : 0);
    }
    if (this.config.chorusRate != null) {
      this.setParameter(PARAM.CHORUS_RATE, this.config.chorusRate);
    }
    if (this.config.chorusDepth != null) {
      this.setParameter(PARAM.CHORUS_DEPTH, this.config.chorusDepth);
    }
    if (this.config.efxEnabled != null) {
      this.setParameter(PARAM.EFX_ENABLED, this.config.efxEnabled ? 1 : 0);
    }
    if (this.config.phaserRate != null) {
      this.setParameter(PARAM.PHASER_RATE, this.config.phaserRate);
    }
    if (this.config.phaserDepth != null) {
      this.setParameter(PARAM.PHASER_DEPTH, this.config.phaserDepth);
    }
    if (this.config.tremoloEnabled != null) {
      this.setParameter(PARAM.TREMOLO_ENABLED, this.config.tremoloEnabled ? 1 : 0);
    }
    if (this.config.tremoloRate != null) {
      this.setParameter(PARAM.TREMOLO_RATE, this.config.tremoloRate);
    }
    if (this.config.tremoloDepth != null) {
      this.setParameter(PARAM.TREMOLO_DEPTH, this.config.tremoloDepth);
    }
    if (this.config.volume != null) {
      this.setParameter(PARAM.VOLUME, this.config.volume);
    }
  }

  private setParameter(id: number, value: number): void {
    this._worklet?.port.postMessage({
      type: 'parameter',
      paramId: id,
      value,
    });
  }

  // Public API

  async selectPatch(index: number): Promise<void> {
    if (index < 0 || index >= 16) return;
    const patch = RDPIANO_PATCHES[index];
    this.config.patch = index;

    // Load ROM set if not already loaded
    if (!this.loadedRomSets.has(patch.romSet)) {
      const loaded = await this.loadROMSet(patch.romSet);
      if (!loaded || this.config.patch !== index) return; // another patch was chosen while the ROMs loaded
    }

    this._worklet?.port.postMessage({
      type: 'selectPatch',
      patchIndex: index,
    });
    this.currentPatch = index;
  }

  /** The panel's knobs. */
  setParam(key: string, value: number): void {
    if (key === 'volume') {
      this.setVolume(value);
    } else if (key === 'preset') {
      const patch = Math.round(value);
      if (patch < 0 || patch >= RDPIANO_PATCHES.length) return;
      if (this.isInitialized) void this.selectPatch(patch);
      else this.config.patch = patch; // selected when the ROMs are in
    } else if (key === 'chorusEnabled') this.setChorusEnabled(value >= 0.5);
    else if (key === 'chorusRate') this.setChorusRate(value);
    else if (key === 'chorusDepth') this.setChorusDepth(value);
    else if (key === 'efxEnabled') this.setEfxEnabled(value >= 0.5);
    else if (key === 'phaserRate') this.setPhaserRate(value);
    else if (key === 'phaserDepth') this.setPhaserDepth(value);
    else if (key === 'tremoloEnabled') this.setTremoloEnabled(value >= 0.5);
    else if (key === 'tremoloRate') this.setTremoloRate(value);
    else if (key === 'tremoloDepth') this.setTremoloDepth(value);
  }

  setChorusEnabled(enabled: boolean): void {
    this.config.chorusEnabled = enabled;
    this.setParameter(PARAM.CHORUS_ENABLED, enabled ? 1 : 0);
  }

  setChorusRate(rate: number): void {
    rate = Math.max(0, Math.min(14, Math.round(rate)));
    this.config.chorusRate = rate;
    this.setParameter(PARAM.CHORUS_RATE, rate);
  }

  setChorusDepth(depth: number): void {
    depth = Math.max(0, Math.min(14, Math.round(depth)));
    this.config.chorusDepth = depth;
    this.setParameter(PARAM.CHORUS_DEPTH, depth);
  }

  setEfxEnabled(enabled: boolean): void {
    this.config.efxEnabled = enabled;
    this.setParameter(PARAM.EFX_ENABLED, enabled ? 1 : 0);
  }

  setPhaserRate(rate: number): void {
    rate = Math.max(0, Math.min(1, rate));
    this.config.phaserRate = rate;
    this.setParameter(PARAM.PHASER_RATE, rate);
  }

  setPhaserDepth(depth: number): void {
    depth = Math.max(0, Math.min(1, depth));
    this.config.phaserDepth = depth;
    this.setParameter(PARAM.PHASER_DEPTH, depth);
  }

  setTremoloEnabled(enabled: boolean): void {
    this.config.tremoloEnabled = enabled;
    this.setParameter(PARAM.TREMOLO_ENABLED, enabled ? 1 : 0);
  }

  setTremoloRate(rate: number): void {
    rate = Math.max(0, Math.min(14, Math.round(rate)));
    this.config.tremoloRate = rate;
    this.setParameter(PARAM.TREMOLO_RATE, rate);
  }

  setTremoloDepth(depth: number): void {
    depth = Math.max(0, Math.min(14, Math.round(depth)));
    this.config.tremoloDepth = depth;
    this.setParameter(PARAM.TREMOLO_DEPTH, depth);
  }

  setVolume(vol: number): void {
    vol = Math.max(0, Math.min(1, vol));
    this.config.volume = vol;
    this.setParameter(PARAM.VOLUME, vol);
  }

  private _currentMidiNote = 69;
  /** A tracker effect left the pitch away from its note. */
  private _slid = false;

  triggerAttack(frequency: number | string, time?: number, velocity = 1): void {
    const midiNote = typeof frequency === 'string'
      ? noteToMidi(frequency)
      : noteToMidi(frequency);
    this._currentMidiNote = midiNote;
    // One bend for every channel: a slide left by another channel must not detune this note
    if (this._slid) this.pitchBend(8192);
    this._slid = false;
    const vel = Math.round(Math.max(0, Math.min(1, velocity)) * 127);

    if (this.romLoadError) {
      this.askForRom();
      return;
    }

    if (!this.isInitialized) {
      this.pendingNotes.push({ type: 'noteOn', note: midiNote, velocity: vel });
      return;
    }

    this._worklet?.port.postMessage({
      type: 'noteOn',
      note: midiNote,
      velocity: vel,
      time,
    });
  }

  triggerRelease(frequency?: number | string, time?: number): void {
    if (!this.isInitialized) {
      if (frequency === undefined) this.pendingNotes = [];
      else this.pendingNotes.push({ type: 'noteOff', note: noteToMidi(frequency) });
      return;
    }
    if (!this._worklet) return;

    if (frequency !== undefined) {
      const midiNote = typeof frequency === 'string'
        ? noteToMidi(frequency)
        : noteToMidi(frequency);
      this._worklet.port.postMessage({
        type: 'noteOff',
        note: midiNote,
        time,
      });
    } else {
      this._worklet.port.postMessage({ type: 'allNotesOff', time });
    }
  }

  /**
   * Release all voices (panic button, song stop, etc.)
   */
  releaseAll(): void {
    this.pendingNotes = [];
    this._worklet?.port.postMessage({ type: 'allNotesOff' });
  }

  controlChange(cc: number, value: number): void {
    this._worklet?.port.postMessage({
      type: 'controlChange',
      cc,
      value,
    });
  }

  pitchBend(value: number): void {
    this._worklet?.port.postMessage({
      type: 'pitchBend',
      value,
    });
  }

  /**
   * Set oscillator frequency in Hz for tracker effect commands.
   * Converts to MIDI pitch bend (14-bit, 8192 = center, ±2 semitone range).
   */
  setFrequency(hz: number, _rampTime?: number, noteHz?: number): void {
    if (hz <= 0) return;
    const currentNoteHz = noteHz ?? 440 * Math.pow(2, (this._currentMidiNote - 69) / 12);
    this._slid = hz !== currentNoteHz;
    const semitoneOffset = 12 * Math.log2(hz / currentNoteHz);
    const bendRange = 2;
    const normalized = Math.max(-1, Math.min(1, semitoneOffset / bendRange));
    const midiValue = Math.round(8192 + normalized * 8191);
    this.pitchBend(midiValue);
  }

  getCurrentPatch(): number {
    return this.currentPatch;
  }

  set(param: string, value: number): void {
    switch (param) {
      case 'volume':
        this.output.gain.setValueAtTime(value, this.output.context.currentTime);
        break;
    }
  }

  get(param: string): number | undefined {
    switch (param) {
      case 'volume': return this.output.gain.value;
      default: return undefined;
    }
  }

  dispose(): void {
    this._worklet?.port.postMessage({ type: 'allNotesOff' });
    endWorklet(this._worklet);
    this._worklet = null;
    this.output.disconnect();
  }
}
