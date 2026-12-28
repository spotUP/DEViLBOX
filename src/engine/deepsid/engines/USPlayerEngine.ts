/**
 * USPlayerEngine - USBSID-Player (LouD, GPL-2.0-or-later) as a SID playback engine.
 *
 * Wraps the vendored web build in public/usbsid-player/ (snapshot d202612091, see
 * public/usbsid-player/README.md). Playback runs entirely in their WASM player;
 * this class only maps the C64SIDEngine engine interface onto USPlayerAdapter.
 *
 * The SID Hardware Output transport picks where the player writes:
 *   webusb    -> USBSID-Pico over the chosen USB transport (WebUSB or Web Serial)
 *   asid      -> ASID over Web MIDI
 *   off       -> software reSIDfp in an AudioWorklet on our AudioContext
 *
 * What the player offers and what is wired: thoughts/shared/research/usplayer-wiring-2026-12-25.md
 */

import { addWorkletModule } from '@engine/audio/loadOnce';
import { getSIDHardwareManager } from '@/lib/sid/SIDHardwareManager';
import { getASIDDeviceManager } from '@lib/sid/ASIDDeviceManager';
import { getUSBTransportKind } from '@lib/sid/USBSIDPico';
import type { USBTransportKind } from '@lib/sid/USBSIDTransport';
import { notify } from '@stores/useNotificationStore';
import { endWorklet } from '../../audio/endWorklet';
import type { C64SIDMetadata } from '../../C64SIDEngine';
import type { SIDVoiceState } from './ScriptNodePlayerEngine';

export type USPlayerEmulator = 'usplayer' | 'usplayer-serial' | 'usplayer-asid' | 'usplayer-audio';
export type SIDHardwareTransport = 'off' | 'asid' | 'webusb';

const ADAPTER_URL = '/usbsid-player/usplayer-adapter.js';
const AUDIO_URL = '/usbsid-player/usplayer-audio.js';

/** Milliseconds between two reads of the voice scopes: the slice length the channel meters use. */
const VOICE_TAP_MS = 20;

/** The end of a seek is rendered, not skipped: a chip that was not rendered settles for about 0.6 s. */
const SEEK_SETTLE_MS = 1000;
/** Main-thread work of a seek between two breaths of the page. */
const SEEK_SLICE_MS = 8;
/** A seek that gets no more sound for this long has met the end of the tune. */
const SEEK_STALL_MS = 2000;
/** The last part of a seek is asked for bit by bit, so that it stops at the target: one asking gives 0.2 s. */
const SEEK_NEAR_MS = 2500;
/** How long a seek's own ports stay open for sound that reaches a busy page late. */
const SEEK_LATE_MS = 10000;

const pause = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

/** Map the SID Hardware Output transport onto a USPlayerAdapter emulator id. */
export function usPlayerEmulatorFor(mode: SIDHardwareTransport, usbKind: USBTransportKind = 'webusb'): USPlayerEmulator {
  switch (mode) {
    case 'webusb': return usbKind === 'webserial' ? 'usplayer-serial' : 'usplayer';
    case 'asid': return 'usplayer-asid';
    default: return 'usplayer-audio';
  }
}

interface USPlayerSongInfo {
  maxSubsong?: number;
  songName?: string;
  songAuthor?: string;
  songReleased?: string;
  numSids?: number;
}

/** The subset of the vendored USPlayerAdapter API this engine calls. */
interface USPlayerAdapterInstance {
  setHost(host: { log?: (line: string) => void; status?: (line: string) => void }): void;
  load(subtune: number, timeout: number, url: string, callback?: () => void, song?: number): Promise<void>;
  play(): void;
  pause(): void;
  stop(): void;
  connect(): Promise<boolean>;
  disconnect(): Promise<void>;
  selectMidiOutput(name: string): boolean;
  getSongInfo(): USPlayerSongInfo | null;
  playtimeMs(): number;
  isConnected(): boolean;
  setVoiceMute(chip: number, voice: number, muted: boolean): void;
  setSpeed(mult: number): void;
  setScope(on: boolean): boolean;
  scopeLive(): boolean;
  scopeData(voice: number, out: Float32Array): boolean;
  readRegister(chip: number, reg: number): number;
  readonly lastError: string | null;
}

