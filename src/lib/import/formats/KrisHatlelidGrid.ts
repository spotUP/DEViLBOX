/**
 * KrisHatlelidGrid.ts - the editable grid of a Kris Hatlelid song file (an Amiga hunk executable whose data hunk holds
 * the songs), read as its own player reads it: third-party/nuade/players/krishatlelid (kh_module.c, krishatlelid.c).
 * The hunks are loaded at 0x10000 and relocated. The stub in the code hunk names the table of song addresses, one per
 * subsong. A song: four track list addresses, then the instrument record addresses. A list entry is 6 bytes (stream
 * address u32, transposition s16). A stream is pairs of bytes: first < 0xD9 is a note (pitch, bit 7 = tie; duration
 * code), 0xD9 next list entry, 0xDA stop, 0xDB start over, 0xDC x instrument x, 0xDD..0xE0 tempo / volume / hold.
 *
 * The duration codes and the pitches are tables in the driver file "songplay" beside the song, so the grid needs that
 * file: without it, or with a driver version whose events differ (the compact and stop versions, a driver inside the
 * song), there is no grid and `reason` says why.
 *
 * Rows are player ticks (rowTicks = the exact step every note starts on). A cell holds the typed note, named by the
 * period its instrument plays it at (periodNotes.ts, 428 = C-2); the list entry's transposition is the layout's
 * playTranspose. A tied note that only holds the one before it starts nothing and shows no cell.
 * shortcut: an instrument with several octaves is named by its highest one; no known song has one.
 */
import type { Pattern, TrackerCell } from '@/types';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { krisHatlelidEncoder } from '@/engine/uade/encoders/KrisHatlelidEncoder';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { pitchToNoteValue } from '@/lib/tracker/noteValue';
import { exactStepFromOnsets } from './stepRowClock';

export const KRIS_HATLELID_ROWS_PER_PATTERN = 64;
const NUM_CHANNELS = 4;
const MAX_TICKS = 65536;
const MAX_COMMANDS = 4096;
const MAX_SUBSONGS = 1024;
const LOAD_BASE = 0x10000;
const HUNKS = 3;
const NOTE_LIMIT = 0xd9;
const NEXT = 0xd9, STOP = 0xda, START_OVER = 0xdb, INSTRUMENT = 0xdc;
const LIST_ENTRY = 6;
const INSTRUMENT_TABLE = 0x10, RECORD_FORM = 0x0a;
/** The driver's data hunk: the period constant of pitch 27, and pairs of (length, gate) per duration code. */
const PERIOD_TABLE = 0x134, REFERENCE_PITCH = 27, DURATION_TABLE = 0x254;
/** The driver versions with this event format (kVariants in kh_module.c): FNV-1a of the code hunk and the first data bytes. */
const DRIVERS = [
  { code: 0xa88, data: 988, signature: 0xdd386f0fb2f8bd8cn },
  { code: 0xad8, data: 1020, signature: 0x562b49d154a31943n },
];

const u32 = (b: Uint8Array, o: number): number => (o >= 0 && o + 3 < b.length ? ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0 : -1);

interface Image { mem: Uint8Array; base: number[]; fileBody: number[]; bodyBytes: number[] }

