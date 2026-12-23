// src/engine/effects/Fil4EqEffect.ts
import * as Tone from 'tone';
import { getNativeAudioNode } from '@utils/audio-context';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { endWorklet } from '@engine/audio/endWorklet';
import { cloneFil4Params, fil4FromStored, fil4ToStored, type Fil4Params } from './fil4Bands';

export type { Fil4Params };

type ParamsListener = (params: Fil4Params) => void;
type EditListener = (stored: Record<string, number>) => void;

export class Fil4EqEffect extends Tone.ToneAudioNode {
  readonly name = 'Fil4EQ';
  readonly input: Tone.Gain;
  readonly output: Tone.Gain;

  private passthroughGain: Tone.Gain;
  private workletNode: AudioWorkletNode | null = null;
  private isReady = false;
  private pendingMessages: Array<Record<string, unknown>> = [];
  private _magHandlers = new Set<() => void>();

  private params: Fil4Params = fil4FromStored({});
  private listeners = new Set<ParamsListener>();
  private editListeners = new Set<EditListener>();
  private editPending = false;

  private static wasmBinary: ArrayBuffer | null = null;
  private static jsCode: string | null = null;
  private static loadedContexts = new Set<BaseAudioContext>();
  private static initPromises = new Map<BaseAudioContext, Promise<void>>();

  /** `stored`: the effect's parameters; without bands in it the EQ is flat. */
  constructor(stored: Record<string, unknown> = {}) {
    super();
    this.params = fil4FromStored(stored);

    this.input            = new Tone.Gain(1);
    this.output           = new Tone.Gain(1);
    this.passthroughGain  = new Tone.Gain(1);

    this.input.connect(this.passthroughGain);
    this.passthroughGain.connect(this.output);

    void this._initWorklet();
  }

  // ── Static WASM init ──────────────────────────────────────────────────────

  private static async ensureInitialized(ctx: AudioContext): Promise<void> {
    if (this.loadedContexts.has(ctx)) return;
    const existing = this.initPromises.get(ctx);
    if (existing) return existing;
    const p = (async () => {
      const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
      const [wasmResp, jsResp] = await Promise.all([
        fetch(`${base}fil4/Fil4.wasm`),
        fetch(`${base}fil4/Fil4.js`),
      ]);
      this.wasmBinary = await wasmResp.arrayBuffer();
      let js = await jsResp.text();
      js = js.replace(/if\s*\(typeof exports\s*===\s*"object".*$/s, '');
      this.jsCode = js;
      await ctx.audioWorklet.addModule(`${base}fil4/Fil4.worklet.js`);
      this.loadedContexts.add(ctx);
    })();
    this.initPromises.set(ctx, p);
    return p;
  }

  // ── Worklet init & hot-swap ───────────────────────────────────────────────

  private async _initWorklet(): Promise<void> {
    try {
      const rawCtx = Tone.getContext().rawContext as AudioContext;
      await Fil4EqEffect.ensureInitialized(rawCtx);
      this.workletNode = new AudioWorkletNode(rawCtx, 'fil4-processor', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
      });
      this.workletNode.port.onmessage = (ev: MessageEvent) => {
        const { type } = ev.data as { type: string };
        if (type === 'ready') {
          this.isReady = true;
          // Flush pending messages
          for (const msg of this.pendingMessages)
            this.workletNode!.port.postMessage(msg);
          this.pendingMessages = [];
          // Hot-swap: connect WASM first, then silence passthrough
          try {
            const rawInput = getNativeAudioNode(this.input)!;
            const rawOutput = getNativeAudioNode(this.output)!;
            rawInput.connect(this.workletNode!);
            this.workletNode!.connect(rawOutput);
            this.passthroughGain.gain.value = 0;
            // Keepalive so Chrome keeps the worklet scheduled
            connectKeepalive(this.workletNode!, rawCtx);
          } catch (swapErr) {
            console.warn('[Fil4EQ] WASM swap failed, staying on passthrough:', swapErr);
          }
          // Notify listeners so Fil4EqCurve refreshes its magnitude curve now that WASM is ready
          this._notifyListeners();
        }
        // magnitude_result is handled per-request inside getMagnitude()
      };
      this.workletNode.port.postMessage(
        { type: 'init', wasmBinary: Fil4EqEffect.wasmBinary!, jsCode: Fil4EqEffect.jsCode! },
        [Fil4EqEffect.wasmBinary!.slice(0)],
      );
      // Send current state so worklet initialises with our defaults
      this._sendAllParams();
    } catch (err) {
      console.warn('[Fil4EQ] Worklet init failed:', err);
    }
  }

