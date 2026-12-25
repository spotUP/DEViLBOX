/**
 * WASMSingletonBase — shared base for singleton WASM replayer/synth engines.
 *
 * 20+ engines in this codebase followed the same skeleton:
 *   • static instance + static asset cache (wasmBinary, jsCode, WeakSet/WeakMap)
 *   • constructor that wires audioContext + output gain + initPromise
 *   • static ensureInitialized(ctx) that fetches wasm + js, transforms the JS
 *     for worklet Function() exec, and calls audioWorklet.addModule
 *   • initialize() that awaits ensureInitialized then calls createNode()
 *   • ready() that returns initPromise
 *   • dispose() that posts a 'dispose' message and disconnects
 *
 * This file hoists that skeleton. Subclasses provide:
 *   • a static WASMAssetsCache (their own cache object)
 *   • their own `static instance` + getInstance/hasInstance (keeps flexibility
 *     around context-switch checks that vary per engine)
 *   • getLoaderConfig() — where to fetch the assets
 *   • createNode() — worklet wiring + message handlers (engine-specific)
 *
 * Risk: changing the init lifecycle here affects every engine that extends
 * this class. If a regression surfaces, the cleanest revert is per-engine —
 * just restore the pre-refactor implementation of the engine in question.
 */

import { getDevilboxAudioContext } from '@/utils/audio-context';
import { rebuildDubConnections, scheduleWasmEffectRebuild } from '@stores/storeAccess';
import type { SlotInstruments } from '@engine/tone/ChannelRoutedEffects';
import { endWorklet } from '@engine/audio/endWorklet';
import { afterVoiceSetup } from './afterVoiceSetup';

/** Mutable cache stored as a static field on each subclass. */
export interface WASMAssetsCache {
  wasmBinary: ArrayBuffer | null;
  jsCode: string | null;
  loadedContexts: WeakSet<AudioContext>;
  initPromises: WeakMap<AudioContext, Promise<void>>;
}

export function createWASMAssetsCache(): WASMAssetsCache {
  return {
    wasmBinary: null,
    jsCode: null,
    loadedContexts: new WeakSet(),
    initPromises: new WeakMap(),
  };
}

export interface WASMLoaderConfig {
  /** public/<dir>/ — where the worklet + wasm + js live */
  dir: string;
  /** Filename of the AudioWorklet file, e.g. "JamCracker.worklet.js". */
  workletFile: string;
  /** Filename of the WASM binary, e.g. "JamCracker.wasm". Omit for a worklet without WASM (PiyoPiyo). */
  wasmFile?: string;
  /**
   * Filename of the Emscripten JS glue, e.g. "JamCracker.js". Omit for engines
   * whose worklet instantiates the WASM binary directly (e.g. VocoderCore) —
   * in that case only the wasm binary is fetched and cached.
   */
  jsFile?: string;
  /**
   * Optional: override the default JS transform used to make the Emscripten
   * output runnable inside `new Function(code)` in the worklet. Most engines
   * use the default transform below — override only when your engine's JS
   * bundler produced non-standard output.
   */
  transformJS?: (code: string) => string;
  /**
   * Optional query-string to bust the worklet module cache. Only SoundMon
   * currently uses this (`?v=${Date.now()}`) so the dev loop picks up worklet
   * edits without a hard reload.
   */
  workletCacheBust?: boolean;
}

/** Default Emscripten-output → Function()-safe transform used by most engines. */
export function defaultWASMTransform(code: string): string {
  return code
    .replace(/import\.meta\.url/g, "'.'")
    .replace(/export\s+default\s+\w+;?/g, '')
    .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
    .replace(/HEAPU8=new Uint8Array\(b\);/, 'HEAPU8=new Uint8Array(b);Module["HEAPU8"]=HEAPU8;')
    .replace(/HEAPF32=new Float32Array\(b\);/, 'HEAPF32=new Float32Array(b);Module["HEAPF32"]=HEAPF32;');
}

/**
 * Some worklets (UADE, T0AST, Voodoo) set WorkerGlobalScope on the scope that all engines share. The glue of a later engine
 * then takes itself for a worker and reads self.location.href, which that scope lacks, and the engine does not start.
 */
export function withoutWorkerLocation(code: string): string {
  return code.replace(/self\.location\.href/g, "'.'");
}