/** Their members without a public name that a shared AudioContext needs. */
interface USPlayerAdapterInternals {
  _player: {
    M: {
      _usp_alloc(bytes: number): number; _usp_free(ptr: number): void;
      _usp_audio_render(on: number): void; _usp_audio_discard(): void;
    };
    stepAndDrain(): unknown;
    playtimeMs(): number;
  };
  _audio: UsPlayerAudioInstance | null;
  _worker?: Worker | null;
  /** The worker's last report of itself, about three a second: playtimeMs() reads it. */
  _snap?: unknown;
  _call(type: string, payload: object, transfer?: Transferable[]): Promise<unknown>;
  _regQueue?: unknown[];
  _scopeClear?(): void;
  _onResumeVisibility?: (() => void) | null;
}

/** The subset of the vendored UsPlayerAudio that joinContext() fills in, as its own start() does. */
interface UsPlayerAudioInstance {
  ctx: BaseAudioContext | null;
  node: AudioWorkletNode | null;
  gain: GainNode | null;
  _ptr: number;
  _max: number;
  _target: number;
  _onReport(report: unknown): void;
  _unwatchVisibility(): void;
  run(player: unknown, options?: { skipSilence?: boolean }): void;
  unrun(): void;
  flush(): void;
  handOver(): MessagePort | null;
}

interface UsPlayerAudioModule {
  PROCESSOR_SRC: string;
  UsPlayerAudio: new (player: unknown) => UsPlayerAudioInstance;
}

type USPlayerAdapterCtor = new (emulator: USPlayerEmulator, device?: unknown) => USPlayerAdapterInstance;

export interface USPlayerEngineConfig {
  mode: SIDHardwareTransport;
  chipModel: '6581' | '8580';
  clockSpeed: number;
  /** The model chosen in SID Settings; undefined plays the one in the tune's header. */
  forceChipModel?: '6581' | '8580';
  /** The clock chosen in SID Settings; undefined plays the one in the tune's header. */
  forceClock?: 'PAL' | 'NTSC';
}

/** Their processor registers once per context: a second registration of the same name throws. */
const processorReady = new WeakMap<BaseAudioContext, Promise<void>>();
function loadProcessor(ctx: BaseAudioContext, source: string): Promise<void> {
  let ready = processorReady.get(ctx);
  if (!ready) {
    const url = URL.createObjectURL(new Blob([source], { type: 'application/javascript' }));
    ready = addWorkletModule(ctx, url).finally(() => URL.revokeObjectURL(url));
    ready.catch(() => processorReady.delete(ctx)); // the next play tries again
    processorReady.set(ctx, ready);
  }
  return ready;
}

/**
 * The tune with this chip model and clock in its header: their player has no setting for either and reads
 * the header. A version 1 PSID header has no field for them, so it becomes a version 2 one here: the same
 * bytes, then the six bytes version 2 adds (flags, relocation pages, second and third SID), all zero =
 * unknown. SID file format: https://www.hvsc.c64.org/download/C64Music/DOCUMENTS/SID_file_format.txt
 */
export function withHeaderChoice(tune: Uint8Array, choice: { model?: '6581' | '8580'; clock?: 'PAL' | 'NTSC' }): Uint8Array {
  let copy = tune.slice();
  const isSid = copy.length > 0x76 && copy[1] === 0x53 && copy[2] === 0x49 && copy[3] === 0x44; // "PSID" or "RSID"
  if (!isSid || (!choice.model && !choice.clock)) return copy;
  if (((copy[4] << 8) | copy[5]) < 2) {
    const v2 = new Uint8Array(copy.length + 6);
    v2.set(copy.subarray(0, 0x76));
    v2.set(copy.subarray(0x76), 0x7c);
    v2[5] = 2;
    v2[7] = 0x7c; // where the program starts
    copy = v2;
  }
  if (choice.model) copy[0x77] = (copy[0x77] & ~0x30) | (choice.model === '8580' ? 0x20 : 0x10);
  if (choice.clock) copy[0x77] = (copy[0x77] & ~0x0c) | (choice.clock === 'NTSC' ? 0x08 : 0x04);
  return copy;
}

