/**
 * SynthPackParser.ts — SynthPack format detection and grid walk
 *
 * Detection (from eagleplayer.conf: SynthPack  prefixes=osp):
 *   Magic: "OBISYNTHPACK" (12 bytes) at offset 0.
 *   Files are prefixed: osp.songname
 *
 * Minimum file size: 12 bytes (magic string length).
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { decodeSynthPackCell, encodeSynthPackCell } from '@/engine/uade/encoders/SynthPackEncoder';
import { samplerInstrumentsOf, type NuadeSongSample } from '@/engine/nuade/nuadeSongSamples';

const MAGIC = 'OBISYNTHPACK';
const MIN_FILE_SIZE = MAGIC.length;

/**
 * Detect SynthPack format.
 * Primary check: first 12 bytes == "OBISYNTHPACK".
 * Secondary check: prefix osp.* (case-insensitive) for files without the magic.
 */
export function isSynthPackFormat(
  buffer: ArrayBuffer | Uint8Array,
  filename?: string,
): boolean {
  const buf = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (buf.length < MIN_FILE_SIZE) return false;

  // Magic check
  let match = true;
  for (let i = 0; i < MAGIC.length; i++) {
    if (buf[i] !== MAGIC.charCodeAt(i)) { match = false; break; }
  }
  if (match) return true;

  // Prefix fallback
  if (!filename) return false;
  const base = (filename.split('/').pop() ?? filename).split('\\').pop()!.toLowerCase();
  return base.startsWith('osp.');
}

const NUM_CH = 4;
/** The note column that Paula channel `c` plays: columns 2 and 3 are swapped (sp_longs.c sp_long_slot_channel). */
const COLUMN = [0, 1, 3, 2];
const POSITIONS_AT = 0x0c;
const POSITIONS = 64;
const LINES_AT = 0x10c;
const NOTES_AT = 0x50c;
const EVENT = 6;
const SET_TABLE_AT = 0x0c;
const CONTROL = { loop: 0xfc, loopPoint: 0xfd, stop: 0xfe };

interface WalkedPosition { rows: number; line: number; at: number[][]; ticks: number }
/** `places`: the position in the file of each walked one. */
interface WalkedSong { positions: WalkedPosition[]; order: number[]; restart: number; places: number[] }

const s8 = (v: number) => (v << 24) >> 24;

/** The cells of one position: an event sits on the row its row byte names, and the list waits until that row comes. */
function walkPosition(buf: Uint8Array, position: number): WalkedPosition {
  const o = POSITIONS_AT + 4 * position;
  const rows = Math.max(1, buf[o]); // the row counter is tested after a row was played
  const line = LINES_AT + 16 * buf[o + 1];
  const at: number[][] = Array.from({ length: rows }, () => [-1, -1, -1, -1]);
  for (let c = 0; c < NUM_CH; c++) {
    if (!(buf[o + 3] & (1 << COLUMN[c]))) continue; // a masked voice plays nothing
    const list = NOTES_AT + 2 * buf[line + 4 * COLUMN[c]];
    let e = NOTES_AT + ((buf[list] << 8) | buf[list + 1]);
    for (let r = 0; r < rows && e + EVENT <= buf.length; r++) {
      if (buf[e + 4] !== r) continue;
      at[r][c] = e;
      e += EVENT;
    }
  }
  return { rows, line, at, ticks: Math.max(1, buf[line + 3]) };
}

/**
 * Walk positions -> pattern line -> per-column note list as the player does (third-party/nuade/players/synthpack/
 * sp_longs.c, sp_voice.c). One grid pattern per position; the first position is the first one with a start mark (voices
 * byte 0xF0). Control below 0x80 plays the position that many times more. Lists shared by several positions or columns
 * map to the same bytes, so an edit reaches every use. Longs layout only (u16 0x0100 at 0x50c); the Words layout is not
 * walked. A grid channel is a Paula channel, so mute, pan and meters of the engine meet the notes they belong to.
 */
export function walkSong(buf: Uint8Array): WalkedSong {
  const field = (p: number, i: number) => buf[POSITIONS_AT + 4 * p + i];
  let p = Array.from({ length: POSITIONS }, (_, i) => i).findIndex((i) => field(i, 3) & 0xf0);
  if (p < 0) p = 0;
  const positions: WalkedPosition[] = [];
  const order: number[] = [];
  const firstAt = new Map<number, number>(); // position -> its first place in the order
  let loopPoint = -1;
  while (!firstAt.has(p)) {
    firstAt.set(p, order.length);
    const control = field(p, 2);
    order.push(...Array<number>(control < 0x80 ? control + 1 : 1).fill(positions.length));
    positions.push(walkPosition(buf, p));
    if (control === CONTROL.stop) return { positions, order, restart: 0, places: [...firstAt.keys()] };
    if (control === CONTROL.loopPoint) loopPoint = p;
    if (control === CONTROL.loop && loopPoint >= 0) p = loopPoint;
    else if (control < 0x80 || control === CONTROL.loopPoint || control === CONTROL.loop) p = (p + 1) % POSITIONS;
    // 0xff ends the song and plays the position again; so does any control the player does not know, without an end
  }
  return { positions, order, restart: firstAt.get(p)!, places: [...firstAt.keys()] };
}

