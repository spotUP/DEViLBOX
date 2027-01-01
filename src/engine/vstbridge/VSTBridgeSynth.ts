/**
 * VSTBridgeSynth.ts - Generic DevilboxSynth for any conforming WASM synth
 *
 * A single implementation that works for ANY synth registered in the VSTBridge
 * registry. Loads WASM via vstbridge-loader, creates an AudioWorkletNode with
 * the generic VSTBridge.worklet.js, and routes note/param/command messages.
 *
 * Synth-specific details come from the VSTBridgeDescriptor — no subclassing needed.
 */

import { loadBundledVitalPreset, loadVitalPatchText, VITAL_PATCH_PARAM_KEY, VITAL_PRESET_PARAM_KEY } from './vitalPreset';
import {
  findOdin2Preset, loadBundledOdin2Preset, loadOdin2PresetBytes, setOdin2Selector, ODIN2_PATCH_PARAM_KEY, ODIN2_PRESET_PARAM_KEY,
  type Odin2SelectorTree,
} from './odin2Preset';
import { dx7SysexFromBase64 as base64ToBytes } from '@engine/dx7/dx7sysex';
import { loadSurgePatch, SURGE_PATCH_PARAM_KEY, surgeLoadOrder } from './surgePreset';
import type { DevilboxSynth } from '@/types/synth';
import type { InstrumentConfig } from '@/types/instrument';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { ensureVSTBridgeLoaded, createVSTBridgeNode } from './vstbridge-loader';
import type { VSTBridgeDescriptor, VSTBridgeParam } from './synth-registry';
import { afterVoiceSetup } from '@engine/wasm/afterVoiceSetup';
import { endWorklet } from '@engine/audio/endWorklet';
import { followSongTempo } from '@engine/songClock';

/**
 * Resolve a config key to a WASM parameter id: explicit descriptor mapping first, a key of digits is the id itself,
 * else a normalized (lowercase alphanumeric) name match against the WASM parameter metadata.
 */
export function resolveConfigParamId(
  key: string,
  mapping: Record<string, number> | undefined,
  params: ReadonlyArray<{ id: number; name: string }>,
): number | undefined {
  if (mapping && key in mapping) return mapping[key];
  if (/^\d+$/.test(key)) return Number(key);
  const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return params.find((p) => p.name.toLowerCase().replace(/[^a-z0-9]/g, '') === normalizedKey)?.id;
}

export class VSTBridgeSynth implements DevilboxSynth {
  readonly name: string;
  readonly output: GainNode;

  private _worklet: AudioWorkletNode | null = null;
  private _descriptor: VSTBridgeDescriptor;
  private _isReady = false;
  private _initPromise: Promise<void>;
  private _params: VSTBridgeParam[] = [];
  private _paramValues = new Map<number, number>();
  private _pendingNotes: Array<{ note: number; velocity: number }> = [];
  private _initialConfig: InstrumentConfig | undefined;
  private _currentMidiNote: number = 69;
  /** Where a tracker effect holds the pitch, in semitones from its note. */
  private _slide = 0;
  private _disposed = false;
  /** Ends the waits of a load whose synth is disposed: its worklet will never answer. */
  private _endLoad: () => void = () => {};
  private readonly _ended = new Promise<void>((resolve) => { this._endLoad = resolve; });
  /** Why the plug-in did not load; ensureInitialized() resolves then too, so that one plug-in does not stop a song. */
  loadError: string | null = null;
  /** Every parameter by id as the last 'loadPatch' command left it, read from the engine before any later knob. */
  patchValues: number[] | undefined;
  private readonly _paramListeners = new Set<() => void>();
  private _unfollowTempo: (() => void) | null = null;
  private _pictureRequests = 0;

  constructor(descriptor: VSTBridgeDescriptor, config?: InstrumentConfig) {
    this._descriptor = descriptor;
    this._initialConfig = config;
    this.name = `VSTBridge:${descriptor.id}`;

    const ctx = getDevilboxAudioContext();
    this.output = ctx.createGain();

    // Apply volume offset if specified
    if (descriptor.volumeOffsetDb) {
      const linearGain = Math.pow(10, descriptor.volumeOffsetDb / 20);
      this.output.gain.value = linearGain;
    }

    this._initPromise = this._initialize();
  }

