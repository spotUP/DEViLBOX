/**
 * XM Format Conversion Utilities
 *
 * Conversion between DEViLBOX formats and XM binary formats
 */

import { periodToNote as amigaPeriodToNote, noteToPeriod as amigaNoteToPeriod, AMIGA_PERIODS } from '@/lib/amiga/periodNotes';
import { sunEffectToString } from './import/formats/sunEffectGlyphs';
import { sonixEffectToString } from './import/formats/sonixEffectGlyphs';
import { soundPlayerEffectToString } from './import/formats/soundPlayerEffectGlyphs';
import { fredEffectToString } from './import/formats/fredEffectGlyphs';
import { soundMasterEffectToString } from './import/formats/soundMasterEffectGlyphs';
import { actionamicsEffectToString } from './import/formats/actionamicsEffectGlyphs';
import { activisionProEffectToString } from './import/formats/activisionProEffectGlyphs';
import { jesperOlsenEffectToString } from './import/formats/jesperOlsenEffectGlyphs';
import { quartetStEffectToString } from './import/formats/quartetStEffectGlyphs';
import { cmfEffectToString } from './import/formats/cmfEffectGlyphs';
import { adplugEffectToString } from './import/formats/adplugEffectGlyphs';
import { tonyWilliamsEffectToString } from './import/formats/tonyWilliamsEffectGlyphs';
import { daveLoweEffectToString } from './import/formats/daveLoweEffectGlyphs';
import { synTrackerEffectToString } from './import/formats/synTrackerEffectGlyphs';
import { voices8EffectToString } from './import/formats/voices8EffectGlyphs';
import { jxsEffectToString } from './import/formats/jxsEffectGlyphs';
import { davidWhittakerEffectToString } from './import/formats/davidWhittakerEffectGlyphs';
import { benDaglishEffectToString } from './import/formats/benDaglishEffectGlyphs';
import { soundFactoryEffectToString } from './import/formats/soundFactoryEffectGlyphs';
import { robHubbardEffectToString } from './import/formats/robHubbardEffectGlyphs';
import { futurePlayerEffectToString } from './import/formats/fpEffectGlyphs';
import { musicAssemblerEffectToString } from './import/formats/maEffectGlyphs';
import { beathovenEffectToString } from './import/formats/beathovenEffectGlyphs';
import { commandStreamEffectToString } from './import/formats/commandStreamEffectGlyphs';
import { isDubEffectTypeForDisplay } from '@/engine/dub/moveTable';
import { isLowOctaveNote, midiToNoteValue, noteValueName, noteValueToMidi, parseNoteName, playerNoteName } from '@/lib/tracker/noteValue';

/**
 * Note names for XM encoding
 */
const NOTE_NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];

/**
 * Convert string note to XM note number
 *
 * @param note String note ("C-4", "D#5", "c_1", "===", null)
 * @returns stored note value (0 = empty, 1-96 = notes, -12..-1 = the octave below C-0, 97 = note off)
 *
 * XM note encoding: (octave * 12) + semitone + 1
 * Example: C-4 = (4 * 12) + 0 + 1 = 49. The octave below C-0 (c_1..b_1) is
 * stored below zero (src/lib/tracker/noteValue.ts).
 */
export function stringNoteToXM(note: string | null): number {
  if (note === null || note === '' || note === '...') {
    return 0; // No note
  }

  if (note === '===' || note === 'OFF') {
    return 97; // Note off
  }

  const v = parseNoteName(note);
  if (v === null) {
    console.warn(`Invalid note or out of range: ${note}`);
    return 0;
  }
  return v;
}

// Pre-computed XM note → display string lookup (avoids template literal per call)
// Index 0 = '...', 1-96 = note strings, 97 = '===', 254 = '^^^', 255 = '~~~'
const XM_NOTE_STRING_LOOKUP: string[] = new Array(256);
XM_NOTE_STRING_LOOKUP[0] = '...';
XM_NOTE_STRING_LOOKUP[97] = '===';
XM_NOTE_STRING_LOOKUP[254] = '^^^';  // IT note cut
XM_NOTE_STRING_LOOKUP[255] = '~~~';  // IT note fade
for (let i = 1; i <= 96; i++) {
  const noteIndex = i - 1;
  const octave = Math.floor(noteIndex / 12);
  const semitone = noteIndex % 12;
  XM_NOTE_STRING_LOOKUP[i] = `${NOTE_NAMES[semitone]}${octave}`;
}

