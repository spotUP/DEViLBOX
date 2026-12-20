/**
 * JasonBrookeGrid.ts - the tick grid of the Jason Brooke driver, version A (third-party/nuade/players/jasonbrooke:
 * jb_locate.c finds the tables from instruction patterns, jb_a.c is the sequencer). The tables are located the same way:
 * pc-relative operands of `lea`/`move.w` instructions near the interrupt routine. A subsong: voice i has a track (end,
 * loop, list) in the song record; the list holds one stream offset per position (2 bytes each), a NextTrack command moves
 * to the next. Stream bytes, old syntax: 0..$7F note, $80..limit-1 command, $A0 sample, $C0 envelope, $E0 row length;
 * new syntax: below the limit row length, $41..$5F command, $60.. envelope, $80..$DF note, $E0 sample. A note or a Rest
 * command ends a row; the row lasts row_length steps, a step is 256/tempo ticks.
 * Each stream (from its first byte to its NextTrack/Stop) is a file block whose `blockRows` carry its bytes; `noteBytes`
 * name the note byte of the event that plays each grid cell (docs/FORMAT_COMMAND_STREAM_GRID.md).
 * Version B (the early driver: Feud, Pac-Land, World Darts; jb_b.c): song record 10 bytes (tempo at +1, one track list
 * word per voice at +2), a track list of word stream offsets ended by a zero word; stream bytes <$80 note, $80..$89
 * command (KeyOff ends a row), $90..$9F pitch sequence, $A0..$B7 block, $B8..$DF envelope, $E0.. row length; a step is
 * `tempo` ticks. Same carrier and exporter as version A.
 * The grid lasts until the first Stop command of any voice (it ends the song for all of them), else until the voices'
 * track lists come round together; shorter voices play their list again, as the driver does. KeyOff and Rest show as a
 * note off; the steps of a NoteUp/NoteDown row show the notes they reach.
 * The driver has no editor, so a cell holds the note that sounds: note byte, transposes and the first value of the pitch
 * sequence. The exporter writes the change of the note, so the byte stays exact.
 * shortcut: the later values of a pitch sequence (arpeggio), the slide and the vibrato are not in the grid note; only the
 * first play of a byte writes back; a tempo or global transpose command in mid-song stays in its own voice (no song in the
 * corpus has one) and the tempo of the song record gives the row length; a nonzero track loop start is played, but the
 * common length counts whole lists.
 */
import type { Pattern } from '@/types';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { jasonBrookeEncoder } from '@/engine/uade/encoders/JasonBrookeEncoder';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { gcd, emptyCell, carrierRows } from './SeanConnollyGrid';

const NUM_CHANNELS = 4;
const MAX_ROWS = 4096;
const MAX_STEPS = 20000;
const NOTE_OFF = 97;
const SEARCH = 0x600;

type Cmd = 'rest' | 'clear' | 'slide' | 'down' | 'up' | 'next' | 'vibrato' | 'stop' | 'transpose' | 'adkcon' | 'tie' | 'tieNoEnv'
  | 'noEnv' | 'pwm' | 'volume' | 'skip' | 'globalTranspose' | 'tempo' | 'arp' | 'loopStart' | 'loopTwice' | 'loopEnd' | 'invalid';
/** Data bytes each command reads after its own byte (jb_a.c run_command). */
const ARGS: Partial<Record<Cmd, number>> = {
  slide: 3, vibrato: 2, transpose: 1, adkcon: 1, pwm: 3, volume: 1, skip: 1, globalTranspose: 1, tempo: 1, arp: 1, loopStart: 1,
};

const u8 = (b: Uint8Array, o: number): number => (o >= 0 && o < b.length ? b[o] : 0);
const u16 = (b: Uint8Array, o: number): number => (u8(b, o) << 8) | u8(b, o + 1);
const s16 = (b: Uint8Array, o: number): number => (u16(b, o) << 16) >> 16;
const pc16 = (b: Uint8Array, e: number): number => e + s16(b, e);
const pc8 = (b: Uint8Array, e: number): number => e + ((u8(b, e + 1) << 24) >> 24);