/** The hunks of the file loaded and relocated like kh_module.c parse_executable, or null. */
function loadImage(b: Uint8Array): Image | null {
  if (u32(b, 0) !== 0x3f3 || u32(b, 4) !== 0 || u32(b, 8) !== HUNKS || u32(b, 12) !== 0 || u32(b, 16) !== HUNKS - 1) return null;
  const base: number[] = [];
  let total = 0;
  for (let i = 0; i < HUNKS; i++) {
    base.push(LOAD_BASE + total);
    total += (u32(b, 20 + i * 4) & 0x3fffffff) * 4;
  }
  if (total <= 0 || total > 0x1000000) return null;
  const mem = new Uint8Array(total);
  const fileBody: number[] = [];
  const bodyBytes: number[] = [];
  let at = 32;
  for (let h = 0; h < HUNKS; h++) {
    const type = u32(b, at);
    const bytes = (u32(b, at + 4) & 0x3fffffff) * 4;
    at += 8;
    if (type !== 0x3e9 && type !== 0x3ea && type !== 0x3eb) return null;
    fileBody.push(at);
    bodyBytes.push(bytes);
    if (type !== 0x3eb) {
      if (at + bytes > b.length) return null;
      mem.set(b.subarray(at, at + bytes), base[h] - LOAD_BASE);
      at += bytes;
    }
    for (;;) {
      const block = u32(b, at);
      at += 4;
      if (block === 0x3f2) break;
      if (block === 0x3ec) {
        for (;;) {
          const count = u32(b, at);
          at += 4;
          if (count === 0) break;
          const target = u32(b, at);
          at += 4;
          if (target >= HUNKS) return null;
          for (let i = 0; i < count; i++, at += 4) {
            const o = base[h] - LOAD_BASE + u32(b, at);
            if (o < 0 || o + 4 > mem.length) return null;
            const v = (u32(mem, o) + base[target]) >>> 0;
            mem[o] = v >>> 24; mem[o + 1] = (v >>> 16) & 255; mem[o + 2] = (v >>> 8) & 255; mem[o + 3] = v & 255;
          }
        }
      } else if (block === 0x3f0) {
        for (let n = u32(b, at); n !== 0 && n >= 0; n = u32(b, at)) at += 4 + (n & 0x3fffffff) * 4 + 4;
        at += 4;
      } else if (block === 0x3f1) at += 4 + u32(b, at) * 4;
      else return null;
    }
  }
  return { mem, base, fileBody, bodyBytes };
}

/** File offset of a memory address, or -1 (outside every hunk body). */
function fileOffset(img: Image, addr: number): number {
  for (let h = 0; h < HUNKS; h++) {
    if (addr >= img.base[h] && addr < img.base[h] + img.bodyBytes[h]) return img.fileBody[h] + addr - img.base[h];
  }
  return -1;
}

const m32 = (img: Image, addr: number): number => u32(img.mem, addr - LOAD_BASE);
const m16s = (img: Image, addr: number): number => ((img.mem[addr - LOAD_BASE] << 8 | img.mem[addr - LOAD_BASE + 1]) << 16) >> 16;

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

function carrierRows(b: Uint8Array, start: number, size: number): TrackerCell[] {
  const rows: TrackerCell[] = [];
  for (let p = start; p < start + size;) {
    const n = Math.min(3, start + size - p);
    rows.push({
      note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
      cutoff: n, period: b[p], pan: n > 1 ? b[p + 1] : 0, resonance: n > 2 ? b[p + 2] : 0,
    } as TrackerCell);
    p += n;
  }
  return rows;
}

/**
 * File offset of an instrument's VHDR data, or -1 for one that sounds nothing (the songs rest with it). The player looks
 * the chunk up from the record's FORM (kh_prepare_instruments), but not for instrument 0 or a record without a FORM:
 * there it takes the record's own address, 0 in the known songs.
 */
function vhdrOf(b: Uint8Array, img: Image, song: number, index: number): number {
  if (index < 0) return -1;
  const record = m32(img, song + INSTRUMENT_TABLE + 4 * index);
  const form = m32(img, record + RECORD_FORM);
  if (index === 0 || form <= 0) return fileOffset(img, m32(img, record));
  const start = fileOffset(img, form);
  if (start >= 0) for (let at = start; at + 28 <= b.length; at += 2) if (u32(b, at) === 0x56484452) return at + 8;
  return -1;
}

