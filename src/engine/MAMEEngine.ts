/**
 * MAMEEngine - TypeScript wrapper for the MAME WASM modules
 * Supports multiple instances via handles.
 */
import { getDevilboxAudioContext } from '@/utils/audio-context';

export const MAMESynthType = {
  VFX: 'vfx',           // ES5506 (Ensoniq VFX/TS-10)
  DOC: 'doc',           // ES5503 (Ensoniq DOC/Mirage)
  RSA: 'rsa',           // Roland SA (D-50/D-550)
  SWP30: 'swp30',       // Yamaha SWP30 (MU-2000)
  SEGAPCM: 'segapcm',   // Sega PCM (Out Run, After Burner)
  GA20: 'ga20',         // Irem GA20 (R-Type Leo, In The Hunt)
  UPD933: 'upd933',     // Casio CZ Phase Distortion (CZ-101/1000)
} as const;

export type MAMESynthType = typeof MAMESynthType[keyof typeof MAMESynthType];

const TYPE_MAP: Record<MAMESynthType, number> = {
  'vfx': 0,
  'doc': 1,
  'rsa': 2,
  'swp30': 3,
  'segapcm': 4,
  'ga20': 5,
  'upd933': 6
};

/** ROM_BANK_COUNT in chips/mame/mame_stubs.h: mame_set_rom ignores any other bank. */
const ROM_BANK_COUNT = 5;

/** Emscripten WASM module interface for MAME chip emulation */
interface EmscriptenMAMEModule {
  wasmMemory: WebAssembly.Memory;
  _malloc(size: number): number;
  _free(ptr: number): void;
  _mame_create_instance(type: number, clock: number): number;
  _mame_delete_instance(handle: number): void;
  _mame_write(handle: number, offset: number, value: number): void;
  _mame_write16(handle: number, offset: number, value: number): void;
  _mame_read(handle: number, offset: number): number;
  _mame_read16(handle: number, offset: number): number;
  _mame_set_rom(bank: number, ptr: number, length: number): void;
  _mame_vfx_set_output_rate?(handle: number, rate: number): void;
  _mame_vfx_fx_set_firmware?(high: number, highSize: number, low: number, lowSize: number): number;
  _mame_vfx_fx_select?(handle: number, panelNumber: number): number;
  _mame_vfx_fx_set_param?(handle: number, index: number, value: number): void;
  _mame_vfx_fx_set_controller?(handle: number, source: number, value: number): void;
  _mame_vfx_fx_impulse?(effect: number, settings: number, bus: number, out: number, points: number, framesPerPoint: number, chipRate: number): number;
  _mame_add_midi_event(handle: number, ptr: number, length: number): void;
  _mame_render(handle: number, leftPtr: number, rightPtr: number, numSamples: number): void;
  _rsa_load_roms(handle: number, ptr5: number, ptr6: number, ptr7: number): void;
  [key: string]: unknown;
}

/** Seconds of slack in the due test, as in public/shared/timedEventQueue.js: a frame-exact event must not wait a frame. */
const DUE_SLACK = 1e-7;

/**
 * Register writes that carry a future `time` (AudioContext seconds) wait here until their frame. The replayer
 * schedules rows ahead; a main-thread stall delivers them late and bunched, so applying them on arrival turns
 * that into flams. Same contract as public/shared/timedEventQueue.js, which worklets import as a module (src has
 * no allowJs, so the main-thread render path cannot import it): untimed, unusable or past events apply at once.
 */
class TimedActionQueue {
  private events: { time: number; apply: () => void }[] = [];

  /** Queue `apply` when `time` is still ahead of `now`, otherwise return true: the caller applies it now. */
  push(time: number | undefined, now: number, apply: () => void): boolean {
    if (time === undefined || !Number.isFinite(time) || time <= now) return true;
    let i = this.events.length;
    while (i > 0 && this.events[i - 1].time > time) i--;
    this.events.splice(i, 0, { time, apply });
    return false;
  }

  get size(): number { return this.events.length; }

  clear(): void { this.events = []; }

  /** Frames from the block start (at `now`) to the next queued event inside `frames`, or -1. */
  nextOffset(now: number, frames: number, rate: number): number {
    if (this.events.length === 0) return -1;
    const off = Math.ceil((this.events[0].time - now - DUE_SLACK) * rate);
    return off < frames ? Math.max(0, off) : -1;
  }

  /** Run the events due at `now`. */
  drain(now: number): void {
    while (this.events.length > 0 && this.events[0].time <= now + DUE_SLACK) this.events.shift()!.apply();
  }
}

