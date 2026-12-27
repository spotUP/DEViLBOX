/**
 * amigaHybridWasm.ts - the main-thread side of public/amiga-hybrid/AmigaHybrid.wasm: check, read and write .hyb files.
 *
 * The file is read and written in C (amiga-hybrid-wasm/src/amiga_hybrid_wasm.c) with the same validator the player uses.
 */
import type { AmigaHybridConfig, HybridWavetable } from '@/engine/amigahybrid/amigaHybridParams';

export interface AmigaHybridWasmModule {
  _malloc(n: number): number;
  _free(p: number): void;
  _hy_wasm_check(file: number, length: number): number;
  _hy_wasm_describe(file: number, out: number): number;
  _hy_wasm_decode_cells(cells: number, count: number, grid: number, extras: number): void;
  _hy_wasm_encode_cell(grid: number, instruments: number, orders: number, cell: number, extras: number): number;
  _hy_wasm_read_block(file: number, block: number, out: number): number;
  _hy_wasm_write_block(file: number, length: number, block: number, bytes: number): number;
  _hy_wasm_add_text(file: number, length: number): number;
  _hy_wasm_reshape(file: number, shape: number, cells: number, out: number): number;
  _hy_wasm_sample(file: number, instrument: number, out: number): void;
  _hy_wasm_set_sample(file: number, length: number, instrument: number, rate: number, sample: number, size: number): number;
  _hy_wasm_wavetables(file: number, length: number, out: number): number;
  _hy_wasm_set_wavetables(file: number, length: number, packed: number, size: number): number;
  _hy_wasm_from_mod(mod: number, length: number, out: number, reports: number, report: number): number;
  _hy_wasm_double(file: number, length: number, out: number): number;
  _hy_wasm_load(file: number, length: number, rate: number): number;
  _hy_wasm_render(out: number, frames: number): number;
  _hy_wasm_order(): number;
  _hy_wasm_row(): number;
  _hy_wasm_load_counts(out: number): void;
  HEAPU8: Uint8Array;
}

export interface AmigaHybridSong {
  fourChannels: boolean;
  /** Paula period of the mix: 124 (28604 Hz) or 161 (22030 Hz). */
  period: number;
  tracks: number;
  /** Commands each cell has room for behind its first one: 0 to 3. */
  extraCommands: number;
  instruments: number;
  restart: number;
  /** Ticks per row. */
  speed: number;
  /** Mixed samples per tick. */
  tempo: number;
  /** File offset of the title and the instrument names, 0 when the file has none. */
  textOffset: number;
  orders: number[];
  patterns: Array<{ offset: number; rows: number }>;
  /** Kind of each instrument (0 sample, 1 subtractive, 2 acid, 3 rendered) and the file offset of its patch. */
  patches: Array<{ kind: number; offset: number }>;
}

/** Bytes of one cell in the file without extra commands; the grid form has the same six fields. */
export const HYBRID_CELL = 6;
/** Extra commands a cell can have. */
export const HYBRID_MAX_EXTRAS = 3;
/** Bytes of one cell, in the file and in the grid form, with its extra commands: command, 0, first and second parameter. */
export const hybridCellSize = (extras: number): number => HYBRID_CELL + 4 * extras;

let loading: Promise<AmigaHybridWasmModule> | null = null;
let loaded: AmigaHybridWasmModule | null = null;

/** The module once it is there: a parsed .hyb song has loaded it, a saved project may not have. */
export const peekAmigaHybridWasm = (): AmigaHybridWasmModule | null => loaded;

export function getAmigaHybridWasm(): Promise<AmigaHybridWasmModule> {
  loading ??= (async () => {
    const base = `${import.meta.env.BASE_URL || '/'}amiga-hybrid/AmigaHybrid`;
    const [js, wasmBinary] = await Promise.all([
      fetch(`${base}.js`).then((r) => r.text()),
      fetch(`${base}.wasm`).then((r) => r.arrayBuffer()),
    ]);
    const factory = new Function(js + '; return createAmigaHybrid;')() as (o: Record<string, unknown>) => Promise<AmigaHybridWasmModule>;
    return (loaded = await factory({ wasmBinary, print: () => {}, printErr: () => {} }));
  })().catch((err) => { loading = null; throw err; });
  return loading;
}

