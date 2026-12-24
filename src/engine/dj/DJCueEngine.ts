/**
 * DJCueEngine - Headphone cueing / PFL (Pre-Fader Listen)
 *
 * Hybrid approach:
 * 1. If AudioContext.setSinkId() is supported: create a separate audio output
 *    routed to the headphone device via MediaStreamDestination + <audio> element.
 * 2. Fallback: split-stereo mode — main→left channel, cue→right channel.
 *    Requires a Y-splitter cable (main to speakers, cue to headphones).
 */

import * as Tone from 'tone';
import { HEARD_DELAY_MAX_SEC, type LatencySource } from '../audioLatency';

export type CueMode = 'multi-output' | 'split-stereo' | 'none';

export class DJCueEngine {
  private cueGain: Tone.Gain;       // PFL input from decks
  private masterTap: Tone.Gain;     // Tap of master output
  private cueMixer: Tone.Gain;      // Final cue output (blend of PFL + master)
  private pflGain: Tone.Gain;       // PFL level in cue mix
  private masterMixGain: Tone.Gain; // Master level in cue mix
  private cueMode: CueMode = 'none';
  private cueMix = 0.5;             // 0 = PFL only, 1 = master only

  // Multi-output mode
  private mediaStreamDest: MediaStreamAudioDestinationNode | null = null;
  private audioElement: HTMLAudioElement | null = null;
  // Cue context on the headphone device (AudioContext.setSinkId): its latency is measurable, an <audio> element's is not.
  private cueContext: AudioContext | null = null;
  private cueDelay: DelayNode | null = null;
  private alignTimer: ReturnType<typeof setInterval> | null = null;
  private masterDelaySink: ((sec: number) => void) | null = null;
  // Split-stereo mode
  private merger: ChannelMergerNode | null = null;

  // PFL state
  private pflA = false;
  private pflB = false;

  constructor() {
    this.cueGain = new Tone.Gain(1);      // PFL decks feed in here
    this.masterTap = new Tone.Gain(1);     // master output taps here
    this.cueMixer = new Tone.Gain(1);      // final headphone output
    this.pflGain = new Tone.Gain(0.5);     // PFL contribution
    this.masterMixGain = new Tone.Gain(0.5); // master contribution

    // Wire: cueGain → pflGain → cueMixer
    //       masterTap → masterMixGain → cueMixer
    this.cueGain.connect(this.pflGain);
    this.masterTap.connect(this.masterMixGain);
    this.pflGain.connect(this.cueMixer);
    this.masterMixGain.connect(this.cueMixer);
  }

  /** Get the cue mix input node — deck channel gains connect to this when PFL is enabled */
  getCueInput(): Tone.Gain {
    return this.cueGain;
  }

  /** Get the master tap node — connect master output to this for cue mix monitoring */
  getMasterTap(): Tone.Gain {
    return this.masterTap;
  }

  // ==========================================================================
  // FEATURE DETECTION
  // ==========================================================================

  /** Check if the browser supports setSinkId (multi-output mode) */
  static supportsSetSinkId(): boolean {
    return typeof HTMLAudioElement !== 'undefined' &&
      'setSinkId' in HTMLAudioElement.prototype;
  }

