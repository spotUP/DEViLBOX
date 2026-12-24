/**
 * EMS v6 ("E.M.S. V6.05", Editeur Musical Sequentiel, shares the .ems extension with EMS 1.24) parser.
 *
 * Format (from third-party/nuade/players/emsv6/emsv6_sequencer.c and the perception.ems fixture): the tag at 0, the sub-song
 * count (u16) at 0x0C, the byte sizes (u32) of the arpeggio, sub-song and pattern sections at 0x0E / 0x12 / 0x16, then from
 * 0x22 the arpeggios, the sub-songs, the patterns (a u32 offset table, then command streams) and the instruments. A sub-song
 * is a u16 channel count and 32 u32 track-list offsets (relative to the sub-song) from +4. A track list is u16 words: a
 * pattern number, 0xFFFF + position (loop), 0xFFFE (end), 0xFDnn transpose, 0xFCnn instrument shift, 0xFBnn repeat (nn plays),
 * 0xFAnn + word master fade. A pattern is a command stream: a note byte (< 0xEF), or 0xEF..0xFF commands of 1..5 bytes.
 *
 * The grid is a reading of the player (a simulation, like SidMon II): sub-song 0, each channel's list walked once (repeats
 * followed, stopped at the loop or end), and a note, glide or tie lasting `track speed` rows (one row = one sequencer step).
 * A note cell sits on the first row of its event and holds the typed note: the command's byte, without the track-list
 * transpose (0xFDnn). The player adds that at play time; the layout reports it through `playTranspose`
 * (docs/FORMAT_TYPED_NOTE_GRID.md). The instrument column holds the typed instrument too (the pattern's 0xFEnn byte); the
 * track-list instrument shift (0xFCnn) the player added when that command ran is reported through `playInstrumentTranspose`
 * (played instrument = (typed + shift) & 0x3F). Each representable note cell carries the file byte of the command that
 * played it (`noteBytes`); the exporter moves that byte by the cell's change. A note typed on a later row of a note, glide or
 * tie splits that command (`holds`: the command's file offset and the rows it lasts). Not editable: instruments, volumes, effects, the
 * length of an event, and the pitch of a note below grid note 1 (period table index < 36) or at table index 97 and up (a byte
 * that reads into the next fine-tune table: a very low note, the player has no note-off byte). Those play but have no grid
 * pitch: the cell shows the instrument with no note, and a note typed there moves the command's byte from its true index. The
 * fine-tune command is ignored for the pitch shown. Tempo commands change the playing speed only, not the row structure. A pattern shared by several plays shares its
 * note bytes, so editing one play edits them all (the first edited cell wins).
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types';
import type { UADEVariablePatternLayout, VariableLengthEncoder } from '@/engine/uade/UADEPatternEncoder';
import { registerVariableEncoder } from '@/engine/uade/UADEPatternEncoder';
import { periodToNote } from '@/lib/amiga/periodNotes';
import { samplerInstrumentsOf, type NuadeSongSample } from '@/engine/nuade/nuadeSongSamples';

const TAG = 'E.M.S. V6';
const SUBSONG_COUNT_OFFSET = 0x0c;
const ARPEGGIO_SIZE_OFFSET = 0x0e;
const SUBSONG_SIZE_OFFSET = 0x12;
const PATTERN_SIZE_OFFSET = 0x16;
const HEADER_SIZE = 0x22;
/** Where the pattern section starts and the header u32 holding its byte size (the exporter grows both). */
export const emsV6PatternSection = (b: Uint8Array): { base: number; sizeAt: number } =>
  ({ base: HEADER_SIZE + u32(b, ARPEGGIO_SIZE_OFFSET) + u32(b, SUBSONG_SIZE_OFFSET), sizeAt: PATTERN_SIZE_OFFSET });
const TRACK_LIST_TABLE = 4;
const VOICES = 4;
const ROWS = 64;
const INSTRUMENTS = 64;
const MAX_ROWS = 4096;
const MAX_STEPS = 8192;
const NOTE_MASK = 0x7f;
/** The player's ticks per row before a speed command, and the 0xFCnn value from which nn is beats per minute instead. */
const DEFAULT_SPEED = 6;
const TEMPO_MIN = 0x20;
/** Period table index of the first note the grid can show (grid note 1). */
const FIRST_INDEX = 36;
/** Table index 97 and up reads into the next fine-tune table: a real (very low) pitch, not a note-off. */
const TABLE_NOTES = 97;
/** Period table index 60 plays period 428; the grid names that note by the shared period table. */
export const EMSV6_GRID_NOTE_OFFSET = periodToNote(428) - 60;
const GRID_NOTE_OFFSET = EMSV6_GRID_NOTE_OFFSET;
/** Grid notes a note byte can show: table index FIRST_INDEX..TABLE_NOTES-1. */
export const EMSV6_NOTE_RANGE = [FIRST_INDEX + GRID_NOTE_OFFSET, TABLE_NOTES - 1 + GRID_NOTE_OFFSET] as const;

