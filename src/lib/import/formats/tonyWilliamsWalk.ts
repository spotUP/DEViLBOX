/**
 * tonyWilliamsWalk.ts - the Tony Williams (Sound Images) song structure and a tick walk of it.
 *
 * Layout (read from the player, future basketball main.tw): a song record is 5 words at
 * base + song*10 (four voice-list offsets relative to base, then the tempo word). A voice list is
 * big-endian words: word 0 is the first block, each later word the next block (offsets relative
 * to base), a 0 word ends the list and the word after it is the loop target (relative to base).
 * A block is a command stream ending in 0x80. Note bytes (< 0x80) play for the sticky duration
 * (0xE0..0xFF = 1..32 ticks); 0x85/0x86 rest for the duration. See thoughts/spot/2026-11-04_tw-editability.md.
 *
 * Dialect 2 ("Sound Images Generation 2 sound drivers (c) 1993", warinthegulf): one song, a table of three voice-list
 * words relative to the table, lists of block words relative to the table, other opcodes. Disassembly in
 * thoughts/spot/2026-11-24-tw-gen2.md.
 *
 * Dialect 3 (nevermind, nevermind title/ingame, judge dredd): the dialect 1 song layout, but the player's command
 * dispatch has no D0 step (cmpb #0xe0, then #0xc0): B0-BF are volume with 3 envelope operand bytes, C0-DF select an
 * instrument (no operands), 0x8B takes 1 operand. Read from nevermind ingame.tw (handlers 0x572, 0x6f8, 0x1fc).
 */
export const TW_VOICES = 4;
export const TW_MAX_TICKS = 65536;

export type TwDialect = 1 | 2 | 3;

/** First command byte that selects an instrument (index = byte - this, up to 0xDF). */
export function twInstrLo(dialect: TwDialect): number {
  return dialect === 1 ? 0xd0 : 0xc0;
}

/** Operand bytes after a command byte at file offset `at`, read from the player's handlers. */
export function twOperandLen(b: number, dialect: TwDialect = 1, at = 0, op87: Tw87 = 'transpose', prof?: TwCmdProfile | null): number {
  if (b < 0x80) return 0;
  const p = dialect === 2 ? undefined : prof?.get(b);
  if (p) return p.len;
  if (dialect === 2) {
    if (b >= 0xb0 && b <= 0xbf) return 3;
    switch (b) {
      case 0x81: return 2;
      case 0x85: case 0x89: return 1;
      case 0x86: return 3;
      // the handler aligns the operand pointer to even, then reads a word
      case 0x8b: return ((at + 1) & 1) + 2;
      default: return 0;
    }
  }
  if (dialect === 3) {
    if (b >= 0xb0 && b <= 0xbf) return 3;
    if (b >= 0xc0) return 0;
    if (b === 0x8b) return 1;
  } else if (b >= 0xc0 && b <= 0xcf) return 3;
  switch (b) {
    case 0x82: case 0x84: return 2;
    case 0x87: return op87 === 'rest' ? 0 : 1;
    case 0x88: case 0x8b: case 0x8c: return 3;
    case 0x89: return 5;
    default: return 0;
  }
}

/** A dialect 1/3 stream byte that takes one duration of the voice's time: a note, rest 0x85/0x86, or 0x87 where it is a rest. */
export function twAdvancesTime(op: number, op87: Tw87 = 'transpose', prof?: TwCmdProfile | null): boolean {
  const p = prof?.get(op);
  if (p) return p.end === 'time';
  return op < 0x80 || op === 0x85 || op === 0x86 || (op === 0x87 && op87 === 'rest');
}

/** A command that ends a block (end of pattern, loop jump, song end, stop). */
export function twEndsBlock(b: number, dialect: TwDialect = 1, prof?: TwCmdProfile | null): boolean {
  if (dialect === 2) return b === 0x80 || b === 0x81 || b === 0x82 || b === 0x8b;
  const p = prof?.get(b);
  if (p) return p.end === 'block' || p.end === 'stop';
  return b === 0x80 || b === 0x82 || b === 0x83 || b === 0x94;
}

