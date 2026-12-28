/**
 * CheeseCutterEngine — singleton WASM wrapper for the CheeseCutter 6502+reSID engine.
 *
 * Loads the 64KB C64 memory image from a .ct file, runs the JCH NewPlayer
 * binary via a flat-RAM 6502 CPU emulator, and renders audio through reSID.
 * This matches CheeseCutter's own playback architecture exactly — no PSID
 * wrapping, no I/O mapping, no bank switching.
 */

import { addWorkletModule } from '@engine/audio/loadOnce';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { endWorklet } from '@engine/audio/endWorklet';
import { preprocessEmscriptenJS } from '../mame/mame-wasm-loader';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useCheeseCutterStore } from '@/stores/useCheeseCutterStore';
import { sidModelIndexFor } from '@/lib/sid/SIDHeaderParser';
import { getSIDHardwareManager } from '@/lib/sid/SIDHardwareManager';
import { followSIDHardware } from '@/lib/sid/followSIDHardware';

/** The reSID model CheeseCutter plays: the SID Settings forced model, else the one the .ct file stores. */
export function ccSidModel(): 0 | 1 {
  return sidModelIndexFor(useSettingsStore.getState().sidChipModel, useCheeseCutterStore.getState().sidModel === 1 ? 1 : 0);
}

let modulePromise: Promise<{ wasmBinary: ArrayBuffer; jsCode: string }> | null = null;
const workletLoaded = new WeakSet<AudioContext>();
const CACHE_BUST = `?t=${Date.now()}`;

export class CheeseCutterEngine {
  private static _instance: CheeseCutterEngine | null = null;
  // @ts-expect-error stored for future use (live editing)
  private _audioContext: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private outputNode: GainNode | null = null;
  private _ready = false;
  private _playing = false;
  private _muteMask = 0;
  private _unsubSidModel: (() => void) | null = null;
  private readyResolve: (() => void) | null = null;
  private readyReject: ((err: unknown) => void) | null = null;
  private readyPromise!: Promise<void>;
  private startFailed = false;
  private _sidRegsCallback: ((regs: Uint8Array) => void) | null = null;
  private _onSidDiffs: ((diffs: Uint8Array) => void) | null = null;
  /** SID Hardware Output live: register diffs go to the board, software output muted. */
  private _hwOn = false;
  private _unsubHardware: (() => void) | null = null;

  static getInstance(): CheeseCutterEngine {
    if (!CheeseCutterEngine._instance) {
      CheeseCutterEngine._instance = new CheeseCutterEngine();
    }
    return CheeseCutterEngine._instance;
  }

  static hasInstance(): boolean {
    return CheeseCutterEngine._instance !== null;
  }

  private constructor() {
    this.newReadyPromise();
    // A SID Settings change, or a new song's stored model, reaches the playing engine.
    const push = () => this.setSidModel(ccSidModel());
    const unsubSettings = useSettingsStore.subscribe((s, p) => { if (s.sidChipModel !== p.sidChipModel) push(); });
    const unsubSong = useCheeseCutterStore.subscribe((s, p) => { if (s.sidModel !== p.sidModel) push(); });
    this._unsubSidModel = () => { unsubSettings(); unsubSong(); };
    this._unsubHardware = followSIDHardware((on) => this.setHardwareOutput(on));
  }

  private newReadyPromise(): void {
    this.startFailed = false;
    this.readyPromise = new Promise((resolve, reject) => { this.readyResolve = resolve; this.readyReject = reject; });
    this.readyPromise.catch(() => { /* reported by init() or the worklet; whoever waits on ready() gets it too */ });
  }

  /** Whoever waits on ready() is told; the next init() starts again. */
  private failStart(err: unknown): void {
    this.startFailed = true;
    this.readyReject?.(err);
  }

  /** Follows SID Hardware Output: diffs to the board and software muted while it is on. */
  private setHardwareOutput(on: boolean): void {
    this._hwOn = on;
    if (this.outputNode) this.outputNode.gain.value = on ? 0 : 1;
    const mgr = getSIDHardwareManager();
    if (on) {
      mgr.clearDiffCache();
      void mgr.applyClockFromSettings();
      this.enableAsid((diffs) => {
        for (let i = 0; i < diffs.length; i += 2) mgr.writeRegister(0, diffs[i], diffs[i + 1]);
      });
    } else {
      this.disableAsid();
      if (mgr.isActive) { mgr.writeRegister(0, 0x18, 0); mgr.flush(); }
    }
  }

  /** 0 = 6581, 1 = 8580; switched live in reSID. */
  setSidModel(model: 0 | 1): void {
    if (this.workletNode && this._ready) this.workletNode.port.postMessage({ type: 'setSidModel', model });
  }

  get output(): GainNode | null { return this.outputNode; }
  get isReady(): boolean { return this._ready; }

  async ready(): Promise<void> { return this.readyPromise; }

  async init(): Promise<void> {
    if (this.startFailed) {
      endWorklet(this.workletNode);
      this.workletNode = null;
      this.newReadyPromise();
    }
    try {
      await this.start();
    } catch (err) {
      this.failStart(err);
      throw err;
    }
  }

