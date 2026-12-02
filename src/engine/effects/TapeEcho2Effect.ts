import * as Tone from 'tone';
import { getNativeAudioNode } from '@utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';

import { TAPE_ECHO_2_PARAMS, getTapeEcho2Defaults, type TapeEcho2ParamKey } from '@constants/tapeEcho2Presets';

export { TAPE_ECHO_2_PARAMS, getTapeEcho2Defaults, type TapeEcho2ParamKey };

/** Write-only WASM id: leading-head delay in ms, converted by the upstream motor law. */
const PARAM_DELAY_MS = TAPE_ECHO_2_PARAMS.length;


export type TapeEcho2Options = Partial<Record<TapeEcho2ParamKey, number>> & {
  wet?: number; // 0-1 (Tone.js dry/wet around the whole unit)
};

/**
 * TapeEcho2Effect — vendored Dusk Audio Tape Echo 2 DSP (via
 * athousanddetails/schwung-tape-echo2) in WASM, run in an AudioWorklet.
 * Passthrough until the worklet is ready.
 */
export class TapeEcho2Effect extends Tone.ToneAudioNode {
  readonly name = 'TapeEcho2';

  readonly input: Tone.Gain;
  readonly output: Tone.Gain;

  private dryGain: Tone.Gain;
  private wetGain: Tone.Gain;
  private _wetPathGain = 1;
  private _wet: number;
  private passthroughGain: Tone.Gain;

  private workletNode: AudioWorkletNode | null = null;
  private isWasmReady = false;
  private pendingParams: Array<{ paramId: number; value: number }> = [];
  private values: Record<TapeEcho2ParamKey, number>;

  private static wasmBinary: ArrayBuffer | null = null;
  private static jsCode: string | null = null;
  private static loadedContexts = new Set<BaseAudioContext>();
  private static initPromises = new Map<BaseAudioContext, Promise<void>>();

  constructor(options: TapeEcho2Options = {}) {
    super();
    this.values = getTapeEcho2Defaults();
    for (const p of TAPE_ECHO_2_PARAMS) {
      const v = options[p.key];
      if (v !== undefined) this.values[p.key] = Math.max(p.min, Math.min(p.max, v));
    }
    this._wet = Math.max(0, Math.min(1, options.wet ?? 1));

    this.input = new Tone.Gain(1);
    this.output = new Tone.Gain(1);
    this.dryGain = new Tone.Gain(1 - this._wet);
    this.wetGain = new Tone.Gain(this._wet);
    this.passthroughGain = new Tone.Gain(1);

    this.input.connect(this.dryGain);
    this.dryGain.connect(this.output);
    this.wetGain.connect(this.output);
    this.input.connect(this.passthroughGain);
    this.passthroughGain.connect(this.wetGain);

    void this._initWorklet();
  }

  getParam(key: TapeEcho2ParamKey): number { return this.values[key]; }

  /** Set one parameter by key; unknown keys are ignored ('wet' sets the outer dry/wet). */
  setParam(param: string, value: number): void {
    if (param === 'wet') { this.wet = value; return; }
    const id = TAPE_ECHO_2_PARAMS.findIndex((p) => p.key === param);
    if (id < 0 || !Number.isFinite(value)) return;
    const p = TAPE_ECHO_2_PARAMS[id];
    this.values[p.key] = Math.max(p.min, Math.min(p.max, value));
    this.sendParam(id, this.values[p.key]);
  }

  /**
   * Set the delay of the leading head of the current mode, in ms. The WASM
   * converts it with the upstream motor law and moves the repeat rate.
   * Head 1 spans 69-177 ms; heads 2 and 3 run at 1.91x and 2.76x that.
   */
  setDelayMs(ms: number): void {
    if (!Number.isFinite(ms)) return;
    this.sendParam(PARAM_DELAY_MS, ms);
  }

  /** Level calibration of the wet signal (dub bus trim / effect factory). */
  setWetPathGain(gain: number): void {
    this._wetPathGain = gain;
    this.wet = this._wet;
  }