/** `bytes` in wasm memory while `run` runs, with `room` bytes behind them for an answer. */
function withBytes<T>(m: AmigaHybridWasmModule, bytes: Uint8Array, room: number, run: (at: number, answer: number) => T): T {
  const answer = (bytes.length + 3) & ~3;
  const at = m._malloc(answer + room);
  if (!at) throw new Error('Amiga Hybrid: out of memory');
  try {
    m.HEAPU8.set(bytes, at);
    return run(at, at + answer);
  } finally {
    m._free(at);
  }
}

/** The song data of a .hyb file. Throws the validator's reason when the player would refuse the file. */
export function describeAmigaHybrid(m: AmigaHybridWasmModule, file: Uint8Array): AmigaHybridSong {
  const count = withBytes(m, file, 0, (at) => {
    const why = m._hy_wasm_check(at, file.length);
    if (why) throw new Error(`Amiga Hybrid: ${new TextDecoder().decode(m.HEAPU8.slice(why, m.HEAPU8.indexOf(0, why)))}`);
    return m._hy_wasm_describe(at, 0);
  });
  const v = withBytes(m, file, count * 4, (at, out) => {
    m._hy_wasm_describe(at, out);
    return new Int32Array(m.HEAPU8.slice(out, out + count * 4).buffer);
  });
  const [flags, period, tracks, instruments, patterns, orders, restart, speed, tempo, textOffset] = v;
  const orderAt = 11, patternAt = orderAt + orders, patchAt = patternAt + patterns * 2;
  return {
    fourChannels: (flags & 1) !== 0, period, tracks, instruments, restart, speed, tempo, textOffset,
    extraCommands: v[patchAt + instruments * 2] ?? 0, // a wasm from before the extra commands does not give it
    orders: [...v.slice(orderAt, patternAt)],
    patterns: Array.from({ length: patterns }, (_, i) => ({ offset: v[patternAt + i * 2], rows: v[patternAt + i * 2 + 1] })),
    patches: Array.from({ length: instruments }, (_, i) => ({ kind: v[patchAt + i * 2], offset: v[patchAt + i * 2 + 1] })),
  };
}

/** Added to the number of a subtractive instrument: the block of its kind (1 live, 3 frozen), length, lowest and highest note. */
export const HYBRID_FREEZE = 256;

/** A block of the file: 1 and up the patch of that instrument, from HYBRID_FREEZE + 1 its freeze settings, 0 the effect block, -1 the names, -2 the song settings. */
export function readHybridBlock(m: AmigaHybridWasmModule, file: Uint8Array, block: number): Uint8Array {
  const size = withBytes(m, file, 0, (at) => m._hy_wasm_read_block(at, block, 0));
  return withBytes(m, file, size, (at, out) => {
    m._hy_wasm_read_block(at, block, out);
    return m.HEAPU8.slice(out, out + size);
  });
}

/** The file with one block replaced; null when the validator refuses the values. */
export function writeHybridBlock(m: AmigaHybridWasmModule, file: Uint8Array, block: number, bytes: ArrayLike<number>): Uint8Array | null {
  return withBytes(m, file, bytes.length, (at, src) => {
    m.HEAPU8.set(bytes, src);
    return m._hy_wasm_write_block(at, file.length, block, src) ? null : m.HEAPU8.slice(at, at + file.length);
  });
}

const TITLE = 32, NAME = 24;

/** The title and the instrument names of a file; no names in the file: null. */
export function readHybridNames(m: AmigaHybridWasmModule, file: Uint8Array): string[] | null {
  const text = readHybridBlock(m, file, -1);
  const field = (at: number, size: number): string => new TextDecoder('latin1').decode(text.subarray(at, at + size)).replace(/\0.*$/s, '').trim();
  return text.length ? [field(0, TITLE), ...Array.from({ length: (text.length - TITLE) / NAME }, (_, i) => field(TITLE + i * NAME, NAME))] : null;
}