  /** Per-preset loudness trim (dB) on top of the descriptor's volumeOffsetDb (see tools/convertOdinPresets.ts). */
  setPresetGainTrimDb(trimDb: number): void {
    this.output.gain.value = Math.pow(10, ((this._descriptor.volumeOffsetDb ?? 0) + trimDb) / 20);
  }

  /** Wait for WASM init to complete */
  async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  /** Load again after a failed load. */
  retryLoad(config: InstrumentConfig): Promise<void> {
    if (!this.loadError || this._disposed) return this._initPromise;
    endWorklet(this._worklet);
    this._worklet = null;
    this._unfollowTempo?.();
    this._unfollowTempo = null;
    this._isReady = false;
    this.loadError = null;
    this._initialConfig = config;
    this._initPromise = this._initialize();
    return this._initPromise;
  }

  /** Get parameter metadata (available after init) */
  getParams(): VSTBridgeParam[] {
    return this._params;
  }

  /** Tells when the engine sent its parameter list again: Surge renames parameters with an oscillator or effect type. */
  subscribeParams = (listener: () => void): (() => void) => {
    this._paramListeners.add(listener);
    return () => { this._paramListeners.delete(listener); };
  };

  /**
   * A picture drawn by the engine's own code (Surge: 'oscillator', 'lfo', 'envelope', 'steps'), null when it has none.
   * Asked after the parameter messages sent before it, so it shows them.
   */
  picture(what: string, scene: number, index: number, count = 0): Promise<Float32Array | null> {
    const worklet = this._worklet;
    if (!worklet || !this._isReady) return Promise.resolve(null);
    const requestId = ++this._pictureRequests;
    return new Promise((resolve) => {
      const done = (values: Float32Array | null) => {
        clearTimeout(timeout);
        worklet.port.removeEventListener('message', handler);
        resolve(values);
      };
      const handler = (event: MessageEvent) => {
        if (event.data.type === 'picture' && event.data.requestId === requestId) done(event.data.values ?? null);
      };
      const timeout = setTimeout(() => done(null), 2000);
      worklet.port.addEventListener('message', handler);
      worklet.port.postMessage({ type: 'picture', requestId, what, scene, index, count });
    });
  }

  /** Get the synth descriptor */
  getDescriptor(): VSTBridgeDescriptor {
    return this._descriptor;
  }