export interface TwCommand { offset: number; length: number; op: number; args: number[] }

export interface TwEvent {
  tick: number;
  channel: number;
  /** file offset of the block the command is in */
  block: number;
  cmd: TwCommand;
  /** tracker-relative pitch index of a note (byte + transpose), else -1 */
  pitch: number;
  /** transpose in force for a note */
  transpose: number;
}

export interface TwSongInfo {
  base: number;
  songs: number;
  lists: number[];
  instrumentTable: number;
  /** frames per stream step: high byte of the song record's 5th word (init 0x934 -> a5@(18); the 50 Hz IRQ steps the voices when a5@(19) counts down to 0) */
  speed: number;
  dialect: TwDialect;
  /** voices the driver steps */
  voices: number;
  bpm: number;
  /** what command 0x87 does in this player (dialects 1 and 3; see twCmd87) */
  op87?: Tw87;
  /** per-command behaviour read from the player's handler table (dialects 1 and 3; see twCmdProfile) */
  cmds?: TwCmdProfile | null;
}

export interface TwWalk {
  channels: number;
  ticks: number;
  events: TwEvent[];
  info: TwSongInfo;
  /** every block start (file offset) any voice plays, in first-seen order */
  blocks: number[];
  /** per voice: block offsets in list order */
  voiceBlocks: number[][];
}

const u16 = (b: Uint8Array, o: number): number => ((b[o] ?? 0) << 8) | (b[o + 1] ?? 0);

/** Scan the init routine: `muluw #10,d0` then `lea pc@(base,d0.w),aN`; and `muluw #12,d0` + lea for the instrument table. */
function scanLea(b: Uint8Array, mul: number): number {
  for (let i = 0; i + 8 < Math.min(b.length, 0x4000); i += 2) {
    if (u16(b, i) !== 0xc0fc || u16(b, i + 2) !== mul) continue;
    for (let j = i + 4; j <= i + 8; j += 2) {
      if ((u16(b, j) & 0xf1ff) === 0x41fb) {
        const ext = u16(b, j + 2);
        const disp = (ext & 0xff) >= 0x80 ? (ext & 0xff) - 256 : ext & 0xff;
        const target = j + 2 + disp;
        if (target > 0 && target < b.length) return target;
      }
    }
  }
  return -1;
}

const GEN2_ID = 'Sound Images Generation 2';

/** Generation 2: the song-start code `move.w (a1)+,d0; beq; lea pc@(table),a2` names the voice-list table. */
function twGen2Info(b: Uint8Array, song: number): TwSongInfo | null {
  if (song !== 0 || !new TextDecoder('latin1').decode(b.subarray(0, 0x100)).includes(GEN2_ID)) return null;
  for (let i = 0; i + 8 < Math.min(b.length, 0x4000); i += 2) {
    if (u16(b, i) !== 0x3019 || b[i + 2] !== 0x67 || u16(b, i + 4) !== 0x45fb) continue;
    const ext = u16(b, i + 6);
    const base = i + 6 + ((ext & 0xff) >= 0x80 ? (ext & 0xff) - 256 : ext & 0xff);
    const lists: number[] = [];
    for (let v = 0; v < 3; v++) {
      const off = base + u16(b, base + v * 2);
      if (off + 2 > b.length) return null;
      lists.push(off);
    }
    // the tick adds 137 to an accumulator and steps the voices each time it passes 250: speed 2 at BPM 137
    return { base, songs: 1, lists, instrumentTable: -1, speed: 2, dialect: 2, voices: 3, bpm: 137 };
  }
  return null;
}

/** The command dispatch after the stream read: cmpb #0xe0,d0 followed by cmpb #0xd0,d0 (dialect 1) or not (dialect 3). */
function hasD0Step(b: Uint8Array): boolean {
  for (let i = 0; i + 4 <= b.length; i += 2) {
    if (u16(b, i) !== 0xb03c || u16(b, i + 2) !== 0x00e0) continue;
    for (let j = i + 4; j + 4 <= b.length && j < i + 40; j += 2) if (u16(b, j) === 0xb03c) return u16(b, j + 2) === 0x00d0;
    return true;
  }
  return true;
}