/**
 * Register one worklet module. A failed load is tried once more, then thrown to the caller; a module whose
 * processor is already registered in this scope counts as loaded.
 */
async function addWorkletModule(context: AudioContext, url: string): Promise<void> {
  const add = async (address: string) => {
    try {
      await context.audioWorklet.addModule(address);
    } catch (err) {
      const { name, message } = err as Error;
      if (name !== 'NotSupportedError' && !/already registered/i.test(message)) throw err;
    }
  };
  try {
    await add(url);
  } catch (err) {
    console.warn(`[WASM] worklet module ${url} did not load, trying again:`, err);
    // A new address: the worklet scope may remember that the first one failed.
    await add(`${url}${url.includes('?') ? '&' : '?'}retry=${Date.now()}`);
  }
}

/**
 * Fetch + transform + register the engine's assets on the given AudioContext.
 * Idempotent: once a context is loaded, further calls resolve immediately.
 * Concurrent callers share one init promise.
 */
export async function loadWASMAssets(
  context: AudioContext,
  cache: WASMAssetsCache,
  config: WASMLoaderConfig,
): Promise<void> {
  // "Loaded" means BOTH: the worklet module is registered on this context AND
  // the assets are in the cache. Checking only the context conflated the two,
  // so an engine that lost its cached bytes could never get them back — the
  // loader saw a loaded context and returned without fetching. See the UADE
  // note in createNode().
  const assetsCached = !!cache.wasmBinary && (!config.jsFile || !!cache.jsCode);
  if (cache.loadedContexts.has(context) && assetsCached) return;
  // Only an IN-FLIGHT load may be shared. A settled one is left in the map by
  // nobody: it is cleared below, so a later caller that needs assets again
  // starts a real fetch instead of awaiting a promise that already resolved.
  const existing = cache.initPromises.get(context);
  if (existing) return existing;

  const promise = (async () => {
    const baseUrl = import.meta.env.BASE_URL || '/';
    const workletUrl = `${baseUrl}${config.dir}/${config.workletFile}`
      + (config.workletCacheBust ? `?v=${Date.now()}` : '');

    // In this order, before the engine worklet, which finds them on the global scope:
    //   text-codec          TextEncoder/TextDecoder, which the worklet scope lacks and engine worklets call while loading
    //   channel-stream      the shared per-voice audio stream (DevilboxChannelStream), looked up in the constructor
    //   channel-outputs     per-channel dub sends / isolation slots (DevilboxChannelOutputs, WASMChannelOutputsEngine)
    //   scheduled-messages  audio-clock scheduling of port messages (`atTime`): wraps registerProcessor
    //   row-clip            the row-clip player (DevilboxRowClip): a previewed row through the engine's own output code
    for (const helper of ['text-codec', 'channel-stream', 'channel-outputs', 'scheduled-messages', 'row-clip']) {
      await addWorkletModule(context, `${baseUrl}worklets/${helper}.js`);
    }
    await addWorkletModule(context, workletUrl);

    const needsWasm = !!config.wasmFile && !cache.wasmBinary;
    const needsJs = !!config.jsFile && !cache.jsCode;

    if (needsWasm || needsJs) {
      // When cache-busting is on (active dev on the WASM), bust the WASM + JS fetches too,
      // not just the worklet — otherwise a stale HTTP-cached binary keeps running after a rebuild.
      const bust = config.workletCacheBust ? `?v=${Date.now()}` : '';
      const fetches: Promise<Response>[] = [];
      if (needsWasm) fetches.push(fetch(`${baseUrl}${config.dir}/${config.wasmFile}${bust}`));
      if (needsJs) fetches.push(fetch(`${baseUrl}${config.dir}/${config.jsFile}${bust}`));
      const responses = await Promise.all(fetches);
      let idx = 0;
      if (needsWasm) {
        const r = responses[idx++];
        if (!r.ok) throw new Error(`${config.dir}/${config.wasmFile} did not load (HTTP ${r.status})`);
        cache.wasmBinary = await r.arrayBuffer();
      }
      if (needsJs) {
        const r = responses[idx++];
        if (!r.ok) throw new Error(`${config.dir}/${config.jsFile} did not load (HTTP ${r.status})`);
        const raw = await r.text();
        cache.jsCode = withoutWorkerLocation(config.transformJS ? config.transformJS(raw) : defaultWASMTransform(raw));
      }
    }

    cache.loadedContexts.add(context);
  })();

  cache.initPromises.set(context, promise);
  void promise
    .catch(() => { /* the caller awaits `promise` itself and handles the failure */ })
    .finally(() => {
      if (cache.initPromises.get(context) === promise) cache.initPromises.delete(context);
    });
  return promise;
}