export class MAMEEngine {
  private static instance: MAMEEngine;
  private module: EmscriptenMAMEModule | null = null;
  private isInitialized: boolean = false;
  private timed = new Map<number, TimedActionQueue>();
  /** ROM in WASM memory per bank: the chips play from it, so it stays until the next one replaces it. */
  private romPtrs = new Map<number, number>();
  // heapU8 intentionally removed — always use fresh Uint8Array(module.wasmMemory.buffer)
  // after each _malloc to handle WASM heap growth correctly.

  private constructor() {}

  public static getInstance(): MAMEEngine {
    if (!MAMEEngine.instance) {
      MAMEEngine.instance = new MAMEEngine();
    }
    return MAMEEngine.instance;
  }

  /**
   * Load the WASM module
   */
  public async init(): Promise<void> {
    if (this.isInitialized) return;

    const baseUrl = import.meta.env?.BASE_URL || '/';

    try {
      // Load the Emscripten module JS code
      const response = await fetch(`${baseUrl}mame/MAMEChips.js`);
      const jsCode = await response.text();

      // Evaluate the IIFE and extract the MAMEChips factory function
      // The Emscripten-generated code is an IIFE that assigns to var MAMEChips
      // We wrap it to capture and return the function
      const wrappedCode = `${jsCode}; return MAMEChips;`;
      const moduleFactory = new Function(wrappedCode)();

      // Fetch WASM binary
      const wasmResponse = await fetch(`${baseUrl}mame/MAMEChips.wasm`);
      const wasmBinary = await wasmResponse.arrayBuffer();

      // Intercept WebAssembly.instantiate to capture wasmMemory from exports.
      // The Emscripten JS does NOT expose wasmMemory on the Module object;
      // it's assigned as a local variable from wasmExports["c"]. We grab it here.
      let capturedMemory: WebAssembly.Memory | null = null;
      const origInstantiate = WebAssembly.instantiate.bind(WebAssembly);
      WebAssembly.instantiate = async function (...args: Parameters<typeof WebAssembly.instantiate>) {
        const result = await origInstantiate(...args);
        const inst = (result as { instance?: WebAssembly.Instance }).instance ?? result;
        if ((inst as WebAssembly.Instance).exports) {
          for (const v of Object.values((inst as WebAssembly.Instance).exports)) {
            if (v instanceof WebAssembly.Memory) { capturedMemory = v; break; }
          }
        }
        return result;
      } as typeof WebAssembly.instantiate;

      let mod: EmscriptenMAMEModule;
      try {
        mod = await moduleFactory({ wasmBinary }) as EmscriptenMAMEModule;
      } finally {
        WebAssembly.instantiate = origInstantiate;
      }

      // Attach captured memory so callers can always get a fresh heap view
      if (capturedMemory && !mod.wasmMemory) {
        mod.wasmMemory = capturedMemory;
      }

      this.module = mod;
      this.isInitialized = true;
      console.log('🎹 MAMEEngine: WASM Module Loaded (Multi-Instance)');
    } catch (err) {
      console.error('MAMEEngine init failed:', err);
      throw new Error(`MAMEChips WASM failed to load: ${err}`);
    }
  }

  /**
   * Create a new synth instance
   * @returns handle to the instance
   */
  public createInstance(type: MAMESynthType, clock: number): number {
    if (!this.isInitialized || !this.module) return 0;
    const typeInt = TYPE_MAP[type];
    return this.module._mame_create_instance(typeInt, clock);
  }

  /**
   * Delete a synth instance
   */
  public deleteInstance(handle: number): void {
    if (!this.isInitialized || handle === 0 || !this.module) return;
    this.cancelScheduled(handle);
    this.module._mame_delete_instance(handle);
  }

  /**
   * Write to a chip register
   */
  public write(handle: number, offset: number, value: number): void {
    if (!this.isInitialized || handle === 0 || !this.module) return;
    this.module._mame_write(handle, offset, value);
  }

  /**
   * Write 16-bit word to a chip register
   */
  public write16(handle: number, offset: number, value: number): void {
    if (!this.isInitialized || handle === 0 || !this.module) return;
    this.module._mame_write16(handle, offset, value);
  }

  /**
   * Read from a chip register
   */
  public read(handle: number, offset: number): number {
    if (!this.isInitialized || handle === 0 || !this.module) return 0;
    return this.module._mame_read(handle, offset);
  }

  /** Read a 16-bit register (SWP30 only; 0 for the other chips). */
  public read16(handle: number, offset: number): number {
    if (!this.isInitialized || handle === 0 || !this.module) return 0;
    return this.module._mame_read16(handle, offset);
  }