/** The table of song addresses named by the stub (kh_layout: the plain and the short stub), or -1. */
function songTable(img: Image): number {
  const code = img.base[0];
  const isLea = (at: number): boolean => m32(img, at) === 0x41f90000 || (m32(img, at) >>> 16) === 0x41f9;
  const at = isLea(code) && (m32(img, code + 4) & 0xffff) === 0x4e75 ? code + 2
    : isLea(code + 0x18) && (m32(img, code + 0x1c) & 0xffff) === 0x4e75 ? code + 0x1a : -1;
  return at < 0 ? -1 : m32(img, at);
}

/** The song addresses: up to a 0 or the first song itself (count_subsongs). */
function songsOf(img: Image): number[] {
  const songs: number[] = [];
  const table = songTable(img);
  for (let at = table; at >= 0 && songs.length < MAX_SUBSONGS && fileOffset(img, at) >= 0 && at !== songs[0]; at += 4) {
    const song = m32(img, at);
    if (song <= 0 || fileOffset(img, song) < 0) break;
    songs.push(song);
  }
  return songs;
}

/** The data hunk of a known driver file, or null. */
function driverTables(driver: Uint8Array): DataView | null {
  const img = loadImage(driver);
  const known = img && DRIVERS.find((v) => v.code === img.bodyBytes[0] && v.data <= img.bodyBytes[1]);
  if (!known) return null;
  let hash = 0xcbf29ce484222325n;
  const add = (from: number, bytes: number): void => {
    for (let i = from; i < from + bytes; i++) hash = BigInt.asUintN(64, (hash ^ BigInt(driver[i])) * 0x100000001b3n);
  };
  add(img.fileBody[0], known.code);
  add(img.fileBody[1], known.data);
  return hash === known.signature ? new DataView(driver.buffer, driver.byteOffset + img.fileBody[1], img.bodyBytes[1]) : null;
}

interface Voice { list: number; pos: number; stream: number; instrument: number; tie: number; tick: number; active: boolean }

export interface KhPlacement { voice: number; tick: number; offset: number; pitch: number; transpose: number; instrument: number }

/**
 * One voice until it stops, `untilLoop` and it starts over, or `limit` ticks (voice_events). A note goes to `onNote`,
 * which returns its length in ticks (0: the voice waits for good).
 */
function runVoice(img: Image, v: Voice, limit: number, untilLoop: boolean, onNote: (at: number, first: number, second: number) => number, onStream: (start: number) => void): boolean {
  let commands = 0;
  while (v.active && v.tick < limit) {
    const at = fileOffset(img, v.stream);
    if (at < 0 || ++commands > MAX_COMMANDS) { v.active = false; break; }
    const first = img.mem[v.stream - LOAD_BASE];
    const second = img.mem[v.stream - LOAD_BASE + 1];
    if (first === NEXT || first === START_OVER) {
      v.pos = first === NEXT ? v.pos + LIST_ENTRY : 0;
      v.stream = m32(img, v.list + v.pos);
      onStream(v.stream);
      if (first === START_OVER && untilLoop) return true;
      continue;
    }
    if (first === STOP) { v.active = false; break; }
    v.stream += 2;
    if (first < NOTE_LIMIT) {
      commands = 0;
      const length = onNote(at, first, second);
      v.tick += length || 1;
      // Length 0 counts down from 65536, 22 minutes: how the jingles end. The grid ends there too.
      if (length === 0) v.active = false;
    } else if (first === INSTRUMENT) v.instrument = second;
  }
  return false;
}

/** The bytes from a stream's start to the command that leaves it, or null. */
function streamBlock(img: Image, start: number): { start: number; size: number } | null {
  const from = fileOffset(img, start);
  for (let p = start; from >= 0 && fileOffset(img, p + 1) >= 0; p += 2) {
    const f = img.mem[p - LOAD_BASE];
    if (f === NEXT || f === STOP || f === START_OVER) return { start: from, size: p + 2 - start };
  }
  return null;
}

const voicesOf = (img: Image, song: number, onStream: (start: number) => void): Voice[] => Array.from({ length: NUM_CHANNELS }, (_, v) => {
  const list = m32(img, song + 4 * v);
  const stream = fileOffset(img, list) < 0 ? -1 : m32(img, list);
  if (stream >= 0) onStream(stream);
  return { list, pos: 0, stream, instrument: -1, tie: 0, tick: 0, active: stream >= 0 };
});

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

