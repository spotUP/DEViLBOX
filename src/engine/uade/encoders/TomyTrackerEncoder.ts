/**
 * TomyTrackerEncoder.ts — Tomy Tracker cell codec (chip-RAM / file layout).
 *
 * Tomy Tracker patterns are 1024-byte blocks (64 rows x 4 channels x 4 bytes/cell) starting
 * at file offset 704. Each 4-byte cell (from CONVERTNOTE in Tomy Tracker_v2.asm):
 *   byte0 = command << 2   (0..13; the player refuses a module with any other value). The commands are the format's own
 *                            numbers, shown as the grid effect that does the same (shownEffect below).
 *   byte1 = command arg    (effect value)
 *   byte2 = sample * 7      (instrument; ASM does `divu #7` to recover the sample)
 *   byte3 = note * 2        (0 = no note; else a BYTE offset into the word Periods table:
 *                            `MOVE.W $36(A0,D2.W),D1` with D2 = byte3, so byte3 2 = Periods[1]
 *                            = 856 = C-1, byte3 72 = Periods[36] = 113 = B-3)
 *
 * The grid note is ProTracker naming (src/lib/amiga/periodNotes.ts): byte3/2 + 12, so byte3 2
 * is note 13 (C-1). Reading byte3 itself as the note doubled every interval and drew a tune
 * the player never plays.
 *
 * An edit is written over the stored bytes: a field the grid still shows keeps them, so the two numbers of the tone portamento,
 * the filter argument's unused bits and a command the player does nothing with (9) survive.
 *
 * Reference: third-party/uade-3.05/amigasrc/players/wanted_team/TomyTracker/src/Tomy Tracker_v2.asm
 */
