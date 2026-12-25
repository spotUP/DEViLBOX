/**
 * The order list of the formats that keep one, written into the exported module.
 *
 * Their exporters write the edited cells into the module the song was loaded from and leave its order as it was. This
 * is one step behind all of them: `ORDER_TABLES` says where a format keeps its positions (the same header fields its
 * parser reads), `writeOrder` writes the song's order there. A position is copied from the loaded one that plays the
 * same pattern, so its tracks, transposes and speed stay exact; a pattern the file has no position for is refused.
 */
import type { TrackerSong } from '@engine/TrackerReplayer';
import { walkSunTronic } from '@engine/suntronic/SunTronicWalk';
import { isAProSysModule, readSections } from '@lib/import/formats/AProSysParser';
import { decodeDscModule, dscBlocks, dscSubsongEntries, encodeDscModule, type DscEntry } from '@lib/import/formats/DigitalSonixChromeModule';
import { dnsPositionLists } from '@lib/import/formats/dynamicSynthesizerGrid';
import { earAcheOrder } from '@lib/import/formats/EarAcheParser';
import { locateFashionTrackerLayout } from '@lib/import/formats/FashionTrackerParser';
import { locateHstSong } from '@lib/import/formats/JochenHippelSTModule';
import { decodeJxsModule, JXS_ROWS, jxsPlayRange } from '@lib/import/formats/jxsGrid';
import { JXS_SUBSONG_BYTES, jxsLayout } from '@lib/import/formats/jxsInstrument';
import { identifyMarkII } from '@lib/import/formats/MarkIIParser';
import { hippelGrid, hippelSubsong, readHippelTfmx } from '@lib/import/formats/HippelTfmxWalk';
import { findTFMXMagic } from '@lib/import/formats/TFMXParser';
import { layoutTables as mcmdTables, songEndBytes } from '@lib/import/formats/MCMDParser';
import { isPierreAdaneFormat } from '@lib/import/formats/PierreAdaneParser';
import { SmSong } from '@lib/import/formats/soundMasterGrid';
import { encodeSoundMasterModule, type SmPosition } from '@lib/import/formats/SoundMasterModule';
import { MARKER as SPEEDY_MARKER, findBase, parseSpeedySystemGrid } from '@lib/import/formats/SpeedySystemParser';
import { parseSunTronicV13Score } from '@lib/import/formats/SunTronicV13';
import { walkSong as walkSynthPack } from '@lib/import/formats/SynthPackParser';
import { compressTfm, decompressTfm, hasSignature, V05, V13 } from '@lib/import/formats/TFMMusicMakerParser';
import { thmPositions, thmTunes } from '@lib/import/formats/thomasHermannGrid';

interface OrderTable {
  /** File offset of the first played position. */
  at: number;
  /** Bytes of one position. */
  stride: number;
  /** The grid pattern each played position stands for, in file order. */
  loaded: number[];
  /** Grid patterns the loaded file gives. */
  patterns: number;
  /** The bytes of a position that plays grid pattern `p`. */
  record: (p: number) => Uint8Array;
  /** Most positions the format holds. */
  most: number;
  /** The list has fixed room: positions are written in place. Otherwise the bytes behind the list move. */
  fixed?: boolean;
  /** Why this file's order cannot change. */
  locked?: string;
  /** Write count and pointers for `n` positions; the bytes behind the list have moved by `moved`. A string refuses the edit. */
  finish: (out: Uint8Array, n: number, moved: number) => string | void;
  /** Patterns stored up to the highest one a position names, with the samples behind them. */
  storage?: (out: Uint8Array, n: number, moved: number) => { at: number; size: number; count: number };
  /** The whole file with `order` in it, for a format whose order is not one list of equal records. A string refuses the edit. */
  build?: (order: readonly number[]) => Uint8Array | string;
}

const u16 = (b: Uint8Array, o: number): number => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number): number => u16(b, o) * 0x10000 + u16(b, o + 2);
const put16 = (b: Uint8Array, o: number, v: number): void => { b[o] = v >> 8; b[o + 1] = v; };
const put32 = (b: Uint8Array, o: number, v: number): void => { put16(b, o, v >>> 16); put16(b, o + 2, v & 0xffff); };
const le16 = (b: Uint8Array, o: number): number => b[o] | (b[o + 1] << 8);
const le32 = (b: Uint8Array, o: number): number => le16(b, o) + le16(b, o + 2) * 0x10000;
const putLe16 = (b: Uint8Array, o: number, v: number): void => { b[o] = v; b[o + 1] = v >> 8; };
const putLe32 = (b: Uint8Array, o: number, v: number): void => { putLe16(b, o, v & 0xffff); putLe16(b, o + 2, v >>> 16); };
const tag = (b: Uint8Array, o: number, s: string): boolean => [...s].every((c, i) => b[o + i] === c.charCodeAt(0));
const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);

/** A list of pattern numbers in fixed room; `patterns` is the grid's pattern count, as the parser derives it. */
function patternList(b: Uint8Array, at: number, count: number, room: number, patterns: number,
  finish: OrderTable['finish'], extra: Partial<OrderTable> = {}): OrderTable {
  return { at, stride: 1, loaded: [...b.subarray(at, at + count)], patterns, record: (p) => Uint8Array.of(p), most: room, fixed: true, finish, ...extra };
}

/** Pattern count of a file that stores patterns up to the highest one in its list. */
const highest = (b: Uint8Array, at: number, count: number): number => Math.max(-1, ...b.subarray(at, at + count)) + 1;

/** Grid patterns of an importer that shows equal positions as one pattern: each position's pattern, and each pattern's first position. */
function sharedPatterns(count: number, key: (i: number) => string): { loaded: number[]; firsts: number[] } {
  const seen = new Map<string, number>(), firsts: number[] = [], loaded: number[] = [];
  for (let i = 0; i < count; i++) {
    const k = key(i);
    if (!seen.has(k)) seen.set(k, firsts.push(i) - 1);
    loaded.push(seen.get(k)!);
  }
  return { loaded, firsts };
}

/**
 * An order kept as several lists that step together (one per voice, or tracks beside transposes). A position is copied
 * in all of them from the first loaded one that plays the same pattern. `fixed`: the lists have room of their own.
 */
function parallelLists(b: Uint8Array, lists: { at: number; stride: number }[], loaded: number[], patterns: number, most: number, fixed: boolean,
  finish: (out: Uint8Array, n: number) => void, locked?: string): OrderTable {
  const { at, stride } = lists[0];
  return {
    at, stride, loaded, patterns, most, fixed, locked, record: () => new Uint8Array(stride), finish,
    build: (order) => {
      const from = order.map((p) => loaded.indexOf(p));
      if (from.includes(-1)) return `the file has no position that plays pattern ${order[from.indexOf(-1)]}`;
      const parts: Uint8Array[] = [];
      let done = 0;
      for (const l of lists) {
        parts.push(b.subarray(done, l.at), ...from.map((k) => b.subarray(l.at + k * l.stride, l.at + (k + 1) * l.stride)));
        done = l.at + (fixed ? order.length : loaded.length) * l.stride;
      }
      parts.push(b.subarray(done));
      const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
      parts.reduce((o, x) => { out.set(x, o); return o + x.length; }, 0);
      finish(out, order.length);
      return out;
    },
  };
}

/**
 * A table of positions shared by sub-songs. `songs` holds the offset of each sub-song's first and last position words, the
 * restart word `restart` bytes behind them; the grid plays sub-song `tune`. Sub-songs behind the played one move with the
 * table. `most` is the highest position count the player can step through.
 */
function subSongTable(b: Uint8Array, base: number, total: number, songs: number[], absolute: boolean,
  finish: (out: Uint8Array, added: number, moved: number) => void,
  { stride = 16, restart = 4, tune = 0, most = 0xffff }: { stride?: number; restart?: number | null; tune?: number; most?: number } = {}): OrderTable | null {
  const song = songs[tune];
  if (song === undefined) return null;
  const others = songs.filter((s) => s !== song);
  const first = u16(b, song), last = Math.min(u16(b, song + 2), total - 1);
  if (last < first || base + total * stride > b.length) return null;
  const shared = others.some((s) => u16(b, s + 2) > 0 && u16(b, s) <= last && u16(b, s + 2) >= first);
  const start = absolute ? 0 : first;
  const loaded = range(first - start, last - start + 1);
  return {
    at: base + first * stride, stride, loaded, patterns: absolute ? total : loaded.length, most: most - (total - loaded.length),
    record: (p) => b.subarray(base + (start + p) * stride, base + (start + p + 1) * stride),
    locked: shared ? 'another song in the file plays the same positions' : undefined,
    finish: (out, n, moved) => {
      const added = n - loaded.length;
      // The sub-song table lies before or behind the positions.
      const word = (o: number): number => (o > base ? o + moved : o);
      put16(out, word(song + 2), first + n - 1);
      if (restart !== null && u16(b, song + restart) <= last) put16(out, word(song + restart), Math.min(u16(b, song + restart), first + n - 1));
      for (const s of others) for (const o of restart === null ? [0, 2] : [0, 2, restart]) {
        const v = u16(b, s + o);
        if (v > last && v < total) put16(out, word(s + o), v + added);
      }
      finish(out, added, moved);
    },
  };
}

