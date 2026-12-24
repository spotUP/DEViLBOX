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
  /** generation 2: what the note routine writes for note byte 12 (grid C-2); the other drivers play 428 there */
  periodAtC2?: number;
  /** frames per stream step: high byte of the song record's 5th word (init 0x934 -> a5@(18); the 50 Hz IRQ steps the voices when a5@(19) counts down to 0) */
  speed: number;
  dialect: TwDialect;
  /** file offset the player's a5 points at (`lea pc@(x),a5`, 4 in the corpus): sample pointers are relative to it */
  pointerBase: number;
  /** voices the driver steps */
  voices: number;
  bpm: number;
  /** what command 0x87 does in this player (dialects 1 and 3; see twCmd87) */
  op87?: Tw87;
  /** the note routine's mask on note + transpose: 0x7f where it reads up to 128 table words (judge dredd, nevermind, shinobi), else 0x3f */
  noteMask?: number;
  /** per voice, the sticky duration the voice record holds in the file: in force until the stream's first E0-FF (judge dredd subsongs 2, 5, 14) */
  startDur?: number[];
  /** ticks the driver lets pass per four calls: 3 where its every fourth call does nothing (int ice hockey-2), else 4 */
  liveCalls?: 3 | 4;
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
  /** file offsets of the list words the player reads: block pointers and loop targets */
  listWords?: number[];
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

/** `lea pc@(d16),a5` of the init and interrupt code; the note routine adds a5 to the table's sample and loop pointers. */
function scanA5(b: Uint8Array): number {
  for (let i = 0; i + 4 <= Math.min(b.length, 0x4000); i += 2) if (u16(b, i) === 0x4bfa) return i + 2 + ((u16(b, i + 2) << 16) >> 16);
  return 0;
}

const GEN2_ID = 'Sound Images Generation 2';
/** Bytes of one generation 2 instrument entry (`aslw #4,d0`): the 12 of the other drivers, a transpose word, a fine pitch word. */
export const TW_GEN2_INSTR_ENTRY = 16;

/** Target of the brief-extension `pc@(d8,Xn)` whose extension word is at `o`. */
const pcIndexed = (b: Uint8Array, o: number): number => o + (((b[o + 1] ?? 0) << 24) >> 24);

/** Generation 2 instrument select (0xe4a): `subiw #192,d0; aslw #4,d0; lea pc@(table,d0.w),a2`. */
function scanGen2Instruments(b: Uint8Array): number {
  for (let i = 0; i + 10 <= Math.min(b.length, 0x4000); i += 2) {
    if (u16(b, i) === 0x0440 && u16(b, i + 2) === 0x00c0 && u16(b, i + 4) === 0xe940 && u16(b, i + 6) === 0x45fb) return pcIndexed(b, i + 8);
  }
  return -1;
}