/**
 * Convert XM note number to string note
 *
 * @param xmNote XM note number (0 = empty, 1-96 = notes, 97 = note off)
 * @returns String note ("C-4", "D#5", "===", "...")
 */
export function xmNoteToString(xmNote: number): string {
  if (xmNote < 0) return noteValueName(xmNote) ?? playerNoteName(xmNote) ?? '...';
  return XM_NOTE_STRING_LOOKUP[xmNote] || '...';
}

/**
 * Convert string note to MIDI note number
 *
 * @param note String note ("C-4", "D#5", etc.) or XM note number
 * @returns MIDI note number (0-127)
 *
 * MIDI: C-4 = 60, C-0 = 12
 */
export function noteToMidi(note: string | number | null | undefined): number {
  if (typeof note === 'number') {
    // XM format: 1 = C-0, add 11 to get MIDI (C-0 = 12); the octave below C-0 is MIDI 0..11
    return noteValueToMidi(note) ?? note + 11;
  }

  // Handle null, undefined, empty, or special note values
  if (note === null || note === undefined || note === '' || note === '...' || note === '===') {
    return 60; // Default to C-4
  }

  // Parse note string like "C4", "C-4", "C#5", or "Cb4"
  // Supports formats: C4, C-4, C#4, Cb4, C#-4, Cb-4
  const match = note.match(/^([A-G])([#b])?-?(\d)$/i);
  if (!match) {
    return 60; // Default
  }

  const [, noteLetter, accidental, octaveStr] = match;
  const octave = parseInt(octaveStr, 10);

  // Find semitone (0-11)
  const upperNote = noteLetter.toUpperCase();
  const noteStr = accidental ? upperNote + accidental : upperNote + '-';
  const semitone = NOTE_NAMES.indexOf(noteStr);

  if (semitone === -1) {
    return 60;
  }

  // MIDI: C-0 = 12, so (octave + 1) * 12 + semitone
  return (octave + 1) * 12 + semitone;
}

/**
 * Convert MIDI note number to string note
 *
 * @param midi MIDI note number (0-127)
 * @returns String note ("C-4", "D#5", etc.)
 *
 * MIDI: C-4 = 60, C-0 = 12
 */
export function midiToNote(midi: number): string {
  // Clamp to valid MIDI range
  const clampedMidi = Math.max(0, Math.min(127, midi));
  
  // Calculate octave and semitone
  // MIDI C-0 = 12, so (midi / 12) - 1 = octave
  const octave = Math.floor(clampedMidi / 12) - 1;
  const semitone = clampedMidi % 12;
  
  return `${NOTE_NAMES[semitone]}${octave}`;
}

/**
 * XM Effect type mapping
 * Maps effect character to effect type number
 */
const EFFECT_TYPE_MAP: Record<string, number> = {
  '0': 0,   // Arpeggio
  '1': 1,   // Portamento up
  '2': 2,   // Portamento down
  '3': 3,   // Tone portamento
  '4': 4,   // Vibrato
  '5': 5,   // Tone portamento + Volume slide
  '6': 6,   // Vibrato + Volume slide
  '7': 7,   // Tremolo
  '8': 8,   // Set panning
  '9': 9,   // Sample offset
  'A': 10,  // Volume slide
  'B': 11,  // Position jump
  'C': 12,  // Set volume
  'D': 13,  // Pattern break
  'E': 14,  // Extended effects
  'F': 15,  // Set speed/BPM
  'G': 16,  // Set global volume
  'H': 17,  // Global volume slide
  'K': 20,  // Key off
  'L': 21,  // Set envelope position
  'P': 25,  // Panning slide
  'R': 27,  // Multi retrig note
  'T': 29,  // Tremor
  'X': 33,  // Extra fine portamento
};

/**
 * Convert effect string to XM effect type and parameter
 *
 * @param effectStr Effect string ("A05", "E31", null)
 * @returns [effTyp, eff] tuple (e.g., [10, 0x05])
 */
export function effectStringToXM(effectStr: string | null): [number, number] {
  if (!effectStr || effectStr === '...' || effectStr === '000') {
    return [0, 0]; // No effect
  }

  // Parse effect string like "A05" or "E31"
  const match = effectStr.match(/^([0-9A-Z])([0-9A-F]{2})$/i);
  if (!match) {
    console.warn(`Invalid effect format: ${effectStr}`);
    return [0, 0];
  }

  const [, typeChar, paramHex] = match;
  const effTyp = EFFECT_TYPE_MAP[typeChar.toUpperCase()] ?? 0;
  const eff = parseInt(paramHex, 16);

  return [effTyp, eff];
}

// Pre-computed hex strings for effect parameters (avoids toString+toUpperCase+padStart per call)
const HEX_BYTE: string[] = new Array(256);
for (let i = 0; i < 256; i++) {
  HEX_BYTE[i] = i.toString(16).toUpperCase().padStart(2, '0');
}

/**
 * Convert XM effect type and parameter to effect string
 *
 * @param effTyp Effect type (0-35)
 * @param eff Effect parameter (0x00-0xFF)
 * @returns Effect string ("A05", "E31", "...")
 */
export function xmEffectToString(effTyp: number, eff: number): string {
  if (effTyp === 0 && eff === 0) {
    return '...'; // No effect
  }

  // Symphonie DSP effects: effTyp 0x50-0x54 → type letter + value
  if (effTyp >= 0x50 && effTyp <= 0x54) {
    const DSP_CHARS = ['D', 'E', 'C', 'L', 'X'];
    return `${DSP_CHARS[effTyp - 0x50] ?? 'D'}${HEX_BYTE[eff] ?? '00'}`;
  }

  // OPL native effects: 0x30-0x3F → display with ~ prefix
  // 0x30=feedback, 0x31=carrier vol, 0x32=mod vol, 0x33=inst vol
  if (effTyp >= 0x30 && effTyp <= 0x3F) {
    const OPL_CHARS = ['F', 'C', 'M', 'V']; // Feedback, Carrier, Modulator, Volume
    const ch = OPL_CHARS[effTyp - 0x30] ?? '?';
    return `~${ch}${(eff & 0xF).toString(16).toUpperCase()}`;
  }

  // Dub effect commands (36-40) → display as Zxx. Range owned by moveTable so
  // declaring a new slot pair cannot leave this path behind again.
  if (isDubEffectTypeForDisplay(effTyp)) {
    return `Z${HEX_BYTE[eff] ?? '00'}`;
  }

  // SunTronic private control effects (reserved block 0x40..0x4F).
  const sun = sunEffectToString(effTyp, eff);
  if (sun !== null) return sun;

  // SNX (Sonix Music Driver) private control effects (reserved block 0x60..0x62).
  const snx = sonixEffectToString(effTyp, eff);
  if (snx !== null) return snx;

  // Sound Player private control effects (reserved block 0x63..0x69).
  const spl = soundPlayerEffectToString(effTyp, eff);
  if (spl !== null) return spl;

  // Fred Editor private control effects (reserved block 0x70..0x73).
  const fred = fredEffectToString(effTyp, eff);
  if (fred !== null) return fred;

  // Sound Master private control effects (reserved block 0x74..0x78).
  const sm = soundMasterEffectToString(effTyp, eff);
  if (sm !== null) return sm;

  // Actionamics private control effects (reserved block 0xA0..0xAF).
  const ast = actionamicsEffectToString(effTyp, eff);
  if (ast !== null) return ast;

  // Activision Pro private operations (reserved block 0xB0..0xB9).
  const avp = activisionProEffectToString(effTyp, eff);
  if (avp !== null) return avp;

  // David Whittaker track commands (reserved block 0xC0..0xD4).
  const dw = davidWhittakerEffectToString(effTyp, eff);
  if (dw !== null) return dw;

  // Jesper Olsen set-words (reserved block 0x80..0x8E).
  const qst = quartetStEffectToString(effTyp, eff);
  if (qst !== null) return qst;
  const cmf = cmfEffectToString(effTyp, eff);
  if (cmf !== null) return cmf;
  // Own commands of AdPlug's module player (reserved block 0x800..0x81F).
  const adplug = adplugEffectToString(effTyp, eff);
  if (adplug !== null) return adplug;
  const jo = jesperOlsenEffectToString(effTyp, eff);
  if (jo !== null) return jo;

  // Tony Williams stream commands (reserved block 0x90..0x9F).
  const tw = tonyWilliamsEffectToString(effTyp, eff);
  if (tw !== null) return tw;

  // Dave Lowe volume-envelope command (reserved id 0x400).
  const dl = daveLoweEffectToString(effTyp, eff);
  if (dl !== null) return dl;

  // SynTracker command letters (reserved block 0x600..0x6FF).
  const stk = synTrackerEffectToString(effTyp, eff);
  if (stk !== null) return stk;

  // 8 Voices command letters (reserved block 0x700..0x7FF).
  const v8 = voices8EffectToString(effTyp, eff);
  if (v8 !== null) return v8;

  // JayTrax row scripts (reserved block 0x100..).
  const jx = jxsEffectToString(effTyp, eff);
  if (jx !== null) return jx;

  // Ben Daglish track and position-list commands (reserved block 0xD8..0xEC).
  const bd = benDaglishEffectToString(effTyp, eff);
  if (bd !== null) return bd;

  // Sound Factory stream commands (reserved block 0x300..0x322).
  const sf = soundFactoryEffectToString(effTyp, eff);
  if (sf !== null) return sf;

  // Rob Hubbard stream commands (reserved block 0xED..0xF2).
  const rh = robHubbardEffectToString(effTyp, eff);
  if (rh !== null) return rh;

  // Future Player stream commands (reserved block 0xF3..0xFA).
  const fp = futurePlayerEffectToString(effTyp, eff);
  if (fp !== null) return fp;

  // Music Assembler track and position commands (reserved block 0xFB..0xFE).
  const ma = musicAssemblerEffectToString(effTyp, eff);
  if (ma !== null) return ma;

  // Beathoven Synthesizer stream commands (reserved block 0x500..0x503).
  const bth = beathovenEffectToString(effTyp, eff);
  if (bth !== null) return bth;

  // Riff Raff / Howie Davies stream commands (reserved blocks 0x510..0x517, 0x520..0x521).
  const cs = commandStreamEffectToString(effTyp, eff);
  if (cs !== null) return cs;

  // As the pattern renderers draw it: 0-9 and A-Z, '?' for a type no table knows.
  const typeChar = effTyp >= 0 && effTyp < 36 ? effTyp.toString(36).toUpperCase() : '?';
  return `${typeChar}${HEX_BYTE[eff] ?? '00'}`;
}

/**
 * Format instrument number for display
 *
 * @param instrument Instrument number (0-128, where 0 = no instrument)
 * @param format Display format ('hex' | 'decimal')
 * @returns Formatted string ("00", "0C", "128", etc.)
 */
export function formatInstrument(instrument: number, format: 'hex' | 'decimal' = 'hex'): string {
  if (instrument === 0) {
    return '..'; // No instrument
  }

  if (format === 'hex') {
    return HEX_BYTE[instrument] ?? instrument.toString(16).toUpperCase().padStart(2, '0');
  } else {
    return instrument.toString(10).padStart(2, '0');
  }
}

/**
 * Parse instrument from string input
 *
 * @param input String input (hex or decimal)
 * @returns Instrument number (0-128)
 */
export function parseInstrument(input: string): number {
  if (input === '..' || input === '') {
    return 0;
  }

  // Try hex first (0-9A-F)
  if (/^[0-9A-F]{1,2}$/i.test(input)) {
    const value = parseInt(input, 16);
    return Math.min(128, Math.max(0, value));
  }

  // Try decimal
  const value = parseInt(input, 10);
  if (isNaN(value)) {
    return 0;
  }

  return Math.min(128, Math.max(0, value));
}

/**
 * Format volume column for display
 *
 * @param volume Volume column value (0x00-0xFF)
 * @returns Formatted string ("40", "v↓5", "p←3", etc.)
 */
export function formatVolumeColumn(volume: number): string {
  if (volume < 0x10) {
    return '..'; // Nothing
  }

  if (volume >= 0x10 && volume <= 0x50) {
    // Set volume 0-64
    const vol = volume - 0x10;
    return vol.toString(16).toUpperCase().padStart(2, '0');
  }

  const effectType = (volume >> 4) & 0x0F;
  const param = volume & 0x0F;

  const volumeEffectSymbols: Record<number, string> = {
    0x6: 'v↓', // Volume slide down
    0x7: 'v↑', // Volume slide up
    0x8: 'f↓', // Fine volume down
    0x9: 'f↑', // Fine volume up
    0xA: 'vs', // Set vibrato speed
    0xB: 'vb', // Vibrato
    0xC: 'p=', // Set panning
    0xD: 'p←', // Pan slide left
    0xE: 'p→', // Pan slide right
    0xF: 'tp', // Tone portamento
  };

  const symbol = volumeEffectSymbols[effectType];
  if (symbol) {
    return symbol + param.toString(16).toUpperCase();
  }

  return '..';
}

/**
 * Convert Amiga period to XM note number
 * Used for accurate MOD import
 *
 * @param period Amiga period (28-1712)
 * @param finetune Finetune value (-8 to +7)
 * @returns XM note number (1-96)
 */
export function periodToXMNote(period: number, finetune: number = 0): number {
  void finetune;
  // One table, ProTracker naming: src/lib/amiga/periodNotes.ts.
  const note = amigaPeriodToNote(period);
  return note === 0 ? 0 : Math.min(96, Math.max(1, note));
}

/**
 * Convert XM note to Amiga period
 * Used for accurate MOD export
 *
 * @param xmNote XM note number (1-96)
 * @param finetune Finetune value (-8 to +7)
 * @returns Amiga period (113-856)
 */
export function xmNoteToPeriod(xmNote: number, finetune: number = 0): number {
  if (xmNote === 0 || xmNote === 97) return 0; // No note or note off
  // One table, ProTracker naming (src/lib/amiga/periodNotes.ts); notes above
  // its range clamp to its shortest period, as the formula here used to.
  if (xmNote > AMIGA_PERIODS.length) return AMIGA_PERIODS[AMIGA_PERIODS.length - 1];
  return amigaNoteToPeriod(xmNote, finetune);
}

// Pre-computed XM note → Tone.js note string lookup (avoids string alloc + replace per call)
// Index 0 = null (no note), 1-96 = note strings, 97 = null (note off)
const TONE_NOTE_LOOKUP: (string | null)[] = new Array(98).fill(null);
for (let i = 1; i <= 96; i++) {
  const noteIndex = i - 1;
  const octave = Math.floor(noteIndex / 12);
  const semitone = noteIndex % 12;
  TONE_NOTE_LOOKUP[i] = `${NOTE_NAMES[semitone].replace('-', '')}${octave}`;
}

/**
 * Convert XM note number to Tone.js note format
 *
 * @param xmNote XM note number (0 = empty, 1-96 = notes, 97 = note off)
 * @returns Tone.js note string ("C4", "D#5", etc.) or null
 */
export function xmNoteToToneJS(xmNote: number): string | null {
  if (isLowOctaveNote(xmNote)) return `${NOTE_NAMES[xmNote + 12].replace('-', '')}-1`;
  if (xmNote < 1 || xmNote > 96) return null;
  return TONE_NOTE_LOOKUP[xmNote];
}

/**
 * Convert XM note number to MIDI note number
 *
 * @param xmNote XM note number (0 = empty, 1-96 = notes, 97 = note off)
 * @returns MIDI note number (12-107) or null for empty/note-off
 */
export function xmNoteToMidi(xmNote: number): number | null {
  if (xmNote === 0 || xmNote === 97) {
    return null; // Empty or note off
  }

  // XM note 1 = C-0 = MIDI note 12, XM note 49 = C-4 = MIDI 60 (middle C);
  // the octave below C-0 (-12..-1) is MIDI 0..11.
  const midi = noteValueToMidi(xmNote);
  if (midi === null) console.warn(`Invalid XM note: ${xmNote}`);
  return midi;
}

/**
 * Convert MIDI note number to XM note number
 *
 * @param midiNote MIDI note number (0-127)
 * @returns stored note value: MIDI 0..11 = the octave below C-0 (-12..-1), 12..107 = 1..96 (clamped above)
 */
export function midiToXMNote(midiNote: number): number {
  return midiToNoteValue(Math.max(0, Math.min(107, Math.round(midiNote))));
}