/** The file with these names (title first), and those that had to be cut or hold letters the file cannot take. A file without a text block gets one. */
export function withHybridNames(m: AmigaHybridWasmModule, file: Uint8Array, names: readonly string[]): { bytes: Uint8Array; changed: string[] } {
  const before = readHybridNames(m, file);
  let bytes = before ? file : withBytes(m, file, TITLE + names.length * NAME, (at) => m.HEAPU8.slice(at, at + m._hy_wasm_add_text(at, file.length)));
  const text = readHybridBlock(m, bytes, -1);
  names.forEach((name, i) => {
    const at = i ? TITLE + (i - 1) * NAME : 0, size = i ? NAME : TITLE;
    if (name === before?.[i] || at + size > text.length) return;
    text.fill(0, at, at + size);
    for (let c = 0; c < Math.min(size, name.length); c++) text[at + c] = name.charCodeAt(c) < 256 ? name.charCodeAt(c) : 63; // '?'
  });
  bytes = writeHybridBlock(m, bytes, -1, text) ?? file;
  const saved = readHybridNames(m, bytes);
  return { bytes, changed: names.filter((name, i) => name.trim() !== (saved?.[i] ?? '')) };
}

/** The file with the patches and the freeze settings of the edited instruments, and the numbers of those the file could not take. */
export function withHybridPatches(
  m: AmigaHybridWasmModule, file: Uint8Array, instruments: ReadonlyArray<{ id: number; amigaHybrid?: Pick<AmigaHybridConfig, 'params'> & Partial<Pick<AmigaHybridConfig, 'kind' | 'frozen'>> }>,
): { bytes: Uint8Array; refused: number[] } {
  let bytes = file;
  const refused: number[] = [];
  for (const { id, amigaHybrid } of instruments) {
    if (!amigaHybrid) continue;
    const { kind, frozen } = amigaHybrid;
    const freeze = kind === 3 ? [3, frozen?.length ?? 0, frozen?.lowest ?? 0, frozen?.highest ?? 0] : kind === 1 ? [1, 0, 0, 0] : null;
    if (freeze && freeze.join() !== readHybridBlock(m, bytes, HYBRID_FREEZE + id).join()) {
      const switched = writeHybridBlock(m, bytes, HYBRID_FREEZE + id, freeze);
      if (switched) bytes = switched; else refused.push(id);
    }
    const stored = readHybridBlock(m, bytes, id);
    if (stored.length && stored.every((b, i) => b === amigaHybrid.params[i])) continue;
    const next = stored.length === amigaHybrid.params.length ? writeHybridBlock(m, bytes, id, amigaHybrid.params) : null;
    if (next) bytes = next; else if (!refused.includes(id)) refused.push(id);
  }
  return { bytes, refused };
}

/** File cells to grid fields: note, instrument, volume column, command, first and second parameter, then the extra commands. */
export function decodeHybridCells(m: AmigaHybridWasmModule, cells: Uint8Array, extras: number): Uint8Array {
  return withBytes(m, cells, cells.length, (at, out) => {
    m._hy_wasm_decode_cells(at, cells.length / hybridCellSize(extras), out, extras);
    return m.HEAPU8.slice(out, out + cells.length);
  });
}

/** Grid fields to one file cell; null when the player has no such cell. */
export function encodeHybridCell(m: AmigaHybridWasmModule, grid: Uint8Array, instruments: number, orders: number): Uint8Array | null {
  return withBytes(m, grid, grid.length, (at, out) =>
    m._hy_wasm_encode_cell(at, instruments, orders, out, (grid.length - HYBRID_CELL) / 4) ? m.HEAPU8.slice(out, out + grid.length) : null);
}

/** The tracks, order list and patterns a song gets. */
export interface HybridShape {
  /** For each track the track of the file it was, -1 for a new one. */
  tracks: number[];
  orders: number[];
  /** Rows of each pattern. */
  rows: number[];
  /** File cells of all patterns, one after the other: rows x tracks x hybridCellSize(extras). */
  cells: Uint8Array;
  extras: number;
}