export interface KhGrid {
  /** Empty without the driver's tables. */
  patterns: Pattern[];
  layout: UADEVariablePatternLayout;
  placements: KhPlacement[];
  ticks: number;
  rowTicks: number;
  /** Why there are no patterns. */
  reason?: string;
}

export function krisHatlelidSubsongCount(buf: Uint8Array): number {
  const img = loadImage(buf);
  return img ? songsOf(img).length : 0;
}

/** Whether any voice of a subsong plays a note. */
export function krisHatlelidSubsongAudible(buf: Uint8Array, subsong: number): boolean {
  const img = loadImage(buf);
  const song = img ? songsOf(img)[subsong] : undefined;
  if (!img || song === undefined) return false;
  let notes = 0;
  for (const v of voicesOf(img, song, () => {})) runVoice(img, v, 1, true, () => { notes += vhdrOf(buf, img, song, v.instrument) >= 0 ? 1 : 0; return 1; }, () => {});
  return notes > 0;
}

/** File offset of an address in the loaded song, or -1. */
export function krisHatlelidFileOffset(buf: Uint8Array, addr: number): number {
  const img = loadImage(buf);
  return img ? fileOffset(img, addr) : -1;
}

/**
 * The grid and layout of a subsong, or null when the file holds no table of songs. `driver`: the file "songplay".
 * `forms`: file offsets of the 8SVX samples in instrument-list order, which number the cells' instruments.
 */