/** Every engine with a running worklet node and wasm memory; releaseSongEngines() ends them when the song leaves. */
export const liveEngines = new Set<{ dispose(): void; readonly outlivesSong?: boolean }>();

/**
 * Base class for the singleton WASM engines. Provides instance state
 * (audioContext, output, initPromise, disposed) and lifecycle hooks.
 *
 * Subclass contract:
 *   • call `super()` — sets up audioContext + output + initPromise.
 *   • in the subclass constructor, AFTER super(), call `this.initialize()`.
 *     This lets the subclass finish setting up its own fields before the
 *     async init kicks off (which calls `createNode()`, abstract below).
 *   • implement `createNode()` — create the AudioWorkletNode and wire up
 *     `port.onmessage` + post the initial `{type: 'init', wasmBinary, jsCode,
 *     sampleRate}` message.
 *   • implement `getLoaderConfig()` — return the paths (subclass caches assets
 *     via its own static WASMAssetsCache, passed to `this.initialize()`).
 *   • keep `static instance` + `getInstance()` + `hasInstance()` in the
 *     subclass (context-switch logic varies across engines — some dispose
 *     on context change, some don't, so don't force it here).
 */
export abstract class WASMSingletonBase {
  /** True for an engine that something other than the open song uses: a song change leaves it alone. */
  get outlivesSong(): boolean { return false; }

  protected audioContext: AudioContext;
  protected workletNode: AudioWorkletNode | null = null;
  readonly output: GainNode;

  protected _initPromise!: Promise<void>;
  protected _resolveInit: (() => void) | null = null;
  /** Set while the last initialize() has failed: fails the ready promise, and the next ready() starts again. */
  private _retryInit: (() => void) | null = null;
  protected _failInit: ((err: unknown) => void) | null = null;
  protected _disposed = false;

  protected constructor() {
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();
    this.newInitPromise();
    liveEngines.add(this);
  }

  private newInitPromise(): void {
    this._initPromise = new Promise((resolve, reject) => {
      this._resolveInit = resolve;
      this._failInit = reject;
    });
    this._initPromise.catch(() => { /* logged by initialize(); whoever waits on ready() gets it too */ });
  }

  /**
   * Start-at-position: the next play() renders and discards `frame` output frames inside the worklet (channel-outputs.js
   * discardSeek), then plays on from there. Only worklets that call discardSeek on play honour it. On the base, not
   * WASMChannelOutputsEngine: single-output engines (MusicLine, MusicMaker) use the same helper for the seek.
   */
  seekFrames(frame: number): void {
    this.workletNode?.port.postMessage({ type: 'seekFrames', frame });
  }

  /** Called by the subclass constructor after super() completes. */
  protected async initialize(cache: WASMAssetsCache): Promise<void> {
    try {
      await loadWASMAssets(this.audioContext, cache, this.getLoaderConfig());
      if (this._disposed) return; // disposed while loading: a node made now would have no owner to end it
      this.createNode();
      // A processor that throws inside process() stops for good, and the
      // exception never reaches the page console: the engine just goes
      // silent (ASAP, 2026-10-05). Report it.
      const node = this.workletNode;
      if (node && !node.onprocessorerror) {
        node.onprocessorerror = (event) => {
          console.error(`[${this.constructor.name}] worklet processor error - the engine stopped:`, event);
        };
      }
    } catch (err) {
      console.error(`[${this.constructor.name}] Initialization failed:`, err);
      this._retryInit = () => { void this.initialize(cache); };
      this._failInit?.(err);
    }
  }

  /** The module load in flight, settled by the worklet's answer (see beginModuleLoad). */
  private _moduleLoad: { resolve: () => void; reject: (err: Error) => void } | null = null;

