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
 *   off       -> software reSIDfp in an AudioWorklet
 */

import { getSIDHardwareManager } from '@/lib/sid/SIDHardwareManager';
import { getASIDDeviceManager } from '@lib/sid/ASIDDeviceManager';
import { getUSBTransportKind } from '@lib/sid/USBSIDPico';
import type { USBTransportKind } from '@lib/sid/USBSIDTransport';
import { notify } from '@stores/useNotificationStore';
import type { C64SIDMetadata } from '../../C64SIDEngine';

export type USPlayerEmulator = 'usplayer' | 'usplayer-serial' | 'usplayer-asid' | 'usplayer-audio';
export type SIDHardwareTransport = 'off' | 'asid' | 'webusb';

const ADAPTER_URL = '/usbsid-player/usplayer-adapter.js';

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
  readonly lastError: string | null;
}

type USPlayerAdapterCtor = new (emulator: USPlayerEmulator, device?: unknown) => USPlayerAdapterInstance;

export interface USPlayerEngineConfig {
  mode: SIDHardwareTransport;
  chipModel: '6581' | '8580';
  clockSpeed: number;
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

  private readonly sidData: Uint8Array;
  private readonly config: USPlayerEngineConfig;

  constructor(sidData: Uint8Array, config: USPlayerEngineConfig) {
    this.sidData = sidData;
    this.config = config;
  }

  async init(_module: unknown): Promise<void> {
    const mod = (await import(/* @vite-ignore */ ADAPTER_URL)) as { USPlayerAdapter: USPlayerAdapterCtor };
    if (this.disposed) return;
    // Our driver and theirs cannot both hold the board: the manager lends it until dispose().
    if (this.config.mode === 'webusb') {
      this.boardLent = true;
      await getSIDHardwareManager().lendBoard(() => this.adapter?.isConnected() ?? false);
      if (this.disposed) return;
    }
    this.adapter = new mod.USPlayerAdapter(usPlayerEmulatorFor(this.config.mode, getUSBTransportKind()));
    this.adapter.setHost({
      log: (line) => console.log('[USBSID-Player]', line),
      status: (line) => console.log('[USBSID-Player] status:', line),
    });
    // Their ASID transport picks the first output named USBSID; play to the one chosen in Settings.
    if (this.config.mode === 'asid') await selectAsidOutput(this.adapter);
    this.url = URL.createObjectURL(new Blob([this.sidData.slice().buffer], { type: 'application/octet-stream' }));
  }

  // shortcut: their player opens its own AudioContext and plays to its destination, so the
  // DEViLBOX master chain (gain, stereo, effects, recorder) is bypassed; upgrade by patching
  // the vendored UsPlayerAudio to accept a context and output node.
  async play(_audioContext?: AudioContext, _outputNode?: AudioNode): Promise<void> {
    if (!this.adapter || !this.url) throw new Error('USBSID-Player not initialised');
    const adapter = this.adapter;
    const load = ++this.loadCount;
    let loaded = false;
    this.loading = adapter.load(0, 0, this.url, () => { loaded = true; }, this.subsong + 1);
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
    this.playing = true;
    if (this.boardLent) getSIDHardwareManager().playerStateChanged();
  }

  pause(): void { this.adapter?.pause(); this.playing = false; }
  resume(): void { this.adapter?.play(); this.playing = true; }
  stop(): void { this.adapter?.stop(); this.playing = false; }

  setSubsong(n: number): void {
    this.subsong = n;
    if (this.playing) void this.play().catch((err) => console.error('[USBSID-Player]', err));
  }
  getSubsong(): number { return this.subsong; }

  getCurrentTime(): number { return (this.adapter?.playtimeMs() ?? 0) / 1000; }

  /** voice 0..8 across up to three chips; their API counts chips 1-4 and voices 1-3. */
  setVoiceMask(voice: number, muted: boolean): void {
    this.adapter?.setVoiceMute(Math.floor(voice / 3) + 1, (voice % 3) + 1, muted);
  }

  /** USBSID-Player picks the model from the tune header; the chip on the board decides on hardware. */
  setChipModel(_model: '6581' | '8580'): void {}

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
    });
    if (this.boardLent) void getSIDHardwareManager().returnBoard(released);
    else released.catch((err) => console.warn('[USBSID-Player] release failed:', err));
    this.adapter = null;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
  }
}
