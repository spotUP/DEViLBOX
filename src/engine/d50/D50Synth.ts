/**
 * D50Synth - Roland D-50 Linear Arithmetic synthesizer (1987): the PicoFaceD5 engine (Michi71/PicoVintageSynthCollection,
 * GPL-3.0-or-later) in d50-wasm/, run by public/d50/D50.worklet.js. The sound is the D-50's own 448-byte patch
 * (d50Patch.ts), which the engine reads as the machine does.
 *
 * The PCM waves need Roland's two sample ROMs (IC30, IC29). Without them the synthesized partials still sound, the PCM
 * partials are silent, and getStatus().romLoaded is false.
 */

import { afterVoiceSetup } from '@engine/wasm/afterVoiceSetup';
import type { DevilboxSynth } from '@/types/synth';
import { getDevilboxAudioContext, noteToMidi, timeToSeconds } from '@/utils/audio-context';
import { loadD50ROMs, splitD50ROMs } from '@engine/mame/MAMEROMLoader';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { endWorklet } from '@engine/audio/endWorklet';
import { addWorkletModuleOnce, fetchFile } from '@engine/audio/loadOnce';
import { D50_BLOCK, D50_INIT_PATCH, D50_PATCH_BYTES, d50ByteWrites } from './d50Patch';

const toMidi = (note: string | number): number => (typeof note === 'string' ? noteToMidi(note) : note);

export class D50Synth implements DevilboxSynth {
  readonly name = 'D50Synth';
  readonly output: GainNode;
  /** The panel's Volume. `output` carries the instrument's own level. */
  private readonly panelVolume: GainNode;
  private readonly bytes = Uint8Array.from(D50_INIT_PATCH);
  private worklet: AudioWorkletNode | null = null;
  private ready = false;
  private disposed = false;
  private hasPcm = false;
  private activeVoices = 0;
  private readonly initPromise: Promise<void>;

  constructor() {
    const context = getDevilboxAudioContext();
    this.output = context.createGain();
    this.panelVolume = context.createGain();
    this.panelVolume.gain.value = 0.8;
    this.panelVolume.connect(this.output);
    this.initPromise = this.start(context);
    this.initPromise.catch((error) => console.error('[D50] Start failed:', error));
  }

  init(): Promise<void> { return this.initPromise; }
  ensureInitialized(): Promise<void> { return this.initPromise; }