  /**
   * Start a module load and get a promise that settles on the worklet's answer, not on postMessage.
   * Call it BEFORE posting the load message, await the result after posting it, and settle it from
   * the message handler: settleModuleLoad() on the success message, failModuleLoad() on 'error'.
   * Without this a refused module still reports loaded and the routing calls play() on nothing
   * (Nuade 5b566cb55, audit thoughts/spot/2026-11-13_native-load-audit.md). A newer load aborts
   * the older one with an AbortError, which callers treat as a quiet cancel.
   */
  protected beginModuleLoad(): Promise<void> {
    this._moduleLoad?.reject(Object.assign(new Error('Load replaced by a newer one'), { name: 'AbortError' }));
    return new Promise<void>((resolve, reject) => { this._moduleLoad = { resolve, reject }; });
  }

  /** The worklet accepted the module: resolve the load in flight (no-op when none is in flight). */
  protected settleModuleLoad(): void {
    this._moduleLoad?.resolve();
    this._moduleLoad = null;
  }

  /** The worklet refused the module: reject the load in flight with its message (no-op when none is in flight). */
  protected failModuleLoad(message: string): void {
    this._moduleLoad?.reject(new Error(message));
    this._moduleLoad = null;
  }

  protected abstract createNode(): void;
  protected abstract getLoaderConfig(): WASMLoaderConfig;

  /** Resolves once the worklet has reported `type: 'ready'`. After a failed start, asking again starts again. */
  ready(): Promise<void> {
    const retry = this._disposed ? null : this._retryInit;
    if (retry) {
      this._retryInit = null;
      this.newInitPromise();
      retry();
    }
    return this._initPromise;
  }

  /** Posts a key's message, or holds it in order until the worklet has loaded: one posted before then is lost. */
  protected postKey(message: Record<string, unknown>): void {
    const post = () => this.workletNode?.port.postMessage(message);
    if (this.workletNode && !this._resolveInit) post();
    else afterVoiceSetup(this._initPromise, () => !!this.workletNode, post);
  }

  get isDisposed(): boolean {
    return this._disposed;
  }

  /**
   * Base dispose — sends 'dispose' to the worklet, disconnects, clears the
   * node reference. Subclasses should override to also null their own
   * `static instance` field so the next getInstance() builds a fresh engine.
   */
  /** The context this engine's worklet runs in (the isolation slots connect to it). */
  getAudioContext(): AudioContext | null {
    return this.audioContext;
  }

  /** The worklet node, null until the WASM loads and createNode runs (a message posted before then is lost). */
  getWorkletNode(): AudioWorkletNode | null {
    return this.workletNode;
  }

  dispose(): void {
    this._disposed = true;
    liveEngines.delete(this);
    endWorklet(this.workletNode);
    this.workletNode = null;
    // No answer comes from an ended worklet: free whoever waits for one, or the engine's next start waits forever.
    this._resolveInit?.();
    this._resolveInit = null;
    this._moduleLoad?.reject(Object.assign(new Error('Engine disposed'), { name: 'AbortError' }));
    this._moduleLoad = null;
  }
}

/** Main mix + 4 isolation slots + up to 32 dub sends, all stereo (ChannelRoutedEffects contract). */
export const CHANNEL_OUTPUT_COUNT = 1 + 4 + 32;

/**
 * AudioWorkletNode options for an engine that exposes per-channel outputs:
 * the main mix, 4 isolation slots and one dub send per voice the engine can
 * render. Every declared output costs audio-thread time each quantum whether
 * it is connected or not (~0.7 µs in Chrome), and a stopped engine's node
 * stays alive, so declare the voices, not the 32-send maximum.
 */
export function channelOutputNodeOptions(voices: number): AudioWorkletNodeOptions {
  const count = Math.min(CHANNEL_OUTPUT_COUNT, 1 + 4 + voices);
  return {
    numberOfOutputs: count,
    outputChannelCount: new Array(count).fill(2),
  };
}

/**
 * A WASMSingletonBase engine whose worklet renders every voice into its own
 * buffer and exposes them through worklets/channel-outputs.js: per-channel
 * dub sends (outputs 5..36) and isolation slots (1..4). Implements
 * IsolationCapableEngine; NativeEngineRouting registers it as the playing
 * isolation engine when it starts a song.
 *
 * Subclass contract, on top of WASMSingletonBase's:
 *   • create the node with `channelOutputNodeOptions(voices)` and connect only
 *     output 0 to `this.output`;
 *   • the worklet hands its voice buffers to a DevilboxChannelOutputs and
 *     leaves isolated voices out of output 0;
 *   • call `this.afterPlay()` from play().
 */