/**
 * What command 0x87 does, read from the player's handler. The dispatch `andiw #127,d0; addw d0,d0; movew pc@(table,d0.w)`
 * names the handler table; entry 7 starts:
 * - `moveb a1@+,a5@(d)`: one transpose for every voice (player globals; nevermind 0x202, added for every voice at 0x6d0);
 * - `moveb a1@+,a0@(d)`: per-voice transpose (voice record; building site 0x1aa, added at 0x6a4);
 * - `clrb a0@(9); bras <tail>` (shinobi 0x224, future basketball-3 0x22e: a0@(9) is the envelope volume, loaded from
 *   a0@(36) at note on) or `moveb a0@(55),a0@(23)` (chuckie egg 2 0x290: duration reload, the note handler's tail
 *   `movel a1,a0@(18); rts`): a rest of one duration with no operand byte.
 */
export type Tw87 = 'transpose' | 'globalTranspose' | 'rest';
const cmd87Cache = new WeakMap<Uint8Array, Tw87>();
export function twCmd87(b: Uint8Array): Tw87 {
  const hit = cmd87Cache.get(b);
  if (hit) return hit;
  let kind: Tw87 = 'transpose';
  for (let i = 0; i + 10 <= Math.min(b.length, 0x4000); i += 2) {
    if (u16(b, i) !== 0x0240 || u16(b, i + 2) !== 0x007f || u16(b, i + 4) !== 0xd040 || u16(b, i + 6) !== 0x303b) continue;
    const ext = u16(b, i + 8);
    const table = i + 8 + ((ext & 0xff) >= 0x80 ? (ext & 0xff) - 256 : ext & 0xff);
    const h = table + ((u16(b, table + 14) << 16) >> 16);
    if (u16(b, h) === 0x1b59) kind = 'globalTranspose';
    else if ((u16(b, h) === 0x4228 && u16(b, h + 2) === 0x0009) || (u16(b, h) === 0x1168 && u16(b, h + 4) === 0x0017)) kind = 'rest';
    break;
  }
  cmd87Cache.set(b, kind);
  return kind;
}

/** shinobi init 0x7ce: `aslw #3,d0; lea pc@(base,d0.w),a1`: 8-byte records of three list words and a speed word. */
function scanShiftLea(b: Uint8Array): number {
  for (let i = 0; i + 6 < Math.min(b.length, 0x4000); i += 2) {
    if (u16(b, i) !== 0xe740 || (u16(b, i + 2) & 0xf1ff) !== 0x41fb) continue;
    const ext = u16(b, i + 4);
    const target = i + 4 + ((ext & 0xff) >= 0x80 ? (ext & 0xff) - 256 : ext & 0xff);
    if (target > 0 && target < b.length) return target;
  }
  return -1;
}

/** What one handler-table command does: operand bytes, how its handler leaves, and the transpose it sets. */
export interface TwCmdBehaviour {
  len: number;
  /** next: back to the command loop; time: saves the stream pointer and returns (takes one duration);
   *  block: rewrites the stream pointer (end of block, list jump); stop: returns without saving it (song end) */
  end: 'next' | 'time' | 'block' | 'stop';
  tr: Tw87 | null;
}
export type TwCmdProfile = Map<number, TwCmdBehaviour>;

const s16 = (b: Uint8Array, o: number): number => (u16(b, o) << 16) >> 16;

/** Extension bytes of effective address `ea` for an operand of `size` bytes. */
function eaExt(ea: number, size: number): number {
  const mode = (ea >> 3) & 7, reg = ea & 7;
  if (mode === 5 || mode === 6) return 2;
  if (mode !== 7) return 0;
  return reg === 1 ? 4 : reg === 4 ? (size === 4 ? 4 : 2) : reg <= 3 ? 2 : 0;
}