/** The file with another shape; everything else in it stays. */
export function withHybridShape(m: AmigaHybridWasmModule, file: Uint8Array, { tracks, orders, rows, cells, extras }: HybridShape): Uint8Array {
  const shape = new Uint8Array(Int32Array.of(tracks.length, rows.length, orders.length, ...tracks, ...orders, ...rows, extras).buffer);
  return withBytes(m, file, shape.length + cells.length, (at, shapeAt) => {
    const cellsAt = shapeAt + shape.length;
    m.HEAPU8.set(shape, shapeAt);
    m.HEAPU8.set(cells, cellsAt);
    return withBytes(m, new Uint8Array(0), m._hy_wasm_reshape(at, shapeAt, cellsAt, 0), (_, out) =>
      m.HEAPU8.slice(out, out + m._hy_wasm_reshape(at, shapeAt, cellsAt, out)));
  });
}

/** What a cell of a ProTracker module (or, for MOD_SAMPLE_CUT, a sample) does that the song file cannot say. */
export interface HybridModReport { kind: number; /** The instrument, from 1, for MOD_SAMPLE_CUT. */ pattern: number; row: number; channel: number; command: number; param: number }

const MOD_SAMPLE_CUT = 13;
/** By kind, in the order of the enum of amiga-hybrid-wasm/src/mod_to_hyb.c. */
const MOD_REPORT_TEXTS = [
  'the player has no such command: left out',
  'arpeggio notes are up to a few cents off: ProTracker rounds them to its period table',
  'the arpeggio goes above B-3, where ProTracker reads past its period table',
  'another instrument without a new note: ProTracker changes the volume now and the sample later, the player changes both now',
  'the sound comes back after a note cut: the player has ended the note',
  'the note delay changes the instrument or the volume at once in ProTracker, or the note never plays: the player waits with both',
  'the sample offset is behind the end of the sample: the player plays nothing',
  'the note starts inside its sample because of an earlier 9xx: the cell has another command, so it starts at the beginning',
  'the period is not one of the notes of ProTracker: the nearest note is played',
  'the player counts a tempo in whole samples: it is off by less than 0.2 percent',
  'ProTracker holds the last arpeggio or vibrato pitch here: the player goes back to the note',
  'a pattern loop and a jump in one row: the player takes the jump only',
  'the cell depends on what played before it, and that differs each time: it is saved as the first time needs it',
  'the file ends inside this sample: the rest is silence',
  'the slide can run below period 0, where ProTracker wraps around: the player stops at 113',
  'the glide follows a cell of this list that already moved the pitch or its target: it starts or ends somewhere else',
  'ProTracker does not start the vibrato wave again at a note with EDx: the player does, so the wave is in another place',
];

