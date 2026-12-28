/**
 * WAMEffectNode.ts - Wraps a WAM 2.0 effect plugin as a Tone.ToneAudioNode
 *
 * Follows the same dry/wet pattern as MoogFilterEffect, SpringReverbEffect, etc.
 *   input → dryGain ────────────────→ output
 *   input → [WAM audioNode] → wetGain → output
 *
 * Dry path connects immediately (audio passes through while WAM loads async).
 * Wet path connects after WAM init completes (seamless fade-in).
 */

import * as Tone from 'tone';
import { getDevilboxAudioContext, getNativeAudioNode } from '@/utils/audio-context';
import { WAMSynth } from './WAMSynth';
import { engageWamPluginStatus } from './wamPluginStatus';
import { importPlugin, importPluginGui, requestPlugin } from './pluginGate';

/** Minimal WAM 2.0 plugin instance interface */
interface WAMInstance {
  audioNode?: AudioNode;
  createAudioNode?: () => Promise<AudioNode>;
  createGui?: () => Promise<HTMLElement>;
  getParameterInfo?: () => Promise<Record<string, WAMParameterInfo>>;
  destroy?: () => void;
  descriptor?: { name?: string };
  initialize?: () => Promise<void>;
}

/** WAM parameter info returned from getParameterInfo() */
interface WAMParameterInfo {
  label?: string;
  type?: string;
  defaultValue?: number;
  minValue?: number;
  maxValue?: number;
}

/** WAM audio node with parameter control */
interface WAMAudioNode extends AudioNode {
  setParameterValues?: (values: Record<string, { value: number; normalized?: boolean }>) => Promise<void>;
  /** Faust WAMs: what their webaudio-knob GUI calls on every knob move */
  setParamValue?: (id: string, value: number) => unknown;
}

export type WAMParamListener = (id: string, value: number) => void;

export interface WAMEffectNodeOptions {
  moduleUrl: string;
  wet?: number; // 0-1
}

export class WAMEffectNode extends Tone.ToneAudioNode {
  readonly name = 'WAMEffect';

  // Cache imported WAM constructors to avoid re-registering AudioWorklet processors
  private static _wamModuleCache = new Map<string, unknown>();

  // Required by ToneAudioNode
  readonly input: Tone.Gain;
  readonly output: Tone.Gain;

  // Internal routing
  private dryGain: Tone.Gain;
  private wetGain: Tone.Gain;
  private _wet = 1;
  private _wetPathGain = 1;
  private _loadFailed = false;
  /** Not loaded because the person has not allowed it: the dry signal passes. */
  private _waiting = false;
  private _stopWaiting: () => void = () => {};
  private _disposed = false;
  /** Parameters set before the plugin was there */
  private _waitingParams: Record<string, number> = {};

  // WAM state
  private _wamInstance: WAMInstance | null = null;
  private _wamNode: WAMAudioNode | null = null;
  private _moduleUrl: string;
  private _audioContext: AudioContext;
  private _initPromise: Promise<void>;
  private _isInitialized = false;
  private _paramListeners = new Set<WAMParamListener>();
  /** The plugin's own setParameterValues, so our writes do not echo back to listeners */
  private _setParamsDirect: WAMAudioNode['setParameterValues'];

  constructor(options: WAMEffectNodeOptions) {
    super();

    this._moduleUrl = options.moduleUrl;
    this._audioContext = getDevilboxAudioContext();

    const wet = options.wet ?? 1.0;
    this._wet = wet;

    this.input = new Tone.Gain(1);
    this.output = new Tone.Gain(1);

    // Dry/wet mixing
    this.dryGain = new Tone.Gain(1 - wet);
    this.wetGain = new Tone.Gain(wet);

    // Dry path — connects immediately so audio passes through while WAM loads
    this.input.connect(this.dryGain);
    this.dryGain.connect(this.output);

    // Wet output path — connected now so wet audio flows when WAM init connects input → WAM → wetGain
    this.wetGain.connect(this.output);

    // Wet input path deferred until WAM init
    this._initPromise = this._initialize();
  }

  /**
   * Wait for WAM initialization to complete
   */
  async ensureInitialized(): Promise<void> {
    return this._initPromise;
  }