/** Jochen Hippel's song at `h` (its 32-byte TFMX header): `total` steps at `base`, sub-songs of first and last step. */
function hippelSteps(b: Uint8Array, h: number, base: number, stride: number, songs: number[], tune: number, absolute: boolean, total: number,
  pointers: number[] = [], from = 0): OrderTable | null {
  return subSongTable(b, base, total, songs, absolute, (out, added, moved) => {
    if (u16(b, h + 10) === total - 1) put16(out, h + 10, total - 1 + added);
    for (const o of pointers) if (from + u32(b, o) > base) put32(out, o, u32(b, o) + moved);
  }, { stride, restart: null, tune });
}

/** InStereo! 1.0 and Synthesis: one header shape; Synthesis 4.2 carries it behind its player. */
function synthesisTable(b: Uint8Array, start: number, absolute: boolean): OrderTable | null {
  const h = start + 8;
  const total = u16(b, h), samples = b[h + 8], waves = b[h + 9], instruments = b[h + 10], songCount = b[h + 11];
  const songs = h + 28 + 28 + 140 + samples * (28 + 4) + b[h + 12] * 128 + b[h + 13] * 256 + instruments * 28 + 256;
  return subSongTable(b, songs + (songCount + 1) * 14 + waves * 256, total, range(0, songCount).map((i) => songs + i * 14 + 6), absolute,
    (out, added) => put16(out, h, total + added));
}

/** IFF-like chunks: name, longword size, data. */
function chunkAt(b: Uint8Array, from: number, name: string): { at: number; size: number } | null {
  for (let o = from; o + 8 <= b.length; o += 8 + u32(b, o + 4)) if (tag(b, o, name)) return { at: o + 8, size: u32(b, o + 4) };
  return null;
}

/** AHX and HivelyTracker: position count in 12 bits at 6, name pointer at 4, positions behind the sub-song list. */
function hivelyTable(b: Uint8Array, header: number, voices: number, restartMask: number): OrderTable {
  const count = ((b[6] & 0x0f) << 8) | b[7], names = u16(b, 4), songs = b[13];
  const at = header + songs * 2, stride = voices * 2;
  return {
    at, stride, loaded: range(0, count), patterns: count, record: (p) => b.subarray(at + p * stride, at + (p + 1) * stride),
    most: Math.min(999, count + Math.floor((0xffff - names) / stride)),
    finish: (out, n, moved) => {
      out[6] = (b[6] & 0xf0) | (n >> 8);
      out[7] = n;
      put16(out, 4, names + moved);
      const restart = Math.min(u16(b, 8) & restartMask, n - 1);
      put16(out, 8, (u16(b, 8) & ~restartMask) | restart);
      for (let i = 0; i < songs; i++) put16(out, header + i * 2, Math.min(u16(b, header + i * 2), n - 1));
    },
  };
}

const UNEQUAL = "the voices' lists have different lengths, so no position holds all of them";

/** A format whose order is written only by `build`. */
function builtOrder(loaded: number[], patterns: number, most: number, build: NonNullable<OrderTable['build']>, locked?: string): OrderTable {
  return { at: 0, stride: 0, loaded, patterns, most, locked, build, record: () => new Uint8Array(0), finish: () => {} };
}

/** Psycle PSY3: the SEQD chunk holds index, count, name (zero ended) and one pattern number per position (psy3loader.c read_seqd). */
function cpsycleTable(b: Uint8Array): OrderTable | null {
  if (!tag(b, 0, 'PSY3SONG')) return null;
  let seq = -1, patterns = 0, lists = 0;
  for (let pos = 16 + le32(b, 12); pos + 12 <= b.length; pos += 12 + le32(b, pos + 8)) {
    if (tag(b, pos, 'PATD')) patterns = Math.max(patterns, le32(b, pos + 12) + 1);
    if (!tag(b, pos, 'SEQD')) continue;
    lists++;
    if (le32(b, pos + 12) === 0) seq = pos;
  }
  if (seq < 0) return null;
  let at = seq + 20;
  while (at < b.length && b[at]) at++;
  at++;
  const locked = lists > 1 ? 'the song plays several position lists at once'
    : le32(b, seq + 4) > 0 ? 'its positions have beat offsets of their own' : undefined;
  return {
    at, stride: 4, loaded: range(0, le32(b, seq + 16)).map((i) => le32(b, at + i * 4)), patterns, most: 256, locked, // MAX_SONG_POSITIONS
    record: (p) => { const r = new Uint8Array(4); putLe32(r, 0, p); return r; },
    finish: (out, n, moved) => { putLe32(out, seq + 8, le32(b, seq + 8) + moved); putLe32(out, seq + 16, n); },
  };
}

const IXS_HEADER = 0x38;

/** An iXalance file as its header and its inflated body, the packed length cleared: the form `ORDER_TABLES.ixalance` reads. */
export async function unpackIxs(file: Uint8Array): Promise<{ module: Uint8Array; tail: Uint8Array }> {
  const end = IXS_HEADER + le32(file, 16);
  const body = await through(file.slice(IXS_HEADER, end), new DecompressionStream('deflate'));
  const module = new Uint8Array(IXS_HEADER + body.length);
  module.set(file.subarray(0, IXS_HEADER));
  module.set(body, IXS_HEADER);
  putLe32(module, 16, 0);
  return { module, tail: file.slice(end) };
}

export async function packIxs({ module, tail }: { module: Uint8Array; tail: Uint8Array }): Promise<Uint8Array> {
  const packed = await through(module.slice(IXS_HEADER), new CompressionStream('deflate'));
  const file = new Uint8Array(IXS_HEADER + packed.length + tail.length);
  file.set(module.subarray(0, IXS_HEADER));
  putLe32(file, 16, packed.length);
  file.set(packed, IXS_HEADER);
  file.set(tail, IXS_HEADER + packed.length);
  return file;
}