export abstract class WASMChannelOutputsEngine extends WASMSingletonBase {
  private _nodeReady = false;

  /**
   * Whether the worklet applies `setStereoSeparation` (worklets/channel-outputs.js narrowStereo). The engine's
   * output is routed into the replayer's StereoSeparationNode, which applies the app setting for every engine,
   * so the base holds this internal stage at identity (100%) when the node reports ready: narrowing here too
   * applied the setting twice.
   */
  protected supportsStereoSeparation(): boolean {
    return false;
  }

  /** DEViLBOX stereo separation 0-100 (%): 100 = full Amiga L/R, 0 = mono. */
  setStereoSeparation(percent: number): void {
    this.workletNode?.port.postMessage({ type: 'setStereoSeparation', value: percent });
  }

  /** Called by the subclass when its worklet reports ready. */
  protected markNodeReady(): void {
    this._nodeReady = true;
    if (this.supportsStereoSeparation()) this.setStereoSeparation(100);
  }

  /** Called by a subclass that replaces its node: the new one is not ready until it reports. */
  protected markNodeNotReady(): void {
    this._nodeReady = false;
  }

  isAvailable(): boolean {
    return this._nodeReady && !!this.workletNode && !this._disposed;
  }

  /** Whether outputs 1..4 can carry a voice taken out of the main mix. */
  supportsIsolationSlots(): boolean {
    return true;
  }

  /** The mask each isolation slot holds in the worklet, as last posted (a row preview renders without these voices). */
  private _slotMasks: number[] = [0, 0, 0, 0];
  /** The instruments each slot is limited to (DEViLBOX instrument ids), undefined for whole voices. */
  private _slotInstruments: (SlotInstruments | undefined)[] = [];

  /**
   * Voices taken out of the main mix by an isolation slot, as the worklet holds them. A slot limited to instruments
   * takes no whole voice out: the worklet moves that instrument's stretches only.
   */
  get isolatedMask(): number {
    return this._slotMasks.reduce((a, b, s) => (this._slotInstruments[s] ? a : (a | b) >>> 0), 0) >>> 0;
  }

  /**
   * Whether a slot can carry some of the module's instruments only. True for an engine whose worklet hands the
   * instrument each voice plays, read from the player, to DevilboxChannelOutputs.write.
   */
  supportsInstrumentSlots(): boolean { return false; }

  /** DEViLBOX instrument ids as the player's own instrument numbers. */
  protected playerInstruments(ids: readonly number[]): number[] { return [...ids]; }

  /** A replaced node starts with no isolation: forget what the old one held. */
  protected clearIsolationTracking(): void { this._slotMasks = [0, 0, 0, 0]; this._slotInstruments = []; }

  addIsolation(slotIndex: number, channelMask: number, instruments?: SlotInstruments): void {
    this._slotInstruments[slotIndex] = instruments;
    if (Number.isInteger(slotIndex) && slotIndex >= 0 && slotIndex < this._slotMasks.length) this._slotMasks[slotIndex] = channelMask >>> 0;
    this.workletNode?.port.postMessage({
      type: 'addIsolation', slotIndex, channelMask,
      ...(instruments?.only && { only: this.playerInstruments(instruments.only) }),
      ...(instruments?.without && { without: this.playerInstruments(instruments.without) }),
    });
  }

  /** Move a running slot to other voices; the instruments it is limited to stay. */
  updateIsolationMask(slotIndex: number, channelMask: number): void {
    this.addIsolation(slotIndex, channelMask, this._slotInstruments[slotIndex]);
  }

  removeIsolation(slotIndex: number): void {
    this._slotInstruments[slotIndex] = undefined;
    if (Number.isInteger(slotIndex) && slotIndex >= 0 && slotIndex < this._slotMasks.length) this._slotMasks[slotIndex] = 0;
    this.workletNode?.port.postMessage({ type: 'removeIsolation', slotIndex });
  }

  /**
   * After a song starts: re-post the open dub sends and effect isolation, the
   * way libopenmpt/Hively/UADE do on play.
   */
  protected afterPlay(): void {
    rebuildDubConnections();
    scheduleWasmEffectRebuild();
  }
}