  get isInitialized(): boolean {
    return this._isInitialized;
  }

  get loadFailed(): boolean {
    return this._loadFailed;
  }

  /**
   * Initialize the WAM effect plugin
   */
  private async _initialize(): Promise<void> {
    if (!this._moduleUrl) {
      console.warn('[WAMEffectNode] No module URL provided');
      return;
    }

    const { allowed, stopWaiting } = requestPlugin(this._moduleUrl, () => { this._initPromise = this._initialize(); });
    this._stopWaiting = stopWaiting;
    if (!allowed) {
      console.warn('[WAMEffectNode] Plugin not loaded: it is on another server and was not allowed. Dry passthrough.');
      this._waiting = true;
      this.setWet(this._wet);
      return;
    }

    try {
      const ctx = this._audioContext;

      // 1. Initialize WAM host (reuses WAMSynth's static host init)
      const [hostGroupId] = await WAMSynth.initializeHost(ctx);

      // 2. Import the WAM module (cached to avoid re-registering AudioWorklet processors)
      let WAMExport: unknown;
      if (WAMEffectNode._wamModuleCache.has(this._moduleUrl)) {
        WAMExport = WAMEffectNode._wamModuleCache.get(this._moduleUrl);
      } else {
        const mod = await importPlugin(this._moduleUrl);
        WAMExport = mod.default;
        if (WAMExport) {
          WAMEffectNode._wamModuleCache.set(this._moduleUrl, WAMExport);
        }
      }

      if (this._disposed) return;

      if (!WAMExport || typeof WAMExport !== 'function') {
        throw new Error('Invalid WAM: Default export is not a constructor or factory function');
      }

      // 3. Create WAM instance
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const WAMClass = WAMExport as any;
      const isClass = /^class\s/.test(WAMClass.toString());

      if (isClass && typeof WAMClass.createInstance === 'function') {
        this._wamInstance = await WAMClass.createInstance(hostGroupId, ctx);
      } else if (isClass) {
        const wamPlugin = new WAMClass(hostGroupId, ctx);
        if (typeof wamPlugin.initialize === 'function') {
          await wamPlugin.initialize();
        }
        this._wamInstance = wamPlugin;
      } else {
        this._wamInstance = await WAMClass(ctx, hostGroupId);
      }

      // 4. Get audio node
      if (this._wamInstance!.audioNode) {
        this._wamNode = this._wamInstance!.audioNode;
      } else if (typeof this._wamInstance!.createAudioNode === 'function') {
        this._wamNode = await this._wamInstance!.createAudioNode();
      }

      if (!this._wamNode) {
        throw new Error('Failed to create WAM audio node');
      }

      // Put plugins with their own enable/bypass state into the enabled state (dry gain 0)
      engageWamPluginStatus(this._wamNode);
      this._reportGuiParamWrites(this._wamNode);

      // 5. Connect wet path: input → WAM → wetGain → output
      // Use getNativeAudioNode() to bridge Tone.js/SAC nodes to native WAM AudioNode
      const inputRaw = getNativeAudioNode(this.input);
      const wetRaw = getNativeAudioNode(this.wetGain);

      if (!inputRaw || !wetRaw) {
        throw new Error('Could not unwrap native audio nodes from Tone.js');
      }

      inputRaw.connect(this._wamNode);
      this._wamNode.connect(wetRaw);
      // wetGain → output already connected in constructor via Tone.js connect

      this._isInitialized = true;
      this._waiting = false;
      this.setWet(this._wet);
      for (const [id, value] of Object.entries(this._waitingParams)) await this.setParameter(id, value);

      const descriptor = this._wamInstance?.descriptor;
      console.log(`[WAMEffectNode] Loaded: ${descriptor?.name || this._moduleUrl}`);
    } catch (error) {
      console.warn(`[WAMEffectNode] ${this._moduleUrl} failed to load — bypassed (dry passthrough)`, error);
      // No plugin means no wet signal: at wet 100% the dry gain is 0 and the chain goes silent.
      this._loadFailed = true;
      this.setWet(this._wet);
    }
  }