/** Generation 2 note routine (0x4b8): `aslw #4,d0; addw a0@(fine),d0; addw d0,d0; movew pc@(periods,d0.w),a0@(d)`, 16 periods a semitone. */
function scanGen2Period(b: Uint8Array): number | undefined {
  for (let i = 0; i + 12 <= Math.min(b.length, 0x4000); i += 2) {
    if (u16(b, i) === 0xe940 && u16(b, i + 2) === 0xd068 && u16(b, i + 6) === 0xd040 && u16(b, i + 8) === 0x317b) return u16(b, pcIndexed(b, i + 10) + 12 * 16 * 2);
  }
  return undefined;
}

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
    return { base, songs: 1, lists, instrumentTable: scanGen2Instruments(b), periodAtC2: scanGen2Period(b), speed: 2, dialect: 2, pointerBase: scanA5(b), voices: 3, bpm: 137 };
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
  /** the operand byte selects the instrument (`moveb a1@+,d0; muluw #12,d0`; chuckie egg 2) */
  instr?: true;
  /** a B0-BF byte that names an arpeggio and has no operand (shinobi 0x258) */
  arpeggio?: true;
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
  let pc = h, len = 0, peek = 0, tr: Tw87 | null = null, instr = false;
  for (let guard = 0; guard < 64 && pc + 2 <= b.length; guard++) {
    if (pc === loop) return instr ? { len, end: 'next', tr, instr } : { len, end: 'next', tr };
    const w = u16(b, pc);
    if (w === 0x4e75) return { len, end: 'stop', tr };
    if ((w & 0xff00) === 0x6000) { const d = w & 0xff; pc = d === 0 ? pc + 2 + s16(b, pc + 2) : pc + 2 + ((d << 24) >> 24); continue; }
    if ((w & 0xfff8) === 0x2148) { if ((w & 7) === 1) return { len, end: 'time', tr }; }
    if (w === 0xc0fc && u16(b, pc + 2) === 12 && len === 1) instr = true;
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
    // the B0 class of the range checks: shinobi's handler (0x258) stores the arpeggio's address, `lea pc@(d8,d0),a2;
    // movel a2,a0@(66)`, and reads no operand, where nevermind and judge dredd read a volume with three envelope bytes
    for (let j = loop; j < i; j += 2) {
      if (u16(b, j) !== 0xb03c || u16(b, j + 2) !== 0x00b0 || (b[j + 4]! & 0xf0) !== 0x60) continue;
      const h = b[j + 5] ? j + 6 + ((b[j + 5]! << 24) >> 24) : j + 6 + s16(b, j + 6);
      const beh = scanHandler(b, h, loop);
      if (beh?.len === 0 && u16(b, h + 16) === 0x45fb && u16(b, h + 20) === 0x214a) for (let op = 0xb0; op < 0xc0; op++) prof.set(op, { ...beh, arpeggio: true });
      break;
    }
    break;
  }
  profileCache.set(b, prof);
  return prof;
}

/**
 * The note index mask. Every driver has one `andiw #127` in its command dispatch; the note routine of the 64 note drivers
 * holds a second one, on the doubled index (int ice hockey-3 0x698). The others read up to 128 table words.
 */
function scanNoteMask(b: Uint8Array): number {
  let masks = 0;
  for (let i = 0; i < 0x1000; i += 2) if (u16(b, i) === 0x0240 && u16(b, i + 2) === 0x007f) masks++;
  return masks >= 2 ? 0x3f : 0x7f;
}

/** The tick's first instructions in int ice hockey-2 (0x96): `lea pc@(n),a0; addqw #1,a0@; andiw #3,a0@; beq end`. */
function scanLiveCalls(b: Uint8Array): 3 | 4 {
  for (let i = 0; i < 0x200; i += 2) if (u16(b, i) === 0x5250 && u16(b, i + 2) === 0x0250 && u16(b, i + 4) === 3 && b[i + 6] === 0x67) return 3;
  return 4;
}

/**
 * The sticky duration each voice starts with. The song start (behind the song table's `muluw #10` / `aslw #3`) names the
 * voice records in order, `lea pc@(record),a0`, and leaves the field alone that `subib #0xdf,d0; moveb d0,a0@(d)` sets.
 */
function scanStartDurations(b: Uint8Array, base: number, voices: number): number[] {
  let field = -1;
  for (let i = 0; i < 0x1000 && field < 0; i += 2) if (u16(b, i) === 0x0400 && u16(b, i + 2) === 0x00df && u16(b, i + 4) === 0x1140) field = u16(b, i + 6);
  const out: number[] = [];
  for (let i = 0; field >= 0 && i < 0x2000 && out.length < voices; i += 2) {
    const start = (u16(b, i) === 0xc0fc && u16(b, i + 2) === 10) || (u16(b, i) === 0xe740 && (u16(b, i + 2) & 0xf1ff) === 0x41fb);
    if (!start) continue;
    for (let j = i; j < base && out.length < voices; j += 2) if (u16(b, j) === 0x41fa) out.push(b[j + 2 + s16(b, j + 2) + field] || 256);
    break;
  }
  return out;
}