/** jbm_find: first match at an even offset in [from, to); a pattern is words of four hex digits, "x" matches any. */
function find(b: Uint8Array, from: number, to: number, pattern: string): number {
  const words = pattern.split(' ').map((w) => ({ v: parseInt(w.replace(/x/g, '0'), 16), m: parseInt(w.replace(/[0-9a-f]/g, 'f').replace(/x/g, '0'), 16) }));
  for (let at = (from + 1) & ~1; at + 2 * words.length <= b.length && at < to; at += 2) {
    if (words.every((w, i) => (u16(b, at + 2 * i) & w.m) === w.v)) return at;
  }
  return -1;
}

function findVersionA(b: Uint8Array): number {
  for (let at = 0xac; at <= 0xac + 50; at += 2) {
    if (u16(b, at) !== 0x48e7) continue;
    const reg = u16(b, at + 2);
    const u32 = (o: number) => ((u16(b, o) << 16) | u16(b, o + 2)) >>> 0;
    const ok = (reg === 0xf8fc || reg === 0xf8f8) && u32(at + 4) === 0x08f90001 && u32(at + 8) === 0x00bfe001 && u32(at + 12) === 0x33fc0780
      && u32(at + 16) === 0x00dff09a && u16(b, at + 20) === 0x47fa && at + 22 + u16(b, at + 22) === 0x10000;
    return ok ? at : -1;
  }
  return -1;
}

function classify(b: Uint8Array, globals: number, newSyntax: boolean, h: number): Cmd {
  const w = [0, 2, 4, 6].map((k) => u16(b, h + k));
  switch (w[0]) {
    case 0x4a28: return 'rest';
    case 0x4210: return 'clear';
    case 0x1159: {
      const transpose = newSyntax ? 0x1a : 0x18;
      const volume = newSyntax ? 0x12 : 0x10;
      if (w[1] === 0x08) return 'slide';
      if (w[2] === 0x1019) return 'vibrato';
      if (w[2] === 0x93cb) return 'loopStart';
      if (w[1] === transpose) return 'transpose';
      if (w[1] === volume) return 'volume';
      return newSyntax && w[1] === 0x1c ? 'arp' : 'invalid';
    }
    case 0x08d0:
      if (w[1] === 7 && w[2] === 0x08d0 && w[3] === 3) return 'down';
      if (w[1] === 3) return 'up';
      if (w[1] === 5) return w[2] === 0x08d0 && w[3] === 1 ? 'tieNoEnv' : 'tie';
      return w[1] === 1 ? 'noEnv' : 'invalid';
    case 0x1028: return w[1] === 1 ? 'next' : 'invalid';
    case 0x7600: return 'stop';
    case 0x1219: return 'adkcon';
    case 0x117c: return w[1] === 2 ? 'loopTwice' : 'invalid';
    case 0x5328: return 'loopEnd';
    case 0x1759:
      if (w[2] === 0x1759) return 'pwm';
      return w[1] - globals === 5 ? 'tempo' : w[1] - globals === 12 ? 'globalTranspose' : 'skip';
    default: return 'invalid';
  }
}

export interface JbTables {
  noteLimit: number; newSyntax: boolean; songs: number; periods: number; samples: number; globalTranspose: boolean;
  /** The pitch sequence tables; `maskForm`: 0xFF is a value like any other, `used`: the value is added to the note. */
  sequence: { values: number; starts: number; codes: number; maskForm: boolean; used: boolean };
  commands: Cmd[];
}

export function jasonBrookeATables(b: Uint8Array): JbTables | null {
  const entry = findVersionA(b);
  if (entry < 0) return null;
  const end = entry + SEARCH;
  const at = (p: string, from = entry, to = end) => find(b, from, to, p);
  const g = at('383c 00xx'); const lim = at('143c 00xx'); const syn = at('1019 b002');
  const env = at('43fa xxxx 4a28');
  if (g < 0 || lim < 0 || syn < 0 || env < 0) return null;
  const seq = at('1031 10xx', env);
  const per = seq < 0 ? -1 : at('323b 00xx', seq);
  const smp = at('c2fc 000a 45fa xxxx');
  const song = at('43fa xxxx 4880 c0fc 0012');
  const cmd = at('d4fb 00xx 4ed2');
  if (per < 0 || smp < 0 || song < 0 || cmd < 0) return null;
  const starts = find(b, env, seq, '1231 10xx');
  const codes = at('45fa xxxx 1172 0000');
  const an8 = (e: number) => pc16(b, env + 2) + ((u8(b, e + 1) << 24) >> 24);
  const globals = 4 * u8(b, g + 3);
  const newSyntax = u8(b, syn + 4) === 0x6d;
  const noteLimit = u8(b, lim + 3);
  const count = newSyntax ? 0x1f : noteLimit - 0x80;
  if (count < 0 || count > 64) return null;
  const table = pc8(b, cmd + 2);
  const commands = Array.from({ length: count }, (_, i) => classify(b, globals, newSyntax, u16(b, table + 2 * i)));
  return { noteLimit, newSyntax, songs: pc16(b, song + 2), periods: pc8(b, per + 2), samples: pc16(b, smp + 6), globalTranspose: u16(b, per - 6) === 0xd03a, commands,
    sequence: {
      values: an8(seq + 2), starts: starts < 0 ? 0 : an8(starts + 2), codes: codes < 0 ? 0 : pc16(b, codes + 2),
      maskForm: !newSyntax && u16(b, seq + 6) !== 0x5200, used: find(b, seq, per, 'd028 xxxx d028 xxxx') >= 0,
    },
  };
}

