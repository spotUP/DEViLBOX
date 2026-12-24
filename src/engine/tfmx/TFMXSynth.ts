/**
 * TFMXSynth.ts — DevilboxSynth wrapper for TFMX WASM engine
 *
 * Implements per-note triggering for TFMX instruments.
 * Each TFMXSynth instance owns one instrument handle of the worklet, which gives it a WASM player when a key plays it.
 *
 * Binary serialisation format for tfmx_load_instrument() matches tfmx_synth.cpp:
 *   [0..3]:   sndSeqsCount  u32LE
 *   [4..7]:   sampleCount   u32LE
 *   [8..11]:  sampleDataLen u32LE
 *   [12 .. +64*sndSeqsCount-1]:   sndModSeqData  (all SndModSeqs)
 *   [+64]:                         volModSeqData  (this instrument's VolModSeq)
 *   [+30*sampleCount]:             sampleHeaders
 *   [..]:                          sampleData
 */

import { afterVoiceSetup } from '../wasm/afterVoiceSetup';
import { holdEngineOutput, releaseEngineOutput } from '../wasm/engineKeyHold';
import type { DevilboxSynth } from '@/types/synth';
import type { TFMXConfig } from '@/types/instrument';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { useFormatStore } from '@/stores/useFormatStore';
import { TFMXEngine } from './TFMXEngine';
import { tfmxNoteForKey, tfmxTypedVolume } from './tfmxKeyNote';
import { hippelNoteByteFor } from '@/lib/import/formats/HippelTfmxWalk';
import { midiToNoteValue, noteValueToPitch } from '@/lib/tracker/noteValue';

const macroNote = (note: string | number) => tfmxNoteForKey(typeof note === 'string' ? noteToMidi(note) : note);

/** Handles are never reused, so a message for a disposed synth can not reach another one's instrument or the song. */
let nextHandle = 0;

export class TFMXSynth implements DevilboxSynth {
  readonly name = 'TFMXSynth';
  readonly output: GainNode;

  private engine: TFMXEngine;
  private audioContext: AudioContext;
  private _disposed = false;
  private _playerHandle = -1;
  /** TFMX Professional: the instrument is a macro of the module; its keys go to the keyboard decoder. */
  private _macroIndex = -1;
  /** Hippel TFMX: the sequence transpose the decoder adds to a note this instrument starts (0 = none). */
  private _keySeq = 0;

  constructor() {
    this.audioContext = getDevilboxAudioContext();
    this.output = this.audioContext.createGain();

    this.engine = TFMXEngine.getInstance();

    // The first synth holds the engine output while no song routes it (engineKeyHold).
    holdEngineOutput(this.engine.output, this.output);
  }

  /** Hippel TFMX: the instrument's sound-sequence transpose at a note start (InstrumentMetadata.hippelKeySeq). */
  setKeySeq(seq: number): void { this._keySeq = seq; }

  /** Make this a TFMX Professional macro instrument (the module's macro table index). */
  setMacroIndex(index: number): void { this._macroIndex = index; }

  /** The loaded song's mdat/smpl become the engine's keyboard decoder (the engine loads each song once). */
  private loadKeyDecoder(): boolean {
    const { tfmxFileData: mdat, tfmxSmplData: smpl, tfmxNative } = useFormatStore.getState();
    if (!mdat) return false;
    this.engine.keyLoad(mdat, smpl, tfmxNative?.activeSubsong ?? 0);
    return true;
  }

  async ensureInitialized(): Promise<void> {
    await this.engine.ready();
  }

  /** The instrument upload in flight: a key pressed before it finishes plays once it does (as FCSynth). */
  private _setup: Promise<void> | null = null;

  setInstrument(config: TFMXConfig): Promise<void> {
    this._setup = this.loadInstrument(config);
    return this._setup;
  }

  private async loadInstrument(config: TFMXConfig): Promise<void> {
    await this.engine.ready();
    if (this._disposed) return;
    if (this._macroIndex >= 0) { this.loadKeyDecoder(); return; }   // a macro instrument has no mini-module of its own

    if (this._playerHandle < 0) this._playerHandle = nextHandle++;
    this.updateConfig(config);
  }

  /** Re-upload instrument config to running WASM synth (for live parameter editing) */
  updateConfig(config: TFMXConfig): void {
    if (this._disposed || this._playerHandle < 0) return;
    const blob = serializeTFMXConfig(config);
    this.engine.sendMessage(
      { type: 'loadInstrument', handle: this._playerHandle, buffer: blob },
      [blob],
    );
  }

  triggerAttack(note?: string | number, time?: number, velocity?: number): void {
    if (this._disposed) return;
    if (this._macroIndex >= 0) {
      // TFMX Professional: the replayer's own note command and macro interpreter, sequencer off
      if (note === undefined || !this.loadKeyDecoder()) return;
      this.engine.keyNote(this._macroIndex, macroNote(note), tfmxTypedVolume(useFormatStore.getState().tfmxNative, this._macroIndex));
      return;
    }
    if (this._playerHandle < 0) {
      afterVoiceSetup(this._setup, () => this._playerHandle >= 0, () => this.triggerAttack(note, time, velocity));
      return;
    }

    let midiNote: number;
    if (typeof note === 'string') {
      midiNote = noteToMidi(note);
    } else if (typeof note === 'number') {
      midiNote = note;
    } else {
      midiNote = 48; // default C-3
    }

    const vel = Math.round((velocity ?? 0.8) * 127);

    this.engine.sendMessage({
      type: 'noteOn',
      atTime: time,
      handle: this._playerHandle,
      note: hippelKeyNoteByte(midiNote, this._keySeq),
      velocity: vel,
    });
  }