  /** Enumerate available audio output devices */
  static async getOutputDevices(): Promise<MediaDeviceInfo[]> {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices.filter(d => d.kind === 'audiooutput');
    } catch {
      return [];
    }
  }

  // ==========================================================================
  // MODE SELECTION
  // ==========================================================================

  /** Initialize cue engine in the best available mode */
  async init(): Promise<CueMode> {
    if (DJCueEngine.supportsSetSinkId()) {
      this.cueMode = 'multi-output';
      await this.initMultiOutput();
    } else {
      // The user turns split output on in Headphone Setup (setSplitStereo).
      this.cueMode = 'none';
    }
    return this.cueMode;
  }

  getCueMode(): CueMode {
    return this.cueMode;
  }

  // ==========================================================================
  // MULTI-OUTPUT MODE
  // ==========================================================================

  /**
   * The cue mix carries the master (cueMix 0.5 by default) and leaves through
   * an <audio> element, whose own output path lags the AudioContext's. Played
   * on the device the master already plays on, it is the whole mix a second
   * time, later: every kick and clap doubled, an echo on the DJ view that the
   * tracker view never had (owner 2026-10-11). It used to autoplay on the
   * default device before any headphones were chosen.
   *
   * So the element is created silent and sounds only on a cue device that is
   * not the main output (setCueDevice).
   */
  private async initMultiOutput(): Promise<void> {
    const ctx = Tone.getContext().rawContext;

    // Create MediaStreamDestination from the final cue mix output
    this.mediaStreamDest = (ctx as AudioContext).createMediaStreamDestination();
    this.cueMixer.connect(this.mediaStreamDest as unknown as AudioNode);

    this.audioElement = new Audio();
    this.audioElement.srcObject = this.mediaStreamDest.stream;
    this.audioElement.autoplay = false;
  }

  /** Whether the cue output is sounding (on a headphone device). */
  isCueOutputPlaying(): boolean {
    return (!!this.cueContext && this.cueContext.state === 'running') ||
      (!!this.audioElement && !this.audioElement.paused);
  }

  /** Receives the delay the master needs so it reaches the speakers with the cue in the headphones (DJEngine wires the mixer). */
  setMasterDelaySink(sink: (sec: number) => void): void {
    this.masterDelaySink = sink;
  }

  /** Whether the browser can open an AudioContext on a chosen device (Chrome 110+). */
  private static supportsContextSinkId(): boolean {
    return typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
  }

  /** Delay the earlier of the two outputs by the measured difference (cueAlignmentDelays). */
  private align(): void {
    const cue = this.cueContext;
    if (!cue || !this.cueDelay) return;
    const { masterDelaySec, cueDelaySec } = cueAlignmentDelays(Tone.getContext().rawContext as unknown as LatencySource, cue);
    if (Math.abs(this.cueDelay.delayTime.value - cueDelaySec) > 0.002) this.cueDelay.delayTime.value = cueDelaySec;
    this.masterDelaySink?.(masterDelaySec);
  }

  private stopCueContext(): void {
    if (this.alignTimer) { clearInterval(this.alignTimer); this.alignTimer = null; }
    if (this.cueContext) void this.cueContext.suspend().catch(() => {});
    this.masterDelaySink?.(0);
  }

  private async playOnCueContext(deviceId: string): Promise<void> {
    const main = Tone.getContext().rawContext as unknown as AudioContext;
    if (!this.cueContext) {
      const cue = new AudioContext({ latencyHint: 'interactive', sampleRate: main.sampleRate });
      this.cueDelay = cue.createDelay(HEARD_DELAY_MAX_SEC);
      cue.createMediaStreamSource(this.mediaStreamDest!.stream).connect(this.cueDelay);
      this.cueDelay.connect(cue.destination);
      cue.onstatechange = () => this.align();
      this.cueContext = cue;
    }
    const cue = this.cueContext as AudioContext & { setSinkId(id: string): Promise<void> };
    await cue.setSinkId(deviceId);
    await cue.resume();
    this.align();
    // outputLatency settles once the device runs and can move with the device; re-measure while cueing.
    if (!this.alignTimer) this.alignTimer = setInterval(() => this.align(), 2000);
  }

  /**
   * Route the cue mix to a headphone device. `null`, or a device that is the
   * one the master plays on, leaves the cue output silent.
   */
  async setCueDevice(deviceId: string | null): Promise<void> {
    const el = this.audioElement;
    if (this.cueMode !== 'multi-output' || !el) return;
    const ctx = Tone.getContext().rawContext as AudioContext & { sinkId?: string | object };
    const mainSinkId = typeof ctx.sinkId === 'string' ? ctx.sinkId : '';
    const isMainOutput = await cueDeviceIsMainOutput(deviceId, mainSinkId);
    if (this.getCueMode() !== 'multi-output') return; // split output was turned on meanwhile
    if (isMainOutput) {
      el.pause();
      this.stopCueContext();
      return;
    }
    if (DJCueEngine.supportsContextSinkId()) {
      el.pause();
      try {
        await this.playOnCueContext(deviceId as string);
      } catch (err) {
        this.stopCueContext();
        console.error('[DJCueEngine] Failed to open cue device:', err);
      }
      return;
    }
    // shortcut: an <audio> element hides its output latency, so this fallback stays uncompensated (non-Chrome only).
    try {
      await (el as HTMLAudioElement & { setSinkId(id: string): Promise<void> }).setSinkId(deviceId as string);
      await el.play();
    } catch (err) {
      el.pause();
      console.error('[DJCueEngine] Failed to set cue device:', err);
    }
  }

  // ==========================================================================
  // SPLIT-STEREO MODE
  // ==========================================================================

  /**
   * One stereo output carries both signals: main in the left channel, cue in
   * the right (a splitter cable feeds speakers and headphones). A merger input
   * is mono, so each signal is summed to mono on its own side.
   */
  setSplitStereo(on: boolean, mainOutput: AudioNode): void {
    if (on === !!this.merger) return;
    const destination = Tone.getDestination().input;
    if (on) {
      const merger = Tone.getContext().rawContext.createChannelMerger(2) as ChannelMergerNode;
      this.merger = merger;
      Tone.disconnect(mainOutput, destination);
      Tone.connect(mainOutput, merger, 0, 0);
      Tone.connect(this.cueMixer, merger, 0, 1);
      Tone.connect(merger, destination);
      this.cueMode = 'split-stereo';
      this.audioElement?.pause();
      this.stopCueContext();
      return;
    }
    const merger = this.merger as ChannelMergerNode;
    Tone.disconnect(mainOutput, merger);
    Tone.disconnect(this.cueMixer, merger);
    merger.disconnect();
    this.merger = null;
    Tone.connect(mainOutput, destination);
    this.cueMode = this.audioElement ? 'multi-output' : 'none';
  }

  // ==========================================================================
  // PFL CONTROL
  // ==========================================================================

  /** Enable/disable PFL for a deck. The caller (DJEngine) must connect/disconnect
   *  the deck's channel gain to/from this.cueGain accordingly. */
  setPFL(deck: 'A' | 'B' | 'C', enabled: boolean): void {
    if (deck === 'A') this.pflA = enabled;
    else this.pflB = enabled;
  }

  getPFL(deck: 'A' | 'B' | 'C'): boolean {
    return deck === 'A' ? this.pflA : this.pflB;
  }

  /** Set cue volume (overall headphone level) */
  setCueVolume(volume: number): void {
    this.cueMixer.gain.rampTo(Math.max(0, Math.min(1.5, volume)), 0.02);
  }

  /** Set cue mix balance: 0 = PFL only, 0.5 = blend, 1 = master only */
  setCueMix(mix: number): void {
    this.cueMix = Math.max(0, Math.min(1, mix));
    // Equal-power-ish crossfade
    this.pflGain.gain.rampTo(1 - this.cueMix, 0.02);
    this.masterMixGain.gain.rampTo(this.cueMix, 0.02);
  }

  getCueMix(): number {
    return this.cueMix;
  }

  // ==========================================================================
  // TEST TONE (for headphone setup wizard)
  // ==========================================================================

  /** Play a short test tone to a specific audio output device.
   *  Used by the headphone setup wizard so the user can identify their headphones. */
  static async playTestTone(deviceId: string): Promise<void> {
    const ctx = new AudioContext();
    try {
      // Create a short 880Hz beep (A5) — 3 quick pips
      for (let i = 0; i < 3; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 880;
        osc.type = 'sine';
        gain.gain.value = 0.3;

        const dest = ctx.createMediaStreamDestination();
        osc.connect(gain);
        gain.connect(dest);

        const audio = new Audio();
        audio.srcObject = dest.stream;
        await (audio as any).setSinkId(deviceId);
        await audio.play();

        osc.start();
        osc.stop(ctx.currentTime + 0.08);
        await new Promise(r => setTimeout(r, 200));

        audio.pause();
        audio.srcObject = null;
        osc.disconnect();
        gain.disconnect();
        dest.disconnect();
      }
    } finally {
      await ctx.close();
    }
  }

  // ==========================================================================
  // CLEANUP
  // ==========================================================================

  dispose(): void {
    this.stopCueContext();
    if (this.cueContext) {
      void this.cueContext.close().catch(() => {});
      this.cueContext = null;
      this.cueDelay = null;
    }
    if (this.audioElement) {
      this.audioElement.pause();
      this.audioElement.srcObject = null;
      this.audioElement = null;
    }
    if (this.mediaStreamDest) {
      this.mediaStreamDest = null;
    }
    if (this.merger) {
      this.merger.disconnect();
      this.merger = null;
    }
    this.cueGain.dispose();
    this.masterTap.dispose();
    this.pflGain.dispose();
    this.masterMixGain.dispose();
    this.cueMixer.dispose();
  }
}