/** `at`: the byte that makes the event, -1 for a step of NoteUp/NoteDown; `off`: KeyOff or Rest. */
/** `raw`: the player's own note number, before transposes and the pitch sequence. */
interface JbEvent { step: number; at: number; raw: number; note: number; sample: number; off?: boolean }
/** `steps`: the length of the first pass (`total` null) or where the walk ended; `stop`: a Stop command ended it. */
interface JbWalk { events: JbEvent[]; blocks: Array<{ start: number; end: number }>; steps: number; stop?: boolean }

type Decoded = { kind: 'param' } | { kind: 'note'; note: number } | { kind: 'cmd'; cmd: Cmd };

/** The notes a row reaches: NoteUp / NoteDown move the note on every step after the first one. */
function movedNotes(move: number, step: number, length: number, note: number, sample: number, heard: (n: number) => number): JbEvent[] {
  if (move === 0) return [];
  return Array.from({ length: length - 1 }, (_, k) => {
    const raw = (note + move * (k + 1)) & 0xff;
    return { step: step + k + 1, at: -1, raw, note: heard(raw), sample };
  });
}

/** The grid note of a period-table index; without the sequence value when that one has no nameable period. */
function gridNoteOf(period: (pitch: number) => number, pitch: number, sequence: number): number {
  const note = (p: number): number => { const v = period(p & 0xff); return v ? periodToGridNote(v) : 0; };
  return note(pitch + sequence) || note(pitch);
}