/** Byte length of the 68000 instruction at `pc` (the subset Sound Images handlers use), 0 if unknown. */
function insnLen(b: Uint8Array, pc: number): number {
  const w = u16(b, pc);
  const hi = w >> 12, ea = w & 0x3f;
  if (w === 0x4e75 || w === 0x4e71) return 2;
  if (hi >= 1 && hi <= 3) {
    const size = hi === 1 ? 1 : hi === 3 ? 2 : 4;
    return 2 + eaExt(ea, size) + eaExt((((w >> 6) & 7) << 3) | ((w >> 9) & 7), size);
  }
  if (hi === 6) { const d = w & 0xff; return d === 0 ? 4 : d === 0xff ? 6 : 2; }
  if (hi === 7) return 2;
  if (hi === 0) {
    if (w & 0x100) return 2 + eaExt(ea, 1);
    if ((w & 0xff00) === 0x0800) return 4 + eaExt(ea, 1);
    const size = [1, 2, 4][(w >> 6) & 3];
    return size ? 2 + (size === 4 ? 4 : 2) + eaExt(ea, size) : 0;
  }
  if (hi === 4) {
    if ((w & 0xf1c0) === 0x41c0 || (w & 0xffc0) === 0x4e80 || (w & 0xffc0) === 0x4ec0 || (w & 0xffc0) === 0x4840) return 2 + eaExt(ea, 4);
    if ((w & 0xfb80) === 0x4880) return (w & 0x38) === 0 ? 2 : 4 + eaExt(ea, 4);
    if ([0x42, 0x44, 0x46, 0x4a].includes(w >> 8) && ((w >> 6) & 3) !== 3) return 2 + eaExt(ea, [1, 2, 4][(w >> 6) & 3] ?? 2);
    return 0;
  }
  if (hi === 5) return (w & 0xc0) === 0xc0 ? ((w & 0x38) === 8 ? 4 : 2 + eaExt(ea, 1)) : 2 + eaExt(ea, 4);
  if (hi === 8 || hi === 9 || hi === 0xb || hi === 0xc || hi === 0xd) {
    const om = (w >> 6) & 7;
    return 2 + eaExt(ea, om === 0 || om === 4 ? 1 : om === 2 || om === 6 || om === 7 ? 4 : 2);
  }
  if (hi === 0xe) return (w & 0xc0) === 0xc0 ? 2 + eaExt(ea, 2) : 2;
  return 0;
}

/** Follow one handler from `h` along its straight path (bra followed, bcc/bsr skipped). */
function scanHandler(b: Uint8Array, h: number, loop: number): TwCmdBehaviour | undefined {
  let pc = h, len = 0, peek = 0, tr: Tw87 | null = null;
  for (let guard = 0; guard < 64 && pc + 2 <= b.length; guard++) {
    if (pc === loop) return { len, end: 'next', tr };
    const w = u16(b, pc);
    if (w === 0x4e75) return { len, end: 'stop', tr };
    if ((w & 0xff00) === 0x6000) { const d = w & 0xff; pc = d === 0 ? pc + 2 + s16(b, pc + 2) : pc + 2 + ((d << 24) >> 24); continue; }
    if ((w & 0xfff8) === 0x2148) { if ((w & 7) === 1) return { len, end: 'time', tr }; }
    const hi = w >> 12;
    if ((hi >= 1 && hi <= 3 && (w & 0x0fc0) === 0x0240) || (w & 0xffc0) === 0x43c0 || (w & 0xfec0) === 0xd2c0) return { len: len + peek, end: 'block', tr };
    if ((w & 0xf038) === 0x5008 && (w & 7) === 1) { if (!(w & 0x100)) len += ((w >> 9) & 7) || 8; else return undefined; }
    // a jump operand read in place (`movew a1@,d0`) before the pointer is rewritten
    if ((w & 0x3f) === 0x11 && hi >= 1 && hi <= 3) peek = Math.max(peek, hi === 1 ? 1 : hi === 3 ? 2 : 4);
    if ((w & 0x3f) === 0x19 && hi >= 1 && hi <= 3) {
      len += hi === 1 ? 1 : hi === 3 ? 2 : 4;
      // the read lands where the note routine adds it to the pitch: `addb a0@(d),d0` per voice, `addb a5@(d),d0` for all
      const d = u16(b, pc + 2);
      if (w === 0x1159 && hasWord(b, 0xd028, d)) tr = 'transpose';
      else if (w === 0x1b59 && hasWord(b, 0xd02d, d)) tr = 'globalTranspose';
    }
    const n = insnLen(b, pc);
    if (!n) return undefined;
    pc += n;
  }
  return undefined;
}