/** Seconds from a context's graph to the ear: its processing latency plus the device path after it. */
function contextLatencySec(ctx: LatencySource): number {
  const v = (ctx.baseLatency ?? 0) + (ctx.outputLatency ?? 0);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * The delays that make one deck sample reach the speakers (main context) and
 * the headphones (cue context) at the same time: the output with less latency
 * waits for the other. Measured from each context's baseLatency + outputLatency;
 * the MediaStream hop between the contexts is not reported by the browser.
 */
export function cueAlignmentDelays(main: LatencySource, cue: LatencySource): { masterDelaySec: number; cueDelaySec: number } {
  const diff = contextLatencySec(cue) - contextLatencySec(main);
  const clamp = (v: number) => Math.min(Math.max(0, v), HEARD_DELAY_MAX_SEC);
  return { masterDelaySec: clamp(diff), cueDelaySec: clamp(-diff) };
}

/**
 * Whether a cue device would play on the device the master already plays on
 * (`mainSinkId` is the AudioContext's sink: '' is the system default). No
 * device, the 'default' alias, the main sink itself, or another id for the
 * same physical device (same groupId) all count as the main output.
 */
export async function cueDeviceIsMainOutput(deviceId: string | null, mainSinkId: string): Promise<boolean> {
  if (!deviceId) return true;
  const mainId = mainSinkId || 'default';
  if (deviceId === mainId) return true;
  try {
    const outputs = await DJCueEngine.getOutputDevices();
    const group = (id: string) => outputs.find(d => d.deviceId === id)?.groupId;
    const cueGroup = group(deviceId);
    return !!cueGroup && cueGroup === group(mainId);
  } catch {
    return false;
  }
}