  // ── Internal messaging ────────────────────────────────────────────────────

  private _send(msg: Record<string, unknown>): void {
    if (this.workletNode && this.isReady) {
      this.workletNode.port.postMessage(msg);
    } else {
      this.pendingMessages.push(msg);
    }
  }

  private _sendAllParams(): void {
    const { hp, lp, ls, hs, p, masterGain } = this.params;
    this._send({ type: 'set_hp',    enabled: hp.enabled, freq: hp.freq, q: hp.q });
    this._send({ type: 'set_lp',    enabled: lp.enabled, freq: lp.freq, q: lp.q });
    this._send({ type: 'set_shelf', which: 0, enabled: ls.enabled, freq: ls.freq, gain: ls.gain, q: ls.q });
    this._send({ type: 'set_shelf', which: 1, enabled: hs.enabled, freq: hs.freq, gain: hs.gain, q: hs.q });
    for (let i = 0; i < p.length; i++)
      this._send({ type: 'set_band', band: i, enabled: p[i].enabled, freq: p[i].freq, bw: p[i].bw, gain: p[i].gain });
    this._send({ type: 'set_gain', gain: masterGain });
  }

  private _notifyListeners(): void {
    const snapshot = cloneFil4Params(this.params);
    for (const fn of this.listeners) fn(snapshot);
  }

  /** A band was set by hand: tell the store once per batch (a preset sets all bands in a row). */
  private _edited(): void {
    this._notifyListeners();
    if (this.editPending || this.editListeners.size === 0) return;
    this.editPending = true;
    queueMicrotask(() => {
      this.editPending = false;
      const stored = fil4ToStored(this.params);
      for (const fn of this.editListeners) fn(stored);
    });
  }

  // ── Public API ────────────────────────────────────────────────────────────

  setHP(enabled: boolean, freq: number, q: number): void {
    this.params.hp = { enabled, freq, q };
    this._send({ type: 'set_hp', enabled, freq, q });
    this._edited();
  }

  setLP(enabled: boolean, freq: number, q: number): void {
    this.params.lp = { enabled, freq, q };
    this._send({ type: 'set_lp', enabled, freq, q });
    this._edited();
  }

  setLowShelf(enabled: boolean, freq: number, gain: number, q: number): void {
    this.params.ls = { enabled, freq, gain, q };
    this._send({ type: 'set_shelf', which: 0, enabled, freq, gain, q });
    this._edited();
  }

  setHighShelf(enabled: boolean, freq: number, gain: number, q: number): void {
    this.params.hs = { enabled, freq, gain, q };
    this._send({ type: 'set_shelf', which: 1, enabled, freq, gain, q });
    this._edited();
  }

  setBand(band: number, enabled: boolean, freq: number, bw: number, gain: number): void {
    if (band < 0 || band >= this.params.p.length) return;
    this.params.p[band] = { enabled, freq, bw, gain };
    this._send({ type: 'set_band', band, enabled, freq, bw, gain });
    this._edited();
  }

  setMasterGain(gain: number): void {
    this.params.masterGain = gain;
    this._send({ type: 'set_gain', gain });
    this._edited();
  }

  setParams(params: Fil4Params): void {
    this.params = cloneFil4Params(params);
    this._sendAllParams();
    this._notifyListeners();
  }

  /** Take changed stored parameters. Never an 'edit', and silent when nothing differs, so a store write does not echo. */
  applyStored(changed: Record<string, unknown>): void {
    const next = fil4FromStored(changed, this.params);
    const held = fil4ToStored(this.params);
    if (Object.entries(fil4ToStored(next)).some(([key, value]) => held[key] !== value)) this.setParams(next);
  }

  /** One stored parameter (the master chain's parameter-only update). */
  setParam(key: string, value: number | string): void {
    this.applyStored({ [key]: value });
  }

  getParams(): Fil4Params {
    return cloneFil4Params(this.params);
  }

  // ── Backwards-compat aliases for DubBus ──────────────────────────────────