export function twSongInfo(b: Uint8Array, song: number): TwSongInfo | null {
  if (b.length < 0x400) return null;
  if (u16(b, 0) !== 0x6000) return twGen2Info(b, song);
  let base = scanLea(b, 10);
  let rec = 10;
  let voices = TW_VOICES;
  if (base < 0) { base = scanShiftLea(b); rec = 8; voices = 3; }
  if (base < 0) return null;
  // the table holds no count: records run up to the first list, and any record can name that list (turtles: the sixth)
  let songs = 0;
  for (let first = Infinity; (songs + 1) * rec <= first && base + (songs + 1) * rec <= b.length; songs++) {
    for (let v = 0; v < voices; v++) { const w = u16(b, base + songs * rec + v * 2); if (w > 0) first = Math.min(first, w); }
  }
  if (songs < 1 || songs > 32 || song >= songs) return null;
  const lists: number[] = [];
  for (let v = 0; v < voices; v++) {
    const rel = u16(b, base + song * rec + v * 2);
    // the song start skips a voice with a 0 list offset (`movew (a1)+,d0; beq`); -1 marks it empty
    if (rel === 0) { lists.push(-1); continue; }
    const off = base + rel;
    if (off + 4 > b.length) return null;
    lists.push(off);
  }
  const speed = b[base + song * rec + voices * 2] ?? 0;
  return { base, songs, lists, instrumentTable: scanLea(b, 12), speed: speed > 0 ? speed : 1, dialect: hasD0Step(b) ? 1 : 3, pointerBase: scanA5(b), voices, bpm: 125 * scanLiveCalls(b) / 4, noteMask: scanNoteMask(b), startDur: scanStartDurations(b, base, voices), liveCalls: scanLiveCalls(b), op87: twCmd87(b), cmds: twCmdProfile(b) };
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

/** The byte the player hands its command dispatch when a list runs out: `moveb pc@(end),d0; braw dispatch` (turtles 0x502). */
function listEndCommand(b: Uint8Array): number {
  for (let i = 0; i + 6 <= Math.min(b.length, 0x4000); i += 2) {
    if (u16(b, i) === 0x103a && u16(b, i + 4) === 0x6000) return b[i + 2 + s16(b, i + 2)] ?? -1;
  }
  return -1;
}

interface TwVoice {
  /** file offset of the next list word, -1: the voice is off */
  list: number;
  /** list words the voice has read: a jump command back to one is a loop too */
  read: Set<number>;
  tick: number;
  dur: number;
  transpose: number;
  /** the tick the voice reached the end of its list the first time, -1 before */
  passEnd: number;
  cmds: TwCommand[];
  next: number;
  block: number;
  steps: number;
}

/**
 * Walk one song on the player's tick timeline: the voices step together, in voice order within a tick, as the interrupt
 * steps them. The song is as long as its longest voice list; a voice with a shorter list goes on at its loop target
 * until then (the word after the 0 word). A song end command stops every voice, so nothing behind it is read.
 */
export function walkTonyWilliams(input: ArrayBuffer | Uint8Array, song = 0): TwWalk | null {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const info = twSongInfo(b, song);
  if (!info) return null;
  if (info.dialect === 2) return walkGen2(b, info);
  const op87 = info.op87 ?? 'transpose';
  const prof = info.cmds ?? null;
  const trOf = (op: number): Tw87 | null => {
    const p = prof?.get(op);
    if (p) return p.tr;
    return op === 0x87 && op87 !== 'rest' ? op87 : null;
  };
  const stops = (op: number): boolean => { const p = prof?.get(op); return p ? p.end === 'stop' : op === 0x83 || op === 0x94; };
  // a block end with an operand word is the jump to another list
  const jumps = (op: number): boolean => twEndsBlock(op, info.dialect, prof) && !stops(op) && twOperandLen(op, info.dialect, 0, op87, prof) === 2;
  const endCmd = listEndCommand(b);
  const endJumps = endCmd >= 0x80 && jumps(endCmd);
  const channelEvents: TwEvent[][] = [];
  const voiceBlocks: number[][] = [];
  const voices: TwVoice[] = info.lists.map((list, ch) => {
    channelEvents.push([]);
    voiceBlocks.push([]);
    return { list, read: new Set<number>(), tick: 0, dur: info.startDur?.[ch] ?? 1, transpose: 0, passEnd: list < 0 ? 0 : -1, cmds: [], next: 0, block: -1, steps: 0 };
  });
  const listWords = new Set<number>();
  let globalTranspose = 0;
  let songEnd = Infinity;
  const noteMask = info.noteMask ?? 0x3f;
  const off = (v: TwVoice): void => { if (v.passEnd < 0) v.passEnd = v.tick; v.list = -1; };
  const enter = (v: TwVoice, list: number): void => {
    if (list < 0 || list + 2 > b.length) return off(v);
    if (v.read.has(list) && v.passEnd < 0) v.passEnd = v.tick;
    v.list = list;
  };
  /** Runs one voice up to its next wait; false: the stream cannot be read. */
  const step = (ch: number, v: TwVoice): boolean => {
    for (let guard = 0; guard < 4096; guard++) {
      if (v.next >= v.cmds.length) {
        const w = v.list + 2 <= b.length ? s16(b, v.list) : 0;
        if (w === 0) {
          // the player's own song end: every voice has met the end of its list once
          if (v.passEnd < 0) v.passEnd = v.tick;
          if (!endJumps) { if (endCmd >= 0x80 && stops(endCmd)) songEnd = v.tick; off(v); return true; }
          listWords.add(v.list + 2);
          enter(v, info.base + s16(b, v.list + 2));
          // every voice through its list once: the song is over, the loop is not walked
          if (v.list < 0 || voices.every((x) => x.passEnd >= 0 && x.passEnd <= v.tick)) return true;
          continue;
        }
        listWords.add(v.list);
        v.read.add(v.list);
        v.block = info.base + w;
        v.list += 2;
        const cmds = readTwBlock(b, v.block, info.dialect);
        if (!cmds) return false;
        v.cmds = cmds;
        v.next = 0;
        if (v.passEnd < 0) voiceBlocks[ch]!.push(v.block);
      }
      const cmd = v.cmds[v.next++]!;
      const op = cmd.op;
      const tr = op >= 0x80 && op < 0xe0 ? trOf(op) : null;
      const transpose = v.transpose + globalTranspose;
      channelEvents[ch]!.push({ tick: v.tick, channel: ch, block: v.block, cmd, pitch: op < 0x80 ? (op + transpose) & noteMask : -1, transpose });
      if (stops(op)) { songEnd = v.tick; off(v); return true; }
      if (jumps(op)) enter(v, info.base + (((cmd.args[0] ?? 0) << 24) >> 16 | (cmd.args[1] ?? 0)));
      if (v.list < 0) return true;
      if (op >= 0xe0) v.dur = op - 0xdf;
      else if (tr === 'transpose') v.transpose = (cmd.args[0] ?? 0) << 24 >> 24;
      else if (tr === 'globalTranspose') globalTranspose = (cmd.args[0] ?? 0) << 24 >> 24;
      else if (twAdvancesTime(op, op87, prof)) { v.tick += v.dur; return true; }
    }
    // a loop that never waits: the player would hang on it
    off(v);
    return true;
  };
  for (;;) {
    let ch = -1;
    voices.forEach((v, i) => { if (v.list >= 0 && (ch < 0 || v.tick < voices[ch]!.tick)) ch = i; });
    if (ch < 0 || songEnd < Infinity) break;
    const v = voices[ch]!;
    if (v.tick > TW_MAX_TICKS) return null;
    if (voices.every((x) => x.passEnd >= 0 && x.passEnd <= v.tick)) break;
    if (!step(ch, v)) return null;
  }
  const events = channelEvents.flat();
  const blocks = [...new Set(voiceBlocks.flat())];
  const ticks = Math.min(songEnd, Math.max(...voices.map((v) => v.passEnd)));
  return { channels: info.voices, ticks: Math.max(1, ticks), events, info, blocks, voiceBlocks, listWords: [...listWords] };
}

/**
 * One voice of a Generation 2 song. Command 0x8b jumps to a stream address counted from a5: inside its own block it repeats
 * the rest of the block, which is followed up to step `end` (0: once).
 */
function walkGen2Voice(b: Uint8Array, info: TwSongInfo, channel: number, entries: number[], blocks: number[], end: number): { events: TwEvent[]; ticks: number; jumpsBack: boolean } | null {
  const events: TwEvent[] = [];
  let tick = 0;
  let dur = 1;
  let transpose = 0;
  let jumpsBack = false;
  for (const start of entries) {
    if (!blocks.includes(start)) blocks.push(start);
    const cmds = readTwBlock(b, start, 2);
    if (!cmds) return null;
    let loopAt = -1;
    let count = 0;
    let jumpedAt = -1;
    for (let i = 0; i < cmds.length; i++) {
      const cmd = cmds[i]!;
      const op = cmd.op;
      if (jumpsBack && tick >= end) break;
      events.push({ tick, channel, block: start, cmd, pitch: op < 0x80 ? (op + transpose) & 0x3f : -1, transpose });
      if (op >= 0xe0) dur = op - 0xdf;
      else if (op === 0x85) transpose = (cmd.args[0] ?? 0) << 24 >> 24;
      else if (op >= 0xc0 && info.instrumentTable >= 0) transpose = (b[info.instrumentTable + (op - 0xc0) * TW_GEN2_INSTR_ENTRY + 13] ?? 0) << 24 >> 24;
      else if (op < 0x80 || op === 0x83 || op === 0x84) tick += dur;
      else if (op === 0x89) { loopAt = i; count = cmd.args[0] ?? 0; }
      else if (op === 0x8a && loopAt >= 0 && --count > 0) i = loopAt;
      else if (op === 0x8b) {
        const address = info.pointerBase + s16(b, cmd.offset + cmd.length - 2);
        const to = cmds.findIndex((c) => c.offset === address);
        if (to >= 0 && tick > jumpedAt) { jumpsBack = true; jumpedAt = tick; i = to - 1; }
      }
      if (tick > TW_MAX_TICKS) return null;
    }
  }
  return { events, ticks: tick, jumpsBack };
}

/**
 * Generation 2 walk. Notes, 0x83 (hold) and 0x84 (rest) end a step and wait the sticky duration; 0x85 sets the
 * transpose, and so does an instrument select, from its entry (both write a0@(68), the later one counts); 0x89 n .. 0x8a plays its body n times. A voice ends at a block that ends in 0x8b (the driver's jump,
 * used here as an endless loop), 0x82 or 0x81, or at a 0 list word (the word after it is the loop target).
 */
function walkGen2(b: Uint8Array, info: TwSongInfo): TwWalk | null {
  const blocks: number[] = [];
  const voiceBlocks: number[][] = [];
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
  }
  const played = voiceBlocks.map((_, ch) => walkGen2Voice(b, info, ch, voiceBlocks[ch]!, blocks, 0));
  if (played.some((v) => !v)) return null;
  const ticks = Math.max(...played.map((v) => v!.ticks));
  // A voice that jumps back plays on until the song ends, where the longest voice does.
  const events = played.flatMap((v, ch) => (v!.jumpsBack ? walkGen2Voice(b, info, ch, voiceBlocks[ch]!, blocks, ticks)! : v!).events);
  return { channels: info.voices, ticks: Math.max(1, ticks), events, info, blocks, voiceBlocks };
}