const u16 = (b: Uint8Array, o: number): number => (o + 1 < b.length ? (b[o] << 8) | b[o + 1] : 0xfffe);
const u32 = (b: Uint8Array, o: number): number => (o + 3 < b.length ? ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0 : 0);

export function isEMSv6Format(buffer: ArrayBuffer | Uint8Array): boolean {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (b.length < HEADER_SIZE) return false;
  for (let i = 0; i < TAG.length; i++) if (b[i] !== TAG.charCodeAt(i)) return false;
  const arp = u32(b, ARPEGGIO_SIZE_OFFSET);
  const sub = u32(b, SUBSONG_SIZE_OFFSET);
  const pat = u32(b, PATTERN_SIZE_OFFSET);
  return u16(b, SUBSONG_COUNT_OFFSET) > 0 && sub >= 0x84 && HEADER_SIZE + arp + sub + pat <= b.length;
}

/** Byte length of the pattern command whose code is at `b[at]`. */
export function emsV6CommandLength(code: number): number {
  if (code < 0xef) return 1;
  switch (code) {
    case 0xef: return 2;
    case 0xf0: case 0xf1: return 1;
    case 0xf2: return 5;
    case 0xf3: return 3;
    case 0xf4: return 2;
    case 0xf5: return 3;
    case 0xf6: return 1;
    case 0xf7: return 5;
    case 0xf8: return 4;
    case 0xf9: return 2;
    case 0xfa: case 0xfb: return 5;
    case 0xfc: case 0xfd: case 0xfe: return 2;
    default: return 1;
  }
}

/** `note` is the linear note (index - 35, maybe outside 1..96) the exporter moves the byte by; `shown` is the grid note, 0 when below the grid. */
interface NoteEvent { rowStart: number; note: number; instrument: number; offset: number; shown: number; transpose: number; instrumentShift: number }
/** A command that lasts `span` rows (note, glide or tie) at file offset `at`; `repeated` = played under a 0xF4 repeat count. */
interface HeldEvent { rowStart: number; span: number; at: number; tie: boolean; repeated: boolean; instrument: number }
/** `ticksPerRow` is the global speed a 0xFCnn command (nn < 0x20) sets on the channel's first row, else undefined. */
interface ChannelRead { events: NoteEvent[]; held: HeldEvent[]; rows: number; ticksPerRow?: number }

function walkChannel(b: Uint8Array, listAbs: number, patternBase: number, patternCount: number): ChannelRead {
  const events: NoteEvent[] = [];
  const held: HeldEvent[] = [];
  let rows = 0;
  let lp = 0;
  let transpose = 0, shift = 0, instrument = 0, instrumentShift = 0, repeat = 0, speed = 1, skip = 0;
  let steps = 0;
  let repeated = false;
  let ticksPerRow: number | undefined;
  const push = (offset: number, noteByte: number | null): void => {
    const span = speed === 0 ? 256 : speed;
    repeated = repeated || skip !== 0;
    held.push({ rowStart: rows, span, at: offset, tie: noteByte === null, repeated, instrument: instrument + 1 });
    if (skip === 0) repeated = false;
    if (noteByte !== null) {
      // Typed note: the player adds the list transpose at play time, the cell does not.
      const index = noteByte & NOTE_MASK;
      const note = index + GRID_NOTE_OFFSET;
      const shown = index >= FIRST_INDEX && index < TABLE_NOTES ? note : 0;
      events.push({ rowStart: rows, note, instrument: instrument + 1, offset, shown, transpose: (transpose << 24) >> 24, instrumentShift });
    }
    rows += span;
  };
  while (rows < MAX_ROWS && steps++ < MAX_STEPS) {
    let word = u16(b, listAbs + lp);
    let stop = false;
    while ((word & 0x8000) !== 0 && steps++ < MAX_STEPS) {
      const hi = word >> 8, lo = word & 0xff;
      if (word === 0xffff || word === 0xfffe) { stop = true; break; }
      if (hi === 0xfd) { transpose = lo; lp += 2; }
      else if (hi === 0xfc) { shift = lo; lp += 2; }
      else if (hi === 0xfb) { repeat = (lo - 1) & 0xff; lp += 2; }
      else if (hi === 0xfa) { lp += 4; }
      else { stop = true; break; }
      word = u16(b, listAbs + lp);
    }
    if (stop || word >= patternCount) break;
    const pat = patternBase + u32(b, patternBase + word * 4);
    let pos = 0;
    let ended = false;
    while (!ended && rows < MAX_ROWS && steps++ < MAX_STEPS) {
      const at = pat + pos;
      if (at >= b.length) { ended = true; break; }
      const code = b[at];
      if (code < 0xef) {
        push(at, code);
        if (skip !== 0) skip--; else pos += 1;
        continue;
      }
      switch (code) {
        case 0xff:
          pos = 0;
          if (repeat === 0) lp += 2; else repeat--;
          ended = true;
          break;
        // Typed instrument: the player adds the list shift in effect at this command, the cell does not.
        case 0xfe: instrument = b[at + 1] & 0x3f; instrumentShift = shift; pos += 2; break;
        case 0xfd: speed = b[at + 1]; pos += 2; break;
        // shortcut: only the speed set on row 0 times the grid; a later change needs a row clock (none in the corpus).
        case 0xfc: if (rows === 0 && b[at + 1] < TEMPO_MIN) ticksPerRow = b[at + 1]; pos += 2; break;
        case 0xfa: case 0xfb: push(at, b[at + 1]); pos += 5; break;
        case 0xf6: push(at, null); pos += 1; break;
        case 0xf4: skip = (b[at + 1] - 1) & 0xff; pos += 2; break;
        default: pos += emsV6CommandLength(code);
      }
    }
    if (!ended) break;
  }
  return { events, held, rows: Math.min(rows, MAX_ROWS), ticksPerRow };
}

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

