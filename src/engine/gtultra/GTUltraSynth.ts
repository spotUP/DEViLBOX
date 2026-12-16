import { useGTUltraStore } from '../../stores/useGTUltraStore';
import type { DevilboxSynth } from '../../types/synth';
import * as Tone from 'tone';
import { noteToFrequency, noteToMidi } from '@/utils/audio-context';

// startGTUltraEngine reads the instrument store: loaded on demand so this synth (reached from InstrumentFactory) stays out of the store import cycle.
const startGTUltraEngine = () => import('./startGTUltraEngine').then((m) => m.startGTUltraEngine());
// sid303 reaches the instrument store too (gtDesignerAdapter): loaded on demand for the same reason, cached for the
// key path. Until it lands (first key after load) a SID 303 key plays without legato or accent slot.
let sid303FirstSlot: ((slot: number) => number | undefined) | undefined;
const loadSid303 = () => { if (!sid303FirstSlot) void import('@/lib/gtultra/sid303').then((m) => { sid303FirstSlot = m.sid303FirstSlot; }); };

/** GT note base offset — playroutine subtracts this to get the actual note index */
const FIRSTNOTE = 0x60; // 96

/** Convert a note string ("C-4", "F#3") or MIDI number to GT note number.
 *  GT expects: FIRSTNOTE + octave*12 + semitone (range 0x60-0xBC) */
export function toGTNote(note: string | number): number {
  if (typeof note === 'number') {
    // MIDI note number — MIDI C-4 = 60, GT C-0 = FIRSTNOTE
    return Math.max(FIRSTNOTE, Math.min(note + FIRSTNOTE, 0xBC));
  }
  // "C4" (Tone / test keyboard), "C#4", "Db4" or tracker "C-4"; GT C-0 = MIDI 12.
  const midi = noteToMidi(note.replace(/^([A-Ga-g])-(\d)$/, '$1$2'));
  return Math.max(FIRSTNOTE, Math.min(FIRSTNOTE + midi - 12, 0xBC));
}

const MAX_CHANNELS_1SID = 3;

/** `byte` with the nibble at `shift` (4 = high, 0 = low) set from a 0-1 value; the other nibble kept. */
export function withNibble(byte: number, shift: 0 | 4, value: number): number {
  const n = Math.max(0, Math.min(15, Math.round(value * 15)));
  return (byte & (0x0F << (4 - shift))) | (n << shift);
}

/**
 * Thin proxy to the shared GTUltraEngine WASM instance.
 *
 * All GT Ultra instruments share the same SID chip — there is no per-instrument
 * audio output. The output GainNode exists only to satisfy the DevilboxSynth
 * interface and is always silent (gain = 0).
 */
export class GTUltraSynth implements DevilboxSynth {
  readonly name = 'GTUltraSynth';
  /** ToneEngine hands accent and slide to triggerAttack (Td3Voice): a SID 303 set plays them as a TD-3 does. */
  readonly td3StepCommands = true as const;
  readonly output: GainNode;

  private _instrumentIndex = 1;
  private _lastChannel = -1;
  /** The last key as ToneEngine sent it: setFrequency bends relative to its frequency (the channel base pitch). */
  private _note: string | number = 60;

  /** Round-robin counter shared across all instances */
  private static _channelAlloc = 0;

  constructor() {
    const ctx = Tone.getContext().rawContext as AudioContext;
    this.output = ctx.createGain();
    this.output.gain.value = 0;
    loadSid303();
  }

  setInstrumentIndex(idx: number): void {
    this._instrumentIndex = Math.max(1, Math.min(idx, 63));
  }