/** Semitones the instrument of the sample set (smp.set) adds to a note; 0 for an instrument the set does not have. */
function setNoteOffset(set: Uint8Array, instrument: number): number {
  const o = SET_TABLE_AT + 4 * instrument;
  const at = new DataView(set.buffer, set.byteOffset, set.byteLength);
  const header = o + 4 <= set.length ? at.getUint32(o) : set.length;
  return header < set.length ? s8(set[header]) : 0;
}

/**
 * `set`: the companion sample set (smp.set). Without it the transpose of its instruments is not in `playTranspose`.
 * `samples`: the sounds of that set (nuadeSongSamples); without them the instruments are empty. A sound is not tuned by
 * the set's note offset, because `playTranspose` already reports it.
 */
export function parseSynthPackFile(buffer: ArrayBuffer, filename: string, set?: ArrayBuffer, samples?: (NuadeSongSample | null)[] | null): TrackerSong {
  const buf = new Uint8Array(buffer);
  if (!isSynthPackFormat(buf, filename)) throw new Error('Not a SynthPack module');

  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^osp\./i, '') || baseName;
  const longs = buf.length > NOTES_AT + 2 && buf[NOTES_AT] === 0x01 && buf[NOTES_AT + 1] === 0x00;
  const song = longs ? walkSong(buf) : null;
  const setBytes = set && new Uint8Array(set);

  const instruments = samplerInstrumentsOf(samples?.length ? samples : [null]);
  const empty = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  const shown = song?.positions ?? [{ rows: 64, line: 0, at: Array.from({ length: 64 }, () => [-1, -1, -1, -1]), ticks: 6 }];
  const order = song?.order ?? [0];
  // The pattern line's shifts of a column: byte 1 moves the instrument, byte 2 the note.
  const shift = (p: number, c: number, byte: 1 | 2) => (shown[p]?.line ? s8(buf[shown[p].line + 4 * COLUMN[c] + byte]) : 0);

  const patterns = shown.map((pos, k) => ({
    id: `pattern-${k}`, name: `Pattern ${k}`, length: pos.rows,
    channels: Array.from({ length: NUM_CH }, (_, c) => ({
      id: `channel-${c}`, name: `Channel ${c + 1}`, muted: false,
      solo: false, collapsed: false, volume: 100,
      pan: c === 0 || c === 3 ? -50 : 50,
      instrumentId: null, color: null,
      rows: pos.at.map((r) => (r[c] < 0 ? empty : decodeSynthPackCell(buf.subarray(r[c], r[c] + EVENT)))),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const, sourceFile: filename,
      importedAt: new Date().toISOString(),
      originalChannelCount: NUM_CH, originalPatternCount: shown.length, originalInstrumentCount: 0,
    },
  }));

  return {
    name: `${moduleName} [SynthPack]`, format: 'MOD' as TrackerFormat,
    patterns, instruments, songPositions: order,
    songLength: order.length, restartPosition: song?.restart ?? 0, numChannels: NUM_CH,
    initialSpeed: shown[0].ticks, initialBPM: 125, linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'synthPack',
      patternDataFileOffset: 0,
      bytesPerCell: EVENT,
      rowsPerPattern: 64,
      numChannels: NUM_CH,
      numPatterns: shown.length,
      moduleSize: buffer.byteLength,
      encodeCell: encodeSynthPackCell,
      encodeOverStored: true,
      decodeCell: decodeSynthPackCell,
      getCellFileOffset: (p, r, c) => shown[p]?.at[r]?.[c] ?? -1,
      propagateSharedCells: true,
      // The player leaves a note list only one event at a time, on the row an event names (sp_longs.c
      // sp_long_column_row): an event can be changed in place, never taken out or put in.
      effectPatches: (p, r, c, cell) => {
        const off = shown[p]?.at[r]?.[c] ?? -1;
        const refusal = off < 0
          ? (cell.note || cell.instrument || cell.volume || cell.effTyp || cell.eff ? 'the note list has no event on this row' : null)
          : (!cell.note && decodeSynthPackCell(buf.subarray(off, off + EVENT)).note ? 'an event cannot be removed from the note list; a note off stops the note' : null);
        return { patches: [], noteUnchanged: false, refusal };
      },
      playInstrumentTranspose: (p, _r, c) => shift(p, c, 1),
      playTranspose: (p, r, c) => {
        const off = shown[p]?.at[r]?.[c] ?? -1;
        const instrument = off < 0 ? 0 : Math.max(0, ((buf[off + 2] - 1) & 0xff) + shift(p, c, 1));
        return shift(p, c, 2) + (setBytes && off >= 0 ? setNoteOffset(setBytes, instrument) : 0);
      },
      ...(shown.some((pos) => pos.ticks !== shown[0].ticks) ? { rowTicks: order.map((k) => Array<number>(shown[k].rows).fill(shown[k].ticks)) } : {}),
    } satisfies UADEPatternLayout,
  };
}