  /** Copy bytes into WASM memory; the caller frees them. Returns 0 when there is no room. */
  private copyIn(module: EmscriptenMAMEModule, data: Uint8Array): number {
    const ptr = module._malloc(data.length);
    if (!ptr) {
      console.error(`[MAMEEngine] No memory for a ROM of ${data.length} bytes`);
      return 0;
    }
    // Always create a fresh view after _malloc — heap may have grown, invalidating old views
    new Uint8Array(module.wasmMemory.buffer).set(data, ptr);
    return ptr;
  }

  /**
   * Set a ROM bank
   */
  public setRom(bank: number, data: Uint8Array): void {
    if (!this.isInitialized || !this.module?.wasmMemory) return;
    if (!Number.isInteger(bank) || bank < 0 || bank >= ROM_BANK_COUNT) {
      console.warn(`[MAMEEngine] No ROM bank ${bank}: ROM not loaded`);
      return;
    }

    const ptr = this.copyIn(this.module, data);
    if (!ptr) return;
    this.module._mame_set_rom(bank, ptr, data.length);
    const replaced = this.romPtrs.get(bank);
    if (replaced) this.module._free(replaced);
    this.romPtrs.set(bank, ptr);
  }

  /**
   * Send MIDI/SysEx event to the instance
   */
  public addMidiEvent(handle: number, data: Uint8Array): void {
    if (!this.isInitialized || handle === 0 || !this.module?.wasmMemory) return;

    const ptr = this.module._malloc(data.length);
    // Always create a fresh view after _malloc — heap may have grown, invalidating old views
    new Uint8Array(this.module.wasmMemory.buffer).set(data, ptr);
    this.module._mame_add_midi_event(handle, ptr, data.length);
    this.module._free(ptr);
  }

  /**
   * Load specialized Roland SA ROMs
   */
  public rsaLoadRoms(handle: number, ic5: Uint8Array, ic6: Uint8Array, ic7: Uint8Array): void {
    if (!this.isInitialized || handle === 0 || !this.module?.wasmMemory) return;

    const module = this.module;
    const ptrs = [ic5, ic6, ic7].map((rom) => this.copyIn(module, rom));
    if (ptrs.every(Boolean)) module._rsa_load_roms(handle, ptrs[0], ptrs[1], ptrs[2]);
    // load_roms decodes them into the chip's own tables, so nothing points here afterwards
    for (const ptr of ptrs) if (ptr) module._free(ptr);
  }

  /** VFX: make the chip's own rate (clock / 512) come out at the context rate, so pitch does not follow the context. */
  public vfxSetOutputRate(handle: number, rate: number): void {
    if (handle !== 0) this.module?._mame_vfx_set_output_rate?.(handle, rate);
  }

  /** VFX: hand the effect chip its firmware (shared by all VFX instances). False = not OS 2.10B, no effects. */
  public vfxSetFirmware(high: Uint8Array, low: Uint8Array): boolean {
    const module = this.module;
    if (!this.isInitialized || !module?.wasmMemory || !module._mame_vfx_fx_set_firmware) return false;
    const ptrs = [high, low].map((rom) => this.copyIn(module, rom));
    const accepted = ptrs.every(Boolean) && module._mame_vfx_fx_set_firmware(ptrs[0], high.length, ptrs[1], low.length) === 1;
    // the chip keeps its own copy
    for (const ptr of ptrs) if (ptr) module._free(ptr);
    return accepted;
  }

  /** VFX: load effect 0..21 (panel order) with its default settings; any other number = effect off. 0 = loaded. */
  public vfxSelectEffect(handle: number, panelNumber: number): number {
    if (handle === 0) return -1;
    return this.module?._mame_vfx_fx_select?.(handle, panelNumber) ?? -1;
  }

  /**
   * VFX: a modulation source of the effect, numbered as the Modulation Source setting (0 Key Gate, 1 Keyboard,
   * 2 Velocity, 3 Pressure, 4 Pitch Wheel, 5 Modulation Wheel, 6 Modulation Pedal, 7 Xcontrol, 8 Sustain Pedal,
   * 9 Timbre, 10 Patch Select), value 0-127. The firmware's effect timer reads it every 12 ms.
   */
  public vfxSetEffectController(handle: number, source: number, value: number): void {
    if (handle !== 0) this.module?._mame_vfx_fx_set_controller?.(handle, source, value);
  }

