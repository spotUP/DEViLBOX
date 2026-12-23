/**
 * TMEParser.ts — The Musical Enlightenment (TME) Amiga music format native parser
 *
 * TME is an Amiga music format created by N.J. Luuring jr (1989-90),
 * adapted by Wanted Team for EaglePlayer / DeliTracker compatibility.
 * Files are typically named with a "TME." prefix (e.g. "TME.SomeSong").
 *
 * Detection (from DTP_Check2 in TME_v3.s):
 *   1. File must be >= 7000 bytes
 *   2. buf[0] must equal 0 (first byte is zero)
 *   3. At least one of the following structural patterns must match:
 *      Pattern 1: u32BE(0x3C) == 0x0000050F  AND  u32BE(0x40) == 0x0000050F
 *      Pattern 2: u32BE(0x1284) == 0x00040B11 AND u32BE(0x1188) == 0x181E2329
 *                 AND u32BE(0x128C) == 0x2F363C41
 *   (The 7000-byte minimum implies the file is always large enough for pattern 2
 *   checks at offset 0x1290 = 4752, so both patterns are checked unconditionally.)
 *
 * Metadata extraction (from DTP_InitPlayer in TME_v3.s):
 *   Subsongs: up to 16 records of 4 bytes at offset 4 (first position, end position, speed, voice mask);
 *   a record that starts 0, 0 ends the list (musicalenlightenment.c parse_songs).
 *
 * Single-file format: player code + music data in one binary.
 * Actual audio playback is delegated to UADE.
 *
 * Grid cells hold the typed note and instrument; the position transposes are play-time (`playTranspose`,
 * `playInstrumentTranspose`), docs/FORMAT_TYPED_NOTE_GRID.md.
 *
 * Reference: third-party/uade-3.05/amigasrc/players/wanted_team/TME/src/TME_v3.s
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import { decodeTmeCell, encodeTmeCell, tmeFieldPatches, tmeStoredNote, TME_STEP_SIZE } from '@/engine/uade/encoders/TMEEncoder';

// ── Constants ─────────────────────────────────────────────────────────────

/** Minimum file size required by DTP_Check2. */
const MIN_FILE_SIZE = 7000;

/** Layout (third-party/nuade/players/musicalenlightenment/musicalenlightenment.c): 32 instrument records of 128 bytes. */
const INSTRUMENT_COUNT = 32;
const INSTRUMENTS_OFFSET = 0x44;
const INSTRUMENT_SIZE = 0x80;
/** The instrument name: a NUL-terminated string in the record at +0x18 (32 bytes). */
const INSTRUMENT_NAME_AT = 0x18;
const POSITION_COUNT_OFFSET = 0x1a84;
const STEP_COUNT_OFFSET = 0x1a86;
const POSITIONS_OFFSET = 0x1aaa;
const VOICES = 4;
const POSITION_SIZE = VOICES * 3;
const ROWS = 32;
const COMMAND_LIST_COUNT = 256;
const COMMAND_SIZE = 4;
const TRACK_SIZE = ROWS * TME_STEP_SIZE;
const FLAG_ABSOLUTE_NOTE = 0x04;
const FLAG_ABSOLUTE_INSTRUMENT = 0x08;

/** The player's period table: three octaves (musicalenlightenment.c k_periods, without the three words behind it). */
const PERIOD_COUNT = 36;
/** The grid note of note byte 1. */
const LOWEST_NOTE = 13;

/** Maximum subsong count (slots 0-15 → max 16 subsongs). */
const MAX_SUBSONGS = 16;

// ── Binary helpers ─────────────────────────────────────────────────────────

function u16BE(buf: Uint8Array, off: number): number {
  return (buf[off] << 8) | buf[off + 1];
}

function u32BE(buf: Uint8Array, off: number): number {
  return (
    ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0
  );
}

// ── Format detection ───────────────────────────────────────────────────────

/**
 * Return true if the buffer is a The Musical Enlightenment (TME) module.
 *
 * Detection mirrors DTP_Check2 from TME_v3.s:
 *   - File length >= 7000 bytes
 *   - First byte is 0x00
 *   - Structural magic matches Pattern 1 or Pattern 2
 */