/** Point the adapter's ASID transport at the MIDI output selected in SID Hardware Output. */
export async function selectAsidOutput(adapter: Pick<USPlayerAdapterInstance, 'connect' | 'selectMidiOutput'>): Promise<boolean> {
  const mgr = getASIDDeviceManager();
  await mgr.init();
  const name = mgr.getSelectedPort()?.name;
  if (!name) return false;
  await adapter.connect(); // opens Web MIDI; no picker in ASID mode
  return adapter.selectMidiOutput(name);
}

export class USPlayerEngine {
  private adapter: USPlayerAdapterInstance | null = null;
  private url: string | null = null;
  private subsong = 0;
  private playing = false;
  private disposed = false;
  private boardLent = false;
  private loading: Promise<void> = Promise.resolve();
  private loadCount = 0;
  private speed = 1;
  private seeking: Promise<void> = Promise.resolve();
  private seekCount = 0;
  /** Muted voices, sent again to a player built for a board that came back. */
  private readonly mutes = new Map<number, boolean>();
  /** The board came back while the tune was paused: its new player has no tune yet. */
  private needsLoad = false;
  private forcedModel: '6581' | '8580' | undefined;
  private tapTimer: ReturnType<typeof setInterval> | null = null;
  private scopeBuffer = new Float32Array(0);

  private readonly sidData: Uint8Array;
  private readonly config: USPlayerEngineConfig;

  constructor(sidData: Uint8Array, config: USPlayerEngineConfig) {
    this.sidData = sidData;
    this.config = config;
    this.forcedModel = config.forceChipModel;
  }

  async init(_module: unknown): Promise<void> {
    // Our driver and theirs cannot both hold the board: the manager lends it until dispose().
    if (this.config.mode === 'webusb') {
      this.boardLent = true;
      await getSIDHardwareManager().lendBoard(() => this.adapter?.isConnected() ?? false, {
        release: () => this.releaseBoard(),
        reopen: () => this.reopenBoard(),
      });
      if (this.disposed) return;
    }
    await this.buildAdapter();
    this.makeUrl();
  }

  private async buildAdapter(): Promise<void> {
    const mod = (await import(/* @vite-ignore */ ADAPTER_URL)) as { USPlayerAdapter: USPlayerAdapterCtor };
    if (this.disposed) return;
    this.adapter = new mod.USPlayerAdapter(usPlayerEmulatorFor(this.config.mode, getUSBTransportKind()));
    this.adapter.setHost({
      log: (line) => console.log('[USBSID-Player]', line),
      status: (line) => console.log('[USBSID-Player] status:', line),
    });
    // Their ASID transport picks the first output named USBSID; play to the one chosen in Settings.
    if (this.config.mode === 'asid') await selectAsidOutput(this.adapter);
  }

  /** Close their driver: the board was unplugged, or moves to the other USB transport. */
  private async releaseBoard(): Promise<void> {
    const adapter = this.adapter;
    if (!adapter) return;
    await this.loading.catch(() => undefined);
    adapter.stop();
    await adapter.disconnect().catch((err) => console.warn('[USBSID-Player] release failed:', err));
  }

  /** A new player on the transport chosen now. The tune starts again: a board has no position to return to. */
  private async reopenBoard(): Promise<void> {
    if (this.disposed) return;
    await this.buildAdapter();
    if (this.disposed) return;
    this.needsLoad = !this.playing;
    if (this.playing) await this.play();
  }