function hasWord(b: Uint8Array, op: number, d: number): boolean {
  for (let i = 0; i + 4 <= Math.min(b.length, 0x4000); i += 2) if (u16(b, i) === op && u16(b, i + 2) === d) return true;
  return false;
}

/**
 * Per-player command behaviour from the dispatch `andiw #127,d0; addw d0,d0; movew pc@(table,d0.w)` (as twCmd87): each
 * handler is followed until it returns to the command loop (`moveb a1@+,d0` before the dispatch), saves the stream
 * pointer and returns (a time step), rewrites the pointer (block end) or returns without saving it (stop). Commands the
 * dispatch range-checks before the table (building site: e0, c0, b0, a0, 9c) or whose handler does not scan keep the
 * fixed dialect rules. Chuckie egg 2 (table 0x2d6) differs from dialect 1 here: 0x84 stop, 0x88 rest, 0x89 global transpose.
 */
const profileCache = new WeakMap<Uint8Array, TwCmdProfile | null>();
export function twCmdProfile(b: Uint8Array): TwCmdProfile | null {
  if (profileCache.has(b)) return profileCache.get(b) ?? null;
  let prof: TwCmdProfile | null = null;
  for (let i = 0; i + 10 <= Math.min(b.length, 0x4000); i += 2) {
    if (u16(b, i) !== 0x0240 || u16(b, i + 2) !== 0x007f || u16(b, i + 4) !== 0xd040 || u16(b, i + 6) !== 0x303b) continue;
    let loop = -1;
    for (let j = i - 2; j >= Math.max(0, i - 0x100); j -= 2) if (u16(b, j) === 0x1019) { loop = j; break; }
    if (loop < 0) break;
    let cap = 0xe0;
    for (let j = loop; j < i; j += 2) if (u16(b, j) === 0xb03c && b[j + 3]! >= 0x80 && b[j + 3]! < cap) cap = b[j + 3]!;
    const table = i + 8 + ((b[i + 9]! >= 0x80) ? b[i + 9]! - 256 : b[i + 9]!);
    prof = new Map();
    let codeAt = b.length;
    for (let n = 0; 0x80 + n < cap && table + 2 * n + 2 <= codeAt; n++) {
      const h = table + s16(b, table + 2 * n);
      if (h < 0 || h >= b.length || h & 1) break;
      if (h > table) codeAt = Math.min(codeAt, h);
      const beh = scanHandler(b, h, loop);
      if (beh) prof.set(0x80 + n, beh);
    }
    break;
  }
  profileCache.set(b, prof);
  return prof;
}