/** One line for each kind of report and command, with how often and where first. */
export function hybridModWarnings(reports: readonly HybridModReport[]): string[] {
  const groups = new Map<string, HybridModReport[]>();
  for (const r of reports) {
    const key = `${r.kind} ${r.command === 14 ? 0xE0 | r.param >> 4 : r.command}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].map((group) => {
    const { kind, command, param } = group[0];
    if (kind === MOD_SAMPLE_CUT) return `Instrument ${group.map((r) => r.pattern).join(', ')}: ${MOD_REPORT_TEXTS[kind]}`;
    const places = group.slice(0, 3).map((r) => `pattern ${r.pattern} row ${r.row} channel ${r.channel + 1}`).join(', ');
    const name = command === 14 ? `E${(param >> 4).toString(16).toUpperCase()}x` : `${command.toString(16).toUpperCase()}xx`;
    return `${name} in ${group.length} cell(s), ${places}${group.length > 3 ? ' and more' : ''}: ${MOD_REPORT_TEXTS[kind]}`;
  });
}

/** A ProTracker module as a song file, with every cell that will not sound the same; null when it is not a module of 4 channels and 31 samples. */
export function hybridFromMod(m: AmigaHybridWasmModule, mod: Uint8Array): { bytes: Uint8Array; reports: HybridModReport[] } | null {
  const word = (at: number) => new DataView(m.HEAPU8.buffer).getInt32(at, true);
  const [size, count] = withBytes(m, mod, 4, (at, n) => [m._hy_wasm_from_mod(at, mod.length, 0, n, 0), word(n)]);
  if (!size) return null;
  const listAt = (size + 3) & ~3;
  return withBytes(m, mod, 4 + listAt + count * 6, (at, n) => {
    const out = n + 4, list = out + listAt;
    m._hy_wasm_from_mod(at, mod.length, out, n, list);
    const reports = Array.from({ length: count }, (_, i) => {
      const [kind, pattern, row, channel, command, param] = m.HEAPU8.subarray(list + i * 6, list + i * 6 + 6);
      return { kind, pattern, row, channel, command, param };
    });
    return { bytes: m.HEAPU8.slice(out, out + size), reports };
  });
}

/** The song with its samples at twice their rate, smoothing as it was; null when the player's converter refuses it (samples that overlap, or sample offsets beside a sample above 32767 Hz). */
export function withDoubledSamples(m: AmigaHybridWasmModule, file: Uint8Array): Uint8Array | null {
  const size = withBytes(m, file, 0, (at) => m._hy_wasm_double(at, file.length, 0));
  return size ? withBytes(m, file, size, (at, out) => m.HEAPU8.slice(out, out + m._hy_wasm_double(at, file.length, out))) : null;
}

export interface HybridSample { data: Int8Array; loopStart: number; loopLength: number; rate: number }

/** The sample of an instrument (from 1); empty when it has none. */
export function readHybridSample(m: AmigaHybridWasmModule, file: Uint8Array, instrument: number): HybridSample {
  const [offset, length, loopStart, loopLength, rate] = withBytes(m, file, 20, (at, out) => {
    m._hy_wasm_sample(at, instrument, out);
    return new Int32Array(m.HEAPU8.slice(out, out + 20).buffer);
  });
  return { data: new Int8Array(file.slice(offset, offset + length).buffer), loopStart, loopLength, rate };
}

/** The file with another sample, `rate` its samples per second at the base note; null when the player refuses it. */
export function withHybridSample(m: AmigaHybridWasmModule, file: Uint8Array, instrument: number, data: Int8Array, rate: number): Uint8Array | null {
  const room = data.length + 8; // behind the file, before the copy of the sample
  return withBytes(m, file, room + data.length, (at, answer) => {
    m.HEAPU8.set(new Uint8Array(data.buffer, data.byteOffset, data.length), answer + room);
    const length = m._hy_wasm_set_sample(at, file.length, instrument, rate, answer + room, data.length);
    return length ? m.HEAPU8.slice(at, at + length) : null;
  });
}

/** The wavetables of a file (block at header 0x3C, thoughts/spot/softsynth-waves/CONTROLS.md); none, or a file the player refuses: []. */
export function readHybridWavetables(m: AmigaHybridWasmModule, file: Uint8Array): HybridWavetable[] {
  const size = withBytes(m, file, 0, (at) => m._hy_wasm_wavetables(at, file.length, 0));
  if (!size) return [];
  const packed = withBytes(m, file, size, (at, out) => {
    m._hy_wasm_wavetables(at, file.length, out);
    return m.HEAPU8.slice(out, out + size);
  });
  let end = 1 + packed[0] * 2;
  return Array.from({ length: packed[0] }, (_, i) => {
    const frames = packed[1 + i * 2], power = packed[2 + i * 2], start = end;
    end += frames << power;
    return { frames, power, levels: [...packed.subarray(start, end)] };
  });
}

/** The file with these wavetables (none: without a block); null when the player refuses it, as it does while an instrument plays a wavetable that is gone. */
export function withHybridWavetables(m: AmigaHybridWasmModule, file: Uint8Array, tables: readonly HybridWavetable[]): Uint8Array | null {
  const packed = Uint8Array.from([tables.length, ...tables.flatMap((t) => [t.frames, t.power]), ...tables.flatMap((t) => t.levels)]);
  const room = packed.length + tables.length * 6 + 6; // behind the file, before the wavetables
  return withBytes(m, file, room + packed.length, (at, answer) => {
    m.HEAPU8.set(packed, answer + room);
    const length = m._hy_wasm_set_wavetables(at, file.length, answer + room, packed.length);
    return length ? m.HEAPU8.slice(at, at + length) : null;
  });
}