  /** The tune as a URL their load() fetches. Only software audio follows a forced model and clock. */
  private makeUrl(): void {
    const tune = this.config.mode === 'off'
      ? withHeaderChoice(this.sidData, { model: this.forcedModel, clock: this.config.forceClock })
      : this.sidData.slice();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(new Blob([tune.buffer as ArrayBuffer], { type: 'application/octet-stream' }));
  }

  /**
   * Software audio on our context, into our output node: volume, effects, stereo and the recorder then
   * reach it. Their UsPlayerAudio.start() opens a context of its own, but keeps a node that is already
   * there, so the graph is put in place before the first load.
   */
  private async joinContext(adapter: USPlayerAdapterInstance, ctx: AudioContext, output: AudioNode): Promise<void> {
    const inner = adapter as unknown as USPlayerAdapterInternals;
    if (inner._audio) return;
    await adapter.connect(); // builds their player; software audio opens no device
    const { UsPlayerAudio, PROCESSOR_SRC } = (await import(/* @vite-ignore */ AUDIO_URL)) as UsPlayerAudioModule;
    await loadProcessor(ctx, PROCESSOR_SRC);
    if (this.disposed || inner._audio) return;
    const audio = new UsPlayerAudio(inner._player);
    // Ring sizes as in their start(): 0.2 s kept ready, room for 4 s.
    const rate = ctx.sampleRate | 0;
    const target = Math.max(2048, Math.round(rate * 0.2));
    const node = new AudioWorkletNode(ctx, 'usp-audio', {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
      processorOptions: { capacity: Math.max(8192, rate * 4), target },
    });
    node.port.onmessage = (e) => audio._onReport(e.data);
    const gain = ctx.createGain();
    node.connect(gain);
    gain.connect(output);
    Object.assign(audio, { ctx, node, gain, _target: target, _ptr: inner._player.M._usp_alloc(audio._max * 2) });
    inner._audio = audio;
    adapter.setScope(true); // remembered, sent to their worker with each tune
  }

  /** Take our graph down. Their own stop() would close the context, which the whole app plays on. */
  private leaveContext(adapter: USPlayerAdapterInstance): void {
    const inner = adapter as unknown as USPlayerAdapterInternals;
    const audio = inner._audio;
    if (!audio) return;
    audio._unwatchVisibility();
    if (inner._onResumeVisibility) document.removeEventListener('visibilitychange', inner._onResumeVisibility);
    endWorklet(audio.node);
    audio.gain?.disconnect();
    inner._player.M._usp_free(audio._ptr);
    Object.assign(audio, { ctx: null, node: null, gain: null, _ptr: 0 });
    inner._worker?.terminate(); // one per adapter, and nothing else ends it
  }

  async play(audioContext?: AudioContext, outputNode?: AudioNode): Promise<void> {
    // A running seek hands their worker's ring back first: a load in the middle of it would play silence.
    this.seekCount++;
    await this.seeking;
    await this.startTune(audioContext, outputNode);
  }

  private async startTune(audioContext?: AudioContext, outputNode?: AudioNode): Promise<void> {
    if (!this.adapter || !this.url) throw new Error('USBSID-Player not initialised');
    const adapter = this.adapter;
    const load = ++this.loadCount;
    const url = this.url;
    let loaded = false;
    const start = () => adapter.load(0, 0, url, () => { loaded = true; }, this.subsong + 1);
    // A board or ASID makes the sound itself: no graph.
    this.loading = this.config.mode === 'off' && audioContext
      ? this.joinContext(adapter, audioContext, outputNode ?? audioContext.destination).then(() => {
        if (this.disposed || load !== this.loadCount) return undefined;
        this.sendSpeed();
        return start();
      })
      : start();
    await this.loading.catch((err) => { loaded = false; console.error('[USBSID-Player] load failed:', err); });
    if (this.disposed || load !== this.loadCount) return; // stopped, or a newer subsong took over
    // Their adapter only logs a failed load or a board that did not open, and plays on in silence.
    const output = this.config.mode === 'asid' ? 'ASID output' : 'USBSID-Pico';
    const problem = !loaded ? 'USBSID-Player could not play this file'
      : !adapter.isConnected()
        ? `${output} not reachable${adapter.lastError ? ` (${adapter.lastError})` : ''}. Check the cable and close other pages that use it, or set SID Hardware Output to Off`
        : null;
    if (problem) {
      notify.error(problem);
      this.dispose(); // gives the board back
      throw new Error(problem);
    }
    this.sendSpeed(); // their player exists from the first load on
    for (const [voice, muted] of this.mutes) this.sendMute(voice, muted);
    this.needsLoad = false;
    this.playing = true;
    if (this.boardLent) getSIDHardwareManager().playerStateChanged();
  }