import type { TrackerCell } from '@/types';
import { PSA_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';

export const TOMY_BYTES_PER_CELL = 4;

/** Grid note of Periods[1] (856, C-1) minus one: grid note = byte3 / 2 + TOMY_NOTE_BASE. */
const TOMY_NOTE_BASE = 12;

const TOMY_NOTES = 36;
const TOMY_INSTRUMENTS = 31;
const NOTE_OFF = 97;
/** The player's arpeggio table holds 32 ticks: it refuses a song with an arpeggio anywhere and a longer row anywhere. */
const LONGEST_ROW = 32;
/** Grid effects. */
const [ARPEGGIO, UP, DOWN, TONE_PORTA, VIBRATO, VIBRATO_VOLUME, VOLUME_SLIDE, SET_VOLUME, BREAK, EXTENDED, SPEED] = [0, 1, 2, 3, 4, 6, 0xa, 0xc, 0xd, 0xe, 0xf];
/** Tomy commands (TmyEffect in third-party/nuade/include/nuade/players/tomytracker.h); 0 and 9 do nothing. */
const CMD = { tonePorta: 1, tonePorta2: 2, up: 3, down: 4, vibrato: 5, vibratoVolume: 6, volumeSlide: 7, arpeggio: 8, setVolume: 10, break: 11, filter: 12, speed: 13 } as const;
const FILTER_OFF = 2; // the argument is written to $BFE001, where bit 1 switches the filter off

/** The effect columns of a stored command; [0, 0] for one the player does nothing with. */
function shownEffect(command: number, arg: number): [number, number] {
  switch (command) {
    case CMD.tonePorta: case CMD.tonePorta2: return [TONE_PORTA, arg];
    case CMD.up: return [UP, arg];
    case CMD.down: return [DOWN, arg];
    case CMD.vibrato: return [VIBRATO, arg];
    case CMD.vibratoVolume: return [VIBRATO_VOLUME, arg];
    case CMD.volumeSlide: return [VOLUME_SLIDE, arg];
    case CMD.arpeggio: return [ARPEGGIO, arg];
    case CMD.setVolume: return [SET_VOLUME, arg];
    case CMD.break: return [BREAK, 0]; // the argument is not read
    case CMD.filter: return [EXTENDED, arg & FILTER_OFF ? 1 : 0];
    case CMD.speed: return [arg < 0x20 ? SPEED : PSA_FX.speed, arg];
    default: return [0, 0];
  }
}

/** The command and argument of a grid effect, or why there are none. */
function storedEffect(effTyp: number, eff: number): [number, number] | string {
  switch (effTyp) {
    case ARPEGGIO: return eff ? [CMD.arpeggio, eff] : [0, 0];
    case UP: return [CMD.up, eff];
    case DOWN: return [CMD.down, eff];
    case TONE_PORTA: return [CMD.tonePorta, eff];
    case VIBRATO: return [CMD.vibrato, eff];
    case VIBRATO_VOLUME: return [CMD.vibratoVolume, eff];
    case VOLUME_SLIDE: return eff >> 4 && eff & 15 ? 'a volume slide goes up (Ax0) or down (A0x), not both' : [CMD.volumeSlide, eff];
    case SET_VOLUME: return eff > 0x40 ? 'the highest volume is C40' : [CMD.setVolume, eff];
    case BREAK: return eff ? 'a pattern break always goes to row 0 in this format (D00)' : [CMD.break, 0];
    case EXTENDED: return eff > 1 ? 'this format has the filter only (E00 on, E01 off)' : [CMD.filter, eff ? FILTER_OFF : 0];
    // F00 is what the column holds while F06 is typed: the shortest row.
    case SPEED: return eff > 0x1f ? 'this format has no tempo, only a speed (F01 to F1F)' : [CMD.speed, Math.max(eff, 1)];
    case PSA_FX.speed: return eff > LONGEST_ROW ? `a row lasts at most ${LONGEST_ROW} ticks` : [CMD.speed, Math.max(eff, 1)];
    default: return 'this format has the effects 0, 1, 2, 3, 4, 6, A, C, D, E and F only';
  }
}

/** Decode one 4-byte Tomy cell into a TrackerCell. */
export function decodeTomyCell(bytes: Uint8Array): TrackerCell {
  const b3 = bytes[3] ?? 0;
  const [effTyp, eff] = shownEffect((bytes[0] ?? 0) >> 2, bytes[1] ?? 0);
  return {
    note: b3 ? (b3 >> 1) + TOMY_NOTE_BASE : 0,
    instrument: Math.floor((bytes[2] ?? 0) / 7),
    volume: 0,
    effTyp,
    eff,
    effTyp2: 0,
    eff2: 0,
  };
}

const playable = (note: number): boolean => note === 0 || (note > TOMY_NOTE_BASE && note <= TOMY_NOTE_BASE + TOMY_NOTES);

/** The four bytes of `cell`, written over `stored`. A field the format has no value for keeps its bytes (tomyCellRefusal names it). */
export function encodeTomyCell(cell: TrackerCell, stored: Uint8Array = new Uint8Array(TOMY_BYTES_PER_CELL)): Uint8Array {
  const out = stored.slice(0, TOMY_BYTES_PER_CELL);
  const was = decodeTomyCell(stored);
  if (cell.effTyp !== was.effTyp || cell.eff !== was.eff) {
    const effect = storedEffect(cell.effTyp, cell.eff);
    if (typeof effect !== 'string') {
      // Both tone portamento numbers do the same: a new speed keeps the one that is there.
      if (cell.effTyp !== TONE_PORTA || was.effTyp !== TONE_PORTA) out[0] = effect[0] << 2;
      out[1] = effect[1];
    }
  }
  if (cell.instrument !== was.instrument && cell.instrument <= TOMY_INSTRUMENTS) out[2] = cell.instrument * 7;
  if (cell.note !== was.note && playable(cell.note)) out[3] = cell.note ? (cell.note - TOMY_NOTE_BASE) * 2 : 0;
  return out;
}

// What the player reads before it plays a module (tmy_probe in third-party/nuade/players/tomytracker/tomytracker.c).
const [INSTRUMENT_TABLE, INSTRUMENT_SIZE, RESTART, ORDER_COUNT, ORDERS, PATTERNS] = [8, 14, 0x1ba, 0x1bc, 0x1c0, 0x2c0];
const [MODULE_ADDRESS, CHIP_MEMORY] = [0x10000, 0x200000];

/**
 * Why the player refuses to play `module`, or null. It walks the whole song when it opens it, and one bad cell silences all of it.
 * Two laps: the second starts at the restart position with the instruments the first left behind.
 */
export function tomySongRefusal(module: Uint8Array): string | null {
  const dv = new DataView(module.buffer, module.byteOffset, module.byteLength);
  const samples = dv.getUint32(4), orders = dv.getUint16(ORDER_COUNT);
  const readable = (at: number): boolean => {
    const start = samples + dv.getUint32(at);
    return start <= module.length && MODULE_ADDRESS + start + (dv.getUint16(at + 4) || 0x10000) * 2 <= CHIP_MEMORY;
  };
  const instruments = [0, 0, 0, 0];
  let arpeggio = false, longRow = false;
  for (const first of [0, dv.getUint16(RESTART) - 1]) {
    for (let order = first; order < orders; order++) {
      const pattern = PATTERNS + dv.getUint16(ORDERS + order * 2);
      for (let row = 0, last = false; row < 64 && !last; row++) {
        for (let voice = 0; voice < 4; voice++) {
          const at = pattern + row * 16 + voice * TOMY_BYTES_PER_CELL;
          const command = module[at] >> 2;
          if (module[at + 2]) instruments[voice] = module[at + 2] / 7;
          const instrument = instruments[voice];
          if (module[at + 3] && command !== CMD.tonePorta && command !== CMD.tonePorta2) {
            if (!instrument) return `the first note of voice ${voice + 1} in the song needs an instrument number`;
            const record = INSTRUMENT_TABLE + (instrument - 1) * INSTRUMENT_SIZE;
            if (!readable(record + 2) || !readable(record + 8)) return `instrument ${instrument} has no sample in this song`;
          }
          arpeggio ||= command === CMD.arpeggio;
          longRow ||= command === CMD.speed && module[at + 1] > LONGEST_ROW;
          last ||= command === CMD.break;
        }
      }
    }
  }
  return arpeggio && longRow ? `a song with a row longer than ${LONGEST_ROW} ticks cannot have an arpeggio` : null;
}

/**
 * Why the format cannot store or play `cell` at `offset` of `module`, or null.
 * shortcut: the song check sees the module as loaded plus this one cell; pass the edited module when a layout gets the live grid.
 */
export function tomyCellRefusal(cell: TrackerCell, module: Uint8Array, offset: number): string | null {
  const stored = module.subarray(offset, offset + TOMY_BYTES_PER_CELL);
  const was = decodeTomyCell(stored);
  if (cell.volume || cell.effTyp2 || cell.eff2) return 'this format has one effect and no volume column: a volume is the effect Cxx';
  if (cell.note === NOTE_OFF) return 'this format has no note off: a volume of 0 (C00) silences the voice';
  if (cell.note !== was.note && !playable(cell.note)) return 'this format plays the notes C-1 to B-3';
  if (cell.instrument !== was.instrument && cell.instrument) {
    if (cell.instrument > TOMY_INSTRUMENTS) return `this format has the instruments 1 to ${TOMY_INSTRUMENTS}`;
    const length = INSTRUMENT_TABLE + (cell.instrument - 1) * INSTRUMENT_SIZE + 6;
    if (!module[length] && !module[length + 1]) return `instrument ${cell.instrument} has no sample in this song`;
  }
  if (cell.effTyp !== was.effTyp || cell.eff !== was.eff) {
    const effect = storedEffect(cell.effTyp, cell.eff);
    if (typeof effect === 'string') return effect;
  }
  const next = encodeTomyCell(cell, stored);
  if (next.every((v, i) => v === stored[i])) return null;
  const edited = module.slice();
  edited.set(next, offset);
  const why = tomySongRefusal(edited);
  return why && !tomySongRefusal(module) ? why : null;
}