export function buildKrisHatlelidGrid(buf: Uint8Array, driver?: Uint8Array, forms: number[] = [], subsong = 0): KhGrid | null {
  const img = loadImage(buf);
  const song = img ? songsOf(img)[subsong] : undefined;
  if (!img || song === undefined) return null;
  const tables = driver ? driverTables(driver) : null;
  const byte = (o: number): number => (tables && o < tables.byteLength ? tables.getUint8(o) : 0);

  // The period constant is divided by the sample's cycle length, so each instrument has its own octave.
  const shapes = new Map<number, { shift: number; number: number } | null>();
  const shapeOf = (index: number): { shift: number; number: number } | null => {
    let shape = shapes.get(index);
    if (shape === undefined) {
      const vhdr = vhdrOf(buf, img, song, index);
      const cycle = vhdr < 0 ? 0 : u32(buf, vhdr + 8);
      shape = cycle > 0 && tables
        ? { shift: periodToPitch(tables.getUint32(PERIOD_TABLE) / cycle) - REFERENCE_PITCH, number: forms.filter((f) => f <= vhdr).length }
        : null;
      shapes.set(index, shape);
    }
    return shape;
  };
  const streams = new Set<number>();
  const onStream = (start: number): void => { streams.add(start); };
  const voices = voicesOf(img, song, onStream);
  const placements: KhPlacement[] = [];
  const run = (limit: number, untilLoop: boolean): boolean[] => voices.map((v, voice) => runVoice(img, v, limit, untilLoop, (at, first, second) => {
    if (!tables) return 1;
    // note_event: the first tied note starts, the ones tied to it hold.
    if ((first & 0x80) === 0) v.tie = 0;
    else if (v.tie === 0) v.tie = 2;
    const starts = shapeOf(v.instrument) !== null && v.tie !== 1;
    if (starts && v.tie !== 0) v.tie--;
    if (starts) placements.push({ voice, tick: v.tick, offset: at, pitch: first & 0x7f, transpose: m16s(img, v.list + v.pos + 4), instrument: v.instrument });
    return byte(DURATION_TABLE + 2 * second);
  }, onStream));

  // One pass: every looping voice back at its start together, and the voices that stop played out.
  const loops = run(MAX_TICKS, true);
  const passes = voices.map((v) => Math.min(v.tick, MAX_TICKS));
  const longest = Math.max(1, ...passes);
  const together = passes.reduce((l, t, v) => (loops[v] && t > 0 ? (l / gcd(l, t)) * t : l), 1);
  const common = Math.ceil(longest / together) * together;
  // shortcut: voices that only meet again after MAX_TICKS (20 minutes) show the longest voice's pass.
  const ticks = loops.some(Boolean) && common <= MAX_TICKS ? common : longest;
  if (tables) run(ticks, false);

  const blocks: Array<{ start: number; size: number }> = [];
  for (const s of [...streams].map((a) => streamBlock(img, a)).filter((s) => s !== null).sort((a, c) => a.start - c.start)) {
    const last = blocks[blocks.length - 1];
    if (!last || last.start + last.size <= s.start) blocks.push(s);
  }
  const R = KRIS_HATLELID_ROWS_PER_PATTERN;
  const layout: UADEVariablePatternLayout = {
    formatId: 'krisHatlelid', numChannels: NUM_CHANNELS, numFilePatterns: blocks.length, rowsPerPattern: R,
    moduleSize: buf.length, encoder: krisHatlelidEncoder,
    filePatternAddrs: blocks.map((x) => x.start), filePatternSizes: blocks.map((x) => x.size),
    trackMap: [Array.from({ length: NUM_CHANNELS }, () => -1)],
    blockRows: blocks.map((x) => carrierRows(buf, x.start, x.size)),
  };
  if (!tables) {
    return {
      patterns: [], layout, placements: [], ticks: 0, rowTicks: 1,
      reason: driver ? 'this version of the driver file "songplay" stores its notes in a way that is not decoded yet'
        : 'the note lengths and pitches are in the driver file "songplay", which was not found beside the song',
    };
  }

  const rowTicks = exactStepFromOnsets(voices.map((_, v) => placements.filter((p) => p.voice === v).map((p) => p.tick)));
  const rowCount = Math.ceil(ticks / rowTicks);
  const patterns: Pattern[] = Array.from({ length: Math.ceil(rowCount / R) }, (_, p) => {
    const length = Math.min(R, rowCount - p * R);
    return {
      id: `pattern-${p}`, name: `Pattern ${p}`, length,
      channels: Array.from({ length: NUM_CHANNELS }, (_, ch) => ({
        id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false, solo: false, collapsed: false, volume: 100,
        pan: ch === 0 || ch === 3 ? -50 : 50, instrumentId: null, color: null,
        rows: Array.from({ length }, emptyCell),
      })),
    };
  });
  const noteBytes: NonNullable<UADEVariablePatternLayout['noteBytes']> = [];
  const transposes = new Map<string, number>();
  const trackMap = patterns.map(() => Array.from({ length: NUM_CHANNELS }, () => -1));
  for (const p of placements) {
    const { shift, number } = shapeOf(p.instrument)!;
    const note = pitchToNoteValue(p.pitch + shift);
    if (note === 0) continue;
    const pattern = Math.floor(p.tick / rowTicks / R), row = (p.tick / rowTicks) % R;
    const cell = patterns[pattern].channels[p.voice].rows[row];
    cell.note = note;
    cell.instrument = number;
    noteBytes.push({ pattern, channel: p.voice, row, offset: p.offset, note, transpose: shift });
    transposes.set(`${pattern}:${p.voice}:${row}`, p.transpose);
    if (trackMap[pattern][p.voice] < 0) trackMap[pattern][p.voice] = blocks.findIndex((x) => p.offset >= x.start && p.offset < x.start + x.size);
  }
  Object.assign(layout, {
    rowsPerPattern: patterns.map((p) => p.length), trackMap, noteBytes, propagateSharedCells: true,
    playTranspose: (pattern: number, row: number, channel: number) => transposes.get(`${pattern}:${channel}:${row}`) ?? 0,
  });
  return { patterns, layout, placements, ticks, rowTicks };
}
