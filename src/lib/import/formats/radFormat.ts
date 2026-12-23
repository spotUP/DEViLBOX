/**
 * radFormat.ts - the byte layout of a Reality AdLib Tracker song (.rad), version 1.0 and 2.1, as the player reads it
 * (AdPlug 2.4 rad2.cpp). Shared by the reader (AdPlugParser.ts), the writer (AdPlugExporter.ts) and playback.
 */
const SIGNATURE = 'RAD by REALiTY!!';
export const RAD_CHANNELS = 9;
export const RAD_ROWS = 64;
export const RAD2_MAX_PATTERNS = 100;
/** Player updates per second: 50, or 18.2 with the slow timer. The tempo is that rate times 2.5. */
export const RAD_BPM = 125;
export const RAD_SLOW_BPM = Math.round(18.2 * 2.5);
const JUMP = 0x80;

export const isRadFile = (b: Uint8Array): boolean => b.length > 18 && [...SIGNATURE].every((c, i) => b[i] === c.charCodeAt(0));
export const isRad2File = (b: Uint8Array): boolean => isRadFile(b) && b[16] === 0x21;

/** Version 1 stores the carrier first (20c 20m 40c 40m 60c 60m 80c 80m C0 E0c E0m), OPL configs are read modulator first with C0 last. The exchange is its own inverse. */
const V1_ORDER = [1, 0, 3, 2, 5, 4, 7, 6, 10, 9, 8];
export const radV1InstrumentSwap = (b: ArrayLike<number>): Uint8Array => Uint8Array.from(V1_ORDER, (i) => b[i]);

/** Text offset and the offset behind it; version 2 always has one. */
export function radDescription(b: Uint8Array): { at: number; end: number } {
  const flags = b[17], v2 = b[16] >= 0x20, at = 18 + (v2 && flags & 0x20 ? 2 : 0);
  if (!v2 && !(flags & 0x80)) return { at, end: at };
  const zero = b.indexOf(0, at);
  return { at, end: zero < 0 ? b.length : zero + 1 };
}

export interface RadOrders { positions: number[]; jumps: Array<{ pos: number; target: number }> }

/** Order bytes to positions and jump markers (bit 7); `target` counts the raw list, markers included. */
export function radOrders(raw: ArrayLike<number>): RadOrders {
  const positions: number[] = [], jumps: RadOrders['jumps'] = [];
  for (const o of Array.from(raw)) {
    if (o & JUMP) jumps.push({ pos: positions.length, target: o & 0x7f });
    else positions.push(o);
  }
  return { positions, jumps };
}

export function radOrderBytes({ positions, jumps }: RadOrders): number[] {
  const out: number[] = [];
  for (let i = 0; i <= positions.length; i++) {
    for (const j of jumps) if (j.pos === i) out.push(JUMP | (j.target & 0x7f));
    if (i < positions.length) out.push(positions[i] & 0x7f);
  }
  return out;
}

/** One stored note of a version 2 pattern: bytes `at` to `end`. */
export interface Rad2Cell {
  row: number; channel: number; at: number; end: number;
  /** Octave in bits 4-6, note 1-12 (15 = key off) in bits 0-3; 0 = none. */
  note: number;
  /** The note starts the last instrument of the channel again. */
  retrigger: boolean;
  instrument: number; effect: number; param: number;
}

export interface Rad2Instrument {
  number: number; name: string;
  /** 0-6 = FM, 7 = MIDI (the player is silent). */
  algorithm: number;
  at: number; end: number;
  /** Offset of the algorithm byte; feedback, detune and riff speed, volume and four operators of 5 bytes follow. */
  body: number;
  riff: boolean;
}

export interface Rad2Song {
  speed: number; bpm: number; slow: boolean;
  instruments: Rad2Instrument[]; instrumentsAt: number;
  orders: number[];
  patterns: Map<number, Rad2Cell[]>;
  /** From the byte that ends the patterns: the channel riffs. */
  tailAt: number; channelRiffs: number;
}

function readPattern(b: Uint8Array, start: number): Rad2Cell[] {
  const cells: Rad2Cell[] = [];
  for (let p = start, lastRow = false; !lastRow && p < b.length;) {
    const row = b[p] & 0x7f;
    lastRow = !!(b[p++] & 0x80);
    for (let lastChannel = false; !lastChannel && p < b.length;) {
      const at = p, id = b[p++];
      lastChannel = !!(id & 0x80);
      const note = id & 0x40 ? b[p++] : 0, instrument = id & 0x20 ? b[p++] : 0;
      const effect = id & 0x10 ? b[p++] : 0, param = id & 0x10 ? b[p++] : 0;
      cells.push({ row, channel: id & 0x0f, at, end: p, note: note & 0x7f, retrigger: !!(note & 0x80), instrument, effect, param });
    }
  }
  return cells;
}