  private async start(context: AudioContext): Promise<void> {
    const base = `${import.meta.env.BASE_URL || '/'}d50/`;
    const roms = loadD50ROMs();
    const [wasmBinary, jsCode] = await Promise.all([
      fetchFile(`${base}D50.wasm`).then((r) => r.arrayBuffer()),
      fetchFile(`${base}D50.js`).then((r) => r.text()),
      addWorkletModuleOnce(context, `${base}D50.worklet.js`),
    ]);
    if (this.disposed) return;

    const node = new AudioWorkletNode(context, 'd50-processor', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    this.worklet = node;
    const started = new Promise<void>((resolve, reject) => {
      node.port.onmessage = ({ data }: MessageEvent<{ type: string; ok?: boolean; voices?: number; message?: string }>) => {
        if (data.type === 'ready') resolve();
        else if (data.type === 'error') reject(new Error(data.message));
        else if (data.type === 'voices') this.activeVoices = data.voices ?? 0;
        else if (data.type === 'roms') {
          this.hasPcm = data.ok === true;
          if (!this.hasPcm) console.warn('[D50] The files are not dumps of the D-50 PCM ROMs IC30 and IC29');
        }
      };
    });
    node.port.postMessage({ type: 'init', wasmBinary, jsCode, sampleRate: context.sampleRate });
    node.connect(this.panelVolume);
    try { connectKeepalive(node, context); } catch { /* the output keeps it running */ }

    // The first key waits for the ROMs too, or it would sound with half its partials.
    const [, pcm] = await Promise.all([started, roms]);
    if (this.disposed) return;
    this.ready = true;
    this.send({ type: 'loadPatch', bytes: this.bytes.slice() });
    if (pcm) this.send({ type: 'loadRoms', ...pcm });
    else console.warn('[D50] PCM ROMs IC30 and IC29 are missing: the PCM partials stay silent');
  }

  private send(message: { type: string } & Record<string, unknown>): void {
    if (this.ready) this.worklet?.port.postMessage(message);
  }

  /** Run now, or once the engine has started: what comes in while it loads keeps its order. */
  private whenReady(action: () => void): void {
    if (this.ready) action();
    else afterVoiceSetup(this.initPromise, () => this.ready, action);
  }

  /** Key Transpose in semitones, and the key each played note was sent as. */
  private transpose = 0;
  private soundingKeys = new Map<number, number>();
  /** The key the newest note of each played pitch was sent as, on any channel. */
  private newestKeys = new Map<number, number>();

  /** The MIDI channel of the next key or release, 1 to 16; 0 is none. Tracker channel 1 is MIDI channel 1. */
  private channel = 0;
  setChannel(trackerChannel: number | undefined): void {
    this.channel = trackerChannel !== undefined && trackerChannel >= 0 && trackerChannel < 16 ? trackerChannel + 1 : 0;
  }

  /** Separate Channel of a Separate mode: it plays the Upper tone, and Key Transpose does not move it. */
  private onSeparateChannel(): boolean {
    const mode = this.bytes[D50_BLOCK.patch + 18];
    return (mode === 3 || mode === 8) && this.channel > 0 && this.bytes[D50_BLOCK.patch + 38] === this.channel;
  }

  /** Two channels may hold the same key on different tones, so a key is remembered with its channel. */
  private keyOf(played: number): { slot: number; key: number } {
    const shift = this.onSeparateChannel() ? 0 : this.transpose;
    return { slot: this.channel * 128 + played, key: Math.max(0, Math.min(127, played + shift)) };
  }

  // `time` (AudioContext seconds) travels with the note: the worklet holds a note sent ahead until its frame.
  triggerAttack(note: string | number, time?: number, velocity = 0.8): void {
    const { slot, key } = this.keyOf(toMidi(note));
    const channel = this.channel;
    this.soundingKeys.set(slot, key);
    this.newestKeys.set(slot % 128, key);
    this.whenReady(() => this.send({
      type: 'noteOn', note: key, velocity: Math.max(1, Math.min(127, Math.round(velocity * 127))), channel, time,
    }));
  }

  triggerRelease(note: string | number, time?: number): void {
    // The key as it was sent: Key Transpose may have moved since
    const { slot, key: now } = this.keyOf(toMidi(note));
    const key = this.soundingKeys.get(slot) ?? now;
    const channel = this.channel;
    this.whenReady(() => this.send({ type: 'noteOff', note: key, channel, time }));
  }

  /** One key's level (the engine has a gain per voice), so the other channels' notes keep theirs. */
  setKeyLevel(midi: number, level: number, time: number): void {
    const key = this.newestKeys.get(midi);
    if (key !== undefined) this.whenReady(() => this.send({ type: 'noteLevel', note: key, level, time }));
  }

  triggerAttackRelease(note: string | number, duration: string | number = 0.5, time?: number, velocity = 0.8): void {
    this.triggerAttack(note, time, velocity);
    this.triggerRelease(note, (time ?? this.output.context.currentTime) + timeToSeconds(duration));
  }

  releaseAll(): void {
    this.whenReady(() => this.send({ type: 'allNotesOff' }));
  }

  /** A whole D-50 patch, 448 bytes. */
  loadPatch(bytes: Uint8Array): void {
    if (bytes.length !== D50_PATCH_BYTES) throw new Error(`A D-50 patch has ${D50_PATCH_BYTES} bytes, not ${bytes.length}`);
    this.bytes.set(bytes);
    this.send({ type: 'loadPatch', bytes: this.bytes.slice() });
  }

  /**
   * One byte of the patch (position 0 to 447, value 0 to 127). Equalizer, chorus, reverb and balances change sounding
   * notes; the engine reads a partial's bytes (pitch, filter, envelopes) when a key starts.
   */
  setByte(position: number, value: number): void {
    this.bytes[position] = value;
    this.send({ type: 'setByte', position, value });
  }

  /** `volume`, a playing control (D50_PLAYING), a patch byte (`b0` to `b447`), or a knob of an older song (d50Patch.ts). */
  setParam(key: string, value: number): void {
    if (key === 'volume') this.panelVolume.gain.setValueAtTime(value, this.panelVolume.context.currentTime);
    else if (key === 'transpose') this.transpose = Math.round(value);
    else if (key === 'tune') this.whenReady(() => this.send({ type: 'tune', value }));
    else if (key === 'bend') this.whenReady(() => this.pitchBend(value / 64));
    else if (key === 'modulation') this.whenReady(() => this.midiIn(0xB0, 1, value));
    else if (key === 'aftertouch') this.whenReady(() => this.midiIn(0xD0, value, 0));
    else if (key === 'hold') this.whenReady(() => this.midiIn(0xB0, 64, value > 0 ? 127 : 0));
    else for (const [position, byte] of d50ByteWrites(key, value)) this.setByte(position, byte);
  }

  set(param: string, value: number): void { this.setParam(param, value); }

  /** An instrument's stored parameters. The bytes come last: an older knob covers several of them. */
  applyParameters(parameters: Record<string, unknown> | undefined): void {
    const stored = Object.entries(parameters ?? {}).filter((e): e is [string, number] => typeof e[1] === 'number');
    const isByte = ([key]: [string, number]) => /^b\d/.test(key);
    for (const [key, value] of [...stored.filter((e) => !isByte(e)), ...stored.filter(isByte)]) this.setParam(key, value);
  }

  get(param: string): number | undefined {
    if (param === 'volume') return this.panelVolume.gain.value;
    return /^b\d+$/.test(param) ? this.bytes[Number(param.slice(1))] : undefined;
  }

  /** The uploaded ROM image: IC30 and IC29 one after the other. */
  loadROM(_bank: number, data: Uint8Array): void {
    const pcm = splitD50ROMs(data);
    if (!pcm) throw new Error('The D-50 needs a zip file with d50_ic30.bin and d50_ic29.bin');
    this.whenReady(() => this.send({ type: 'loadRoms', ...pcm }));
  }

  /** -1 to 1 over the patch's own Bender Range. */
  pitchBend(value: number): void { this.send({ type: 'bend', value }); }

  /** Channel controllers as MIDI: pressure, modulation lever (1) and hold pedal (64). */
  midiIn(status: number, d1: number, d2: number): void {
    if ((status & 0xF0) === 0xD0) this.send({ type: 'aftertouch', value: d1 / 127 });
    else if ((status & 0xF0) === 0xB0 && d1 === 1) this.send({ type: 'modWheel', value: d2 / 127 });
    else if ((status & 0xF0) === 0xB0 && d1 === 64) this.send({ type: 'sustain', on: d2 >= 64 });
  }

  getStatus(): { initialized: boolean; romLoaded: boolean; activeVoices: number } {
    return { initialized: this.ready, romLoaded: this.hasPcm, activeVoices: this.activeVoices };
  }

  dispose(): void {
    this.disposed = true;
    this.ready = false;
    endWorklet(this.worklet);
    this.worklet = null;
    this.panelVolume.disconnect();
    this.output.disconnect();
  }
}
