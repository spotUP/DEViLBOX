/**
 * The order list of the formats that keep one, written into the exported module.
 *
 * Their exporters write the edited cells into the module the song was loaded from and leave its order as it was. This
 * is one step behind all of them: `ORDER_TABLES` says where a format keeps its positions (the same header fields its
 * parser reads), `writeOrder` writes the song's order there. A position is copied from the loaded one that plays the
 * same pattern, so its tracks, transposes and speed stay exact; a pattern the file has no position for is refused.
 */
import type { TrackerSong } from '@engine/TrackerReplayer';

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
}

const u16 = (b: Uint8Array, o: number): number => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number): number => u16(b, o) * 0x10000 + u16(b, o + 2);
const put16 = (b: Uint8Array, o: number, v: number): void => { b[o] = v >> 8; b[o + 1] = v; };
const put32 = (b: Uint8Array, o: number, v: number): void => { put16(b, o, v >>> 16); put16(b, o + 2, v & 0xffff); };
const tag = (b: Uint8Array, o: number, s: string): boolean => [...s].every((c, i) => b[o + i] === c.charCodeAt(0));
const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);

/** A list of pattern numbers in fixed room; `patterns` is the grid's pattern count, as the parser derives it. */
function patternList(b: Uint8Array, at: number, count: number, room: number, patterns: number,
  finish: OrderTable['finish'], extra: Partial<OrderTable> = {}): OrderTable {
  return { at, stride: 1, loaded: [...b.subarray(at, at + count)], patterns, record: (p) => Uint8Array.of(p), most: room, fixed: true, finish, ...extra };
}

/** Pattern count of a file that stores patterns up to the highest one in its list. */
const highest = (b: Uint8Array, at: number, count: number): number => Math.max(-1, ...b.subarray(at, at + count)) + 1;

/**
 * A table of 16-byte positions shared by sub-songs. `songs` holds the offset of each sub-song's first, last and restart
 * position words; the grid plays the first of them. Sub-songs behind the played one move with the table.
 */
function subSongTable(b: Uint8Array, base: number, total: number, songs: number[], absolute: boolean,
  finish: (out: Uint8Array, added: number, moved: number) => void): OrderTable | null {
  if (songs.length === 0) return null;
  const first = u16(b, songs[0]), last = Math.min(u16(b, songs[0] + 2), total - 1);
  if (last < first || base + total * 16 > b.length) return null;
  const shared = songs.slice(1).some((s) => u16(b, s) <= last && u16(b, s + 2) >= first);
  const start = absolute ? 0 : first;
  const loaded = range(first - start, last - start + 1);
  return {
    at: base + first * 16, stride: 16, loaded, patterns: absolute ? total : loaded.length, most: 0xffff - (total - loaded.length),
    record: (p) => b.subarray(base + (start + p) * 16, base + (start + p + 1) * 16),
    locked: shared ? 'another song in the file plays the same positions' : undefined,
    finish: (out, n, moved) => {
      const added = n - loaded.length;
      put16(out, songs[0] + 2, first + n - 1);
      if (u16(b, songs[0] + 4) <= last) put16(out, songs[0] + 4, Math.min(u16(b, songs[0] + 4), first + n - 1));
      for (const s of songs.slice(1)) for (const o of [0, 2, 4]) {
        const v = u16(b, s + o);
        if (v > last && v < total) put16(out, s + o, v + added);
      }
      finish(out, added, moved);
    },
  };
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

/** Per layout id: where the module `b` keeps its order, or null when it is not a file of that shape. */
export const ORDER_TABLES: Record<string, (b: Uint8Array) => OrderTable | null> = {
  synthesis: (b) => synthesisTable(b, b[0] === 0x53 ? 0 : 0x1f0e, true),
  inStereo1: (b) => synthesisTable(b, 0, false),
  inStereo2: (b) => {
    if (!tag(b, 8, 'STBL')) return null;
    const songs = u32(b, 12), table = 16 + songs * 10;
    if (!tag(b, table, 'OVTB')) return null;
    return subSongTable(b, table + 8, u32(b, table + 4), range(0, songs).map((i) => 18 + i * 10), false,
      (out, added) => put32(out, table + 4, u32(b, table + 4) + added));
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
    });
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
      most: Math.floor(0x7fff / 13), // shortcut: keeps the byte offset in a signed word, the player's own limit was not read
      finish: (out, n, moved) => {
        put32(out, 4, n * 13);
        for (const o of [8, 16, 24, 32, 36]) if (u32(b, o) >= end && u32(b, o) <= b.length) put32(out, o, u32(b, o) + moved);
      },
    };
  },
  pumaTracker: (b) => {
    // Positions with the same tracks, transposes and speed are one grid pattern (PumaTrackerParser).
    const count = u16(b, 12) + 1, at = 80, firsts: number[] = [], seen = new Map<string, number>(), loaded: number[] = [];
    for (let i = 0; i < count; i++) {
      const key = b.subarray(at + i * 14, at + i * 14 + 13).join();
      if (!seen.has(key)) seen.set(key, firsts.push(i) - 1);
      loaded.push(seen.get(key)!);
    }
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
};

/** OctaMED MMD0 and MMD1: a length word and 256 pattern numbers behind the 63 instruments. MMD2 and MMD3 keep section lists. */
function mmdTable(b: Uint8Array): OrderTable | null {
  if (!tag(b, 0, 'MMD') || b[3] > 0x31) return null;
  const at = u32(b, 8) + 504;
  return patternList(b, at + 4, u16(b, at + 2), 256, u16(b, at), (out, n) => put16(out, at + 2, n));
}

const same = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => a.length === b.length && Array.from(a).every((v, i) => v === b[i]);

/**
 * `exported` with the song's order in it. `loaded` is the module the song was opened from: an exporter that wrote the
 * order itself leaves a list that differs from it, and its file is returned as it is. So is the file of an unedited order.
 */
export function writeOrder(exported: Uint8Array, loaded: Uint8Array, layoutId: string, song: TrackerSong): { bytes: Uint8Array; refused?: string } {
  const table = ORDER_TABLES[layoutId]?.(exported), before = ORDER_TABLES[layoutId]?.(loaded);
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