/** jb_a.c sequence_step for one voice: to its first track list wrap or Stop, or through the wraps up to step `total`. */
function walkVoice(b: Uint8Array, t: JbTables, voice: number, subsong: number, total: number | null): JbWalk | null {
  const rec = t.songs + 18 * subsong + voice * 4 + 1; // song record: tempo byte, then 4 x (end, loop, list)
  const trackEnd = u8(b, rec);
  const trackLoop = u8(b, rec + 1);
  const list = u16(b, rec + 2);
  const off = (v: number) => (v << 16) >> 16;
  let position = 0;
  let p = off(u16(b, off(list)));
  let rowLength = 0; // 0 counts 256 steps
  let move = 0;
  let sequenceLoop = 0;
  let sequenceProgram = 0;
  let sample = 0;
  let sampleNext = 0;
  let transpose = 0;
  let globalTranspose = 0;
  let loopCount = 0;
  let loopPos = 0;
  let step = 0;
  let wrapStep = 0;
  const events: JbEvent[] = [];
  const blocks: Array<{ start: number; end: number }> = [];
  let blockStart = p;
  const sequenceStart = (): number => {
    const s = t.sequence;
    if (!s.used) return 0;
    const value = u8(b, s.values + (t.newSyntax ? u8(b, s.starts + sequenceProgram) : (sequenceLoop + 1) & 0xff));
    if (value === 0xff && !s.maskForm) return 0;
    return t.newSyntax ? value : value & 0x7f;
  };
  for (let guard = 0; guard < MAX_STEPS; guard++) {
    if (total !== null && step >= total) return { events, blocks: [...blocks, { start: blockStart, end: p }], steps: step };
    // one row: read bytes until a note or a Rest
    let ended = false;
    let sounding: number | null = null;
    move = 0;
    const heard = (note: number, sequence: number): number => {
      const mult = u16(b, t.samples + 10 * sample);
      return gridNoteOf((pitch) => ((u16(b, t.periods + ((pitch << 1) & 0xff)) * mult) << 3 >>> 16) & 0xffff,
        note + transpose + (t.globalTranspose ? globalTranspose : 0), sequence);
    };
    for (let n = 0; n < 4096 && !ended; n++) {
      const byte = u8(b, p++);
      let d: Decoded;
      if (t.newSyntax) {
        if (byte >= 0x80 && byte < 0xe0) d = { kind: 'note', note: byte - 0x80 };
        else if (byte >= 0xe0) { sampleNext = byte - 0xe0; d = { kind: 'param' }; }
        else if (byte < t.noteLimit) { rowLength = byte; d = { kind: 'param' }; }
        else if (byte >= 0x60) d = { kind: 'param' };
        else { const i = byte - 0x41; d = { kind: 'cmd', cmd: t.commands[i] ?? 'invalid' }; }
      } else if (byte < 0x80) d = { kind: 'note', note: byte };
      else if (byte < t.noteLimit) d = { kind: 'cmd', cmd: t.commands[byte - 0x80] ?? 'invalid' };
      else {
        if (byte >= 0xe0) rowLength = byte - 0xdf;
        else if (byte >= 0xa0 && byte < 0xc0) sampleNext = byte - 0xa0;
        else if (byte < 0xa0) sequenceLoop = u8(b, t.sequence.codes + byte + 0x60);
        d = { kind: 'param' };
      }
      if (d.kind === 'note') {
        sample = sampleNext;
        events.push({ step, at: p - 1, raw: d.note, note: heard(d.note, sequenceStart()), sample });
        sounding = d.note;
        ended = true;
      } else if (d.kind === 'cmd') {
        const arg = p;
        p += ARGS[d.cmd] ?? 0;
        switch (d.cmd) {
          case 'rest': events.push({ step, at: p - 1, raw: -1, note: NOTE_OFF, sample: 0, off: true }); ended = true; break;
          case 'clear': move = 0; break;
          case 'up': move = move || 1; break;
          case 'down': move = -1; break;
          case 'pwm': sampleNext = 1; break;
          case 'arp': sequenceProgram = u8(b, arg); break;
          case 'transpose': transpose = u8(b, arg); break;
          case 'globalTranspose': globalTranspose = u8(b, arg); break;
          case 'loopStart': loopCount = u8(b, arg); loopPos = p; break;
          case 'loopTwice': loopCount = 2; loopPos = p; break;
          case 'loopEnd': loopCount = (loopCount - 1) & 0xff; if (loopCount !== 0) p = loopPos; break;
          case 'stop': blocks.push({ start: blockStart, end: p }); return { events, blocks, steps: step, stop: true };
          case 'invalid': return null;
          case 'next': {
            blocks.push({ start: blockStart, end: p });
            position = (position + 2) & 0xff;
            if (position === trackEnd) {
              if (total === null || step >= total || step === wrapStep) return { events, blocks, steps: step };
              wrapStep = step;
              position = trackLoop;
            }
            p = off(u16(b, off((list + position) & 0xffff)));
            blockStart = p;
            break;
          }
          default: break;
        }
      }
    }
    if (!ended) return null;
    const length = rowLength || 256;
    if (sounding !== null) events.push(...movedNotes(move, step, length, sounding, sample, (n) => heard(n, 0)));
    step += length;
  }
  return null;
}

/** jb_b_locate: the tables of a version B module (is_version_b: the interrupt routine starts at byte 0). */
interface JbBTables { songs: number; periods: number; sequences: number; codes: number }

export function jasonBrookeBTables(b: Uint8Array): JbBTables | null {
  if (u16(b, 0) !== 0x48e7 || u16(b, 2) !== 0xf0f0 || u16(b, 4) !== 0x4240 || u16(b, 6) !== 0x47fa) return null;
  const start = find(b, 0, SEARCH, '103b 00xx');
  const per = start < 0 ? -1 : find(b, start, SEARCH, '323b 00xx');
  const song = find(b, 0, SEARCH, '137b 00xx');
  const seq = find(b, 0, SEARCH, '43fa xxxx');
  const codes = find(b, 0, SEARCH, '117b 00xx 0016');
  if (seq < 0 || codes < 0 || per < 0 || song < 0 || find(b, 0, SEARCH, 'ef40 45fa xxxx d4c0') < 0
    || find(b, 0, SEARCH, 'd4fb 00xx 4ed2') < 0) return null;
  return { songs: pc8(b, song + 2) - 1, periods: pc8(b, per + 2), sequences: pc16(b, seq + 2), codes: pc8(b, codes + 2) };
}