/** Throws on a file that ends inside its own structure; the player refuses such a file too. */
export function readRad2(b: Uint8Array): Rad2Song {
  const word = (p: number): number => b[p] | b[p + 1] << 8;
  const flags = b[17], slow = !!(flags & 0x40);
  let p = radDescription(b).end;
  const instrumentsAt = p, instruments: Rad2Instrument[] = [];
  while (b[p]) {
    const at = p, number = b[p], body = p + 2 + b[p + 1];
    const name = String.fromCharCode(...b.subarray(p + 2, body));
    const algorithm = b[body] & 7, riff = !!(b[body] & 0x80);
    p = body + (algorithm === 7 ? 7 : 24);
    if (riff) p += 2 + word(p);
    instruments.push({ number, name, algorithm, at, end: p, body, riff });
  }
  const count = b[++p], orders = [...b.subarray(p + 1, p + 1 + count)];
  p += 1 + count;
  const patterns = new Map<number, Rad2Cell[]>();
  for (; b[p] < RAD2_MAX_PATTERNS; p += 3 + word(p + 1)) patterns.set(b[p], readPattern(b, p + 3));
  const tailAt = p++;
  let channelRiffs = 0;
  for (; b[p] >> 4 < 10 && (b[p] & 15) <= RAD_CHANNELS; p += 3 + word(p + 1)) channelRiffs++;
  if (!(p < b.length)) throw new Error('RAD: the file is cut off');
  return { speed: flags & 0x1f, bpm: slow ? RAD_SLOW_BPM : flags & 0x20 ? word(18) : RAD_BPM, slow, instruments, instrumentsAt, orders, patterns, tailAt, channelRiffs };
}

/**
 * The instrument each "last instrument again" note starts: the song is walked as the player does, because the last
 * instrument comes from whatever played before. A note missing from the result starts different ones, or none.
 */
export function rad2Retriggers({ orders, patterns }: Rad2Song): Map<Rad2Cell, number> {
  const heard = new Map<Rad2Cell, Set<number>>(), last = new Array<number>(16).fill(0), seen = new Set<string>();
  const play = (cell: Rad2Cell): void => {
    if (cell.instrument) last[cell.channel] = cell.instrument;
    else if (cell.retrigger) heard.set(cell, (heard.get(cell) ?? new Set<number>()).add(last[cell.channel]));
  };
  for (let order = 0, line = 0; orders.length; order++) {
    if (order >= orders.length) order = 0;
    let pattern = orders[order];
    if (pattern & JUMP) { order = pattern & 0x7f; pattern = (orders[order] ?? 0) & 0x7f; }
    const state = `${order}:${line}:${last}`;
    if (seen.has(state)) break;
    seen.add(state);
    const cells = (patterns.get(pattern) ?? []).filter((c) => c.row >= line);
    // The last jump on a row wins; the rows behind it are not played.
    const jumpRow = cells.find((c) => c.effect === 0x0d && c.param < RAD_ROWS)?.row ?? RAD_ROWS;
    cells.filter((c) => c.row <= jumpRow).forEach(play);
    line = cells.filter((c) => c.row === jumpRow && c.effect === 0x0d && c.param < RAD_ROWS).at(-1)?.param ?? 0;
  }
  // A pattern or row that never plays: only what stands before it in the same pattern counts.
  for (const cells of patterns.values()) {
    last.fill(0);
    const unheard = new Set(cells.filter((c) => c.retrigger && !heard.has(c)));
    for (const c of cells) {
      if (c.instrument) last[c.channel] = c.instrument;
      else if (unheard.has(c)) play(c);
    }
  }
  return new Map([...heard].flatMap(([cell, numbers]): Array<[Rad2Cell, number]> => {
    const [only] = numbers;
    return numbers.size === 1 && only ? [[cell, only]] : [];
  }));
}

/** Version 1: number byte and 11 register bytes each, 0 ends the list. */
export function radV1Instruments(b: Uint8Array): { count: number; end: number } {
  let p = radDescription(b).end, count = 0;
  for (; b[p]; p += 12) count++;
  return { count, end: p + 1 };
}

/** The song position of the player's order number, which counts jump markers too. */
export function radPositionOf(file: Uint8Array): (order: number) => number {
  if (!isRadFile(file)) return (order) => order;
  let raw: number[];
  if (isRad2File(file)) raw = readRad2(file).orders;
  else {
    const { end } = radV1Instruments(file);
    raw = [...file.subarray(end + 1, end + 1 + file[end])];
  }
  return (order) => order - raw.slice(0, order).filter((o) => o & JUMP).length;
}

/** What a version 2 song plays and the grid or the instrument editor cannot show; null when nothing. */
export function radNotice(file: Uint8Array): string | null {
  if (!isRad2File(file)) return null;
  const song = readRad2(file), shown = rad2Retriggers(song);
  const count = (n: number, one: string, more = `${one}s`): string | false => n > 0 && `${n} ${n === 1 ? one : more}`;
  const hidden = [
    count(song.instruments.filter((i) => i.riff).length, 'instrument riff'),
    count(song.channelRiffs, 'channel riff'),
    count(song.instruments.filter((i) => i.algorithm > 1 && i.algorithm < 7).length, 'instrument with a second operator pair', 'instruments with a second operator pair'),
    count(song.instruments.filter((i) => i.algorithm === 7).length, 'MIDI instrument without sound', 'MIDI instruments without sound'),
    count([...song.patterns.values()].flat().filter((c) => c.retrigger && !c.instrument && !shown.has(c)).length, 'note whose instrument depends on what played before', 'notes whose instrument depends on what played before'),
  ].filter(Boolean);
  return hidden.length ? `This Reality AdLib Tracker 2 song has parts the grid and the instrument editor do not show: ${hidden.join(', ')}. They play, and an export keeps them.` : null;
}