export function isTMEFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  if (buf.length < MIN_FILE_SIZE) return false;
  if (buf[0] !== 0x00) return false;

  // Pattern 1: u32BE(0x3C) == 0x0000050F AND u32BE(0x40) == 0x0000050F
  const pattern1 =
    u32BE(buf, 0x3c) === 0x0000050f &&
    u32BE(buf, 0x40) === 0x0000050f;

  if (pattern1) return true;

  // Pattern 2: u32BE(0x1284) == 0x00040B11 AND u32BE(0x1188) == 0x181E2329
  //            AND u32BE(0x128C) == 0x2F363C41
  // (0x1290 = 4752 < 7000, so these offsets are always in bounds)
  const pattern2 =
    u32BE(buf, 0x1284) === 0x00040b11 &&
    u32BE(buf, 0x1188) === 0x181e2329 &&
    u32BE(buf, 0x128c) === 0x2f363c41;

  return pattern2;
}

// ── Main parser ─────────────────────────────────────────────────────────────

/** The samples follow the steps and the 256 command lists, each of which ends with a command whose first byte is 0. */
function sampleBase(buf: Uint8Array): number {
  let at = POSITIONS_OFFSET + u16BE(buf, POSITION_COUNT_OFFSET) * POSITION_SIZE + u16BE(buf, STEP_COUNT_OFFSET) * TME_STEP_SIZE;
  for (let list = 0; list < COMMAND_LIST_COUNT; list++) {
    while (at < buf.length && buf[at] !== 0) at += COMMAND_SIZE;
    at += COMMAND_SIZE;
  }
  return at;
}

/**
 * The instruments as the player reads them (musicalenlightenment.c parse_instruments, tme_instrument_pcm): a record
 * without a name has no sample. A named one whose sample the file does not hold keeps its name in an empty slot.
 */
function readInstruments(buf: Uint8Array): InstrumentConfig[] {
  const out: InstrumentConfig[] = [];
  let at = sampleBase(buf);
  for (let i = 0; i < INSTRUMENT_COUNT; i++) {
    const rec = INSTRUMENTS_OFFSET + i * INSTRUMENT_SIZE;
    if (buf[rec + INSTRUMENT_NAME_AT] === 0) continue;
    let name = '';
    for (let j = 0; j < 32 && buf[rec + INSTRUMENT_NAME_AT + j] !== 0; j++) {
      const c = buf[rec + INSTRUMENT_NAME_AT + j];
      if (c >= 0x20 && c < 0x7f) name += String.fromCharCode(c);
    }
    const bytes = Math.min((u16BE(buf, rec + 0x0a) || 0x10000) * 2, buf.length - at); // a length of 0 plays 65536 words
    if (bytes <= 0) {
      out.push({ id: i + 1, name, type: 'synth', synthType: 'Synth', effects: [], volume: 0, pan: 0 } as InstrumentConfig);
      continue;
    }
    const loopStart = u32BE(buf, rec + 0x0c) * 2;
    const loopWords = u16BE(buf, rec + 0x12);
    const loops = loopWords > 1 && loopStart < bytes;
    const start = at & ~1; // Paula reads from an even address
    out.push(createSamplerInstrument(i + 1, name, buf.subarray(start, start + bytes), Math.min(buf[rec + 0x38], 64),
      AMIGA_RATE_AT_C2, loops ? loopStart : 0, loops ? Math.min(loopStart + loopWords * 2, bytes) : 0));
    at += u32BE(buf, rec + 4);
  }
  return out;
}

/**
 * Parse a TME module file into a TrackerSong.
 *
 * Extracts the subsong count from the binary header, the instruments and the
 * grid. Actual audio playback is always delegated to UADE.
 *
 * @param buffer   Raw file bytes (ArrayBuffer)
 * @param filename Original filename (used to derive the module name)
 */