  triggerRelease(note?: string | number, time?: number): void {
    if (this._disposed) return;
    if (this._macroIndex >= 0) {
      if (note === undefined) this.engine.keyOff();
      else this.engine.keyRelease(this._macroIndex, macroNote(note));
      return;
    }
    if (this._playerHandle < 0) {
      // Keeps order with a queued attack (see triggerAttack)
      afterVoiceSetup(this._setup, () => this._playerHandle >= 0, () => this.triggerRelease(note, time));
      return;
    }
    this.engine.sendMessage({ type: 'noteOff', handle: this._playerHandle, atTime: time });
  }

  releaseAll(): void {
    this.triggerRelease();
  }

  /**
   * Write a single byte into the instrument's miniMod buffer in the WASM engine.
   * section: 0 = VolModSeq, 1 = SndModSeq
   * byteIdx: byte offset within the section
   * value: byte value (0-255)
   */
  setInstrumentParam(section: number, byteIdx: number, value: number): void {
    if (this._disposed || this._playerHandle < 0) return;
    this.engine.sendMessage({
      type: 'setInstrumentParam',
      handle: this._playerHandle,
      section,
      byteIdx,
      value,
    });
  }

  set(param: string, value: number): void {
    switch (param) {
      case 'volume':
        this.output.gain.value = Math.max(0, Math.min(1, value));
        break;
    }
  }

  get(param: string): number | undefined {
    if (param === 'volume') return this.output.gain.value;
    return undefined;
  }

  getEngine(): TFMXEngine {
    return this.engine;
  }

  dispose(): void {
    this._disposed = true;

    if (this._playerHandle >= 0) {
      this.engine.sendMessage({ type: 'destroyPlayer', handle: this._playerHandle });
      this._playerHandle = -1;
    }

    releaseEngineOutput(this.engine.output, this.output);
  }
}

/**
 * Serialise a TFMXConfig into the binary blob expected by tfmx_load_instrument().
 * Returns an ArrayBuffer that can be transferred to the AudioWorklet.
 *
 * Layout:
 *   [0..3]:   sndSeqsCount  u32LE
 *   [4..7]:   sampleCount   u32LE
 *   [8..11]:  sampleDataLen u32LE
 *   [12 ..]:  sndModSeqData (64 * sndSeqsCount)
 *   [+64]:    volModSeqData (64 bytes)
 *   [+30*N]:  sampleHeaders
 *   [..]:     sampleData
 */
export function serializeTFMXConfig(cfg: TFMXConfig): ArrayBuffer {
  const sndSeqsCount  = cfg.sndSeqsCount;
  const sampleCount   = cfg.sampleCount;
  const sndSeqData    = cfg.sndModSeqData ?? new Uint8Array(0);
  const volSeqData    = cfg.volModSeqData ?? new Uint8Array(64);
  const smpHdrs       = cfg.sampleHeaders ?? new Uint8Array(0);
  const smpData       = cfg.sampleData    ?? new Uint8Array(0);
  const sampleDataLen = smpData.length;

  const totalLen = 12
    + sndSeqData.length
    + 64 // volModSeqData
    + smpHdrs.length
    + sampleDataLen;

  const buf = new Uint8Array(totalLen);
  let off = 0;

  // sndSeqsCount u32LE
  buf[off++] = sndSeqsCount & 0xFF;
  buf[off++] = (sndSeqsCount >> 8) & 0xFF;
  buf[off++] = (sndSeqsCount >> 16) & 0xFF;
  buf[off++] = (sndSeqsCount >> 24) & 0xFF;
  // sampleCount u32LE
  buf[off++] = sampleCount & 0xFF;
  buf[off++] = (sampleCount >> 8) & 0xFF;
  buf[off++] = (sampleCount >> 16) & 0xFF;
  buf[off++] = (sampleCount >> 24) & 0xFF;
  // sampleDataLen u32LE
  buf[off++] = sampleDataLen & 0xFF;
  buf[off++] = (sampleDataLen >> 8) & 0xFF;
  buf[off++] = (sampleDataLen >> 16) & 0xFF;
  buf[off++] = (sampleDataLen >> 24) & 0xFF;

  // SndModSeqData
  buf.set(sndSeqData, off);
  off += sndSeqData.length;

  // VolModSeqData (pad to 64 bytes if shorter)
  const volSlice = volSeqData.subarray(0, Math.min(64, volSeqData.length));
  buf.set(volSlice, off);
  off += 64;

  // SampleHeaders
  buf.set(smpHdrs, off);
  off += smpHdrs.length;

  // SampleData
  buf.set(smpData, off);

  return buf.buffer;
}

/**
 * Hippel TFMX keyboard voice: the pattern note byte (2..$7F) the mini-module
 * plays for a key. The key's grid note is MIDI - 11 (C-0 = 12; MIDI 0..11 =
 * the octave below C-0), and the grid names a note by the pitch the decoder
 * plays - the period table entry of pattern note + sequence transpose - so the
 * byte is the inverse of that (hippelNoteByteFor), with the instrument's own
 * sequence transpose. A sequence that fixes the pitch ignores the byte.
 */
export function hippelKeyNoteByte(midi: number, keySeq: number): number {
  const v = midiToNoteValue(Math.max(0, Math.min(107, Math.round(midi))));
  const byte = v === 0 ? null : hippelNoteByteFor(v, 0, keySeq);
  if (byte !== null) return byte;
  const pitch = noteValueToPitch(v) ?? 1;
  return Math.max(2, Math.min(0x7f, pitch - 1 - Math.max(0, keySeq)));
}