/** jb_b.c sequence_step for one voice: to its first track list wrap or Stop, or through the wraps up to step `total`. */
function walkVoiceB(b: Uint8Array, t: JbBTables, voice: number, subsong: number, total: number | null): JbWalk | null {
  const off = (v: number) => (v << 16) >> 16;
  const list = off(u16(b, t.songs + 10 * subsong + 2 + 2 * voice));
  let position = 2;
  let p = off(u16(b, list));
  let rowLength = 0; // 0 counts 256 steps
  let sequenceLoop = 0;
  let wrapStep = 0;
  let block = 0;
  let transpose = 0;
  let step = 0;
  const events: JbEvent[] = [];
  const blocks: Array<{ start: number; end: number }> = [];
  let blockStart = p;
  for (let guard = 0; guard < MAX_STEPS; guard++) {
    if (total !== null && step >= total) return { events, blocks: [...blocks, { start: blockStart, end: p }], steps: step };
    let ended = false;
    let sounding: number | null = null;
    let move = 0;
    const heard = (note: number, sequence: number): number =>
      gridNoteOf((pitch) => u16(b, t.periods + ((pitch << 1) & 0xff)), note + transpose, sequence);
    for (let n = 0; n < 4096 && !ended; n++) {
      if (p < 0 || p >= b.length) return null;
      const byte = u8(b, p++);
      if (byte < 0x80) {
        const first = u8(b, t.sequences + ((sequenceLoop + 1) & 0xff));
        events.push({ step, at: p - 1, raw: byte, note: heard(byte, first & 0x7f), sample: block });
        sounding = byte;
        ended = true;
      } else if (byte < 0x90) {
        switch (byte - 0x80) {
          case 0: events.push({ step, at: p - 1, raw: -1, note: NOTE_OFF, sample: block, off: true }); ended = true; break; // KeyOff
          case 1: move = 0; break; // ClearFlags
          case 2: p += 2; break; // Slide
          case 3: move = -1; break; // NoteDown
          case 4: move = move || 1; break; // NoteUp
          case 6: p += 2; move = 0; break; // Vibrato: replaces the flags
          case 8: transpose = u8(b, p++); break;
          case 9: p++; break; // AdkCon
          case 7: blocks.push({ start: blockStart, end: p }); return { events, blocks, steps: step, stop: true };
          case 5: { // NextTrack: a zero word ends the list
            blocks.push({ start: blockStart, end: p });
            if (u16(b, list + position) === 0) {
              if (total === null || step >= total || step === wrapStep) return { events, blocks, steps: step };
              wrapStep = step;
              position = 0;
            }
            p = off(u16(b, list + position));
            position += 2;
            blockStart = p;
            break;
          }
          default: break;
        }
      } else if (byte >= 0xe0) rowLength = byte - 0xdf;
      else if (byte >= 0xa0 && byte < 0xb8) block = byte - 0xa0;
      else if (byte < 0xa0) sequenceLoop = u8(b, t.codes + byte + 0x60);
    }
    if (!ended) return null;
    const length = rowLength || 256;
    if (sounding !== null) events.push(...movedNotes(move, step, length, sounding, block, (n) => heard(n, 0)));
    step += length;
  }
  return null;
}

/** The number of songs: A counts the records up to the envelope table (jb_a.c), B up to a record that is none (jb_b.c). */
export function jasonBrookeSubsongCount(b: Uint8Array): number {
  const a = jasonBrookeATables(b);
  if (a) {
    const entry = findVersionA(b);
    const site = find(b, entry, entry + SEARCH, '45fa xxxx 1032 0000 1232 00xx');
    const room = site < 0 ? 0 : Math.floor((pc16(b, site + 2) - a.songs + 1) / 18);
    let count = room > 0 ? 1 : 0;
    for (let k = 1; k < room; k++, count++) {
      const before = a.songs + 18 * k - 1;
      if (u8(b, before) !== 0 || u16(b, before) === 1) break;
    }
    return count;
  }
  const bt = jasonBrookeBTables(b);
  if (!bt) return 0;
  let count = 1;
  for (let p = bt.songs + 10; u16(b, p) !== 0 && u8(b, p) === 0; p += 10) count++;
  return count;
}

