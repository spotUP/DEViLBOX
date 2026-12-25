/**
 * WholeSongKeyboardSynth - one keyboard synth for whole-song WASM replayers.
 *
 * A whole-song engine (QuadraComposer, SoundFX, ...) owns its instruments inside the WASM
 * module, so a key press cannot build a Tone.js voice. This synth sends the note to the
 * engine's own note routine instead (`<fmt>_note_on` in C, posted through the worklet as
 * `{type:'noteOn', instrument, period, velocity}`), the JamCrackerSynth shape.
 *
 * Pitch: note -> MIDI -> stored XM note -> Amiga period through the shared ProTracker table
 * (src/lib/amiga/periodNotes.ts, 856 = C-1). The C side maps the period onto the replayer's
 * own note table, so no per-format base constant lives here.
 *
 * Another format joins by adding one row to WHOLE_SONG_KEYBOARD_ENGINES.
 */

import type { DevilboxSynth } from '@/types/synth';
import type { InstrumentConfig } from '@/types/instrument';
import { audibleShift } from '@/lib/amiga/audibleShift';
import { getDevilboxAudioContext, noteToMidi } from '@/utils/audio-context';
import { midiToXMNote, xmNoteToPeriod } from '@/lib/xmConversions';
import { QuadraComposerEngine } from '@/engine/quadracomposer/QuadraComposerEngine';
import { SoundFxEngine } from '@/engine/soundfx/SoundFxEngine';
import { MonotoneEngine } from '@/engine/monotone/MonotoneEngine';
import { ActivisionProEngine } from '@/engine/activisionpro/ActivisionProEngine';
import { FaceTheMusicEngine } from '@/engine/facethemusic/FaceTheMusicEngine';
import { SoundControlEngine } from '@/engine/soundcontrol/SoundControlEngine';
import { SoundFactory2Engine } from '@/engine/soundfactory/SoundFactory2Engine';
import { SynthesisEngine } from '@/engine/synthesis/SynthesisEngine';
import { T0astKeyEngine } from '@/engine/t0ast/T0astKeyEngine';
import { AxsEngine } from '@/engine/axs/AxsEngine';
import { BeRoTrackerKeyEngine } from '@/engine/berotracker/BeRoTrackerKeyEngine';
import { RonKlarenEngine } from '@/engine/ronklaren/RonKlarenEngine';
import { VoodooEngine } from '@/engine/voodoo/VoodooEngine';
import { BuzEngine } from '@/engine/buz/BuzEngine';
import { AyletKeyEngine } from '@/engine/aylet/AyletKeyEngine';
import { OrganyaKeyEngine } from '@/engine/organya/OrganyaKeyEngine';
import { AmigaHybridKeyEngine } from '@/engine/amigahybrid/AmigaHybridKeyEngine';
import { PiyoPiyoKeyEngine } from '@/engine/piyopiyo/PiyoPiyoKeyEngine';
import { PxtoneKeyEngine } from '@/engine/pxtone/PxtoneKeyEngine';
import { CpsycleKeyEngine } from '@/engine/cpsycle/CpsycleKeyEngine';
import { StoneTrackerKeyEngine } from '@/engine/stonetracker/StoneTrackerKeyEngine';
import { MusicMakerKeyEngine } from '@/engine/musicmaker/MusicMakerKeyEngine';
import { TFMKeyEngine } from '@/engine/tfm/TFMKeyEngine';
import { EupminiKeyEngine } from '@/engine/eupmini/EupminiKeyEngine';
import { RobHubbardSTKeyEngine } from '@/engine/robhubbardst/RobHubbardSTKeyEngine';
import { PreTrackerKeyEngine } from '@/engine/pretracker/PreTrackerKeyEngine';
import { MaKeyEngine } from '@/engine/ma/MaKeyEngine';
import { MaxTraxKeyEngine } from '@/engine/maxtrax/MaxTraxKeyEngine';