  setB1Freq(v: number): void {
    const b = this.params.p[0];
    this.setBand(0, b.enabled, v, b.bw, b.gain);
  }
  setB1Gain(v: number): void {
    const b = this.params.p[0];
    this.setBand(0, v !== 0, b.freq, b.bw, v);
  }
  // Q-to-bandwidth conversion: bw_oct = 1/ln(2)/Q ≈ 1.4427/Q
  // ParametricEQEffect used Q factor; Fil4EqEffect uses bandwidth in octaves.
  setB1Q(v: number): void { const p = this.params.p[0]; this.setBand(0, p.enabled, p.freq, 1.4427 / Math.max(0.1, v), p.gain); }

  setB2Freq(v: number): void {
    const b = this.params.p[1];
    this.setBand(1, b.enabled, v, b.bw, b.gain);
  }
  setB2Gain(v: number): void {
    const b = this.params.p[1];
    this.setBand(1, v !== 0, b.freq, b.bw, v);
  }
  setB2Q(v: number): void { const p = this.params.p[1]; this.setBand(1, p.enabled, p.freq, 1.4427 / Math.max(0.1, v), p.gain); }

  setB3Freq(v: number): void {
    const b = this.params.p[2];
    this.setBand(2, b.enabled, v, b.bw, b.gain);
  }
  setB3Gain(v: number): void {
    const b = this.params.p[2];
    this.setBand(2, v !== 0, b.freq, b.bw, v);
  }
  setB3Q(v: number): void { const p = this.params.p[2]; this.setBand(2, p.enabled, p.freq, 1.4427 / Math.max(0.1, v), p.gain); }

  setB4Freq(v: number): void {
    const b = this.params.p[3];
    this.setBand(3, b.enabled, v, b.bw, b.gain);
  }
  setB4Gain(v: number): void {
    const b = this.params.p[3];
    this.setBand(3, v !== 0, b.freq, b.bw, v);
  }
  setB4Q(v: number): void { const p = this.params.p[3]; this.setBand(3, p.enabled, p.freq, 1.4427 / Math.max(0.1, v), p.gain); }

  // ── getMagnitude ──────────────────────────────────────────────────────────

  getMagnitude(n = 512): Promise<Float32Array> {
    if (!this.workletNode || !this.isReady) {
      return Promise.resolve(new Float32Array(n));
    }
    const id = `mag-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const freqs = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      freqs[i] = 20 * Math.pow(20000 / 20, i / (n - 1));
    }
    return new Promise<Float32Array>((resolve, reject) => {
      const handler = (e: MessageEvent) => {
        const d = e.data as { type: string; id: string; data: Float32Array };
        if (d.type === 'magnitude_result' && d.id === id) {
          this._magHandlers.delete(cleanup);
          this.workletNode!.port.removeEventListener('message', handler);
          resolve(d.data);
        }
      };
      const cleanup = () => {
        this.workletNode?.port.removeEventListener('message', handler);
        reject(new Error('disposed'));
      };
      this._magHandlers.add(cleanup);
      this.workletNode!.port.addEventListener('message', handler);
      // forceAllEnabled: display shows the full intended response even for
      // disabled bands — dots and curve always match, audio unaffected.
      this.workletNode!.port.postMessage({ type: 'get_magnitude', id, freqs, forceAllEnabled: true }, [freqs.buffer]);
    });
  }

  // ── Event emitter ─────────────────────────────────────────────────────────

  /** 'params': any change, for the display. 'edit': a band set by hand, as the parameters to store. */
  on(event: 'params', listener: ParamsListener): this;
  on(event: 'edit', listener: EditListener): this;
  on(event: 'params' | 'edit', listener: ParamsListener | EditListener): this {
    if (event === 'params') this.listeners.add(listener as ParamsListener);
    else this.editListeners.add(listener as EditListener);
    return this;
  }

  off(event: 'params', listener: ParamsListener): this;
  off(event: 'edit', listener: EditListener): this;
  off(event: 'params' | 'edit', listener: ParamsListener | EditListener): this {
    if (event === 'params') this.listeners.delete(listener as ParamsListener);
    else this.editListeners.delete(listener as EditListener);
    return this;
  }

  // ── Dispose ───────────────────────────────────────────────────────────────

  dispose(): this {
    for (const cancel of this._magHandlers) cancel();
    this._magHandlers.clear();
    if (this.workletNode) {
      endWorklet(this.workletNode);
      this.workletNode = null;
    }
    this.listeners.clear();
    this.editListeners.clear();
    this.passthroughGain.dispose();
    this.input.dispose();
    this.output.dispose();
    super.dispose();
    return this;
  }
}