export function twSongInfo(b: Uint8Array, song: number): TwSongInfo | null {
  if (b.length < 0x400) return null;
  if (u16(b, 0) !== 0x6000) return twGen2Info(b, song);
  let base = scanLea(b, 10);
  let rec = 10;
  let voices = TW_VOICES;
  if (base < 0) { base = scanShiftLea(b); rec = 8; voices = 3; }
  if (base < 0) return null;
  // the table holds no count: records run up to the first list (future basketball-3: 0x1ea/10 overshoots, record 2 lists from 0x28)
  let songs = Math.floor(u16(b, base) / rec);
  for (let guard = 0; guard < 64 && songs > 0; guard++) {
    let min = Infinity;
    for (let i = 0; i < songs; i++) for (let v = 0; v < voices; v++) { const w = u16(b, base + i * rec + v * 2); if (w > 0) min = Math.min(min, w); }
    const n = Math.floor(min / rec);
    if (n >= songs) break;
    songs = n;
  }
  if (songs < 1 || songs > 32 || song >= songs) return null;
  const lists: number[] = [];
  for (let v = 0; v < voices; v++) {
    const rel = u16(b, base + song * rec + v * 2);
    // sound-effect build (blinkys): an unused voice has a 0 list offset; -1 marks it empty
    if (rel === 0 && v > 0) { lists.push(-1); continue; }
    const off = base + rel;
    if (off + 4 > b.length) return null;
    lists.push(off);
  }
  const speed = b[base + song * rec + voices * 2] ?? 0;
  return { base, songs, lists, instrumentTable: scanLea(b, 12), speed: speed > 0 ? speed : 1, dialect: hasD0Step(b) ? 1 : 3, voices, bpm: 125, op87: twCmd87(b), cmds: twCmdProfile(b) };
}

export function readTwBlock(b: Uint8Array, start: number, dialect: TwDialect = 1): TwCommand[] | null {
  const cmds: TwCommand[] = [];
  let p = start;
  const op87 = dialect === 2 ? 'transpose' : twCmd87(b);
  const prof = dialect === 2 ? null : twCmdProfile(b);
  for (let guard = 0; guard < 8192 && p < b.length; guard++) {
    const op = b[p] ?? 0;
    const n = twOperandLen(op, dialect, p, op87, prof);
    if (p + 1 + n > b.length) return null;
    const args: number[] = [];
    for (let k = 0; k < n; k++) args.push(b[p + 1 + k] ?? 0);
    cmds.push({ offset: p, length: 1 + n, op, args });
    p += 1 + n;
    if (twEndsBlock(op, dialect, prof)) return cmds;
  }
  return null;
}

/** Walk one song's four voices through their lists once, on the 50 Hz tick timeline. */
export function walkTonyWilliams(input: ArrayBuffer | Uint8Array, song = 0): TwWalk | null {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const info = twSongInfo(b, song);
  if (!info) return null;
  if (info.dialect === 2) return walkGen2(b, info);
  const events: TwEvent[] = [];
  const blocks: number[] = [];
  const voiceBlocks: number[][] = [];
  let ticks = 0;
  // 0x83/0x94 clear the player's global state: the first voice to reach one ends the song for all voices
  let songEnd = Infinity;
  const op87 = info.op87 ?? 'transpose';
  const prof = info.cmds ?? null;
  const trOf = (op: number): Tw87 | null => {
    const p = prof?.get(op);
    if (p) return p.tr;
    return op === 0x87 && op87 !== 'rest' ? op87 : null;
  };
  const stops = (op: number): boolean => { const p = prof?.get(op); return p ? p.end === 'stop' : op === 0x83 || op === 0x94; };
  let globalTranspose = false;
  for (let ch = 0; ch < info.voices; ch++) {
    const entries: number[] = [];
    const listAt = info.lists[ch] ?? -1;
    for (let p = listAt, n = 0; listAt >= 0 && p + 2 <= b.length && n < 4096; p += 2, n++) {
      const w = u16(b, p);
      if (w === 0 && n > 0) break;
      entries.push(info.base + w);
      // sound-effect build: a block ending in song end / stop is the last one; the words after it are not a list
      const last = readTwBlock(b, info.base + w, info.dialect);
      const end = last?.[last.length - 1]?.op;
      if (end !== undefined && stops(end)) break;
    }
    voiceBlocks.push(entries);
    let tick = 0;
    let dur = 1;
    let transpose = 0;
    for (const start of entries) {
      if (!blocks.includes(start)) blocks.push(start);
      const cmds = readTwBlock(b, start, info.dialect);
      if (!cmds) return null;
      for (const cmd of cmds) {
        const op = cmd.op;
        let pitch = -1;
        if (op < 0x80) pitch = (op + transpose) & 0x3f;
        events.push({ tick, channel: ch, block: start, cmd, pitch, transpose });
        if (stops(op)) songEnd = Math.min(songEnd, tick);
        const tr = op >= 0x80 && op < 0xe0 ? trOf(op) : null;
        if (op >= 0xe0) dur = op - 0xdf;
        else if (tr === 'transpose') transpose = (cmd.args[0] ?? 0) << 24 >> 24;
        else if (tr === 'globalTranspose') globalTranspose = true;
        else if (twAdvancesTime(op, op87, prof)) tick += dur;
        if (tick > TW_MAX_TICKS) return null;
      }
    }
    ticks = Math.max(ticks, tick);
  }
  if (globalTranspose) {
    // replay in tick, voice, stream order (shortcut: assumes the IRQ steps voices 0..3 in order; read the IRQ loop if a same-tick tie matters)
    let transpose = 0;
    const order = events.map((_, i) => i).sort((x, y) => events[x]!.tick - events[y]!.tick || events[x]!.channel - events[y]!.channel || x - y);
    for (const i of order) {
      const e = events[i]!;
      e.transpose = transpose;
      if (e.cmd.op < 0x80) e.pitch = (e.cmd.op + transpose) & 0x3f;
      else if (e.cmd.op < 0xe0 && trOf(e.cmd.op) === 'globalTranspose') transpose = (e.cmd.args[0] ?? 0) << 24 >> 24;
    }
  }
  if (songEnd < ticks) ticks = songEnd;
  return { channels: info.voices, ticks: Math.max(1, ticks), events, info, blocks, voiceBlocks };
}