  pause(): void { this.seekCount++; this.adapter?.pause(); this.playing = false; }
  resume(): void {
    if (this.needsLoad) { void this.play().catch((err) => console.error('[USBSID-Player]', err)); return; }
    this.adapter?.play();
    this.playing = true;
  }
  stop(): void { this.seekCount++; this.removeAfterProcessCallback(); this.adapter?.stop(); this.playing = false; }

  /**
   * False on a USB board: register writes carry cycle delays that it plays in real time, so a faster
   * tune piles up in its queue (their API_WEB.md, setSpeed). ASID writes carry none.
   */
  hasSpeed(): boolean { return this.config.mode !== 'webusb'; }

  /** Tempo multiplier; in software the pitch follows. Kept for the next tune start. */
  setSpeed(mult: number): void {
    if (!this.hasSpeed()) return;
    this.speed = mult;
    this.adapter?.setSpeed(mult);
  }
  private sendSpeed(): void { if (this.speed !== 1) this.adapter?.setSpeed(this.speed); }

  /** Called every 20 ms while a tune is up: their player has no per-buffer callback. Software audio only. */
  setAfterProcessCallback(cb: () => void): void {
    this.removeAfterProcessCallback();
    if (this.config.mode === 'off') this.tapTimer = setInterval(cb, VOICE_TAP_MS);
  }
  removeAfterProcessCallback(): void {
    if (this.tapTimer !== null) clearInterval(this.tapTimer);
    this.tapTimer = null;
  }

  /** The last 20 ms heard of each voice, 16-bit scale; null while nothing sounds or the output is hardware. */
  readVoiceTraces(voices: number): (Int16Array | null)[] | null {
    const adapter = this.adapter;
    const rate = (adapter as unknown as USPlayerAdapterInternals | null)?._audio?.ctx?.sampleRate;
    if (!adapter || !rate || !adapter.scopeLive()) return null;
    const frames = Math.round((rate * VOICE_TAP_MS) / 1000);
    if (this.scopeBuffer.length !== frames) this.scopeBuffer = new Float32Array(frames);
    let any = false;
    const traces = Array.from({ length: voices }, (_, v) => {
      if (!adapter.scopeData(v, this.scopeBuffer)) return null;
      any = true;
      return Int16Array.from(this.scopeBuffer, (x) => x * 32767);
    });
    return any ? traces : null;
  }

  /** Their scope frames are already those at the output, so none are waiting. */
  getBufferFrames(): number { return 0; }

  setSubsong(n: number): void {
    this.subsong = n;
    if (this.playing) void this.play().catch((err) => console.error('[USBSID-Player]', err));
  }
  getSubsong(): number { return this.subsong; }

  getCurrentTime(): number { return (this.adapter?.playtimeMs() ?? 0) / 1000; }

  /** Software audio, not a board or ASID. */
  get isSoftware(): boolean { return this.config.mode === 'off'; }

