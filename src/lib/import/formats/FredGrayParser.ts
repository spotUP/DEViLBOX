/**
 * FredGrayParser.ts — Fred Gray detection and editable note grid.
 *
 * Detection (from eagleplayer.conf: FredGray  prefixes=gray):
 *   Magic: "FREDGRAY" (8 bytes) at byte offset 0x24 (36 decimal).
 *   Files are prefixed: gray.songname
 *
 * Grid: a Fred Gray module is a one-hunk executable whose track routines read one note byte per step from a table
 * (nuade fredgray.c track()). nuade's replayer walks the first subsong that plays (nw_fg_walk) and reports every table
 * byte it reads; each read is one cell, at the row of its tick. There is no editor (the notes are tables a compiled
 * driver reads, the track offsets are code operands), so docs/FORMAT_TYPED_NOTE_GRID.md does not apply: the cell shows
 * the note the byte plays, periodToGridNote of the Paula period the replayer sets for it (track offset, note mask and
 * song transpose applied; the walk reports it). The stored byte is that note minus the cell's shift (storeNote /
 * playedNote). Saving writes each edited cell's byte back in place, so an unedited save is the loaded file.
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { fredGrayWalk, type FgWalk } from '@/engine/nuade/nuadeFredGrayWalk';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { makeRowClock, modeStep, setNoteDelay } from './stepRowClock';

const MAGIC_OFFSET = 0x24; // 36
const MAGIC = 'FREDGRAY';
const MIN_FILE_SIZE = MAGIC_OFFSET + MAGIC.length; // 44

/**
 * Detect Fred Gray format.
 * Primary check: 8 bytes at offset 0x24 == "FREDGRAY".
 * Secondary check: prefix gray.* for files without the magic.
 */
export function isFredGrayFormat(
  buffer: ArrayBuffer | Uint8Array,
  filename?: string,
): boolean {
  const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  if (buf.length >= MIN_FILE_SIZE) {
    let match = true;
    for (let i = 0; i < MAGIC.length; i++) {
      if (buf[MAGIC_OFFSET + i] !== MAGIC.charCodeAt(i)) { match = false; break; }
    }
    if (match) return true;
  }

  // Prefix fallback
  if (!filename) return false;
  const base = (filename.split('/').pop() ?? filename).split('\\').pop()!.toLowerCase();
  return base.startsWith('gray.');
}

const ROWS = 64;
const MAX_SUBSONGS = 32;
const NOTE_OFF = 97;
const REST_BIT = 0x40;

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

/** The stored note of a byte (the replayer's note number before the track offset): 0 = no note, NOTE_OFF = a rest. */
function noteOfByte(byte: number, nibble: boolean, w: FgWalk): number {
  if (nibble) return byte & 0x0f;
  if (byte === 0) return 0;
  if (w.hasRest && (byte & REST_BIT)) return NOTE_OFF;
  return byte;
}

/** The stored byte for a typed note, over the stored byte; null when the byte has no room for it. */
function byteOfNote(note: number, stored: number, nibble: boolean, w: FgWalk): number | null {
  if (nibble) return note >= 0 && note <= 0x0f ? (stored & 0xf0) | note : null;
  if (note === 0) return 0;
  if (note === NOTE_OFF) return w.hasRest ? REST_BIT : null;
  if (note > 0xff || (w.hasRest && (note & REST_BIT))) return null;
  return note;
}