/** The block of a pattern as the carriers hold it: every byte, verbatim. */
export const emsV6Encoder: VariableLengthEncoder = {
  formatId: 'emsv6',
  encodePattern(rows: TrackerCell[]): Uint8Array {
    return Uint8Array.from(rows, (r) => (r.period ?? 0) & 0xff);
  },
  canEncode(rows: TrackerCell[]): boolean {
    return rows.every((r) => r.cutoff === 1);
  },
};
registerVariableEncoder(emsV6Encoder);

/**
 * How much faster than at the Paula period of the note the player's mixer reads a sample: step = ((3579264 / period) << 14) /
 * (24128 >> 4) as 16.16 per output byte at 24128 Hz, so 4 * 3579264 / period bytes a second (emsv6_mixer.c).
 */
const SAMPLE_TUNING = 4 * 3579264 / 3546895;

/** `samples`: the song's sounds as the player reads them (nuadeSongSamples), by instrument number from 0. */
export function parseEMSv6File(buffer: ArrayBuffer, filename: string, samples: (NuadeSongSample | null)[] | null = null): TrackerSong {
  const b = new Uint8Array(buffer);
  if (!isEMSv6Format(b)) throw new Error('Not an EMS v6 module');

  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^emsv6\./i, '').replace(/\.ems$/i, '') || baseName;

  const arpSize = u32(b, ARPEGGIO_SIZE_OFFSET);
  const subSize = u32(b, SUBSONG_SIZE_OFFSET);
  const patSize = u32(b, PATTERN_SIZE_OFFSET);
  const subBase = HEADER_SIZE + arpSize;
  const patternBase = subBase + subSize;
  const patternCount = Math.floor(u32(b, patternBase) / 4);
  const channels = Math.min(VOICES, u16(b, subBase));

  const reads: ChannelRead[] = [];
  for (let c = 0; c < VOICES; c++) {
    const rel = c < channels ? u32(b, subBase + TRACK_LIST_TABLE + c * 4) : 0;
    reads.push(c < channels && rel > 0 && subBase + rel + 2 <= b.length
      ? walkChannel(b, subBase + rel, patternBase, patternCount)
      : { events: [], held: [], rows: 0 });
  }
  const longest = Math.max(...reads.map((r) => r.rows), 1);
  const patternTotal = Math.ceil(longest / ROWS);

  const grid: TrackerCell[][][] = Array.from({ length: patternTotal }, () =>
    Array.from({ length: VOICES }, () => Array.from({ length: ROWS }, emptyCell)));
  const noteBytes: NonNullable<UADEVariablePatternLayout['noteBytes']> = [];
  const transposes = new Map<string, number>();
  const instrumentShifts = new Map<string, number>();
  reads.forEach((r, ch) => {
    for (const e of r.events) {
      if (e.rowStart >= patternTotal * ROWS) continue;
      const pattern = Math.floor(e.rowStart / ROWS), row = e.rowStart % ROWS;
      const cell = grid[pattern][ch][row];
      cell.note = e.shown;
      cell.instrument = e.instrument;
      if (e.transpose !== 0) transposes.set(`${pattern}:${ch}:${row}`, e.transpose);
      if (e.instrumentShift !== 0) instrumentShifts.set(`${pattern}:${ch}:${row}`, e.instrumentShift);
      noteBytes.push({ pattern, channel: ch, row, offset: e.offset, note: e.note });
    }
  });

  // Holds: the rows each command lasts, so a note typed on a later row can split it (EmsV6Exporter). A command played under
  // a repeat count or at two speeds (a pattern entered with different track speeds) has no single split and is left out.
  const spanAt = new Map<number, number>();
  const unsplittable = new Set<number>();
  for (const r of reads) for (const h of r.held) {
    if (h.repeated || (spanAt.get(h.at) ?? h.span) !== h.span) unsplittable.add(h.at);
    spanAt.set(h.at, h.span);
  }
  const holds: NonNullable<UADEVariablePatternLayout['holds']> = [];
  reads.forEach((r, ch) => {
    for (const h of r.held) {
      if (unsplittable.has(h.at) || h.rowStart >= patternTotal * ROWS || (h.span === 1 && !h.tie)) continue;
      holds.push({ pattern: Math.floor(h.rowStart / ROWS), channel: ch, row: h.rowStart % ROWS, span: h.span - 1, at: h.at, standalone: h.tie, transpose: 0, soundTranspose: 0, instrument: h.instrument });
    }
  });

  const trackerPatterns = grid.map((chs, p) => ({
    id: `pattern-${p}`,
    name: `Pattern ${p}`,
    length: ROWS,
    channels: chs.map((rows, ch) => ({
      id: `channel-${ch}`,
      name: `Channel ${ch + 1}`,
      muted: false,
      solo: false,
      collapsed: false,
      volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50,
      instrumentId: null,
      color: null,
      rows,
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const,
      sourceFile: filename,
      importedAt: new Date().toISOString(),
      originalChannelCount: VOICES,
      originalPatternCount: patternTotal,
      originalInstrumentCount: INSTRUMENTS,
    },
  }));

  const instruments = samplerInstrumentsOf(Array.from({ length: INSTRUMENTS }, (_, i) => samples?.[i] ?? null), () => SAMPLE_TUNING);

  // Per-byte carriers: every file pattern's command stream verbatim (the block the encoder writes back).
  const filePatternAddrs: number[] = [];
  const filePatternSizes: number[] = [];
  const starts = Array.from({ length: patternCount }, (_, i) => patternBase + u32(b, patternBase + i * 4));
  const patternEnd = Math.min(patternBase + patSize, b.length);
  for (let i = 0; i < patternCount; i++) {
    const next = i + 1 < patternCount ? starts[i + 1] : patternEnd;
    filePatternAddrs.push(starts[i]);
    filePatternSizes.push(Math.max(0, Math.min(next, b.length) - starts[i]));
  }
  const blockRows: TrackerCell[][] = filePatternAddrs.map((addr, i) => {
    const cells: TrackerCell[] = [];
    for (let k = 0; k < filePatternSizes[i]; k++) {
      cells.push({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, cutoff: 1, period: b[addr + k] });
    }
    return cells;
  });

  const layout: UADEVariablePatternLayout = {
    formatId: 'emsv6',
    numChannels: VOICES,
    numFilePatterns: patternCount,
    rowsPerPattern: ROWS,
    moduleSize: buffer.byteLength,
    encoder: emsV6Encoder,
    filePatternAddrs,
    filePatternSizes,
    trackMap: trackerPatterns.map(() => reads.map(() => -1)),
    blockRows,
    noteBytes,
    holds,
    propagateSharedCells: true,
    playTranspose: (pattern, row, channel) => transposes.get(`${pattern}:${channel}:${row}`) ?? 0,
    playInstrumentTranspose: (pattern, row, channel) => instrumentShifts.get(`${pattern}:${channel}:${row}`) ?? 0,
  };

  return {
    name: `${moduleName} [EMS v6]`,
    format: 'MOD' as TrackerFormat,
    patterns: trackerPatterns,
    instruments,
    songPositions: trackerPatterns.map((_, i) => i),
    songLength: trackerPatterns.length,
    restartPosition: 0,
    numChannels: VOICES,
    // The tracks read in channel order, so the last one to set the speed on row 0 wins.
    initialSpeed: reads.reduce((speed, r) => r.ticksPerRow ?? speed, DEFAULT_SPEED),
    initialBPM: 125,
    linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadeVariableLayout: layout,
  };
}