  /**
   * VFX: what an effect does to one full scale sample on an input pair (0 Dry, 1 FX1, 2 FX2), measured on a chip of
   * its own: the highest output level (0..1) in each stretch of `framesPerPoint` chip samples. `settings` = the 10
   * setting bytes. Null without firmware, without the export (an older wasm) or when the firmware reports an error.
   */
  public vfxEffectImpulse(panelNumber: number, settings: Uint8Array, bus: number, points: number, framesPerPoint: number, chipRate: number): Float32Array | null {
    const module = this.module;
    if (!this.isInitialized || !module?.wasmMemory || !module._mame_vfx_fx_impulse || settings.length < 10) return null;
    const settingsPtr = this.copyIn(module, settings);
    const outPtr = module._malloc(points * 4);
    const ok = settingsPtr && outPtr && module._mame_vfx_fx_impulse(panelNumber, settingsPtr, bus, outPtr, points, framesPerPoint, chipRate) === 0;
    const levels = ok ? new Float32Array(module.wasmMemory.buffer, outPtr, points).slice() : null;
    if (settingsPtr) module._free(settingsPtr);
    if (outPtr) module._free(outPtr);
    return levels;
  }

  /** VFX: one of the 10 setting bytes of the loaded effect. The chip does not check ranges. */
  public vfxSetEffectParam(handle: number, index: number, value: number): void {
    if (handle !== 0) this.module?._mame_vfx_fx_set_param?.(handle, index, value & 0xff);
  }

  /**
   * Pull audio from a chip instance into a Web Audio node. MAME instances have no
   * worklet of their own, so something must call render() continuously; without
   * this the chip is registered and fed notes but nothing ever reaches `output`.
   * ScriptProcessorNode is deprecated but is the main-thread render path MAME chips use.
   * Returns the processor, or null if the context lacks ScriptProcessorNode.
   */
  public attachRenderer(
    handle: number,
    context: BaseAudioContext,
    output: AudioNode,
    bufferSize: number = 512,
    beforeBlock?: (frames: number, sampleRate: number) => void,
  ): ScriptProcessorNode | null {
    if (!context.createScriptProcessor) {
      console.warn('[MAMEEngine] ScriptProcessorNode not available');
      return null;
    }
    const processor = context.createScriptProcessor(bufferSize, 0, 2);
    processor.onaudioprocess = (e: AudioProcessingEvent) => {
      if (handle === 0) return;
      // Control-rate drivers (envelopes) write the chip once per block, before it renders.
      beforeBlock?.(bufferSize, context.sampleRate);
      const { left, right } = this.render(handle, bufferSize, e.playbackTime, context.sampleRate);
      e.outputBuffer.getChannelData(0).set(left);
      e.outputBuffer.getChannelData(1).set(right);
    };
    processor.connect(output);
    return processor;
  }

  /**
   * Run `apply` (register writes for a note) at `time` in AudioContext seconds. It waits in the chip's queue and
   * render() applies it on its own frame; no time, a past time or an unusable one applies at once.
   */
  public scheduleAt(handle: number, time: number | undefined, apply: () => void): void {
    let queue = this.timed.get(handle);
    if (!queue) this.timed.set(handle, (queue = new TimedActionQueue()));
    if (queue.push(time, getDevilboxAudioContext().currentTime, apply)) apply();
  }

  /** Drop the events still waiting for a chip (panic, dispose). */
  public cancelScheduled(handle: number): void {
    this.timed.get(handle)?.clear();
  }

  /**
   * Render audio. `blockTime` is the AudioContext time of the first frame; with queued events the block is
   * rendered in segments so each applies at its own frame.
   */
  public render(
    handle: number,
    numSamples: number = 128,
    blockTime?: number,
    sampleRate: number = 44100,
  ): { left: Float32Array, right: Float32Array } {
    const queue = this.timed.get(handle);
    if (!queue || queue.size === 0) return this.renderFrames(handle, numSamples);
    const start = blockTime ?? getDevilboxAudioContext().currentTime;
    const left = new Float32Array(numSamples);
    const right = new Float32Array(numSamples);
    let done = 0;
    while (done < numSamples) {
      const now = start + done / sampleRate;
      queue.drain(now);
      const off = queue.nextOffset(now, numSamples - done, sampleRate);
      const n = off > 0 ? off : numSamples - done;
      const seg = this.renderFrames(handle, n);
      left.set(seg.left, done);
      right.set(seg.right, done);
      done += n;
    }
    return { left, right };
  }

  private renderFrames(handle: number, numSamples: number): { left: Float32Array, right: Float32Array } {
    if (!this.isInitialized || handle === 0 || !this.module || !this.module.wasmMemory) {
      return { left: new Float32Array(numSamples), right: new Float32Array(numSamples) };
    }

    const leftPtr = this.module._malloc(numSamples * 4);
    const rightPtr = this.module._malloc(numSamples * 4);

    this.module._mame_render(handle, leftPtr, rightPtr, numSamples);

    const buffer = this.module.wasmMemory.buffer;
    const left = new Float32Array(buffer, leftPtr, numSamples).slice();
    const right = new Float32Array(buffer, rightPtr, numSamples).slice();

    this.module._free(leftPtr);
    this.module._free(rightPtr);

    return { left, right };
  }
}