export async function parseFredGrayFile(buffer: ArrayBuffer, filename: string): Promise<TrackerSong | null> {
  const buf = new Uint8Array(buffer);
  if (!isFredGrayFormat(buf, filename)) throw new Error('Not a Fred Gray module');

  // The first subsong that reads notes (eco.gray subsong 0 is a stub that ends at once).
  let walk: FgWalk | null = null;
  for (let s = 0; s < MAX_SUBSONGS; s++) {
    const w = await fredGrayWalk(buf, s);
    if (!w) break;
    if (w.events.length > 0) { walk = w; break; }
  }
  if (!walk) return null;
  const w = walk;

  // Grid time equals audio time at ONE row speed: the most common step length (stepRowClock modeStep; a step is a tick
  // at which any voice reads a note byte). Each note sits on the row its tick falls in, with a note delay (EDx) of its
  // offset into the row; silence is empty rows. No Fxx: the playhead's tick follow ignores it. A voice's first read at
  // a tick is its cell.
  const ticks = [...new Set(w.events.map((e) => e.tick))].sort((a, b) => a - b);
  const first = ticks[0];
  const lastTick = ticks[ticks.length - 1] - first;
  const speed = modeStep(ticks.slice(1).map((t, i) => t - ticks[i]));
  const clock = makeRowClock([{ tick: 0, speed }]);
  const numChannels = Math.max(...w.events.map((e) => e.voice)) + 1;
  const numPatterns = Math.ceil(clock.rowsForTicks(lastTick + 1) / ROWS);
  // shift: grid note minus stored note at this cell (null when the replayer gives the note no period).
  const cells = new Map<number, { at: number; nibble: boolean; shift: number | null }>();
  const key = (pat: number, row: number, ch: number) => (pat * ROWS + row) * numChannels + ch;
  const patterns: Pattern[] = Array.from({ length: numPatterns }, (_, pat) => ({
    id: `pattern-${pat}`,
    name: `Pattern ${pat}`,
    length: ROWS,
    channels: Array.from({ length: numChannels }, (_, ch) => ({
      id: `channel-${ch}`,
      name: `Channel ${ch + 1}`,
      muted: false,
      solo: false,
      collapsed: false,
      volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50,
      instrumentId: null,
      color: null,
      rows: Array.from({ length: ROWS }, emptyCell),
    })),
  }));
  for (const e of w.events) {
    const { row: r, offset } = clock.tickToRow(e.tick - first);
    const pat = Math.floor(r / ROWS), row = r % ROWS;
    if (cells.has(key(pat, row, e.voice))) continue;
    const stored = noteOfByte(e.byte, e.nibble, w);
    const base = stored === NOTE_OFF ? 0 : stored;
    const heard = periodToGridNote(e.period);
    // shortcut: a pitch below the grid's lowest note (eco.gray voice 3 byte 2, one semitone under c_1) shows its stored
    // byte and stores it back as typed; upgrade when the grid grows a lower octave.
    const shift = heard !== 0 ? heard - base : base !== 0 ? 0 : null;
    cells.set(key(pat, row, e.voice), { at: e.at, nibble: e.nibble, shift });
    const cell = patterns[pat].channels[e.voice].rows[row];
    cell.note = stored === 0 || stored === NOTE_OFF || heard === 0 ? stored : heard;
    if (cell.note !== 0) setNoteDelay(cell, offset);
  }

  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^gray\./i, '').replace(/\.gray$/i, '') || baseName;
  const instruments: InstrumentConfig[] = [{
    id: 1, name: '', type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 64, pan: 0,
  } as InstrumentConfig];
  const cellAt = (pat: number, row: number, ch: number) => cells.get(key(pat, row, ch));
  const nibbleAt = new Set([...cells.values()].filter((c) => c.nibble).map((c) => c.at));

  return {
    name: `${moduleName} [Fred Gray]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions: patterns.map((_, i) => i),
    songLength: numPatterns,
    restartPosition: 0,
    numChannels,
    initialSpeed: speed,
    initialBPM: 125,
    linearPeriods: false,
    // The playhead counts the player's interrupts; the walk's ticks are the same interrupts (tick 0 = the first), so
    // row 0 plays at the walk tick of its first note read.
    uadePlayerTickGrid: true,
    uadePlayerFirstTick: first,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'fredGray',
      patternDataFileOffset: 0,
      bytesPerCell: 1,
      rowsPerPattern: ROWS,
      numChannels,
      numPatterns,
      moduleSize: buffer.byteLength,
      getCellFileOffset: (pat, row, ch) => cellAt(pat, row, ch)?.at ?? -1,
      encodeOverStored: true,
      // shortcut: a note the byte has no room for keeps the stored byte; upgrade when the exporter reports refused notes.
      encodeCell: (cell, stored, ch, pat, row) => {
        const s = stored?.[0] ?? 0;
        const nibble = ch !== undefined && pat !== undefined && row !== undefined ? cellAt(pat, row, ch)?.nibble ?? false : false;
        return Uint8Array.of(byteOfNote(cell.note ?? 0, s, nibble, w) ?? s);
      },
      // A nibble cell keeps its note in the low four bits; the chip RAM reader decodes by file offset.
      decodeCell: (bytes, at) => ({ ...emptyCell(), note: noteOfByte(bytes[0], at !== undefined && nibbleAt.has(at), w) }),
      // Grid note = stored note + the cell's shift; a note the byte has no room for is refused.
      storeNote: (pat, row, ch, gridNote) => {
        const c = cellAt(pat, row, ch);
        if (!c || c.shift === null) return null;
        const note = gridNote - c.shift;
        const max = c.nibble ? 0x0f : Math.min(0xff, w.noteMask);
        return note >= 1 && note <= max && !(!c.nibble && w.hasRest && (note & REST_BIT)) ? { note } : null;
      },
      playedNote: (pat, row, ch, stored) => {
        const c = cellAt(pat, row, ch);
        return c && c.shift !== null && (stored.note ?? 0) > 0 ? (stored.note ?? 0) + c.shift : null;
      },
      // A table byte is read at every step that replays it.
      propagateSharedCells: true,
    } satisfies UADEPatternLayout,
  };
}