  private async _initialize(): Promise<void> {
    try {
      const rawContext = getDevilboxAudioContext();
      console.log(`[VSTBridgeSynth] Initializing ${this._descriptor.id}...`);

      // Load worklet + fetch WASM
      const { wasmBinary, jsCode } = await ensureVSTBridgeLoaded(rawContext, this._descriptor);
      // Disposed while loading: building the node now would leave it (and its keepalive) wired forever.
      if (this._disposed) return;
      console.log(`[VSTBridgeSynth] ${this._descriptor.id}: WASM loaded (${wasmBinary.byteLength} bytes, JS ${jsCode.length} chars)`);

      // Create worklet node
      const { workletNode, readyPromise } = createVSTBridgeNode(
        rawContext,
        this._descriptor,
        wasmBinary,
        jsCode,
        this.output
      );

      this._worklet = workletNode;

      // Promise that resolves once the worklet sends back param metadata
      const paramsReceived = new Promise<void>((resolve) => {
        const originalOnMessage = workletNode.port.onmessage;
        workletNode.port.onmessage = (event) => {
          if (event.data.type === 'params') {
            this._params = event.data.params;
            // Initialize param values from defaults
            for (const p of this._params) {
              if (!this._paramValues.has(p.id)) {
                this._paramValues.set(p.id, p.startValue ?? p.defaultValue);
              }
            }
            this.loadError = null;
            resolve();
            this._paramListeners.forEach((listener) => listener());
          }
          // Forward to the ready handler set by createVSTBridgeNode
          if (originalOnMessage) originalOnMessage.call(workletNode.port, event);
        };
      });

      // Wait for WASM ready
      await Promise.race([readyPromise, this._ended]);
      if (this._disposed) return;
      this._isReady = true;
      console.log(`[VSTBridgeSynth] ${this._descriptor.id}: WASM ready, querying params...`);

      // The song's tempo, now and whenever it changes: the engine's synced LFOs, arpeggiator, step sequencer and
      // delay run on it. Before the patch, so that no note starts on another tempo. An engine without synced parts
      // answers "not handled".
      this._unfollowTempo?.();
      this._unfollowTempo = followSongTempo((bpm) => {
        this._worklet?.port.postMessage({ type: 'command', commandType: 'setBPM', data: Array.from(new Uint8Array(new Float32Array([bpm]).buffer)) });
      });

      // Query parameter metadata from WASM, then wait for the response
      this.loadError = 'It started, but did not send its parameter list.'; // cleared by the reply
      this._worklet.port.postMessage({ type: 'getParams' });
      await Promise.race([paramsReceived, this._ended, new Promise<void>((r) => setTimeout(r, 3000))]);
      if (this._disposed) return;
      console.log(`[VSTBridgeSynth] ${this._descriptor.id}: Init complete, ${this._params.length} params, ${this._pendingNotes.length} pending notes`);

      // Apply stored initial config if available
      if (this._initialConfig && this._descriptor.configKey) {
        const synthConfig = (this._initialConfig as unknown as Record<string, unknown>)[this._descriptor.configKey];
        if (synthConfig && typeof synthConfig === 'object') {
          this.applyConfig(synthConfig as Record<string, number>);
        }
      }

      // Vital: start on the instrument's imported .vital file, else its bundled preset (same load path as the picker)
      const vitalParams = this._descriptor.id === 'Vital'
        ? this._initialConfig?.parameters as Record<string, unknown> | undefined
        : undefined;
      const vitalPatch = vitalParams?.[VITAL_PATCH_PARAM_KEY];
      const vitalPresetId = vitalParams?.[VITAL_PRESET_PARAM_KEY];
      if (typeof vitalPatch === 'string') {
        await loadVitalPatchText(this, vitalPatch).catch((err: unknown) => {
          console.error('[VSTBridgeSynth] Vital patch load failed:', err);
        });
      } else if (typeof vitalPresetId === 'string') {
        await loadBundledVitalPreset(this, vitalPresetId).catch((err: unknown) => {
          console.error('[VSTBridgeSynth] Vital preset load failed:', err);
        });
      }

      // Odin2: start on the instrument's imported .odin file, else its bundled preset (same load path as the picker)
      const odin2Params = this._descriptor.id === 'Odin2'
        ? this._initialConfig?.parameters as Record<string, unknown> | undefined
        : undefined;
      const odin2Patch = odin2Params?.[ODIN2_PATCH_PARAM_KEY];
      const odin2PresetId = odin2Params?.[ODIN2_PRESET_PARAM_KEY];
      if (typeof odin2Patch === 'string') {
        await loadOdin2PresetBytes(this, base64ToBytes(odin2Patch)).catch((err: unknown) => {
          console.error('[VSTBridgeSynth] Odin2 patch load failed:', err);
        });
      } else if (typeof odin2PresetId === 'string') {
        await loadBundledOdin2Preset(this, odin2PresetId)
          .then((ok) => { if (ok) this.setPresetGainTrimDb(findOdin2Preset(odin2PresetId)?.gainTrimDb ?? 0); })
          .catch((err: unknown) => { console.error('[VSTBridgeSynth] Odin2 preset load failed:', err); });
      }

      // Surge: start on the instrument's imported .fxp (same load path as the file import)
      const surgePatch = this._descriptor.id === 'Surge'
        ? (this._initialConfig?.parameters as Record<string, unknown> | undefined)?.[SURGE_PATCH_PARAM_KEY]
        : undefined;
      if (typeof surgePatch === 'string') {
        await loadSurgePatch(this, surgePatch).catch((err: unknown) => {
          console.error('[VSTBridgeSynth] Surge patch load failed:', err);
        });
      }

      // Selectors and knobs changed since the patch was picked (see patchKnobs.ts), by engine name
      const { knobs, selectors } = (this._initialConfig?.parameters ?? {}) as Record<string, unknown>;
      if (selectors && typeof selectors === 'object') this.applyConfig(selectors as Record<string, unknown>);
      if (knobs && typeof knobs === 'object') this.applyConfig(knobs as Record<string, unknown>);

      // Process any pending notes
      for (const { note, velocity } of this._pendingNotes) {
        this._worklet.port.postMessage({ type: 'noteOn', note, velocity });
      }
      this._pendingNotes = [];
    } catch (error) {
      console.error(`[VSTBridgeSynth] Failed to init ${this._descriptor.id}:`, error);
      this.loadError = error instanceof Error ? error.message : String(error);
    }
  }