/** What a whole-song engine must offer for keyboard preview. */
export interface WholeSongKeyboardEngine {
  readonly output: GainNode;
  /** The engine takes the XM note itself: an Amiga period is too coarse for its high notes. */
  readonly takesNotes?: boolean;
  /** 0-based instrument, Amiga period (the XM note with `takesNotes`), velocity 0-64. */
  noteOn(instrument: number, period: number, velocity: number, atTime?: number): void;
  /** Without `instrument`: every key. An engine without `keyVoicePerInstrument` ignores it. */
  noteOff(atTime?: number, instrument?: number): void;
  /** The replayer gives each keyed instrument its own voice; without it a new key replaces the held one. */
  readonly keyVoicePerInstrument?: boolean;
}

/** synthType -> engine singleton. */
export const WHOLE_SONG_KEYBOARD_ENGINES: Readonly<Record<string, () => WholeSongKeyboardEngine>> = {
  QuadraComposerWasmSynth: () => QuadraComposerEngine.getInstance(),
  SoundFxWasmSynth: () => SoundFxEngine.getInstance(),
  MonotoneWasmSynth: () => MonotoneEngine.getInstance(),
  ActivisionProWasmSynth: () => ActivisionProEngine.getInstance(),
  FaceTheMusicWasmSynth: () => FaceTheMusicEngine.getInstance(),
  SoundControlWasmSynth: () => SoundControlEngine.getInstance(),
  SoundFactory2WasmSynth: () => SoundFactory2Engine.getInstance(),
  SynthesisWasmSynth: () => SynthesisEngine.getInstance(),
  T0astWasmSynth: () => T0astKeyEngine.getInstance(),
  AxsWasmSynth: () => AxsEngine.getInstance(),
  BeRoTrackerWasmSynth: () => BeRoTrackerKeyEngine.getInstance(),
  RonKlarenWasmSynth: () => RonKlarenEngine.getInstance(),
  VoodooWasmSynth: () => VoodooEngine.getInstance(),
  BuzWasmSynth: () => BuzEngine.getInstance(),
  AyletSynth: () => AyletKeyEngine.getInstance(),
  OrganyaSynth: () => OrganyaKeyEngine.getInstance(),
  AmigaHybridSynth: () => AmigaHybridKeyEngine.getInstance(),
  PiyoPiyoSynth: () => PiyoPiyoKeyEngine.getInstance(),
  PxtoneSynth: () => PxtoneKeyEngine.getInstance(),
  CpsycleSynth: () => CpsycleKeyEngine.getInstance(),
  StoneTrackerSynth: () => StoneTrackerKeyEngine.getInstance(),
  MusicMakerSynth: () => MusicMakerKeyEngine.getInstance(),
  TFMSynth: () => TFMKeyEngine.getInstance(),
  EupminiSynth: () => EupminiKeyEngine.getInstance(),
  RobHubbardSTSynth: () => RobHubbardSTKeyEngine.getInstance(),
  PreTrackerSynth: () => PreTrackerKeyEngine.getInstance(),
  MusicAssemblerSynth: () => MaKeyEngine.getInstance(),
  MaxTraxSynth: () => MaxTraxKeyEngine.getInstance(),
};

export function hasWholeSongKeyboard(synthType: string | null | undefined): boolean {
  return !!synthType && Object.prototype.hasOwnProperty.call(WHOLE_SONG_KEYBOARD_ENGINES, synthType);
}

/** Point the synth, which all instruments of a song share, at one instrument: its index and how far the grid names it above its period. */
export function aimWholeSongKeyboard(synth: Pick<WholeSongKeyboardSynth, 'set'>, config: Pick<InstrumentConfig, 'id' | 'metadata' | 'ronKlaren'>): void {
  synth.set('instrumentIndex', typeof config.id === 'number' ? config.id - 1 : 0);
  // The Ron Klaren grid names a looped wave by the pitch heard; the key must play that note's period.
  const rk = config.ronKlaren;
  synth.set('noteShift', config.metadata?.keyNoteShift ?? (rk && !rk.isSample ? audibleShift(rk.waveformData?.length ?? 0) : 0));
}