  get wet(): number { return this._wet; }
  set wet(value: number) {
    this._wet = Math.max(0, Math.min(1, value));
    this.wetGain.gain.value = this._wet * this._wetPathGain;
    this.dryGain.gain.value = 1 - this._wet;
  }

  private async _initWorklet(): Promise<void> {
    try {
      const rawCtx = Tone.getContext().rawContext as AudioContext;
      await TapeEcho2Effect.ensureInitialized(rawCtx);

      this.workletNode = new AudioWorkletNode(rawCtx, 'tape-echo2-processor');

      this.workletNode.port.onmessage = (event) => {
        if (!this.workletNode) return; // a message after dispose() (a preset switched mid-load)
        if (event.data.type === 'ready') {
          this.isWasmReady = true;
          // Full state first, then anything queued after it (a queued delay-ms
          // must land after the mode it is measured against).
          TAPE_ECHO_2_PARAMS.forEach((p, id) => this.sendParam(id, this.values[p.key]));
          for (const { paramId, value } of this.pendingParams) {
            if (paramId === PARAM_DELAY_MS) this.sendParam(paramId, value);
          }
          this.pendingParams = [];
          try {
            const rawInput = getNativeAudioNode(this.input)!;
            const rawWet = getNativeAudioNode(this.wetGain)!;
            rawInput.connect(this.workletNode!);
            this.workletNode!.connect(rawWet);
            this.passthroughGain.gain.value = 0;
            connectKeepalive(this.workletNode!, rawCtx);
          } catch (swapErr) {
            console.error('[TapeEcho2] WASM swap failed, staying on passthrough:', swapErr);
          }
        } else if (event.data.type === 'error') {
          console.error('[TapeEcho2] WASM worklet error:', event.data.error);
        }
      };

      this.workletNode.port.postMessage({
        type: 'init',
        wasmBinary: TapeEcho2Effect.wasmBinary,
        jsCode: TapeEcho2Effect.jsCode,
      });
    } catch (err) {
      console.error('[TapeEcho2] Worklet init failed:', err);
    }
  }

  /** Preload the WASM + worklet for a context (dub bus warm-up). */
  static ensureModuleLoaded(ctx: AudioContext): Promise<void> {
    return this.ensureInitialized(ctx);
  }

  private static async ensureInitialized(ctx: AudioContext): Promise<void> {
    if (this.loadedContexts.has(ctx)) return;
    const existing = this.initPromises.get(ctx);
    if (existing) return existing;
    const p = (async () => {
      const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
      const [wasmResp, jsResp] = await Promise.all([
        fetch(`${base}tape-echo2/TapeEcho2.wasm`), fetch(`${base}tape-echo2/TapeEcho2.js`),
      ]);
      this.wasmBinary = await wasmResp.arrayBuffer();
      let js = await jsResp.text();
      js = js.replace(/if\s*\(typeof exports\s*===\s*"object".*$/s, '');
      this.jsCode = js;
      await ctx.audioWorklet.addModule(`${base}tape-echo2/TapeEcho2.worklet.js`);
      this.loadedContexts.add(ctx);
    })();
    this.initPromises.set(ctx, p);
    return p;
  }

  private sendParam(paramId: number, value: number) {
    if (this.workletNode && this.isWasmReady) {
      this.workletNode.port.postMessage({ type: 'parameter', paramId, value });
    } else {
      this.pendingParams = this.pendingParams.filter((p) => p.paramId !== paramId);
      this.pendingParams.push({ paramId, value });
    }
  }

  dispose(): this {
    if (this.workletNode) {
      try { this.workletNode.port.postMessage({ type: 'dispose' }); } catch { /* */ }
      try { this.workletNode.disconnect(); } catch { /* */ }
      this.workletNode = null;
    }
    this.passthroughGain.dispose();
    this.dryGain.dispose();
    this.wetGain.dispose();
    this.input.dispose();
    this.output.dispose();
    super.dispose();
    return this;
  }
}