  /**
   * Create native GUI element from the WAM plugin
   */
  async createGui(): Promise<HTMLElement | null> {
    if (!this._wamInstance) return null;

    // 1. Try the standard WAM 2.0 createGui()
    if (typeof this._wamInstance.createGui === 'function') {
      try {
        const gui = await this._wamInstance.createGui();
        if (gui) return gui;
      } catch {
        // Fall through to fallback
      }
    }

    // 2. Fallback: try to load gui.js relative to the module URL
    if (this._moduleUrl) {
      const guiCandidates = ['gui.js', 'Gui/index.js', 'gui/index.js'];
      for (const guiFile of guiCandidates) {
        try {
          const guiModule = await importPluginGui(this._moduleUrl, guiFile);
          if (typeof guiModule.createElement === 'function') {
            const gui = await guiModule.createElement(this._wamInstance);
            if (gui) return gui as HTMLElement;
          }
        } catch {
          // This candidate doesn't exist, try next
        }
      }
    }

    return null;
  }

  /**
   * Get WAM parameters for fallback slider UI
   */
  async getParameters(): Promise<Record<string, WAMParameterInfo> | null> {
    if (!this._wamInstance) return null;
    try {
      if (typeof this._wamInstance.getParameterInfo === 'function') {
        return await this._wamInstance.getParameterInfo();
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Set a WAM parameter
   */
  async setParameter(id: string, value: number): Promise<void> {
    if (!this._wamInstance || !this._wamNode) { this._waitingParams[id] = value; return; }
    try {
      if (this._setParamsDirect) {
        await this._setParamsDirect({ [id]: { value } });
      }
    } catch {
      // Silently ignore parameter set failures
    }
  }

  /**
   * Set wet/dry mix
   */
  setWet(wet: number): void {
    const w = Math.max(0, Math.min(1, wet));
    this._wet = w;
    this.wetGain.gain.value = this._loadFailed || this._waiting ? 0 : w * this._wetPathGain;
    this.dryGain.gain.value = this._loadFailed || this._waiting ? 1 : 1 - w;
  }

  /** Number wet, the contract setEffectWet uses for every effect node (mix knob, slot rebuild). */
  get wet(): number { return this._wet; }
  set wet(value: number) { this.setWet(value); }

  /** Level calibration of the wet signal, set by the effect factory (WET_PATH_GAIN_DB in effectGainCompensation.ts). */
  setWetPathGain(gain: number): void {
    this._wetPathGain = gain;
    this.setWet(this._wet);
  }

  /**
   * Get the WAM descriptor
   */
  get descriptor(): { name?: string } | null {
    return this._wamInstance?.descriptor || null;
  }

  /**
   * Listen to parameter writes made by the plugin's own GUI (real values, keyed
   * by WAM param id). The editor persists them, so a chain rebuild that
   * recreates this node reapplies them. Returns an unsubscribe function.
   */
  onGuiParamChange(listener: WAMParamListener): () => void {
    this._paramListeners.add(listener);
    return () => { this._paramListeners.delete(listener); };
  }

  private _reportGuiParamWrites(node: WAMAudioNode): void {
    const emit = (id: string, value: number) => {
      for (const l of this._paramListeners) l(id, value);
    };
    const setValues = node.setParameterValues?.bind(node);
    this._setParamsDirect = setValues;
    if (setValues) {
      node.setParameterValues = (values) => {
        for (const [id, p] of Object.entries(values)) if (!p.normalized) emit(id, p.value);
        return setValues(values);
      };
    }
    const setOne = node.setParamValue?.bind(node);
    if (setOne) {
      node.setParamValue = (id, value) => {
        emit(id, value);
        return setOne(id, value);
      };
    }
  }

  dispose(): this {
    this._disposed = true;
    this._stopWaiting();
    this._paramListeners.clear();
    try {
      if (this._wamNode) {
        this._wamNode.disconnect();
        if (this._wamInstance && typeof this._wamInstance.destroy === 'function') {
          this._wamInstance.destroy();
        }
      }
    } catch {
      // Ignore disposal errors
    }

    this.dryGain.dispose();
    this.wetGain.dispose();
    this.input.dispose();
    this.output.dispose();

    return super.dispose();
  }
}