/** Whether subsong `subsong` has a note the grid shows. */
export function jasonBrookeSubsongAudible(b: Uint8Array, subsong: number): boolean {
  return !!buildJasonBrookeGrid(b, subsong)?.pattern.channels.some((c) => c.rows.some((r) => r.note > 0 && r.note < NOTE_OFF));
}

/** `placements`: every note and note-off per voice on the step it starts; `steps`: the song length. */
export interface JbGrid { pattern: Pattern; layout: UADEVariablePatternLayout; rowTicks: number; rowSteps: number; steps: number; placements: JbEvent[][] }

/** The steps a song lasts: to its first Stop, else until the track lists of all voices come round together. */
function songSteps(walks: Array<JbWalk | null>): number {
  const stops = walks.flatMap((w) => (w?.stop ? [w.steps] : []));
  if (stops.length) return Math.min(...stops);
  const known = walks.filter((w): w is JbWalk => w !== null && w.steps > 0);
  if (known.length < walks.length) return 0;
  const lengths = known.map((w) => w.steps);
  const common = lengths.reduce((m, n) => (m * n) / gcd(m, n));
  return common <= MAX_ROWS ? common : Math.max(...lengths);
}

/** The grid and layout of subsong `subsong` of a version A or B module, or null when it is neither or leaves the file. */
export function buildJasonBrookeGrid(buf: Uint8Array, subsong = 0): JbGrid | null {
  const a = jasonBrookeATables(buf);
  const bt = a ? null : jasonBrookeBTables(buf);
  const walk = a ? (v: number, total: number | null) => walkVoice(buf, a, v, subsong, total)
    : bt ? (v: number, total: number | null) => walkVoiceB(buf, bt, v, subsong, total) : null;
  if (!walk) return null;
  const channels = [0, 1, 2, 3];
  const first = channels.map((v) => walk(v, null));
  const total = songSteps(first);
  if (!total) return null;
  const played = channels.map((v) => walk(v, total));
  const voices: JbEvent[][] = [];
  const spans = new Map<number, number>();
  for (const w of played) {
    if (!w) return null;
    voices.push(w.events.filter((e) => e.step < total));
  }
  for (const w of [...first, ...played]) for (const x of w?.blocks ?? []) spans.set(x.start, Math.max(spans.get(x.start) ?? 0, x.end));
  // streams entered mid-way into another one share its bytes: merge overlapping spans into one block
  const blocks: Array<{ start: number; size: number }> = [];
  for (const [start, end] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = blocks[blocks.length - 1];
    if (last && start < last.start + last.size) last.size = Math.max(last.size, end - last.start);
    else blocks.push({ start, size: end - start });
  }
  if (!blocks.length || blocks.some((x) => x.start < 0 || x.start + x.size > buf.length)) return null;

  const rowSteps = Math.max(1, voices.flat().reduce((g, e) => gcd(g, e.step), total));
  const rowCount = Math.min(MAX_ROWS, Math.ceil(total / rowSteps));
  const pattern: Pattern = {
    id: 'pattern-0', name: 'Pattern 0', length: rowCount,
    channels: Array.from({ length: NUM_CHANNELS }, (_, ch) => ({
      id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false, solo: false, collapsed: false, volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50, instrumentId: null, color: null,
      rows: Array.from({ length: rowCount }, emptyCell),
    })),
  };
  const noteBytes: NonNullable<UADEVariablePatternLayout['noteBytes']> = [];
  const written = new Set<number>();
  voices.forEach((events, channel) => {
    for (const e of events) {
      const row = Math.floor(e.step / rowSteps);
      if (row >= rowCount) break;
      const cell = pattern.channels[channel].rows[row];
      if (cell.note !== 0 || e.note === 0) continue;
      cell.note = e.note;
      if (e.off) continue;
      cell.instrument = e.sample + 1;
      if (e.at >= 0 && !written.has(e.at)) { written.add(e.at); noteBytes.push({ pattern: 0, channel, row, offset: e.at, note: e.note }); }
    }
  });
  // A: step k is on tick 256k/tempo rounded down and sounds one tick later, so the row length stays a fraction.
  // B: the tempo counter reloads with the tempo byte (0 counts 256).
  const rowTicks = rowSteps * (a ? 256 / (u8(buf, a.songs + 18 * subsong) || 256) : u8(buf, (bt?.songs ?? 0) + 10 * subsong + 1) || 256);
  const layout: UADEVariablePatternLayout = {
    formatId: 'jasonBrooke', numChannels: NUM_CHANNELS, numFilePatterns: blocks.length, rowsPerPattern: rowCount,
    moduleSize: buf.length, encoder: jasonBrookeEncoder,
    filePatternAddrs: blocks.map((x) => x.start), filePatternSizes: blocks.map((x) => x.size),
    trackMap: [Array.from({ length: NUM_CHANNELS }, () => -1)],
    blockRows: blocks.map((x) => carrierRows(buf, x.start, x.size)),
    noteBytes,
  };
  return { pattern, layout, rowTicks, rowSteps, steps: total, placements: voices };
}