  /**
   * Go to a time: a silent, fast run of the tune, from its start when the time has passed. Software audio
   * only: a board plays its writes in real time. True when the run starts; the sound follows it.
   */
  seek(seconds: number): boolean {
    const inner = this.adapter as unknown as USPlayerAdapterInternals | null;
    if (!this.isSoftware || !this.playing || !inner?._audio?.node) return false;
    const seek = ++this.seekCount;
    this.seeking = this.seeking
      .then(() => this.runTo(inner, Math.max(0, seconds * 1000), () => seek !== this.seekCount || this.disposed))
      .catch((err) => console.error('[USBSID-Player] seek failed:', err));
    return true;
  }

  /** Resolves when the last seek is done, or was cancelled by a stop, a pause or a new start. */
  whenSeeked(): Promise<void> { return this.seeking; }

  private async runTo(inner: USPlayerAdapterInternals, targetMs: number, cancelled: () => boolean): Promise<void> {
    const audio = inner._audio;
    if (cancelled() || !audio?.gain) return;
    audio.gain.gain.value = 0;
    try {
      if (targetMs < await this.timeNow(inner)) await this.startTune();
      if (cancelled()) return;
      if (inner._worker) await this.runWorkerTo(inner, audio, targetMs, cancelled);
      else await this.runPageTo(inner, audio, targetMs, cancelled);
    } finally {
      if (audio.gain) audio.gain.gain.value = 1;
    }
  }

  /** The tune's time in ms, asked from the worker: its last report is seconds old after a fast run. */
  private async timeNow(inner: USPlayerAdapterInternals): Promise<number> {
    if (inner._worker) {
      const state = await inner._call('state', {});
      if (state && this.playing) inner._snap = state;
    }
    return this.getCurrentTime() * 1000;
  }

  /** Their player on the page (no Worker): stepped without rendering, then heard again. */
  private async runPageTo(inner: USPlayerAdapterInternals, audio: UsPlayerAudioInstance, targetMs: number, cancelled: () => boolean): Promise<void> {
    const player = inner._player;
    const load = this.loadCount;
    const stepTo = async (ms: number): Promise<void> => {
      let slice = performance.now();
      let last = player.playtimeMs();
      let moved = slice;
      while (!cancelled() && last < ms) {
        player.stepAndDrain();
        const at = player.playtimeMs();
        const now = performance.now();
        if (at > last) { last = at; moved = now; } else if (now - moved > SEEK_STALL_MS) return;
        if (now - slice > SEEK_SLICE_MS) { await pause(0); slice = performance.now(); }
      }
    };
    audio.unrun();
    player.M._usp_audio_render(0);
    await stepTo(targetMs - SEEK_SETTLE_MS);
    player.M._usp_audio_render(1);
    await stepTo(targetMs);
    if (!audio.node || load !== this.loadCount) return; // disposed, or another subsong plays
    player.M._usp_audio_discard();
    audio.flush();
    audio.run(player, { skipSilence: false }); // also when paused: their play() does not take the ring up again
  }