  private async start(): Promise<void> {
    const audioCtx = getDevilboxAudioContext();
    if (!audioCtx) throw new Error('No AudioContext');
    this._audioContext = audioCtx;

    const baseUrl = import.meta.env.BASE_URL || '/';

    if (!workletLoaded.has(audioCtx)) {
      await addWorkletModule(audioCtx, `${baseUrl}cheesecutter/CheeseCutter.worklet.js${CACHE_BUST}`);
      workletLoaded.add(audioCtx);
    }

    if (!modulePromise) {
      modulePromise = (async () => {
        const [wasmResp, jsResp] = await Promise.all([
          fetch(`${baseUrl}cheesecutter/CheeseCutter.wasm${CACHE_BUST}`),
          fetch(`${baseUrl}cheesecutter/CheeseCutter.js${CACHE_BUST}`),
        ]);
        if (!wasmResp.ok) throw new Error(`Failed to load CheeseCutter.wasm: ${wasmResp.status}`);
        if (!jsResp.ok) throw new Error(`Failed to load CheeseCutter.js: ${jsResp.status}`);
        const [wasmBinary, jsCodeRaw] = await Promise.all([
          wasmResp.arrayBuffer(),
          jsResp.text(),
        ]);
        const jsCode = preprocessEmscriptenJS(jsCodeRaw, `${baseUrl}cheesecutter/`);
        return { wasmBinary, jsCode };
      })();
      modulePromise.catch(() => { modulePromise = null; }); // the next init() fetches again
    }

    const { wasmBinary, jsCode } = await modulePromise;

    this.outputNode = audioCtx.createGain();
    if (this._hwOn) this.outputNode.gain.value = 0;
    this.workletNode = new AudioWorkletNode(audioCtx, 'cheesecutter-processor', {
      outputChannelCount: [2],
      numberOfOutputs: 1,
    });
    this.workletNode.port.onmessage = (e) => this.handleMessage(e.data);
    this.workletNode.connect(this.outputNode);

    const wasmCopy = wasmBinary.slice(0);
    this.workletNode.port.postMessage(
      { type: 'init', wasmBinary: wasmCopy, jsCode, sampleRate: audioCtx.sampleRate, sidModel: ccSidModel() },
      [wasmCopy],
    );
  }

  private handleMessage(msg: Record<string, unknown>): void {
    switch (msg.type) {
      case 'ready':
        this._ready = true;
        if (this._muteMask) this.workletNode?.port.postMessage({ type: 'setMuteMask', mask: this._muteMask });
        this.setSidModel(ccSidModel()); // a change during WASM load
        if (this._onSidDiffs) this.workletNode?.port.postMessage({ type: 'enableAsid', enabled: true });
        this.readyResolve?.();
        break;
      case 'error':
        console.error('[CheeseCutterEngine]', msg.error);
        if (!this._ready) this.failStart(new Error(String(msg.error)));
        break;
      case 'playing':
        this._playing = true;
        break;
      case 'stopped':
        this._playing = false;
        break;
      case 'sidRegs':
        if (this._sidRegsCallback) {
          this._sidRegsCallback(msg.regs as Uint8Array);
          this._sidRegsCallback = null;
        }
        break;
      case 'sidDiffs':
        if (this._onSidDiffs) {
          this._onSidDiffs(msg.diffs as Uint8Array);
        }
        break;
    }
  }

  async loadAndPlay(data: ArrayBuffer, subtune: number, multiplier: number): Promise<void> {
    if (!this._ready || !this.workletNode) {
      await this.init();
      await this.ready();
    }
    this.workletNode!.port.postMessage(
      { type: 'load', data: data.slice(0) },
      [data.slice(0)],
    );
    this.workletNode!.port.postMessage({ type: 'play', subtune, multiplier });
    this._playing = true;
  }

  stop(): void {
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'stop' });
    }
    this._playing = false;
  }

  isPlaying(): boolean {
    return this._playing;
  }

  connectTo(destination: AudioNode): void {
    if (this.outputNode) {
      try { this.outputNode.disconnect(); } catch { /* already disconnected */ }
      this.outputNode.connect(destination);
    }
  }

  requestSidRegs(): Promise<Uint8Array> {
    return new Promise((resolve) => {
      if (!this.workletNode || !this._ready) {
        resolve(new Uint8Array(25));
        return;
      }
      this._sidRegsCallback = resolve;
      this.workletNode.port.postMessage({ type: 'getSidRegs' });
    });
  }

  writeByte(addr: number, value: number): void {
    if (this.workletNode && this._ready) {
      this.workletNode.port.postMessage({ type: 'writeByte', addr, value });
    }
  }

  enableAsid(onDiffs: (diffs: Uint8Array) => void): void {
    this._onSidDiffs = onDiffs;
    if (this.workletNode && this._ready) {
      this.workletNode.port.postMessage({ type: 'enableAsid', enabled: true });
    }
  }

  disableAsid(): void {
    this._onSidDiffs = null;
    if (this.workletNode && this._ready) {
      this.workletNode.port.postMessage({ type: 'enableAsid', enabled: false });
    }
  }

  /** Bit v set = SID voice v muted (applied in the WASM on the way to reSID; RAM untouched). */
  setMuteMask(mask: number): void {
    this._muteMask = mask & 7;
    if (this.workletNode && this._ready) {
      this.workletNode.port.postMessage({ type: 'setMuteMask', mask: this._muteMask });
    }
  }

  writeBytes(addrs: number[], values: number[]): void {
    if (this.workletNode && this._ready) {
      this.workletNode.port.postMessage({ type: 'writeBytes', addrs, values });
    }
  }

  dispose(): void {
    this._unsubSidModel?.();
    this._unsubSidModel = null;
    this._unsubHardware?.();
    this._unsubHardware = null;
    this.stop();
    if (this.workletNode) {
      endWorklet(this.workletNode);
      this.workletNode = null;
    }
    if (this.outputNode) {
      this.outputNode.disconnect();
      this.outputNode = null;
    }
    this._ready = false;
    this._playing = false;
    CheeseCutterEngine._instance = null;
  }
}