  triggerAttack(frequency: number | string, time?: number, velocity = 1): this {
    const midiNote = noteToMidi(frequency);
    const vel = Math.round(velocity * 127);
    this._currentMidiNote = midiNote;

    if (this._worklet && this._isReady) {
      // The engine keeps a bend over noteOn, so a slide that was left behind ends here: a new note from any channel
      // or the keyboard starts at its own pitch. The hand wheel stays where it is held.
      this._sendSlide(0);
      this._worklet.port.postMessage({ type: 'noteOn', note: midiNote, velocity: vel, time });
    } else {
      this._pendingNotes.push({ note: midiNote, velocity: vel });
    }
    return this;
  }

  triggerRelease(frequency?: number | string, time?: number): this {
    // Notes pressed while the plugin loads are sent at the end of the setup, after its presets: well after _isReady
    if (!this._isReady || this._pendingNotes.length > 0) {
      afterVoiceSetup(this._initPromise, () => this._isReady && this._pendingNotes.length === 0, () => this.triggerRelease(frequency, time));
      return this;
    }
    if (!this._worklet) return this;

    if (frequency !== undefined) {
      const midiNote = noteToMidi(frequency);
      this._worklet.port.postMessage({ type: 'noteOff', note: midiNote, time });
    } else {
      this._worklet.port.postMessage({ type: 'allNotesOff', time });
    }
    return this;
  }

  triggerAttackRelease(
    frequency: number | string,
    duration: number,
    _time?: number,
    velocity = 1
  ): this {
    this.triggerAttack(frequency, _time, velocity);
    if (_time !== undefined && Number.isFinite(_time)) this.triggerRelease(frequency, _time + duration);
    else setTimeout(() => this.triggerRelease(frequency), duration * 1000);
    return this;
  }

  /**
   * Set a parameter by name or numeric ID.
   * Name lookup matches against WASM parameter metadata.
   */
  set(param: string, value: number): void {
    if (!this._worklet) return;

    let paramId: number;
    if (/^\d+$/.test(param)) {
      paramId = parseInt(param, 10);
    } else {
      const found = this._params.find(
        (p) => p.name === param || p.name.toLowerCase() === param.toLowerCase()
      );
      if (!found) {
        console.warn(`[VSTBridgeSynth] Unknown param '${param}' for ${this._descriptor.id}`);
        return;
      }
      paramId = found.id;
    }

    this._paramValues.set(paramId, value);
    this._worklet.port.postMessage({ type: 'parameter', paramId, value });
  }

  /** Get a cached parameter value */
  get(param: string): number | undefined {
    let paramId: number;
    if (/^\d+$/.test(param)) {
      paramId = parseInt(param, 10);
    } else {
      const found = this._params.find(
        (p) => p.name === param || p.name.toLowerCase() === param.toLowerCase()
      );
      if (!found) return undefined;
      paramId = found.id;
    }
    return this._paramValues.get(paramId);
  }

  /**
   * Get all automatable parameters from the WASM plugin metadata. A synth that keeps its parameters by name in the
   * song has none here: its knob page offers those lanes in the knob's own units, and a lane by engine name would send
   * 0-1 to a parameter that runs from 28 to 127.
   */
  getAutomatableParams(): Array<{ id: string; name: string; min: number; max: number; section?: string }> {
    if (this._descriptor.configKey === 'parameters') return [];
    return this._params.map((p) => ({
      id: `${this._descriptor.id}.${p.name}`,
      name: p.name,
      min: p.min ?? 0,
      max: p.max ?? 1,
      section: undefined,
    }));
  }

  /** Set a WASM parameter by numeric ID directly */
  setParameter(paramId: number, value: number): void {
    if (!this._worklet) return;
    this._paramValues.set(paramId, value);
    this._worklet.port.postMessage({ type: 'parameter', paramId, value });
  }

