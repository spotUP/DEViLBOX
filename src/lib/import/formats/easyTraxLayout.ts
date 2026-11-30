/**
 * EasyTrax (.etx) byte layout: the module bytes are the grid's carrier.
 *
 * libopenmpt decodes and plays the file (OpenMPT Load_etx.cpp). The grid is OpenMPT's own decode, so this layout only has to say
 * where each cell lives and how a grid cell maps back to the 4 stored bytes [note, vol, instr, unused]:
 *   header: "EASYTRAX 1.0\x01\x00", tempo u8 @14, lastPattern u8 @15, u32le offsets @16 orderlist, @20 patterns, @24 sample
 *   headers, @28 sample data. Patterns: lastPattern+1 of 64 rows x 4 channels x 4 bytes.
 *   note 1..96 = OpenMPT note 37+n, which the IT mapping (mapNote, -12) shows as grid note n+25 (byte 24 = grid 49 = C-4).
 *   instr byte i = grid instrument i+1. vol byte v = OpenMPT volume (min(v,127)+1)>>1 = grid volume 0x10+level.
 *   note 0xFE = volume-down (no grid column), note 0xFF on channel 0 = pattern break: both are kept unless a note is typed over.
 * Effect-column edits have no place in the file and are not saved.
 */
import type { TrackerCell } from '@/types/tracker';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const ROWS = 64, CHANNELS = 4, CELL = 4;
const isNote = (b: number) => b >= 1 && b <= 96;
const levelOf = (v: number) => Math.min((Math.min(v, 127) + 1) >> 1, 64);

/** The grid cell's note/instrument/volume OpenMPT shows for 4 stored bytes. */
export function decodeEasyTraxCell(b: Uint8Array): { note: number; instrument: number; volume: number } {
  if (!isNote(b[0])) return { note: 0, instrument: 0, volume: 0 };
  return { note: b[0] + 25, instrument: b[2] + 1, volume: 0x10 + levelOf(b[1]) };
}

export function encodeEasyTraxCell(cell: TrackerCell, stored?: Uint8Array): Uint8Array {
  const s = stored ?? new Uint8Array(CELL);
  const d = decodeEasyTraxCell(s);
  if (cell.note === d.note && cell.instrument === d.instrument && cell.volume === d.volume) return s.slice(0, CELL);
  const out = s.slice(0, CELL);
  const storedNote = isNote(s[0]);
  if (cell.note === 0) {
    if (storedNote) { out[0] = 0; out[1] = 0; out[2] = 0; }
    return out;
  }
  const n = cell.note - 25;
  if (!isNote(n)) return out; // note-off and notes outside 1..96 have no byte
  out[0] = n;
  out[2] = cell.instrument > 0 ? cell.instrument - 1 : storedNote ? s[2] : 0;
  const level = cell.volume >= 0x10 && cell.volume <= 0x50 ? cell.volume - 0x10 : -1;
  if (level < 0) out[1] = storedNote ? s[1] : 127;
  else if (!(storedNote && levelOf(s[1]) === level)) out[1] = level ? 2 * level - 1 : 0;
  return out;
}

export function isEasyTrax(buffer: ArrayBuffer): boolean {
  const b = new Uint8Array(buffer, 0, Math.min(14, buffer.byteLength));
  return String.fromCharCode(...b.subarray(0, 12)) === 'EASYTRAX 1.0' && b[12] === 1 && b[13] === 0;
}

export function easyTraxLayout(buffer: ArrayBuffer): UADEPatternLayout | undefined {
  if (buffer.byteLength < 32 || !isEasyTrax(buffer)) return undefined;
  const v = new DataView(buffer);
  const numPatterns = v.getUint8(15) + 1;
  const patternsOffset = v.getUint32(20, true);
  if (patternsOffset + numPatterns * ROWS * CHANNELS * CELL > buffer.byteLength) return undefined;
  return {
    formatId: 'etx',
    patternDataFileOffset: patternsOffset,
    bytesPerCell: CELL,
    rowsPerPattern: ROWS,
    numChannels: CHANNELS,
    numPatterns,
    moduleSize: buffer.byteLength,
    encodeOverStored: true,
    encodeCell: encodeEasyTraxCell,
    getCellFileOffset: (p, row, ch) =>
      p < 0 || p >= numPatterns || row < 0 || row >= ROWS || ch < 0 || ch >= CHANNELS ? -1 : patternsOffset + ((p * ROWS + row) * CHANNELS + ch) * CELL,
  };
}

/** Every grid cell written over its stored bytes; an unedited (or reverted) cell keeps its bytes, so the result is byte-exact. */
export function patchEasyTraxModule(song: TrackerSong): ArrayBuffer | null {
  const layout = song.uadePatternLayout;
  const src = song.libopenmptFileData;
  if (!src || layout?.formatId !== 'etx' || !layout.getCellFileOffset) return null;
  const out = new Uint8Array(src.slice(0));
  song.patterns.forEach((pat, p) => pat.channels.forEach((chan, ch) => chan.rows.forEach((cell, row) => {
    const off = layout.getCellFileOffset!(p, row, ch);
    if (off >= 0) out.set(layout.encodeCell(cell, out.subarray(off, off + CELL)), off);
  })));
  return out.buffer;
}