  triggerAttack(note: string | number, time?: number, velocity?: number, accent = false, slide = false): void {
    const engine = useGTUltraStore.getState().engine;
    if (!engine) {
      // Standalone (no GoatTracker view open): start the engine, then play this key
      void startGTUltraEngine().then((e) => { if (e) this.triggerAttack(note, undefined, velocity, accent); });
      return;
    }

    // TD-3 over MIDI on a SID 303 set: accent plays the set's accent slot (+1 of a normal slot), a key pressed while
    // another is held glides on the held note's channel (gt_play_test_note_slide: no gate-off, no new attack).
    this._note = note;
    const first = sid303FirstSlot?.(this._instrumentIndex);
    const instrument = first !== undefined && accent && (this._instrumentIndex - first) % 2 === 0 ? this._instrumentIndex + 1 : this._instrumentIndex;
    // A legato key on any GT instrument reuses the held note's channel: the caller does not release that note.
    if (slide && this._lastChannel >= 0) {
      engine.jamNoteOn(this._lastChannel, toGTNote(note), instrument, time, first !== undefined);
      return;
    }

    const numChannels = MAX_CHANNELS_1SID;
    const channel = GTUltraSynth._channelAlloc % numChannels;
    GTUltraSynth._channelAlloc++;
    this._lastChannel = channel;
    engine.setVoiceBend(channel, 1);   // a bend left on this round-robin voice by an earlier note's pitch effect

    // The channel is chosen here, not in the worklet, so a queued noteOff hits the channel of its noteOn
    engine.jamNoteOn(channel, toGTNote(note), instrument, time);
  }

  /** Tracker pitch effects (0xy/1xx/2xx/3xx/4xy, ToneEngine.applySynthFrequency): the jam voice at `hz` as a multiple of
   *  the last note's pitch, no retrigger. The effect processor sends the note's own pitch back at a new note. */
  setFrequency(hz: number): void {
    const engine = useGTUltraStore.getState().engine;
    if (!engine || this._lastChannel < 0 || !(hz > 0)) return;
    engine.setVoiceBend(this._lastChannel, hz / noteToFrequency(this._note));
  }

  triggerRelease(_note?: string | number, time?: number): void {
    const engine = useGTUltraStore.getState().engine;
    if (!engine || this._lastChannel < 0) return;

    engine.jamNoteOff(this._lastChannel, time);
  }

  releaseAll(): void {
    // Rows already sent ahead must not key after the panic
    useGTUltraStore.getState().engine?.cancelJamNotes();
    this.triggerRelease();
  }

  set(param: string, value: number): void {
    const engine = useGTUltraStore.getState().engine;
    if (!engine) return;
    const i = this._instrumentIndex;
    switch (param) {
      // Each ADSR param is one nibble of the AD/SR byte; the other nibble keeps the engine's value.
      case 'attack': this._setNibble('ad', 4, value); break;
      case 'decay': this._setNibble('ad', 0, value); break;
      case 'sustain': this._setNibble('sr', 4, value); break;
      case 'release': this._setNibble('sr', 0, value); break;
      case 'firstwave': engine.setInstrumentFirstwave(i, Math.round(value * 255)); break;
      case 'vibdelay': engine.setInstrumentVibdelay(i, Math.round(value * 255)); break;
      case 'gatetimer': engine.setInstrumentGatetimer(i, Math.round(value * 255)); break;
    }
  }

  /** Write one ADSR nibble to the engine and its read-back mirror (useGTUltraStore.instrumentData), keeping the other nibble. */
  private _setNibble(key: 'ad' | 'sr', shift: 0 | 4, value: number): void {
    const { engine, instrumentData } = useGTUltraStore.getState();
    const view = instrumentData[this._instrumentIndex];
    if (!engine) return;
    const byte = withNibble(view?.[key] ?? 0, shift, value);
    if (key === 'ad') engine.setInstrumentAD(this._instrumentIndex, byte);
    else engine.setInstrumentSR(this._instrumentIndex, byte);
    if (view) {
      const data = [...instrumentData];
      data[this._instrumentIndex] = { ...view, [key]: byte };
      useGTUltraStore.setState({ instrumentData: data });
    }
  }

  get(param: string): number | undefined {
    switch (param) {
      case 'volume': return this.output.gain.value;
    }
    return undefined;
  }

  dispose(): void {
    this.output.disconnect();
  }
}