export function parseTMEFile(buffer: ArrayBuffer, filename: string): TrackerSong {
  const buf = new Uint8Array(buffer);

  if (!isTMEFormat(buf)) {
    throw new Error('Not a TME module');
  }

  // ── Module name from filename ─────────────────────────────────────────────

  const baseName = filename.split('/').pop() ?? filename;
  // Strip "TME." prefix (case-insensitive) or ".tme" extension
  const moduleName =
    baseName.replace(/^tme\./i, '').replace(/\.tme$/i, '') || baseName;

  // ── Metadata extraction ───────────────────────────────────────────────────

  let subsongCount = 0;
  while (subsongCount < MAX_SUBSONGS && (buf[4 + subsongCount * 4] !== 0 || buf[5 + subsongCount * 4] !== 0)) subsongCount++;

  const instruments = readInstruments(buf);

  // ── Grid: one pattern per position, four voices of the position's tracks (32 rows) ──

  const positionCount = Math.min(u16BE(buf, POSITION_COUNT_OFFSET), Math.floor((buf.length - POSITIONS_OFFSET) / POSITION_SIZE));
  const stepsOffset = POSITIONS_OFFSET + u16BE(buf, POSITION_COUNT_OFFSET) * POSITION_SIZE;
  const stepCount = u16BE(buf, STEP_COUNT_OFFSET);
  const trackOf = (pos: number, ch: number) => buf[POSITIONS_OFFSET + pos * POSITION_SIZE + ch * 3];
  const stepAt = (pos: number, row: number, ch: number): number => {
    const off = stepsOffset + trackOf(pos, ch) * TRACK_SIZE + row * TME_STEP_SIZE;
    return off + TME_STEP_SIZE <= buf.length && off + TME_STEP_SIZE <= stepsOffset + stepCount * TME_STEP_SIZE ? off : -1;
  };
  // Typed-note grid (docs/FORMAT_TYPED_NOTE_GRID.md): the cell holds the step's own note and instrument. The player
  // (musicalenlightenment.c) adds the position's note transpose and the track's instrument transpose (mod 32) at play
  // time, unless the step is absolute; the layout reports both, the cell never carries them.
  const positionByte = (pattern: number, channel: number, i: number): number =>
    (buf[POSITIONS_OFFSET + pattern * POSITION_SIZE + channel * 3 + i] << 24) >> 24;
  const playTranspose = (pattern: number, row: number, channel: number): number => {
    const off = stepAt(pattern, row, channel);
    if (off < 0 || tmeStoredNote(buf[off]) === 97 || buf[off + 4] & FLAG_ABSOLUTE_NOTE) return 0;
    return positionByte(pattern, channel, 2);
  };
  const playInstrumentTranspose = (pattern: number, row: number, channel: number): number => {
    const off = stepAt(pattern, row, channel);
    return off < 0 || buf[off + 4] & FLAG_ABSOLUTE_INSTRUMENT ? 0 : positionByte(pattern, channel, 1);
  };

  /** Why the player cannot play this step at a position it is on (it reads past the period table or has no sample), or null. */
  const stepRefusal = (step: Uint8Array, was: Uint8Array, off: number): string | null => {
    const note = step[0] & 0x7f;
    if (note === 0 || tmeStoredNote(step[0]) === 97) return null;
    if (step[0] === was[0] && step[1] === was[1]) return null;
    for (let pos = 0; pos < positionCount; pos++) for (let ch = 0; ch < VOICES; ch++) {
      const row = (off - stepAt(pos, 0, ch)) / TME_STEP_SIZE;
      if (row < 0 || row >= ROWS) continue; // another track
      const index = ((note + (step[4] & FLAG_ABSOLUTE_NOTE ? 0 : positionByte(pos, ch, 2))) & 0xff) - 1;
      if (index < 0 || index >= PERIOD_COUNT) return `with the transpose of position ${pos} this note is outside the player's three octaves`;
      if (step[0] & 0x80) continue; // tied: the playing instrument goes on
      if (step[1] === 0) {
        if (!instrumentBefore(pos, row, ch)) return 'no instrument plays on this voice yet; type the note with an instrument';
        continue;
      }
      const played = (step[1] - 1 + (step[4] & FLAG_ABSOLUTE_INSTRUMENT ? 0 : positionByte(pos, ch, 1))) & (INSTRUMENT_COUNT - 1);
      if (buf[INSTRUMENTS_OFFSET + played * INSTRUMENT_SIZE + INSTRUMENT_NAME_AT] === 0) return `position ${pos} plays this as instrument ${played + 1}, which has no sample`;
    }
    return null;
  };
  /** Whether a step before this one, from the start of the subsong the position is in, gives the voice an instrument. */
  const instrumentBefore = (pos: number, row: number, ch: number): boolean => {
    let start = 0;
    for (let i = 0; i < subsongCount; i++) if (buf[4 + i * 4] <= pos && pos < buf[5 + i * 4]) start = Math.max(start, buf[4 + i * 4]);
    for (let at = pos * ROWS + row - 1; at >= start * ROWS; at--) {
      const off = stepAt(Math.floor(at / ROWS), at % ROWS, ch);
      if (off >= 0 && buf[off + 1] !== 0 && buf[off] !== 0 && buf[off] < 0x7e) return true;
    }
    return false;
  };

  const empty = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  const patterns: Pattern[] = Array.from({ length: positionCount }, (_, pos) => ({
    id: `pattern-${pos}`,
    name: `Position ${pos}`,
    length: ROWS,
    channels: Array.from({ length: VOICES }, (_, ch) => ({
      id: `channel-${ch}`,
      name: `Channel ${ch + 1}`,
      muted: false,
      solo: false,
      collapsed: false,
      volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50,
      instrumentId: null,
      color: null,
      rows: Array.from({ length: ROWS }, (_, row) => {
        const off = stepAt(pos, row, ch);
        if (off < 0) return { ...empty };
        return decodeTmeCell(buf.subarray(off, off + TME_STEP_SIZE));
      }),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const,
      sourceFile: filename,
      importedAt: new Date().toISOString(),
      originalChannelCount: VOICES,
      originalPatternCount: positionCount,
      originalInstrumentCount: INSTRUMENT_COUNT,
    },
  })) as Pattern[];

  const layout: UADEPatternLayout = {
    formatId: 'tme',
    patternDataFileOffset: stepsOffset,
    bytesPerCell: TME_STEP_SIZE,
    rowsPerPattern: ROWS,
    numChannels: VOICES,
    numPatterns: positionCount,
    moduleSize: buf.length,
    encodeCell: encodeTmeCell,
    decodeCell: decodeTmeCell,
    getCellFileOffset: stepAt,
    propagateSharedCells: true,
    playTranspose,
    playInstrumentTranspose,
    effectPatches: (pattern, row, channel, cell) => {
      const off = stepAt(pattern, row, channel);
      if (off < 0) return { patches: [], noteUnchanged: false };
      const step = buf.subarray(off, off + TME_STEP_SIZE);
      const fields = tmeFieldPatches(step, cell, cell.instrument ?? 0);
      // Below C-1 there is no note byte: the encoder would wrap it into another note.
      if (cell.note !== 0 && cell.note !== tmeStoredNote(step[0]) && cell.note < LOWEST_NOTE) {
        return { patches: [], noteUnchanged: true, refusal: 'the lowest note of this format is C-1' };
      }
      // The note byte goes in here too (the generic encode would write the carrier over the field patches).
      const nb = encodeTmeCell({ ...cell, period: decodeTmeCell(step).period })[0];
      if (nb !== step[0]) fields.set(0, nb);
      const next = step.slice();
      for (const [i, v] of fields) next[i] = v;
      const refusal = stepRefusal(next, step, off);
      if (refusal) return { patches: [], noteUnchanged: true, refusal };
      return { patches: [...fields].map(([i, v]) => [off + i, v] as [number, number]), noteUnchanged: true };
    },
  };

  const nameParts: string[] = [`${moduleName} [TME]`];
  if (subsongCount > 1) nameParts.push(`(${subsongCount} subsongs)`);

  return {
    name: nameParts.join(' '),
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: patterns.map((_, i) => i),
    songLength: patterns.length,
    restartPosition: 0,
    numChannels: VOICES,
    initialSpeed: buf[6] + 1, // the player counts the speed byte down to 0 (play_row)
    initialBPM: 125,
    linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: layout,
  };
}