/** Keyboard note (name or MIDI number) to the Amiga period the C note-on takes. */
export function keyboardNoteToPeriod(note: string | number): number {
  const midi = typeof note === 'string' ? noteToMidi(note) : note;
  return xmNoteToPeriod(Math.max(1, midiToXMNote(midi)));
}

export class WholeSongKeyboardSynth implements DevilboxSynth {
  readonly name: string;
  readonly output: GainNode;

  private engine: WholeSongKeyboardEngine;
  private _disposed = false;
  private _instrumentIndex = 0;
  /** Semitones the grid names this instrument's notes above their period (audibleShift.ts). */
  private _noteShift = 0;
  private _ownsEngineConnection = false;
  /** The note that sounds per key voice (one voice, or one per instrument): the release of an earlier key must not end it. */
  private _heldNotes = new Map<number, string | number>();

  /** One connection from each engine output into a synth output (engines are singletons). */
  private static connectedEngines = new Set<WholeSongKeyboardEngine>();

  constructor(synthType: string) {
    const make = WHOLE_SONG_KEYBOARD_ENGINES[synthType];
    if (!make) throw new Error(`WholeSongKeyboardSynth: no engine for ${synthType}`);
    this.name = synthType;
    this.output = getDevilboxAudioContext().createGain();
    this.engine = make();
    if (!WholeSongKeyboardSynth.connectedEngines.has(this.engine)) {
      this.engine.output.connect(this.output);
      WholeSongKeyboardSynth.connectedEngines.add(this.engine);
      this._ownsEngineConnection = true;
    }
  }

  triggerAttack(note?: string | number, time?: number, velocity?: number): void {
    if (this._disposed || note === undefined) return;
    this._heldNotes.set(this.engine.keyVoicePerInstrument ? this._instrumentIndex : 0, note);
    if (this.engine.takesNotes) {
      this.engine.noteOn(this._instrumentIndex, midiToXMNote(typeof note === 'string' ? noteToMidi(note) : note), Math.round((velocity ?? 0.8) * 64), time);
      return;
    }
    const period = Math.round(keyboardNoteToPeriod(note) * 2 ** (this._noteShift / 12));
    if (period <= 0) return;
    this.engine.noteOn(this._instrumentIndex, period, Math.round((velocity ?? 0.8) * 64), time);
  }

  triggerRelease(note?: string | number, time?: number): void {
    if (this._disposed) return;
    const perInstrument = this.engine.keyVoicePerInstrument;
    let voice = perInstrument ? this._instrumentIndex : 0;
    if (note !== undefined && this._heldNotes.size > 0 && this._heldNotes.get(voice) !== note) {
      // The synth may point at another instrument by now (ToneEngine.releaseNote does not aim it): find the key by its note.
      const holder = [...this._heldNotes].find(([, held]) => held === note);
      if (!holder) return;
      voice = holder[0];
    }
    this._heldNotes.delete(voice);
    if (perInstrument) this.engine.noteOff(time, voice);
    else this.engine.noteOff(time);
  }

  releaseAll(): void {
    if (this._disposed) return;
    this._heldNotes.clear();
    this.engine.noteOff();
  }

  set(param: string, value: number): void {
    if (param === 'volume') this.output.gain.value = Math.max(0, Math.min(1, value));
    else if (param === 'instrumentIndex') this._instrumentIndex = Math.max(0, Math.round(value));
    else if (param === 'noteShift') this._noteShift = value;
  }

  get(param: string): number | undefined {
    return param === 'volume' ? this.output.gain.value : undefined;
  }

  dispose(): void {
    this._disposed = true;
    if (this._ownsEngineConnection) {
      try { this.engine.output.disconnect(this.output); } catch { /* already disconnected */ }
      WholeSongKeyboardSynth.connectedEngines.delete(this.engine);
      this._ownsEngineConnection = false;
    }
  }
}