/**
 * Generation 2 walk. Notes, 0x83 (hold) and 0x84 (rest) end a step and wait the sticky duration; 0x85 sets the
 * transpose; 0x89 n .. 0x8a plays its body n times. A voice ends at a block that ends in 0x8b (the driver's jump,
 * used here as an endless loop), 0x82 or 0x81, or at a 0 list word (the word after it is the loop target).
 */
function walkGen2(b: Uint8Array, info: TwSongInfo): TwWalk | null {
  const events: TwEvent[] = [];
  const blocks: number[] = [];
  const voiceBlocks: number[][] = [];
  let ticks = 0;
  for (let ch = 0; ch < info.voices; ch++) {
    const entries: number[] = [];
    const listAt = info.lists[ch] ?? -1;
    for (let p = listAt, n = 0; p + 2 <= b.length && n < 4096; p += 2, n++) {
      const w = u16(b, p);
      if (w === 0) break;
      entries.push(info.base + w);
      const last = readTwBlock(b, info.base + w, 2);
      if (!last) return null;
      if ((last[last.length - 1]?.op ?? 0x80) !== 0x80) break;
    }
    voiceBlocks.push(entries);
    let tick = 0;
    let dur = 1;
    let transpose = 0;
    for (const start of entries) {
      if (!blocks.includes(start)) blocks.push(start);
      const cmds = readTwBlock(b, start, 2);
      if (!cmds) return null;
      let loopAt = -1;
      let count = 0;
      for (let i = 0; i < cmds.length; i++) {
        const cmd = cmds[i]!;
        const op = cmd.op;
        events.push({ tick, channel: ch, block: start, cmd, pitch: op < 0x80 ? (op + transpose) & 0x3f : -1, transpose });
        if (op >= 0xe0) dur = op - 0xdf;
        else if (op === 0x85) transpose = (cmd.args[0] ?? 0) << 24 >> 24;
        else if (op < 0x80 || op === 0x83 || op === 0x84) tick += dur;
        else if (op === 0x89) { loopAt = i; count = cmd.args[0] ?? 0; }
        else if (op === 0x8a && loopAt >= 0 && --count > 0) i = loopAt;
        if (tick > TW_MAX_TICKS) return null;
      }
    }
    ticks = Math.max(ticks, tick);
  }
  return { channels: info.voices, ticks: Math.max(1, ticks), events, info, blocks, voiceBlocks };
}
