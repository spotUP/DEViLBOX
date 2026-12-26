/**
 * OpenWurli Synth — Wurlitzer 200A Electric Piano (WASM)
 *
 * Physical model: reed + hammer + pickup + preamp + tremolo + power amp + speaker
 * Based on retromulator/openWurliLib (GPL v3)
 */

import type { DevilboxSynth } from '@/types/synth';
import { endWorklet } from '@engine/audio/endWorklet';
import { RetryableStart } from '@engine/wasm/RetryableStart';
import { createWASMAssetsCache, loadWASMAssets } from '@engine/wasm/WASMSingletonBase';
import type { OpenWurliConfig } from '@typedefs/instrument';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';

export const OPENWURLI_PARAM_IDS = {
  volume: 0,
  tremoloDepth: 1,
  speakerCharacter: 2,
  mlpEnabled: 3,
  velocityCurve: 4,
} as const;

export class OpenWurliSynth implements DevilboxSynth {
  readonly name = 'OpenWurliSynth';
  readonly output: GainNode;

  private workletNode: AudioWorkletNode | null = null;
  private static cache = createWASMAssetsCache();

  private audioContext: AudioContext;
  private _disposed = false;
  private readonly start = new RetryableStart(() => this.initWorklet(), () => {
    endWorklet(this.workletNode);
    this.workletNode = null;
  });
  /** Messages (notes) sent before the worklet reported ready; the worklet drops them otherwise. */
  private _pendingMessages: Array<Record<string, unknown>> = [];
  private _pendingParams: Array<{ paramId: number; value: number }> = [];
  private _ready = false;

  constructor(config?: OpenWurliConfig) {
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();
    this.output.gain.value = 1.0;

    if (config) this.applyConfig(config);
    this.start.begin();
  }

  /** Resolves once the worklet has loaded the WASM engine. Rejects when it did not; the next call tries again. */
  async ensureInitialized(): Promise<void> {
    return this.start.ready();
  }

  private post(msg: Record<string, unknown>) {
    if (this._ready && this.workletNode) this.workletNode.port.postMessage(msg);
    else this._pendingMessages.push(msg);
  }

  private loadAssets(): Promise<void> {
    return loadWASMAssets(this.audioContext, OpenWurliSynth.cache, {
      dir: 'openwurli', workletFile: 'OpenWurli.worklet.js', wasmFile: 'OpenWurli.wasm', jsFile: 'OpenWurli.js',
      transformJS: (code) => code.replace(/import\.meta\.url/g, "'.'"),
    });
  }

  private async initWorklet(): Promise<void> {
    await this.loadAssets();
    if (this._disposed) return;

    this.workletNode = new AudioWorkletNode(this.audioContext, 'openwurli-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });

    this.workletNode.port.onmessage = (e) => {
      const msg = e.data;
      if (msg.type === 'ready') {
        this._ready = true;
        // Flush pending params
        for (const p of this._pendingParams) {
          this.workletNode?.port.postMessage({ type: 'setParam', paramId: p.paramId, value: p.value });
        }
        this._pendingParams = [];
        for (const m of this._pendingMessages) this.workletNode?.port.postMessage(m);
        this._pendingMessages = [];
        this.start.done();
      } else if (msg.type === 'error') {
        console.error('[OpenWurli]', msg.message);
        this.start.fail(new Error(String(msg.message)));
      }
    };

    this.workletNode.connect(this.output);

    // Send WASM binary + JS code to worklet for initialization
    this.workletNode.port.postMessage({
      type: 'init',
      sampleRate: this.audioContext.sampleRate,
      wasmBinary: OpenWurliSynth.cache.wasmBinary,
      jsCode: OpenWurliSynth.cache.jsCode,
    });
  }

  private sendParam(paramId: number, value: number) {
    if (this._ready && this.workletNode) {
      this.workletNode.port.postMessage({ type: 'setParam', paramId, value });
    } else {
      this._pendingParams.push({ paramId, value });
    }
  }

  applyConfig(config: OpenWurliConfig) {
    this.sendParam(OPENWURLI_PARAM_IDS.volume, config.volume ?? 0.8);
    this.sendParam(OPENWURLI_PARAM_IDS.tremoloDepth, config.tremoloDepth ?? 0.5);
    this.sendParam(OPENWURLI_PARAM_IDS.speakerCharacter, config.speakerCharacter ?? 0.5);
    this.sendParam(OPENWURLI_PARAM_IDS.mlpEnabled, (config.mlpEnabled ?? true) ? 1.0 : 0.0);
    this.sendParam(OPENWURLI_PARAM_IDS.velocityCurve, config.velocityCurve ?? 2);
  }

  triggerAttack(note: string | number, time?: number, velocity = 1) {
    if (this._disposed) return;
    const midi = typeof note === 'string' ? noteToMidi(note) : note;
    const vel = Math.round(velocity * 127);
    this.post({ type: 'noteOn', note: midi, velocity: vel, time });
  }

  triggerRelease(note?: string | number, time?: number) {
    if (this._disposed) return;
    if (note !== undefined) {
      const midi = typeof note === 'string' ? noteToMidi(note) : note;
      this.post({ type: 'noteOff', note: midi, time });
    } else {
      this.post({ type: 'allNotesOff', time });
    }
  }

  triggerAttackRelease(note: string | number, duration: number, _time?: number, velocity?: number) {
    this.triggerAttack(note, _time, velocity);
    setTimeout(() => this.triggerRelease(note), (duration) * 1000);
  }

  set(param: string, value: number) {
    const paramId = OPENWURLI_PARAM_IDS[param as keyof typeof OPENWURLI_PARAM_IDS];
    if (paramId !== undefined) {
      this.sendParam(paramId, value);
    }
  }

  get(_param: string): number | undefined {
    // Synchronous get not supported for worklet synths
    return undefined;
  }

  sustainPedal(on: boolean) {
    if (this._disposed) return;
    this.post({ type: 'sustainPedal', value: on });
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this.start.stop();
    if (this.workletNode) {
      endWorklet(this.workletNode);
      this.workletNode = null;
    }
    this.output.disconnect();
  }
}