const through = async (bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> =>
  new Uint8Array(await new Response(new Response(bytes).body!.pipeThrough(stream)).arrayBuffer());

/** iXalance, unpacked (unpackIxs): the IT order list behind the tracker header; $FE is skipped, $FF ends it. */
function ixalanceTable(b: Uint8Array): OrderTable | null {
  if (!tag(b, 0, 'IXS!') || le32(b, 16) !== 0) return null;
  const head = IXS_HEADER + le32(b, 4), count = le16(b, head + 1), at = head + 167;
  const list = b.subarray(at, at + count), stop = list.indexOf(0xff), tail = list.slice(stop < 0 ? count : stop);
  return builtOrder([...list.subarray(0, count - tail.length)].filter((p) => p !== 0xfe), le16(b, head + 7), 256 - Math.max(1, tail.length), (order) => {
    const moved = order.length + tail.length - count, out = new Uint8Array(b.length + moved);
    out.set(b.subarray(0, at));
    out.set(order, at);
    out.set(tail, at + order.length);
    out.set(b.subarray(at + count), at + count + moved);
    putLe16(out, head + 1, count + moved);
    // The offsets of the two sample sections behind the tracker data.
    for (const o of [8, 12]) putLe32(out, o, le32(b, o) + moved);
    return out;
  });
}

/** Jochen Hippel TFMX (4 and 7 voices): the subsong plays its range of the track table, one step per position. */
function hippelTfmxTable(b: Uint8Array, tune = 0): OrderTable | null {
  const m = readHippelTfmx(b);
  if (!m || tune >= m.nSongs) return null;
  const { first, last } = hippelSubsong(m, tune), n = last - first + 1;
  const { steps } = hippelGrid(m, tune);
  if (steps.length !== n || steps.some((s, i) => s.step !== first + i)) return null;
  const shared = range(0, m.nSongs).some((s) => {
    const other = hippelSubsong(m, s);
    return s !== tune && other.first <= last && other.last >= first;
  });
  const at = m.trackOff + first * m.stepLen;
  return {
    at, stride: m.stepLen, loaded: range(0, n), patterns: n, most: n, fixed: true, locked: shared ? 'another song in the file plays the same positions' : undefined,
    record: (p) => b.subarray(at + p * m.stepLen, at + (p + 1) * m.stepLen),
    finish: (out, k) => put16(out, m.songTabOff + tune * m.songEntrySize + 2, first + k - 1),
  };
}

/** Per layout id: where the module `b` keeps its order, or null when it is not a file of that shape. */
export const ORDER_TABLES: Record<string, (b: Uint8Array, tune?: number) => OrderTable | null> = {
  cpsycle: cpsycleTable,
  ixalance: ixalanceTable,
  tfmx7v: hippelTfmxTable,
  synthesis: (b) => synthesisTable(b, b[0] === 0x53 ? 0 : 0x1f0e, true),
  inStereo1: (b) => synthesisTable(b, 0, false),
  inStereo2: (b) => {
    if (!tag(b, 8, 'STBL')) return null;
    const songs = u32(b, 12), table = 16 + songs * 10;
    if (!tag(b, table, 'OVTB')) return null;
    return subSongTable(b, table + 8, u32(b, table + 4), range(0, songs).map((i) => 18 + i * 10), false,
      (out, added) => put32(out, table + 4, u32(b, table + 4) + added), { most: 0x7fff }); // instereo2.c steps with a signed word
  },
  sonicArranger: (b) => {
    // Chunks behind SOARV1.0, or a player ($4EFA) whose song starts with eight offsets, the position table's second.
    const player = u16(b, 0) === 0x4efa;
    const lea = u16(b, 2) + 8, song = lea + u16(b, lea);
    const songsAt = player ? song + u32(b, song) : 16;
    const songs = player ? Math.floor((u32(b, song + 4) - u32(b, song)) / 12) : u32(b, 12);
    const table = songsAt + songs * 12;
    if (!player && !tag(b, table, 'OVTB')) return null;
    const base = player ? song + u32(b, song + 4) : table + 8;
    const total = player ? Math.floor((u32(b, song + 8) - u32(b, song + 4)) / 16) : u32(b, table + 4);
    const valid = range(0, songs).map((i) => songsAt + i * 12 + 4).filter((s) => u16(b, s + 2) !== 0xffff && u16(b, s + 4) !== 0xffff);
    return subSongTable(b, base, total, valid, true, (out, added, moved) => {
      if (!player) put32(out, table + 4, total + added);
      else for (let i = 2; i < 8; i++) put32(out, song + i * 4, u32(b, song + i * 4) + moved);
    }, { most: 0x7fff }); // sonic_arranger.c steps with a signed word
  },
  soundMon: (b) => {
    const count = u16(b, 30), at = 512;
    const patterns = (o: Uint8Array, n: number): number => Math.max(0, ...range(0, n * 4).map((i) => u16(o, at + i * 4)));
    return {
      at, stride: 16, loaded: range(0, count), patterns: count, record: (p) => b.subarray(at + p * 16, at + (p + 1) * 16), most: 0xffff,
      finish: (out, n) => put16(out, 30, n),
      storage: (out, n) => ({ at: at + n * 16, size: 48, count: patterns(out, n) }),
    };
  },
  futureComposer: (b) => {
    const at = tag(b, 0, 'FC14') ? 180 : 100, count = Math.floor(u32(b, 4) / 13), end = at + u32(b, 4);
    return {
      at, stride: 13, loaded: range(0, count), patterns: count, record: (p) => b.subarray(at + p * 13, at + (p + 1) * 13),
      most: 0x7fff, // FC_MAX_SEQUENCES of the replayer
      finish: (out, n, moved) => {
        put32(out, 4, n * 13);
        for (const o of [8, 16, 24, 32, 36]) if (u32(b, o) >= end && u32(b, o) <= b.length) put32(out, o, u32(b, o) + moved);
      },
    };
  },
  pumaTracker: (b) => {
    // Positions with the same tracks, transposes and speed are one grid pattern (PumaTrackerParser).
    const count = u16(b, 12) + 1, at = 80;
    const { loaded, firsts } = sharedPatterns(count, (i) => b.subarray(at + i * 14, at + i * 14 + 13).join());
    return {
      at, stride: 14, loaded, patterns: firsts.length, record: (p) => b.subarray(at + firsts[p] * 14, at + (firsts[p] + 1) * 14), most: 256,
      finish: (out, n, moved) => {
        put16(out, 12, n - 1);
        for (let i = 0; i < 10; i++) if (u32(b, 20 + i * 4)) put32(out, 20 + i * 4, u32(b, 20 + i * 4) + moved);
      },
    };
  },
  kris: (b) => {
    const count = b[956], at = 958;
    // Synthetic waves (64 bytes each) lie before the tracks, up to the highest one an instrument names.
    const waves = Math.max(0, ...range(0, 31).map((i) => 22 + i * 30).filter((o) => b[o] === 0).flatMap((o) => [1, 5, 10, 19].map((k) => b[o + k])));
    return {
      at, stride: 8, loaded: range(0, count), patterns: count, record: (p) => b.subarray(at + p * 8, at + (p + 1) * 8), most: 128, fixed: true,
      finish: (out, n) => { out[956] = n; out[957] = Math.min(b[957], n - 1); },
      storage: (out, n) => ({ at: 1982 + waves * 64, size: 256, count: Math.max(...range(0, n * 4).map((i) => out[at + i * 2])) + 1 }),
    };
  },
  soundControl: (b) => {
    const at = 64 + u32(b, 0x10) + u32(b, 0x14), count = Math.floor(u32(b, 0x18) / 12);
    return {
      at, stride: 12, loaded: range(0, count), patterns: count, record: (p) => b.subarray(at + p * 12, at + (p + 1) * 12), most: 0xffff,
      finish: (out, _n, moved) => put32(out, 0x18, u32(b, 0x18) + moved),
    };
  },
  zoundMonitor: (b) => {
    const total = b[0] + 1, from = b[2], to = b[3], table = 869;
    return {
      at: table + from * 16, stride: 16, loaded: range(from, to), patterns: total, record: (p) => b.subarray(table + p * 16, table + (p + 1) * 16),
      most: Math.max(0, to - from) + 255 - Math.max(b[0], to),
      finish: (out, n) => { out[0] = b[0] + n - (to - from); out[3] = from + n; },
    };
  },
  hivelyAHX: (b) => (tag(b, 0, 'THX') ? hivelyTable(b, 14, 4, 0xffff) : null),
  hivelyHVL: (b) => (tag(b, 0, 'HVL') ? hivelyTable(b, 16, (b[8] >> 2) + 4, 0x3ff) : null),
  oktalyzer: (b) => {
    const length = chunkAt(b, 8, 'PLEN'), list = chunkAt(b, 8, 'PATT'), patterns = chunkAt(b, 8, 'SLEN');
    if (!length || !list || !patterns) return null;
    return patternList(b, list.at, u16(b, length.at), list.size, u16(b, patterns.at), (out, n) => put16(out, length.at, n));
  },
  med_mmd0: (b) => mmdTable(b),
  med_mmd1: (b) => mmdTable(b),
  tomyTracker: (b) => ({
    // Words with the pattern number times 1024; the restart word at $1ba counts from one.
    at: 448, stride: 2, loaded: range(0, b[445]).map((i) => b[448 + i * 2] >> 2), patterns: (u32(b, 4) - 704) / 1024,
    record: (p) => Uint8Array.of(p << 2, 0), most: 128, fixed: true,
    finish: (out, n) => { out[445] = n; put16(out, 0x1ba, Math.min(u16(b, 0x1ba), n)); },
  }),
  ems: (b) => patternList(b, 6, u16(b, 2), 128, u16(b, 4) + 1, (out, n) => put16(out, 2, n)),
  multiMediaSound: (b) => patternList(b, 0x434, b[0x432], 128, highest(b, 0x434, b[0x432]), (out, n) => { out[0x432] = n; },
    { storage: (out, n) => ({ at: 0x4b8, size: 1024, count: highest(out, 0x434, n) }) }),
  artOfNoise: (b) => {
    const info = chunkAt(b, 46, 'INFO'), list = chunkAt(b, 46, 'PLST');
    if (!info || !list) return null;
    const count = b[info.at + 1];
    return {
      at: list.at, stride: 1, loaded: range(0, count), patterns: count, record: (p) => b.subarray(list.at + p, list.at + p + 1),
      most: Math.min(255, list.size), fixed: true,
      finish: (out, n) => { out[info.at + 1] = n; if (b[info.at + 2] >= n) out[info.at + 2] = 0; },
    };
  },
  pt41: (b) => {
    const patterns = highest(b, 952, 128);
    return patternList(b, 952, b[950], 128, patterns, (out, n) => {
      out[950] = n;
      // The player counts the patterns over all 128 entries, so the highest one stays named behind the song's end.
      if (highest(out, 952, 128) < patterns) {
        if (n === 128) return `pattern ${patterns - 1} must stay in an order of 128 positions`;
        out[952 + 127] = patterns - 1;
      }
    });
  },
  mmdc: (b) => mmdTable(b, 'MMDC'),
  monotone: (b) => {
    const end = b.indexOf(0xff, 95), count = (end < 0 ? 351 : Math.min(end, 351)) - 95;
    return patternList(b, 95, count, 255, b[92], (out, n) => { out[95 + n] = 0xff; });
  },
  dss: (b) => {
    const at = 0x59e, count = u16(b, 0x59c);
    return patternList(b, at, count, 128, highest(b, at, count), (out, n) => put16(out, 0x59c, n),
      { storage: (out, n) => ({ at: 0x61e, size: 1024, count: highest(out, at, n) }) });
  },
  davidHanney: (b) => {
    const list = chunkAt(b, 4, 'SEQU'), info = chunkAt(b, 4, 'INFO');
    if (!tag(b, 0, 'DSNG') || !list || !info) return null;
    const blocks: number[] = [];
    for (let o = 4; o + 8 <= b.length; o += 8 + u32(b, o + 4)) if (tag(b, o, 'BLK')) blocks.push(b[o + 3]);
    const { at, size } = list, count = Math.min(u16(b, info.at), size);
    return {
      at, stride: 1, loaded: [...b.subarray(at, at + count)].map((id) => Math.max(0, blocks.indexOf(id))), patterns: blocks.length,
      record: (p) => Uint8Array.of(blocks[p]), most: 0xffff,
      finish: (out, n, moved) => { put32(out, at - 4, size + moved); put16(out, info.at + moved, n); },
    };
  },
  digitalSonixChrome: (b, tune = 0) => {
    // Entries of (first row, repeats, rows): the grid shows each block once and a repeated entry as that many positions.
    const m = decodeDscModule(b), blocks = dscBlocks(m), entries = dscSubsongEntries(m, tune);
    if (entries.length === 0) return null;
    const played = entries.filter((e) => e.rows > 0);
    const block = (e: DscEntry): number => blocks.findIndex((x) => x.firstRow === e.firstRow && x.rows === e.rows);
    return {
      at: 12, stride: 0, loaded: played.flatMap((e) => Array<number>(e.repeats).fill(block(e))), patterns: blocks.length,
      record: () => new Uint8Array(0), most: Infinity, finish: () => {},
      build: (order) => {
        const list: DscEntry[] = [];
        let run = -1;
        for (const p of order) {
          const last = list[list.length - 1];
          if (p === run && last.repeats < 255) last.repeats++;
          else list.push({ firstRow: blocks[p].firstRow, repeats: 1, rows: blocks[p].rows });
          run = p;
        }
        const all = [...m.entries];
        all.splice(m.entries.indexOf(entries[0]), entries.length, ...list);
        return all.length > 255 ? `the file holds at most 255 song entries, the order needs ${all.length}` : encodeDscModule({ ...m, entries: all });
      },
    };
  },
  glueMon: (b) => {
    // A byte with the list's size, then the list; the size places the patterns, and the end marks fill the rest.
    const at = 159, room = b[158], count = b.indexOf(0xff, at) - at;
    if (count < 1 || count >= room) return null;
    return {
      at, stride: 1, loaded: [...b.subarray(at, at + count)], patterns: highest(b, at, count), record: (p) => Uint8Array.of(p),
      most: count + Math.floor((0x68 - room) / 2) * 2,
      finish: (out, n, moved) => { out[158] = room + moved; out.fill(0xff, at + n, at + room + moved); },
    };
  },
  majortom: (b) => {
    // Transposes stand in a second list. The grid has a pattern per file pattern, then one per further transpose of it (MajorTomParser).
    const at = 0x140, count = b[0x13a], stored = Math.min(Math.floor((b.length - 0x6240) / 1024), highest(b, at, count));
    const views = range(0, stored).map((fp) => ({ fp, transpose: null as number | null })), loaded: number[] = [];
    for (let i = 0; i < count; i++) {
      const fp = b[at + i], transpose = b[at + 0x100 + i];
      if (fp >= stored) continue;
      views[fp].transpose ??= transpose;
      const seen = views.findIndex((v) => v.fp === fp && v.transpose === transpose);
      loaded.push(seen < 0 ? views.push({ fp, transpose }) - 1 : seen);
    }
    if (loaded.length !== count) return null;
    return parallelLists(b, [{ at, stride: 1 }, { at: at + 0x100, stride: 1 }], loaded, views.length, 255, true,
      (out, n) => { out[0x13a] = n; out[0x13c] = Math.min(b[0x13c], n - 1); });
  },
  synTracker: (b) => {
    const count = Math.max(1, Math.min(u16(b, 0x10), 128));
    return parallelLists(b, range(0, 8).map((i) => ({ at: 0x614 + i * 128, stride: 1 })), range(0, count), count, 128, true, (out, n) => put16(out, 0x10, n));
  },
  tronic: (b) => {
    // Restart and length words per voice, then a list per voice of (pattern, transpose). Each voice loops on its own.
    const lengths = range(0, 4).map((v) => u16(b, v * 4 + 2)), count = Math.max(...lengths) / 2;
    const lists = lengths.map((_, v) => ({ at: 16 + lengths.slice(0, v).reduce((n, x) => n + x, 0), stride: 2 }));
    const { loaded, firsts } = sharedPatterns(count, (i) => lists.map((l, v) => (i * 2 < lengths[v] ? u16(b, l.at + i * 2) : '-')).join());
    return parallelLists(b, lists, loaded, firsts.length, 0x3fff, false, (out, n) => {
      for (let v = 0; v < 4; v++) { put16(out, v * 4 + 2, n * 2); put16(out, v * 4, Math.min(u16(b, v * 4), (n - 1) * 2)); }
    }, lengths.some((l) => l !== lengths[0]) ? 'its four voices have lists of different length' : undefined);
  },
  actionamics: (b) => {
    // Three tables (track, note transpose, instrument transpose) of four lists each; the songs name positions by a byte.
    const length = (i: number): number => u32(b, 2 + i * 4), info = 62 + length(0), at = info + length(1), room = length(2), total = room / 4;
    const songsAt = at + room * 3 + range(5, 11).reduce((n, i) => n + length(i), 0);
    const songs = range(0, Math.floor(length(11) / 4)).map((i) => songsAt + i * 4).filter((o) => u32(b, o) !== 0);
    if (songs.length === 0 || length(3) !== room || length(4) !== room) return null;
    const song = songs[0], first = b[song], last = b[song + 1], count = last - first + 1;
    if (count < 1 || last >= total) return null;
    const lists = range(0, 12).map((i) => ({ at: at + i * total + first, stride: 1 }));
    return parallelLists(b, lists, range(0, count), count, 256 - (total - count), false, (out, n) => {
      const added = n - count, moved = added * 12;
      for (const i of [2, 3, 4]) put32(out, 2 + i * 4, room + added * 4);
      put32(out, info, u32(b, info) + moved);
      out[song + moved + 1] = first + n - 1;
      out[song + moved + 2] = Math.min(b[song + 2], first + n - 1);
      for (const s of songs.slice(1)) for (let i = 0; i < 3; i++) if (b[s + i] > last) out[s + moved + i] = b[s + i] + added;
    }, songs.slice(1).some((s) => b[s] <= last && b[s + 1] >= first) ? 'another song in the file plays the same positions' : undefined);
  },
  digitalMugician: (b) => {
    // Eight songs, a step count and a header each; Mugician II plays two of them side by side.
    const counts = range(0, 8).map((i) => u32(b, 28 + i * 4)), two = b[9] === 0x32;
    const list = (i: number) => ({ at: 204 + 8 * counts.slice(0, i).reduce((n, x) => n + x, 0), stride: 8 });
    const song = range(0, 8).find((i) => counts[i] > 0 && counts[i] === b[76 + i * 16 + 3]
      && b.subarray(list(i).at, list(i).at + counts[i] * 8).some((x) => x !== 0));
    if (song === undefined) return null;
    const count = counts[song], songs = two ? [song, song + 1] : [song];
    if (two && !(counts[song + 1] >= count)) return null;
    const lists = songs.map(list);
    const { loaded, firsts } = sharedPatterns(count, (i) => lists.map((l) => b.subarray(l.at + i * 8, l.at + (i + 1) * 8).join()).join());
    return parallelLists(b, lists, loaded, firsts.length, 255, false, (out, n) => {
      for (const s of songs) {
        put32(out, 28 + s * 4, counts[s] + n - count);
        out[76 + s * 16 + 3] = b[76 + s * 16 + 3] + n - count;
      }
      out[76 + song * 16 + 1] = Math.min(b[76 + song * 16 + 1], n - 1);
    });
  },
  psa: (b) => {
    const list = u32(b, 44), store = u32(b, 48), songs = range(0, (u32(b, 40) - 56) / 8).map((i) => 56 + i * 8);
    const start = u16(b, 56), end = u16(b, 58), at = list + start, count = (end - start) / 2;
    const all = songs.flatMap((s) => range(0, (u16(b, s + 2) - u16(b, s)) / 2).map((i) => u16(b, list + u16(b, s) + i * 2)));
    const patterns = Math.min(Math.floor((b.length - store) / 1024), Math.max(0, ...all) + 1);
    const next = Math.min(store - list, ...songs.slice(1).map((s) => u16(b, s)).filter((o) => o >= end));
    return {
      at, stride: 2, loaded: range(0, count).map((i) => u16(b, at + i * 2)), patterns, record: (p) => Uint8Array.of(p >> 8, p),
      // shortcut: the list grows only into free room up to the next list or the patterns; more needs every address in the instruments moved.
      most: Math.floor((next - start) / 2), fixed: true,
      locked: songs.slice(1).some((s) => u16(b, s) < end && u16(b, s + 2) > start) ? 'another song in the file plays the same positions' : undefined,
      finish: (out, n) => {
        put16(out, 58, start + n * 2);
        if (u16(b, 60) !== 0xffff) put16(out, 60, Math.min(u16(b, 60), start + (n - 1) * 2));
      },
    };
  },
  sonicArrangerSas: (b) => {
    // Pattern words of four voices per position in fixed room; the header names the first position and the one behind the last.
    const first = u32(b, 4), at = 0x10 + first * 8;
    let count = 0;
    while (first + count < 512 && (count === 0 || first + count !== u32(b, 8)) && u16(b, at + count * 8) !== 0xffff) count++;
    return {
      at, stride: 8, loaded: range(0, count), patterns: count, record: (p) => b.subarray(at + p * 8, at + (p + 1) * 8), most: 512 - first, fixed: true,
      finish: (out, n) => put32(out, 8, first + n),
    };
  },
  tme: (b) => {
    const at = 0x1aaa, count = u16(b, 0x1a84), songs = range(0, 16).map((i) => 4 + i * 4);
    return {
      at, stride: 12, loaded: range(0, count), patterns: count, record: (p) => b.subarray(at + p * 12, at + (p + 1) * 12), most: 255,
      locked: songs.slice(1).some((s) => b[s + 1] > b[s]) ? 'the file holds several songs in one position list' : undefined,
      finish: (out, n) => { put16(out, 0x1a84, n); out[5] = b[5] >= count ? n : Math.min(b[5], n); out[4] = Math.min(b[4], n - 1); },
    };
  },
  markII: (b) => {
    // The row count and the offsets of the sequences and samples behind the rows are words in the module's own player.
    const l = identifyMarkII(b);
    if (!l) return null;
    const at = l.data, count = u16(b, l.songRows);
    return {
      at, stride: 8, loaded: range(0, count), patterns: count, record: (p) => b.subarray(at + p * 8, at + (p + 1) * 8), most: 0x7fff >> 3,
      finish: (out, n, moved) => {
        put16(out, l.songRows, n);
        for (const o of [l.sequenceOffset, l.sequenceOffset + 4]) put32(out, o, u32(b, o) + moved);
      },
    };
  },
  peterVerswyvelenPacker: (b) => {
    const count = u16(b, 250), at = 256 + u16(b, 248) * 2;
    const { loaded, firsts } = sharedPatterns(count, (i) => b.subarray(at + i * 8, at + (i + 1) * 8).join());
    return {
      at, stride: 8, loaded, patterns: firsts.length, record: (p) => b.subarray(at + firsts[p] * 8, at + (firsts[p] + 1) * 8), most: 0xffe,
      finish: (out, n) => {
        if (n & 1) return `its player takes only an even number of positions, the order has ${n}`;
        put16(out, 250, n);
        put16(out, 252, Math.min(u16(b, 252), n - 1));
      },
    };
  },
  hippelCoSo: (b, tune = 0) => {
    const [base, songs, headers] = [16, 20, 24].map((o) => u32(b, o));
    const list = range(0, Math.max(1, Math.floor((headers - songs) / 6))).map((i) => songs + i * 6).filter((o) => u16(b, o + 2) > u16(b, o));
    return hippelSteps(b, 32, base, 12, list, tune, false, Math.floor((songs - base) / 12), [20, 24, 28]);
  },
  jochenHippelST: (b, tune = 0) => {
    const song = locateHstSong(b);
    if (!song) return null;
    const s = song.offset, packed = song.magic === 'COSO', h = packed ? s + 32 : s, word = (i: number): number => u16(b, h + 4 + i * 2);
    const base = packed ? s + u32(b, s + 16) : h + 32 + (word(0) + word(1) + 2) * 64 + (word(2) + 1) * word(4), total = word(3) + 1;
    const songs = base + total * 12;
    return hippelSteps(b, h, base, 12, range(0, word(6)).map((i) => songs + i * 6), tune, true, total,
      packed ? range(5, 8).map((i) => s + i * 4) : [], s);
  },
  preTracker: (b) => {
    // Version 1.e keeps a restart and a count per sub-song before the positions; the grid shows the first sub-song.
    const posd = u32(b, 4), songs = b[3] === 0x1e, at = songs ? posd + (b[0x5a] || 1) * 8 : posd;
    const countAt = songs ? posd + 3 : 0x3e, restart = songs ? posd : 0x3c, count = b[countAt];
    const { loaded, firsts } = sharedPatterns(count, (i) => b.subarray(at + i * 8, at + (i + 1) * 8).join());
    return {
      at, stride: 8, loaded, patterns: firsts.length, record: (p) => b.subarray(at + firsts[p] * 8, at + (firsts[p] + 1) * 8), most: 255,
      finish: (out, n, moved) => {
        out[countAt] = n;
        out[restart] = Math.min(b[restart], n - 1);
        for (const o of [8, 12, 16]) if (u32(b, o) > at) put32(out, o, u32(b, o) + moved);
      },
    };
  },
  tfmMusicMaker: (b) => {
    const layout = hasSignature(b) ? V13 : V05, end = { pos: 0 };
    const h = decompressTfm(b, layout, end);
    if (!h) return null;
    const count = h[layout.positionsCount] || 256, list = h.subarray(layout.positions, layout.positions + count);
    const { loaded, firsts } = sharedPatterns(count, (i) => String(list[i]));
    return builtOrder(loaded, firsts.length, 256, (order) => {
      const made = h.slice();
      order.forEach((p, i) => { made[layout.positions + i] = list[firsts[p]]; });
      made[layout.positionsCount] = order.length & 0xff;
      made[layout.loopPosition] = Math.min(h[layout.loopPosition], order.length - 1);
      const packed = compressTfm(made, layout), out = new Uint8Array(packed.length + b.length - end.pos);
      out.set(packed);
      out.set(b.subarray(end.pos), packed.length);
      return out;
    });
  },
  jxs: (b, tune = 0) => jxsTable(b, tune),
  deltaMusic1: (b) => {
    if (!tag(b, 0, 'ALL ')) return null;
    const sizes = range(0, 4).map((v) => u32(b, 4 + v * 4));
    const starts = (l: number[]): number[] => l.map((_, v) => l.slice(0, v).reduce((a, x) => a + x, 104));
    const ats = starts(sizes);
    // A track plays up to its $FFFF marker; the marker and the jump target behind it move with the end.
    const counts = sizes.map((size, v) => {
      const end = range(0, size / 2).find((i) => u16(b, ats[v] + i * 2) === 0xffff);
      return end ?? size / 2;
    });
    const count = Math.max(...counts);
    return parallelLists(b, ats.map((at) => ({ at, stride: 2 })), range(0, count), count, 0x7fff, false, (out, n) => {
      const now = sizes.map((size) => size + (n - count) * 2);
      starts(now).forEach((at, v) => {
        put32(out, 4 + v * 4, now[v]);
        const target = at + n * 2 + 2;
        if (now[v] < (n + 2) * 2) return;
        const word = u16(out, target);
        if ((word & 0x7ff) >= n) put16(out, target, (word & ~0x7ff) | (n - 1));
      });
    }, counts.some((c) => c !== count) ? UNEQUAL : undefined);
  },
  deltaMusic2: (b) => {
    // Per voice the byte offset it repeats from and the byte length, then the four tracks back to back.
    const sizes = range(0, 4).map((v) => u16(b, 0xfcc + v * 4)), count = Math.max(...sizes) / 2;
    return parallelLists(b, sizes.map((_, v) => ({ at: sizes.slice(0, v).reduce((a, x) => a + x, 0xfda), stride: 2 })), range(0, count), count, 0x3fff, false, (out, n) => {
      for (let v = 0; v < 4; v++) {
        put16(out, 0xfca + v * 4, Math.min(u16(b, 0xfca + v * 4), (n - 1) * 2));
        put16(out, 0xfcc + v * 4, n * 2);
      }
    }, sizes.some((s) => s !== count * 2) ? UNEQUAL : undefined);
  },
  sidMon2: (b) => {
    // Patterns, note transposes and instrument transposes: three blocks of one list per voice.
    const count = b[2] + 1;
    return parallelLists(b, range(0, 12).map((i) => ({ at: 58 + u32(b, 6) + u32(b, 10) + i * count, stride: 1 })), range(0, count), count, 256, false, (out, n) => {
      out[2] = n - 1;
      for (const o of [14, 18, 22]) put32(out, o, n * 4);
    }, [14, 18, 22].some((o) => u32(b, o) !== count * 4) ? UNEQUAL : undefined);
  },
  soundMaster: (b) => soundMasterTable(b),
  dynamicSynthesizer: (b, tune = 0) => {
    const l = dnsPositionLists(b, tune);
    if (!l) return null;
    const loaded = range(0, l.count);
    // shortcut: the 18 byte tables have no stored length, so a longer order is refused; more needs every table moved in the player's code.
    return builtOrder(loaded, l.count, l.count, (order) => {
      const out = b.slice(), n = order.length;
      for (const at of l.lists) order.forEach((p, i) => { out[at + i] = b[at + p]; });
      if (l.lists.some((at) => order.some((p, i) => out[at + i] !== b[at + p]))) return "the voices' lists overlap in the file";
      put16(out, l.endAt, u16(b, l.endAt) + n - l.count);
      put16(out, l.loopAt, Math.min(u16(b, l.loopAt), l.first + n - 1));
      return out;
    }, l.shared ? 'another song in the file plays the same positions' : undefined);
  },
  earAche: (b) => {
    // Jump entries ($FFFF, target) link the positions; the new list is written from entry 0 on with one jump behind it.
    const t = earAcheOrder(b);
    if (!t || t.order.length === 0) return null;
    const n = t.order.length;
    return builtOrder(range(0, n), n, Math.min(255, t.room - 1), (order) => {
      const out = b.slice();
      order.forEach((p, i) => out.set(b.subarray(t.at + t.order[p] * 4, t.at + t.order[p] * 4 + 4), t.at + i * 4));
      put16(out, t.at + order.length * 4, 0xffff);
      put16(out, t.at + order.length * 4 + 2, Math.min(t.restart, order.length - 1));
      return out;
    });
  },
  pierreAdane: pierreAdaneTable,
  fashionTracker: (b) => {
    const l = locateFashionTrackerLayout(b);
    if (!l) return null;
    const patterns = highest(b, l.orderOff, l.songLength);
    if (l.patternDataOff + patterns * 1024 > b.length) return null; // the importer leaves those positions out
    return patternList(b, l.orderOff, l.songLength, l.songLength, patterns, (out, n) => put32(out, l.songLengthAt, n));
  },
  speedySystem: (b) => {
    // Four pointer tables of 256 positions. The song ends at an end cell of voice 0: at the top of a position that is not
    // shown, which moves behind the new order, or inside the last pattern, which then has to stay the last.
    const base = findBase(b), grid = base < 0 ? null : parseSpeedySystemGrid(b, base);
    if (!grid) return null;
    const count = grid.patterns.length, inside = grid.patterns[count - 1].length < 16;
    return builtOrder(range(0, count), count, inside ? 256 : 255, (order) => {
      if (u32(b, base + order[0] * 4) !== SPEEDY_MARKER) return 'the player finds the song by the first position, which has to keep its pattern on voice 1';
      if (inside && order.indexOf(count - 1) !== order.length - 1) return `pattern ${count - 1} ends the song and has to stay the last position`;
      const out = b.slice(), list = inside || count > 255 ? order : [...order, count];
      for (let v = 0; v < 4; v++) list.forEach((p, i) => out.set(b.subarray(base + v * 0x400 + p * 4, base + v * 0x400 + p * 4 + 4), base + v * 0x400 + i * 4));
      return out;
    });
  },
  thomasHermann: (b, tune = 0) => {
    const tunes = thmTunes(b), t = tunes[tune];
    if (!t) return null;
    const places = thmPositions(t), n = places.length, fixed = tunes.length > 1;
    const shared = tunes.some((x, i) => i !== tune && thmPositions(x).some((p) => places.includes(p)));
    return builtOrder(range(0, n), n, fixed ? n : 256, (order) => {
      if (fixed && order.length !== n) return `the player holds the length of this song, ${n} positions`;
      const out = b.slice();
      order.forEach((p, i) => {
        const to = (t.start + i) & 0xff, from = places[p];
        for (let v = 0; v < 4; v++) {
          out.set(b.subarray(0x40 + (v * 256 + from) * 4, 0x44 + (v * 256 + from) * 4), 0x40 + (v * 256 + to) * 4);
          out[0x1040 + v * 256 + to] = b[0x1040 + v * 256 + from];
        }
      });
      if (!fixed) {
        out[0x21] = t.start + order.length - 1;
        if (((t.loop - t.start) & 0xff) >= order.length) out[0x20] = out[0x21];
      }
      // The modules with several songs are known by the end of their highest pattern.
      return thmTunes(out).length === tunes.length ? out : 'the order leaves out the pattern that tells the player which module this is';
    }, shared ? 'another song in the file plays the same positions' : undefined);
  },
  synthPack: synthPackTable,
  aProSys: aProSysTable,
  mcmd: (b) => {
    // The importer shows the player's own song end row as one more pattern; the file does not hold it.
    const m = mcmdTables(b);
    if (!m) return null;
    const songs = range(0, u16(b, 14)).map((i) => m.subsongs + i * 8);
    const t = subSongTable(b, m.tracks, m.trackRows, songs, false, (out, added) => put16(out, 10, m.trackRows + added), { stride: 12, restart: 6, most: Math.floor(0x7fff / 12) });
    if (!t) return null;
    const n = t.loaded.length, rows = parallelLists(b, [t], t.loaded, n, t.most, false, (out, k) => { t.finish(out, k, (k - n) * 12); });
    // A command above $7F keeps the instrument transpose of the position before.
    const carried = range(0, n * 4).some((i) => b[t.at + i * 3 + 2] > 0x7f);
    return builtOrder(range(0, n + 1), n + 1, t.most + 1, (order) => {
      if (order.length < 2 || order.indexOf(n) !== order.length - 1) return `pattern ${n} is the end of the song and has to stay the last position`;
      const out = rows.build!(order.slice(0, -1));
      if (typeof out === 'string') return out;
      // The end pattern can lie behind the list, in bytes a longer or shorter list moves.
      const now = mcmdTables(out);
      return now && same(songEndBytes(out, now), songEndBytes(b, m)) ? out : 'a list of this length moves other data into the pattern the player plays at the end of the song';
    }, t.locked ?? (carried ? 'a position takes its instrument transpose from the position before' : undefined));
  },
  tfmx: tfmxTable,
  sunTronic: (b, tune = 0) => {
    // V1.3 only. The track pointers are relocated and the list ends at a long without relocation, so the end cannot move.
    let score: ReturnType<typeof parseSunTronicV13Score>, played: number[];
    try { score = parseSunTronicV13Score(b); played = walkSunTronic(score, { subsong: tune }).voices[0].map((g) => g.position); } catch { return null; }
    const song = score.subsongs[tune];
    if (!song) return null;
    // The importer shows the positions the replayer walks.
    const n = Math.max(-1, ...played.filter((p) => p < song.entries.length)) + 1;
    if (n === 0) return null;
    const at = score.h1FileOffset + song.sequenceOff, end = song.sequenceOff + song.entries.length * 0x14;
    const shared = score.subsongs.some((s) => s !== song && s.sequenceOff < end && s.sequenceOff + s.entries.length * 0x14 > song.sequenceOff);
    return {
      at, stride: 0x14, loaded: range(0, n), patterns: n, most: n, fixed: true, record: (p) => b.subarray(at + p * 0x14, at + (p + 1) * 0x14),
      locked: shared ? 'another song in the file plays the same positions' : undefined,
      finish: (_out, k) => (k < n ? `the end of the list cannot move, so the order keeps ${n} positions` : undefined),
    };
  },
};

/**
 * JayTrax: every channel has 256 entries of pattern and row count (little endian), and the grid cuts their timeline in bars
 * of 64 rows. The entries of a bar move together, so each bar in the order has to start and end between two entries.
 */
function jxsTable(b: Uint8Array, tune: number): OrderTable | null {
  const m = decodeJxsModule(b, tune), layout = jxsLayout(b);
  if (!m || !layout) return null;
  const { firstBar, lastBar } = jxsPlayRange(m), song = layout.subsongOffset + tune * JXS_SUBSONG_BYTES;
  return builtOrder(range(firstBar, lastBar + 1), m.bars, 255 - firstBar, (order) => {
    const out = b.slice(), view = new DataView(out.buffer);
    for (let c = 0; c < m.channels; c++) {
      const at = song + 180 + 1024 * c, entries = range(0, 256).map((k) => b.subarray(at + k * 4, at + k * 4 + 4));
      const startOf = new Map<number, number>();
      let row = 0;
      for (const [k, e] of entries.entries()) {
        const length = ((e[2] | (e[3] << 8)) << 16) >> 16;
        if (length <= 0) return `channel ${c + 1} has an entry without rows`;
        startOf.set(row, k);
        row += length;
      }
      startOf.set(row, 256);
      const cut = (from: number, to: number): Uint8Array[] | null => {
        const [i, j] = [startOf.get(from * JXS_ROWS), startOf.get(to * JXS_ROWS)];
        return i === undefined || j === undefined ? null : entries.slice(i, j);
      };
      const bars = [cut(0, firstBar), ...order.map((p) => cut(p, p + 1))], rest = startOf.get((lastBar + 1) * JXS_ROWS);
      if (rest === undefined || bars.includes(null)) return `a pattern of channel ${c + 1} plays across two positions`;
      const list = [...bars.flatMap((x) => x ?? []), ...entries.slice(rest)];
      const empty = Uint8Array.of(0, 0, JXS_ROWS, 0);
      if (list.slice(256).some((e) => !same(e, empty))) return `channel ${c + 1} has no room for more entries`;
      for (let k = 0; k < 256; k++) out.set(list[k] ?? empty, at + k * 4);
    }
    const end = firstBar + order.length;
    view.setInt32(song + 96, end, true);
    if (view.getInt32(song + 104, true) >= end) view.setInt32(song + 104, end - 1, true);
    return out;
  }, m.startStep || m.endStep ? 'the song starts or ends inside a position' : undefined);
}

/** Sound Master: a position plays a run of blocks and each block is one grid pattern, so a run that is broken up becomes positions of one block. */
function soundMasterTable(b: Uint8Array): OrderTable | null {
  let song: SmSong;
  try { song = new SmSong(b); } catch { return null; } // a player the decoder does not know
  const { module: m, steps } = song, fixed = m.layout === 'fixed';
  const most = (fixed ? 64 : 255) - m.start;
  return builtOrder(range(0, steps.length), steps.length, 4096, (order) => {
    const made: SmPosition[] = [];
    for (let i = 0; i < order.length;) {
      const { position, block } = steps[order[i]], from = m.positions[position];
      const run = steps.filter((s) => s.position === position).length;
      const whole = steps[order[i] - 1]?.position !== position && range(0, run).every((k) => order[i + k] === order[i] + k);
      // The volume is set where the position starts, so its first block keeps it on its own.
      if (!whole && from.fade !== 0 && block !== from.first) return `position ${position} sets the volume for several patterns, and the order breaks them up`;
      made.push(whole ? from : { ...from, first: block, last: block });
      i += whole ? run : 1;
    }
    if (made.length > most) return `this file holds at most ${most} positions, the order needs ${made.length}`;
    const behind = m.positions.slice(fixed ? m.start + made.length : m.end);
    return encodeSoundMasterModule({ ...m, end: m.start + made.length, positions: [...m.positions.slice(0, m.start), ...made, ...behind] });
  }, m.end <= m.start ? 'the song runs over the end of the position list' : undefined);
}

/**
 * Pierre Adane: four lists of track addresses back to back, the first ended by a zero word. A shorter order packs the lists,
 * because the format is known by their equal distances; a longer one would move the tables behind them.
 */
function pierreAdaneTable(b: Uint8Array): OrderTable | null {
  if (!isPierreAdaneFormat(b)) return null;
  const lists = [0, 2, 4, 6].map((o) => u16(b, o));
  let n = 0;
  while (lists[0] + n * 2 + 1 < lists[1] && u16(b, lists[0] + n * 2) !== 0) n++;
  if (n === 0 || lists.some((at, c) => at !== lists[0] + c * n * 2 + (c && 2))) return null;
  // A track has to bring its own row length and to end on row 64, or the next position plays on from it.
  const whole = (at: number): boolean => {
    if (b[at] !== 0xff) return false;
    let row = 0;
    for (let length = 1; row < 64 && at + 4 <= b.length; at += 4, row += length) if (b[at] === 0xff) { length = Math.max(1, b[at + 1]); at += 2; }
    return row === 64;
  };
  return builtOrder(range(0, n), n, n, (order) => {
    const out = b.slice(), k = order.length;
    lists.forEach((from, c) => {
      const at = lists[0] + c * k * 2 + (c && 2);
      put16(out, c * 2, at);
      order.forEach((p, i) => put16(out, at + i * 2, u16(b, from + p * 2)));
    });
    put16(out, lists[0] + k * 2, 0);
    return out;
  }, lists.some((at) => range(0, n).some((p) => !whole(u16(b, at + p * 2)))) ? 'a track plays on into the next position' : undefined);
}

/**
 * SynthPack: 64 positions of rows, line, control and voices. A control below $80 plays the position that many times more,
 * $FD marks the loop point, $FC jumps to it, $FE stops and $FF plays the last position for ever.
 */
function synthPackTable(b: Uint8Array): OrderTable | null {
  if (!tag(b, 0, 'OBISYNTHPACK') || u16(b, 0x50c) !== 0x0100) return null;
  const at = 0x0c, { positions, order: loaded, restart, places } = walkSynthPack(b), start = places[0];
  const marks = range(0, 64).filter((p) => b[at + p * 4 + 3] & 0xf0).length, stops = b[at + places[places.length - 1] * 4 + 2] === 0xfe;
  return builtOrder(loaded, positions.length, 64 * 128, (order) => {
    const last = order.length - 1, loop = stops ? -1 : Math.min(restart, last);
    const list: Uint8Array[] = [];
    for (let i = 0; i <= last;) {
      let run = 1;
      if (i !== loop) while (run < 128 && i + run < last && i + run !== loop && order[i + run] === order[i]) run++;
      const from = b.slice(at + places[order[i]] * 4, at + places[order[i]] * 4 + 4);
      from[2] = i === last ? (stops ? 0xfe : loop === last ? 0xff : 0xfc) : i === loop ? 0xfd : run - 1;
      from[3] = (from[3] & 0x0f) | (i === 0 ? b[at + start * 4 + 3] & 0xf0 : 0);
      list.push(from);
      i += run;
    }
    if (start + list.length > 64) return `this file holds at most ${64 - start} positions, the order needs ${list.length}`;
    const out = b.slice();
    list.forEach((e, i) => out.set(e, at + (start + i) * 4));
    return out;
  }, marks > 1 ? 'the songs in the file share one position list' : undefined);
}

/**
 * AProSys: the order is a program of two byte commands (play steps, repeat, jump, octave, speed, filter). It is written again
 * as steps with their octave, speed and filter, ended the way the loaded one ends.
 */
function aProSysTable(b: Uint8Array): OrderTable | null {
  if (!isAProSysModule(b)) return null;
  const [list, stepData] = readSections(b)!, steps = Math.floor(stepData.len / 26), entries = list.len >> 1;
  interface Played { step: number; state: number[][] }
  const EMPTY = [[0x80, 0], [0xa0, 0], [0xc0, 0]];
  const patterns: { step: number; octave: number; first: number }[] = range(0, steps).map((step) => ({ step, octave: -1, first: -1 }));
  const played: Played[] = [], loaded: number[] = [], placeOf = new Map<number, number>();
  let state = EMPTY, left = -1, loop = -1, jump = 0x60;
  for (let pos = 0, guard = 0; pos < entries && guard < 4096; guard++) {
    const b0 = b[list.at + pos * 2], b1 = b[list.at + pos * 2 + 1], command = b0 & 0xe0;
    if (!placeOf.has(pos)) placeOf.set(pos, loaded.length);
    if (command === 0) break;
    if (command === 0x20) for (let step = b1; step < Math.min(steps, b1 + (b0 & 0x1f)); step++) {
      const octave = state[0][1] & 0x3f;
      if (patterns[step].octave < 0) patterns[step].octave = octave;
      let p = patterns[step].octave === octave ? step : patterns.findIndex((x, i) => i >= steps && x.step === step && x.octave === octave);
      if (p < 0) p = patterns.push({ step, octave, first: -1 }) - 1;
      if (patterns[p].first < 0) patterns[p].first = loaded.length;
      played.push({ step, state });
      loaded.push(p);
    }
    if (command === 0x40) {
      if (left < 0) left = b0 & 0x1f;
      left = (left - 1) & 0xff;
      if (left !== 0) { pos = (pos + b1) & 0xff; continue; }
      left = -1;
    }
    if (command === 0x60) {
      pos = (pos + b1) & 0xff;
      const place = placeOf.get(pos);
      if (place === undefined) continue;
      [loop, jump] = [place, b0];
      break;
    }
    if (command >= 0x80 && command <= 0xc0) state = state.map((x, i) => (0x80 + i * 0x20 === command ? [b0, b1] : x));
    pos++;
  }
  return builtOrder(loaded, patterns.length, 4096, (order) => {
    const silent = order.find((p) => patterns[p].first < 0);
    if (silent !== undefined) return `the file has no position that plays pattern ${silent}`;
    const out: number[][] = [], back = loop < 0 ? -1 : Math.min(loop, order.length - 1);
    let now: number[][] = EMPTY, target = 0;
    for (let i = 0; i < order.length;) {
      const { step, state: wanted } = played[patterns[order[i]].first];
      if (step > 255) return `step ${step} plays only behind step 255`;
      if (i === back) target = out.length;
      wanted.forEach((c, k) => { if (i === back ? c !== EMPTY[k] || now[k] !== c : now[k] !== c) out.push(c); });
      now = wanted;
      let run = 1;
      for (; run < 31 && i + run < order.length && i + run !== back; run++) {
        const next = played[patterns[order[i + run]].first];
        if (next.step !== step + run || next.state.some((c, k) => c !== wanted[k])) break;
      }
      out.push([0x20 | run, step]);
      i += run;
    }
    if (back >= 0 && out.length - target > 128) return 'the song cannot jump back so far';
    out.push(back < 0 ? [0, 0] : [jump, (target - out.length) & 0xff]);
    if (out.length > 256) return `this file holds at most 256 order commands, the order needs ${out.length}`;
    const file = new Uint8Array(b.length - list.len + out.length * 2);
    file.set(b.subarray(0, list.at));
    put32(file, list.at - 4, out.length * 2);
    file.set(out.flat(), list.at);
    file.set(b.subarray(list.at + list.len), list.at + out.length * 2);
    return file;
  });
}

/**
 * TFMX: 32 song slots of first and last track step, 16 bytes a step. The steps are written in place: the replayer reads 512
 * steps and other songs follow, so none can be added. A stop line ($EFFE 0000) moves up behind a shorter order.
 */
function tfmxTable(b: Uint8Array, tune = 0): OrderTable | null {
  if (findTFMXMagic(b) !== 0 || tune > 31) return null;
  const steps = u32(b, 0x1d0) || 0x800, first = u16(b, 0x100 + tune * 2), last = u16(b, 0x140 + tune * 2);
  const valid = (from: number, to: number): boolean => from <= to && to < 512 && steps + (to + 1) * 16 <= b.length;
  if (!valid(first, last)) return null;
  const line = (i: number): number => steps + (first + i) * 16, command = (i: number): number => (u16(b, line(i)) === 0xeffe ? u16(b, line(i) + 2) : -1);
  const all = range(0, last - first + 1), stop = all.find((i) => command(i) === 0), n = stop ?? all.length;
  if (n === 0) return null;
  // A jump plays steps again, and the grid can show such a pass as patterns of its own: the positions are not the steps.
  if (all.slice(0, n).some((i) => command(i) === 1)) return null;
  const why = all.slice(0, n).some((i) => command(i) < 0 && range(0, 8).some((c) => b[line(i) + c * 2] === 0x80)) ? 'a position plays on a pattern of the position before'
    : range(0, 32).some((s) => {
        const [from, to] = [u16(b, 0x100 + s * 2), u16(b, 0x140 + s * 2)];
        return s !== tune && valid(from, to) && from <= last && to >= first;
      }) ? 'another song in the file plays the same positions' : undefined;
  return {
    at: line(0), stride: 16, loaded: range(0, n), patterns: n, most: n, fixed: true, locked: why, record: (p) => b.subarray(line(p), line(p + 1)),
    finish: (out, k) => {
      if (stop === undefined) put16(out, 0x140 + tune * 2, first + k - 1);
      else out.set(b.subarray(line(stop), line(stop + 1)), line(k));
    },
  };
}

/** OctaMED MMD0, MMD1 and MMDC: a length word and 256 pattern numbers behind the 63 instruments. MMD2 and MMD3 keep section lists. */
function mmdTable(b: Uint8Array, name = 'MMD'): OrderTable | null {
  if (!tag(b, 0, name) || (name === 'MMD' && b[3] > 0x31)) return null;
  const at = u32(b, 8) + 504;
  return patternList(b, at + 4, u16(b, at + 2), 256, u16(b, at), (out, n) => put16(out, at + 2, n));
}

const same = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => a.length === b.length && Array.from(a).every((v, i) => v === b[i]);

/**
 * `exported` with the song's order in it. `loaded` is the module the song was opened from: an exporter that wrote the
 * order itself leaves a list that differs from it, and its file is returned as it is. So is the file of an unedited order.
 */
export function writeOrder(exported: Uint8Array, loaded: Uint8Array, layoutId: string, song: TrackerSong, tune = 0): { bytes: Uint8Array; refused?: string } {
  const table = ORDER_TABLES[layoutId]?.(exported, tune), before = ORDER_TABLES[layoutId]?.(loaded, tune);
  const order = song.songPositions;
  if (!table || !before || order.length === 0 || same(order, before.loaded)) return { bytes: exported };
  const list = (b: Uint8Array, t: OrderTable): Uint8Array => b.subarray(t.at, t.at + t.loaded.length * t.stride);
  if (!same(list(exported, table), list(loaded, before))) return { bytes: exported };
  const refuse = (why: string): { bytes: Uint8Array; refused: string } => ({ bytes: exported, refused: `The edited song order is not in the file, it has the loaded order: ${why}.` });

  if (table.locked) return refuse(table.locked);
  if (song.patterns.length < table.patterns) return refuse('patterns were removed from the song, and the file keeps them all');
  const added = order.find((p) => p >= table.patterns);
  if (added !== undefined) return refuse(`the file has no pattern ${added}`);
  if (order.length > table.most) return refuse(`this file holds at most ${table.most} positions, the order has ${order.length}`);

  if (table.build) {
    const made = table.build(order);
    return typeof made === 'string' ? refuse(made) : { bytes: made };
  }

  const { at, stride } = table, n = order.length, end = at + table.loaded.length * stride;
  // Samples behind the list must stay on an even address.
  const moved = table.fixed ? 0 : Math.ceil(((n - table.loaded.length) * stride) / 2) * 2;
  const out = new Uint8Array(exported.length + moved);
  out.set(exported.subarray(0, table.fixed ? exported.length : at));
  if (!table.fixed) out.set(exported.subarray(end), end + moved);
  order.forEach((p, i) => out.set(table.record(p), at + i * stride));
  const refused = table.finish(out, n, moved);
  if (refused) return refuse(refused);

  const was = table.storage?.(exported, table.loaded.length, 0), now = table.storage?.(out, n, moved);
  if (!was || !now || now.count >= was.count) return { bytes: out };
  // The player finds the samples behind the highest pattern in the order: the patterns above it leave the file.
  const from = now.at + now.count * now.size, cut = (was.count - now.count) * now.size;
  const trimmed = new Uint8Array(out.length - cut);
  trimmed.set(out.subarray(0, from));
  trimmed.set(out.subarray(from + cut), from);
  return { bytes: trimmed };
}

/** Formats without a pattern layout id, by the field that holds their module. */
const TABLE_OF_FIELD = { dssFileData: 'dss', actionamicsFileData: 'actionamics', monotoneFileData: 'monotone',
  preTrackerFileData: 'preTracker', tfmFileData: 'tfmMusicMaker', jxsFileData: 'jxs',
  ixsFileData: 'ixalance', psycleFileData: 'cpsycle', protrekkrFileData: 'proTrekkr' } as const;

/** The ORDER_TABLES key of a song (or of the format store): its layout id, or the field its module is in. */
export function orderTableId(layoutId: string | undefined, holder: { [F in keyof typeof TABLE_OF_FIELD]?: unknown }): string {
  if (layoutId) return layoutId;
  const field = (Object.keys(TABLE_OF_FIELD) as (keyof typeof TABLE_OF_FIELD)[]).find((f) => holder[f]);
  return field ? TABLE_OF_FIELD[field] : '';
}