  /**
   * Their worker has no seek: it renders whatever its clock port asks for. So the page takes the port, asks
   * without end and drops the sound, then hands the ring back with the dropped samples counted as received,
   * else the worker would wait for them to be played. Every sample counts, also one that arrives after the
   * hand-back: the worker's count never resets, and 0.2 s missing from it is silence until the next load.
   * shortcut: it renders all of it, about 1 s of work per 9 s of tune; upgrade when their worker takes a seek.
   * Their speed 8 saves only a tenth of that, and the sound after it differs from a straight run.
   */
  private async runWorkerTo(inner: USPlayerAdapterInternals, audio: UsPlayerAudioInstance, targetMs: number, cancelled: () => boolean): Promise<void> {
    const rate = audio.ctx?.sampleRate ?? 48000;
    let dropped = 0;
    let counter: MessagePort | null = null;
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e: MessageEvent<Int16Array | { stereo: Int16Array }>) => {
      const frames = e.data instanceof Int16Array ? e.data.length : (e.data.stereo?.length ?? 0) / 2;
      if (counter) counter.postMessage(new Int16Array(frames));
      else dropped += frames;
    };
    await inner._call('clock', { port: port2 }, [port2]);
    let last = -1;
    let moved = performance.now();
    let at = await this.timeNow(inner);
    while (!cancelled() && at < targetMs) {
      if (at > last) { // ask again only when the last asking moved the tune: requests must never pile up
        last = at;
        moved = performance.now();
        for (let i = targetMs - at > SEEK_NEAR_MS * this.speed ? 4 : 1; i > 0; i--) port1.postMessage({ queued: 0, received: Number.MAX_SAFE_INTEGER, starved: 0 });
      } else if (performance.now() - moved > SEEK_STALL_MS) break;
      at = await this.timeNow(inner);
    }
    await pause(10); // most of the last sound is in by now
    const zeros = audio.handOver(); // the ring goes on counting what comes from an earlier port
    const port = audio.handOver();
    if (!zeros || !port) { port1.close(); return; } // disposed
    await inner._call('clock', { port }, [port]);
    for (let left = dropped; left > 0; left -= rate) zeros.postMessage(new Int16Array(Math.min(left, rate)));
    zeros.postMessage({ cmd: 'flush' });
    counter = zeros;
    setTimeout(() => { port1.close(); zeros.close(); }, SEEK_LATE_MS);
    if (inner._regQueue) inner._regQueue.length = 0; // register reports of sound nobody heard
    inner._scopeClear?.();
    await this.timeNow(inner);
  }

  /** What a voice's registers say now (0..8 across up to three chips), as Auto Dub reads it. */
  getVoiceState(voice: number): SIDVoiceState | null {
    const adapter = this.adapter;
    if (!adapter || !this.isSoftware || !this.playing) return null;
    const read = (reg: number) => adapter.readRegister(Math.floor(voice / 3) + 1, (voice % 3) * 7 + reg);
    const control = read(4);
    return {
      frequency: read(0) | (read(1) << 8),
      pulseWidth: read(2) | ((read(3) & 0x0f) << 8),
      waveform: (control >> 4) & 0x0f,
      adsr: { attack: read(5) >> 4, decay: read(5) & 0x0f, sustain: read(6) >> 4, release: read(6) & 0x0f },
      gate: (control & 0x01) !== 0,
    };
  }

  /** voice 0..8 across up to three chips; their API counts chips 1-4 and voices 1-3. */
  setVoiceMask(voice: number, muted: boolean): void {
    this.mutes.set(voice, muted);
    this.sendMute(voice, muted);
  }
  private sendMute(voice: number, muted: boolean): void {
    this.adapter?.setVoiceMute(Math.floor(voice / 3) + 1, (voice % 3) + 1, muted);
  }

  /** Software audio starts the tune again on this model; on hardware the chip on the board decides. */
  setChipModel(model: '6581' | '8580'): void {
    if (this.config.mode !== 'off' || model === this.config.chipModel) return;
    this.config.chipModel = model;
    this.forcedModel = model;
    if (!this.url) return; // init() makes it
    this.makeUrl();
    if (this.playing) void this.play().catch((err) => console.error('[USBSID-Player]', err));
  }

  getMetadata(): C64SIDMetadata | null {
    const info = this.adapter?.getSongInfo();
    if (!info) return null;
    return {
      title: info.songName ?? '',
      author: info.songAuthor ?? '',
      copyright: info.songReleased ?? '',
      subsongs: (info.maxSubsong ?? 0) + 1, // maxSubsong is the last 0-based index
      defaultSubsong: 0,
      chipModel: this.config.chipModel,
      clockSpeed: this.config.clockSpeed,
    };
  }

  isActive(): boolean { return this.playing; }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    const adapter = this.adapter;
    // A load still on its way opens the board late: close after it, not before.
    const released = this.loading.catch(() => undefined).then(async () => {
      adapter?.stop();
      await adapter?.disconnect();
      if (adapter) this.leaveContext(adapter);
    });
    if (this.boardLent) void getSIDHardwareManager().returnBoard(released);
    else released.catch((err) => console.warn('[USBSID-Player] release failed:', err));
    this.adapter = null;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
  }
}
