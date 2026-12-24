/**
 * XTrackerEncoder - the pattern stream of an X-Tracker module (.dmf, "DDMF"), read and written byte for byte.
 *
 * Layout from OpenMPT Load_dmf.cpp (ConvertDMFPattern) and the format document (Delusion Digital Music Format v4).
 * A pattern is one stream for all tracks: per row one global-track entry, then one entry per track. An entry is
 *   info, [counter if 0x80], [instrument if 0x40], [note if 0x20], [volume if 0x10],
 *   [instrument effect if 0x08], [note effect if 0x04], [volume effect if 0x02]    (each effect: command, parameter)
 * and a global entry is info, [counter if 0x80], [data if info & 0x3F]. After an entry with counter n its track has no
 * entry for n rows. A typed cell therefore changes the pattern's length, so the module is grown (UADEPatternLayout.growCell).
 */

import type { TrackerCell } from '@/types';

const COUNTER = 0x80;
const INSTRUMENT = 0x40;
const NOTE = 0x20;
const VOLUME = 0x10;
const EFFECTS = [0x08, 0x04, 0x02];

/** Raw note 255: note off. */
const RAW_NOTE_OFF = 255;
const GRID_NOTE_OFF = 97;
/** Grid note = raw note + 12: raw 1 (C-0) is OpenMPT note 25, and the grid is OpenMPT minus 12 (mapNote, OpenMPTConverter.ts). */
export const DMF_NOTE_OFFSET = 12;

interface DMFEntry {
  info: number;
  counter: number;
  /** The bytes behind each set info bit; a global entry keeps its data byte under 0. */
  fields: Map<number, number[]>;
}

export interface DMFPatternStream {
  header: Uint8Array;
  numRows: number;
  /** tracks[0] is the global track. Row -> the entry that starts there. */
  tracks: Array<Map<number, DMFEntry>>;
}

/** Bytes in front of a pattern's stream; its last four hold the stream length. */
export const dmfPatternHeaderSize = (fileVersion: number): number => (fileVersion < 3 ? 9 : 8);

/** Reads one pattern (header included). Null when its stream does not end where the header says. */
export function decodeDMFPattern(data: Uint8Array, fileVersion: number): DMFPatternStream | null {
  const headerSize = dmfPatternHeaderSize(fileVersion);
  if (data.length < headerSize) return null;
  const rowsAt = headerSize - 6;
  const numRows = data[rowsAt] | (data[rowsAt + 1] << 8);
  const tracks = Array.from({ length: data[0] + 1 }, () => new Map<number, DMFEntry>());
  const nextRow = new Array<number>(tracks.length).fill(0);
  let pos = headerSize;
  for (let row = 0; row < numRows; row++) {
    for (let track = 0; track < tracks.length; track++) {
      if (nextRow[track] > row) continue;
      const info = data[pos++];
      const counter = info & COUNTER ? data[pos++] : 0;
      const fields = new Map<number, number[]>();
      const take = (bit: number, length: number): void => { fields.set(bit, Array.from(data.subarray(pos, pos + length))); pos += length; };
      if (track === 0) {
        if (info & 0x3f) take(0, 1);
      } else {
        for (const bit of [INSTRUMENT, NOTE, VOLUME]) if (info & bit) take(bit, 1);
        for (const bit of EFFECTS) if (info & bit) take(bit, 2);
      }
      if (pos > data.length) return null;
      tracks[track].set(row, { info, counter, fields });
      nextRow[track] = row + counter + 1;
    }
  }
  return pos === data.length ? { header: data.slice(0, headerSize), numRows, tracks } : null;
}

/** Writes a pattern back, header included, with the stream length it now has. */
export function encodeDMFPattern(pattern: DMFPatternStream): Uint8Array {
  const out: number[] = Array.from(pattern.header);
  for (let row = 0; row < pattern.numRows; row++) {
    for (const track of pattern.tracks) {
      const entry = track.get(row);
      if (!entry) continue;
      out.push(entry.info);
      if (entry.info & COUNTER) out.push(entry.counter);
      for (const bit of [0, INSTRUMENT, NOTE, VOLUME, ...EFFECTS]) out.push(...(entry.fields.get(bit) ?? []));
    }
  }
  const bytes = Uint8Array.from(out);
  const headerSize = pattern.header.length;
  new DataView(bytes.buffer).setUint32(headerSize - 4, bytes.length - headerSize, true);
  return bytes;
}

function setCounter(entry: DMFEntry, counter: number): void {
  entry.counter = counter;
  entry.info = counter > 0 ? entry.info | COUNTER : entry.info & ~COUNTER;
}

/** The entry of a row, made by splitting the hold that covers it when it has none. */
function entryAt(track: Map<number, DMFEntry>, row: number): DMFEntry {
  const own = track.get(row);
  if (own) return own;
  let start = row - 1;
  while (!track.has(start)) start--;
  const holder = track.get(start)!;
  const entry: DMFEntry = { info: 0, counter: 0, fields: new Map() };
  setCounter(entry, start + holder.counter - row);
  setCounter(holder, row - start - 1);
  track.set(row, entry);
  return entry;
}

function setField(entry: DMFEntry, bit: number, value: number | null): void {
  if (value === null) { entry.fields.delete(bit); entry.info &= ~bit; }
  else { entry.fields.set(bit, [value]); entry.info |= bit; }
}

/**
 * Puts the fields of `cell` that differ from `was` (the cell as the file has it) into the pattern. Returns the reason when
 * a value has no byte. The caller reads the result back: a value that means something else in this context shows there.
 */
export function writeDMFCell(pattern: DMFPatternStream, track: number, row: number, cell: TrackerCell, was: TrackerCell): string | null {
  const entry = entryAt(pattern.tracks[track], row);
  const { note, instrument, volume } = cell;
  if (note !== was.note) {
    if (note !== 0 && note !== GRID_NOTE_OFF && (note <= DMF_NOTE_OFFSET || note > 96)) return 'X-Tracker plays notes from C-1 to B-7';
    setField(entry, NOTE, note === 0 ? null : note === GRID_NOTE_OFF ? RAW_NOTE_OFF : note - DMF_NOTE_OFFSET);
  }
  if (instrument !== was.instrument || (note !== was.note && instrument > 0)) setField(entry, INSTRUMENT, instrument || null);
  if (volume !== was.volume) {
    if (volume !== 0 && (volume < 0x10 || volume > 0x50)) return 'X-Tracker has only set volume in the volume column';
    // Read back as (raw + 2) / 4. Raw 0 means no change, so silence is raw 1.
    setField(entry, VOLUME, volume === 0 ? null : Math.max(1, Math.min(255, (volume - 0x10) * 4)));
  }
  // Effects the grid cannot show (a finetune) stay unless the whole cell is emptied.
  const shown = (c: TrackerCell): boolean => !!(c.effTyp || c.eff || c.effTyp2 || c.eff2);
  if (!shown(cell) && (shown(was) || !(note || instrument || volume))) {
    for (const bit of EFFECTS) setField(entry, bit, null);
  }
  return null;
}