export interface JbSample { pcm: Uint8Array; loopStart: number; loopEnd: number }

/**
 * The samples by the number the grid shows less one, as the player reads them (third-party/nuade/players/jasonbrooke).
 * Version A: records of ten bytes (period multiplier, file offset, length in bytes, loop start or a negative number),
 * up to the first sample they point at; a loop runs to the sample's end. The silent and the pulse-width sample are none.
 * Version B: looped blocks of 128 bytes, up to the first table after them.
 */
export function jasonBrookeSamples(b: Uint8Array): Array<JbSample | null> {
  const a = jasonBrookeATables(b);
  if (!a) return jasonBrookeBTables(b) ? versionBBlocks(b) : [];
  const entry = findVersionA(b), end = entry + SEARCH;
  const pulse = find(b, entry, end, '41fa xxxx');
  const site = find(b, entry, end, 'c2fc 000a 45fa xxxx');
  const own = find(b, site, end, '4bfa xxxx 45fa xxxx');
  const silence = own >= 0 ? own : find(b, site, end, '43fa xxxx 45fa xxxx');
  if (pulse < 0 || site < 0 || silence < 0) return [];
  const unused = [pc16(b, pulse + 2), pc16(b, silence + 2)];
  const out: Array<JbSample | null> = [];
  for (let limit = b.length, at = a.samples; out.length < 256 && at + 10 <= limit; at += 10) {
    const start = ((u16(b, at + 2) << 16) | u16(b, at + 4)) >>> 0;
    const bytes = u16(b, at + 6), loop = s16(b, at + 8);
    if (start + bytes > b.length) break;
    const real = !unused.includes(start);
    if (start > a.samples && real) limit = Math.min(limit, start);
    const loops = loop >= 0 && loop < bytes;
    out.push(real && bytes > 0 ? { pcm: b.slice(start, start + bytes), loopStart: loops ? loop : 0, loopEnd: loops ? bytes : 0 } : null);
  }
  return out;
}

function versionBBlocks(b: Uint8Array): JbSample[] {
  const at = (p: string, from = 0) => find(b, from, SEARCH, p);
  const pitch = at('43fa xxxx'), start = at('103b 00xx');
  const master = at('123a xxxx b23c 0040', start), periods = at('323b 00xx', start);
  const codes = at('117b 00xx 0016'), site = at('ef40 45fa xxxx d4c0'), song = at('137b 00xx');
  const relative = at('1171 00xx 000f', start);
  if ([pitch, start, periods, codes, site, song].some((o) => o < 0)) return [];
  const pitches = pc16(b, pitch + 2);
  const ownBase = u16(b, start - 4) === 0x45fa;
  if (!ownBase && relative < 0) return [];
  const envelope = ownBase ? pc16(b, start - 2) : pitches + ((u8(b, relative + 3) << 24) >> 24);
  const blocks = pc16(b, site + 4);
  const tables = [master < 0 ? 0 : pc16(b, master + 2), pitches, pc8(b, start + 2), envelope, pc8(b, periods + 2), pc8(b, codes + 2), pc8(b, song + 2) - 1];
  const end = Math.min(b.length, ...tables.filter((o) => o > blocks));
  return Array.from({ length: Math.max(0, (end - blocks) >> 7) }, (_, n) => ({
    pcm: b.slice(blocks + n * 128, blocks + (n + 1) * 128), loopStart: 0, loopEnd: 128,
  }));
}