  /**
   * Apply a config object to the WASM synth.
   * Uses the descriptor's paramMapping (explicit config-key → WASM-param-ID table)
   * to translate UI config into setParameter() calls.
   * Falls back to WASM name matching when no mapping is available.
   */
  applyConfig(config: Record<string, unknown>): void {
    if (!this._worklet || !this._isReady) return;

    const mapping = this._descriptor.paramMapping;

    for (const [key, value] of this._descriptor.id === 'Surge' ? surgeLoadOrder(config) : Object.entries(config)) {
      if (typeof value !== 'number') continue;

      const selector = this._descriptor.id === 'Odin2' && /^(osc|misc|lfo|fx|mod)\.(\w+)$/.exec(key);
      if (selector) {
        void setOdin2Selector(this, selector[1] as Odin2SelectorTree, selector[2], value).then((ok) => {
          if (!ok) console.warn(`[VSTBridgeSynth] Odin2 rejected ${key}=${value}`);
        });
        continue;
      }
      const paramId = resolveConfigParamId(key, mapping, this._params);
      if (paramId !== undefined) this.setParameter(paramId, value);
    }
  }

  /** Get a WASM parameter by numeric ID */
  getParameter(paramId: number): number | undefined {
    return this._paramValues.get(paramId);
  }

  /** Send MIDI CC */
  controlChange(cc: number, value: number): void {
    this._worklet?.port.postMessage({ type: 'controlChange', cc, value });
  }

  /** A controller from MIDI input: only the ones the engine plays, so a knob bank CC does not also change the patch. */
  midiController(cc: number, value: number): void {
    if (this._descriptor.midiControllers?.includes(cc)) this.controlChange(cc, value);
  }

  /** The hand wheel (14-bit, 8192 = center) */
  pitchBend(value: number): void {
    this._worklet?.port.postMessage({ type: 'pitchBend', value });
  }

  /**
   * Set oscillator frequency in Hz for tracker effect commands.
   * The worklet turns the distance from the note into the engine's own bend range (descriptor.bend).
   */
  setFrequency(hz: number, _rampTime?: number, noteHz?: number): void {
    if (!this._worklet || hz <= 0) return;
    const from = noteHz ?? 440 * Math.pow(2, (this._currentMidiNote - 69) / 12);
    this._sendSlide(12 * Math.log2(hz / from));
  }

  private _sendSlide(semitones: number): void {
    const slide = Math.abs(semitones) < 0.001 ? 0 : semitones;
    if (slide === this._slide) return;
    this._slide = slide;
    this._worklet?.port.postMessage({ type: 'slide', semitones: slide });
  }

  /** The loaded patch bends this many semitones at full wheel (an engine that keeps it outside its parameters). */
  setFullWheel(semitones: number): void {
    this._worklet?.port.postMessage({ type: 'fullWheel', semitones });
  }

  /** Send program change */
  programChange(program: number): void {
    this._worklet?.port.postMessage({ type: 'programChange', program });
  }

  /**
   * Send an extension command to the WASM synth.
   * Routes through handleCommand() on the C++ side.
   * Returns a promise that resolves with whether the command was handled.
   */
  async sendCommand(commandType: string, data?: Uint8Array): Promise<boolean> {
    if (!this._worklet || !this._isReady) return false;

    return new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => resolve(false), 2000);

      const handler = (event: MessageEvent) => {
        if (event.data.type === 'commandResult' && event.data.commandType === commandType) {
          clearTimeout(timeout);
          this._worklet?.port.removeEventListener('message', handler);
          if (event.data.values) this.patchValues = event.data.values;
          resolve(event.data.handled);
        }
      };

      this._worklet!.port.addEventListener('message', handler);
      this._worklet!.port.postMessage({
        type: 'command',
        commandType,
        data: data ? Array.from(data) : [],
      });
    });
  }

  /** Volume offset for normalization (in dB) */
  setVolumeOffset(db: number): void {
    const linearGain = Math.pow(10, db / 20);
    this.output.gain.value = linearGain;
  }

  dispose(): void {
    this._disposed = true;
    this._unfollowTempo?.();
    this._unfollowTempo = null;
    this._endLoad();
    this._worklet?.port.postMessage({ type: 'allNotesOff' });
    endWorklet(this._worklet);
    this._worklet = null;
    this.output.disconnect();
  }
}
