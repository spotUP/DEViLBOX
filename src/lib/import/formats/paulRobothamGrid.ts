/**
 * paulRobothamGrid.ts - the Paul Robotham tracker grid, read from the module's own per-voice command streams.
 *
 * Byte layout (Paul Robotham_v1.asm, header read by the detector in PaulRobothamParser.ts): 4 voice start
 * pointers, then the sequence/pattern lookup tables and the 12-byte instrument records. Each voice is ONE linear
 * command stream, ended by a 0x00 byte (lbC0151D8, line 930: the voice stops). The streams are contiguous: each
 * ends where the next starts, the last at the end of the file.
 *
 * Stream grammar (Play, lbC014E9A, line 658):
 *   0x00          end of voice
 *   0x01..0x7e    note: the byte indexes the period table lbW015DCC (line 1832; ProTracker finetune 0 from 856),
 *                 so grid note = 13 + byte (C-1 = 13), 60 entries. A duration byte follows (line 733 / 790 / 1036).
 *   0x7f          tie (hold, line 662): a duration byte follows
 *   0x80..0xff    command (byte & 0x1f indexes the jump table lbL015CE4, line 1755), operands below
 * Duration byte d: ((d & 0x1f) << (d >> 5)) * tempoMul / tempoDiv frames, remainder carried per voice
 * (lbC014F3E, line 742: MULU lbW015DB2, DIVU lbW015DB4; init $3E8 / $2A30, command 14 sets mul = operand << 4).
 *
 * Command operand counts and names (nuade paulrobotham.c command_run; Error = no operands):
 *   1 loop start 1     2 loop end 0       7 vibrato depth 1    8 vibrato speed 1   9 portamento 1
 *   11 vibrato table 1  12 envelope table 1  13 volume 1   14 tempo 1   15 instrument 1   19 options 1
 *   20 and 21 one operand nothing reads   22 master fade 2   23 fade start 0   24 fade step 1   25, 26 the LED 0
 *
 * Time: every voice reads its first event on tick 10, then an event of duration D is followed D ticks later (0 counts as
 * 65536). The tempo is one value for all voices, which run in order 0..3 each tick, so the walk below runs the voices
 * together tick by tick. The song starts over on the tick voice 0 reads its last event (its position is then the byte
 * before voice 1's stream): the first events come again 11 ticks later, so the grid ends 10 rows after that event and
 * loops to row 0. Events the other voices have behind that point never play and are not drawn.
 *
 * Layers (docs/FORMAT_COMMAND_STREAM_GRID.md): `blockRows` carry every command byte-exact (cutoff = length,
 * period = byte 0, pan = byte 1, resonance = byte 2), the display grid is one row per tick with the note on the
 * tick it starts. An edit changes one byte of an event in place, so a stream keeps its length; an event in a loop is
 * drawn at every play and stored once.
 */
import type { Pattern, TrackerCell } from '@/types';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { cellFieldsEqual } from '@/engine/uade/UADEPatternEncoder';
import { PR_FX, PR_FX_BASE } from './commandStreamEffectGlyphs';

export const PR_ROWS_PER_PATTERN = 64;
/** Grid note of note byte 0 (period 856 = C-1, src/lib/amiga/periodNotes.ts). */
export const PR_NOTE_BASE = 13;
/** Note bytes the period table holds: 0..59. */
export const PR_TABLE_NOTES = 60;
export const PR_TIE = 0x7f;
/** Most frames a display timeline may hold, so a pathological module cannot allocate without bound. */
const PR_MAX_FRAMES = 60000;
/** The tick (player ticks from the start) of grid row 0: the voices start with a duration of 10. */
export const PR_FIRST_TICK = 10;
/** Loops a stream may nest (PR_LOOP_DEPTH) and events one tick may read. */
const PR_LOOP_DEPTH = 20;
const PR_MAX_EVENTS_PER_TICK = 4096;

const OPERANDS: Readonly<Record<number, number>> = {
  1: 1, 2: 0, 7: 1, 8: 1, 9: 1, 11: 1, 12: 1, 13: 1, 14: 1, 15: 1, 19: 1, 20: 1, 21: 1, 22: 2, 23: 0, 24: 1, 25: 0, 26: 0,
};
const CMD_LOOP_START = 1;
const CMD_LOOP_END = 2;
const CMD_VIBRATO_TABLE = 11;
const CMD_ENVELOPE_TABLE = 12;
const CMD_TEMPO = 14;
const CMD_INSTRUMENT = 15;
const TEMPO_MUL = 0x3e8;
const TEMPO_DIV = 0x2a30;

/** Bytes the command at `pos` takes. A note or tie is two bytes (note, duration); anything unknown is one byte so a walk never desyncs. */
export function prCommandLen(buf: Uint8Array, pos: number): number {
  const v = buf[pos];
  if (v === 0) return 1;
  if (v < 0x80) return 2;
  return 1 + (OPERANDS[v & 0x1f] ?? 0);
}

/** One carrier cell per command, up to and including the 0x00 terminator (or the end of `limit`). */
export function decodePRStream(buf: Uint8Array, start: number, limit: number): TrackerCell[] {
  const rows: TrackerCell[] = [];
  let pos = start;
  while (pos < limit) {
    const len = Math.min(prCommandLen(buf, pos), limit - pos);
    const cell: TrackerCell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, cutoff: len, period: buf[pos] };
    if (len >= 2) cell.pan = buf[pos + 1];
    if (len >= 3) cell.resonance = buf[pos + 2];
    rows.push(cell);
    pos += len;
    if (buf[pos - len] === 0) break;
  }
  return rows;
}

/** The bytes of a stream's carrier cells, concatenated. */
export function encodePRStream(rows: TrackerCell[]): Uint8Array {
  const out: number[] = [];
  for (const c of rows) {
    const len = c.cutoff ?? 0;
    if (len >= 1) out.push((c.period ?? 0) & 0xff);
    if (len >= 2) out.push((c.pan ?? 0) & 0xff);
    if (len >= 3) out.push((c.resonance ?? 0) & 0xff);
  }
  return new Uint8Array(out);
}

/** An event the player reads: a note, or a tie (`note` 0), which can take a note in place. `instOffset` is the operand of the instrument command in force, -1 for none. */
export interface PRNotePlacement { voice: number; tick: number; offset: number; note: number; instrument: number; instOffset: number }
/** An effect-column entry: a command operand (`offset` its byte, -1 for a command without operand). */
export interface PREffectPlacement { voice: number; tick: number; slot: number; effTyp: number; value: number; offset: number }

export interface PRGrid {
  patterns: Pattern[];
  voices: number;
  filePatternAddrs: number[];
  filePatternSizes: number[];
  trackMap: number[][];
  blockRows: TrackerCell[][];
  placements: PRNotePlacement[];
  effects: PREffectPlacement[];
  /** Grid rows, one per player tick. */
  ticks: number;
  /** The song starts over at row 0 after the last row (voice 0 reached the end marker); false when every voice just stops. */
  repeats: boolean;
  /** Command effects that found no free effect column on their tick (more than eight); the stream keeps them. */
  droppedEffects: number;
}

/** Header word `off`: 0 voices, 2 vibrato tables, 4 envelope tables, 6 instruments. */
export const prCount = (buf: Uint8Array, off: number): number => (buf[off] << 8) | buf[off + 1];

/** Voice start offsets from the header (8-byte header, then D1 four-byte pointers). */
export function prVoiceStarts(buf: Uint8Array): number[] {
  const n = prCount(buf, 0);
  const starts: number[] = [];
  for (let i = 0; i < n; i++) {
    const o = 8 + i * 4;
    starts.push(((buf[o] << 24) | (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3]) >>> 0);
  }
  return starts;
}

export const EFFECT_SLOTS = [['effTyp', 'eff'], ['effTyp2', 'eff2'], ['effTyp3', 'eff3'], ['effTyp4', 'eff4'], ['effTyp5', 'eff5']] as const;

/** The effect columns of this format: one tick can run eight operands (dawnpatrol-sad). */
export const PR_EFFECT_SLOTS = [...EFFECT_SLOTS, ['effTyp6', 'eff6'], ['effTyp7', 'eff7'], ['effTyp8', 'eff8']] as const;

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

interface PRVoice {
  pos: number; wait: number; rest: number; inst: number; instOffset: number; ended: boolean;
  loops: Array<{ start: number; count: number }>;
}

/** Build the grid a module shows. `sourceFile` only labels the patterns. */
export function buildPRGrid(buf: Uint8Array, sourceFile: string): PRGrid | null {
  const starts = prVoiceStarts(buf);
  if (starts.length === 0 || starts.some(s => s <= 0 || s >= buf.length)) return null;
  const instrumentCount = prCount(buf, 6);
  // streams are contiguous: a voice's stream may not run past the next voice's start (or the file end)
  const limitOf = (start: number): number => Math.min(buf.length, ...starts.filter(s => s > start));
  const blockRows = starts.map(start => decodePRStream(buf, start, limitOf(start)));
  const sizes = blockRows.map(rows => rows.reduce((n, c) => n + (c.cutoff ?? 0), 0));

  const placements: PRNotePlacement[] = [];
  const effects: PREffectPlacement[] = [];
  const timelines: TrackerCell[][] = starts.map(() => []);
  let droppedEffects = 0, tempo = TEMPO_MUL;
  const voices: PRVoice[] = starts.map(pos => ({ pos, wait: 0, rest: 0, inst: 0, instOffset: -1, ended: false, loops: [] }));
  // pr_song_end_marker: the long behind voice 0's start pointer, minus one
  const endMarker = (((buf[12] << 24) | (buf[13] << 16) | (buf[14] << 8) | buf[15]) >>> 0) - 1;

  /** Run the commands at `v.pos` up to a note, a tie or the end of the stream. */
  const readEvents = (v: PRVoice, voice: number, tick: number): void => {
    let slot = 0;
    const show = (effTyp: number, value: number, offset: number): void => {
      if (slot >= PR_EFFECT_SLOTS.length) { droppedEffects++; return; }
      const cell = timelines[voice][tick] ??= emptyCell();
      cell[PR_EFFECT_SLOTS[slot][0]] = effTyp;
      cell[PR_EFFECT_SLOTS[slot][1]] = value;
      effects.push({ voice, tick, slot: slot++, effTyp, value, offset });
    };
    for (let events = 0; events < PR_MAX_EVENTS_PER_TICK; events++) {
      const at = v.pos, op = buf[at] ?? 0, arg = buf[at + 1] ?? 0;
      if (op === 0 || (op < 0x80 && op !== PR_TIE && op >= PR_TABLE_NOTES)) break;
      if (op < 0x80) {
        const note = op === PR_TIE ? 0 : PR_NOTE_BASE + op;
        if (note) timelines[voice][tick] = { ...(timelines[voice][tick] ?? emptyCell()), note, instrument: v.inst + 1 };
        placements.push({ voice, tick, offset: at, note, instrument: v.inst + 1, instOffset: v.instOffset });
        const total = ((arg & 0x1f) << (arg >> 5)) * tempo + v.rest;
        v.wait = (Math.floor(total / TEMPO_DIV) & 0xffff) || 0x10000;
        v.rest = total % TEMPO_DIV;
        v.pos = at + 2;
        return;
      }
      const cmd = op & 0x1f, operands = OPERANDS[cmd];
      if (operands === undefined) break;
      v.pos = at + 1 + operands;
      if (cmd === CMD_INSTRUMENT) { v.inst = arg; v.instOffset = at + 1; continue; }
      show(PR_FX_BASE + cmd, operands ? arg : 0, operands ? at + 1 : -1);
      if (operands === 2) show(PR_FX.masterFadeTicks, buf[at + 2] ?? 0, at + 2);
      if (cmd === CMD_TEMPO) tempo = arg << 4;
      else if (cmd === CMD_LOOP_START) {
        if (v.loops.length >= PR_LOOP_DEPTH) break;
        v.loops.push({ start: v.pos, count: arg });
      } else if (cmd === CMD_LOOP_END) {
        const loop = v.loops[v.loops.length - 1];
        if (!loop) break;
        loop.count = (loop.count - 1) & 0xffff;
        if (loop.count) v.pos = loop.start;
        else v.loops.pop();
      }
    }
    v.ended = true;
  };

  let ticks = 0, repeats = false;
  for (let tick = 0; tick < PR_MAX_FRAMES && !repeats && voices.some(v => !v.ended); tick++) {
    voices.forEach((v, voice) => {
      if (v.ended) return;
      if (v.wait === 0) readEvents(v, voice, tick);
      v.wait--;
    });
    ticks = tick + 1;
    repeats = voices[0].pos === endMarker;
  }
  if (repeats) ticks += PR_FIRST_TICK;

  const numPatterns = Math.ceil(ticks / PR_ROWS_PER_PATTERN);
  const patterns: Pattern[] = Array.from({ length: numPatterns }, (_, p) => {
    const length = Math.min(PR_ROWS_PER_PATTERN, ticks - p * PR_ROWS_PER_PATTERN);
    return {
      id: `pattern-${p}`, name: `Pattern ${p}`, length,
      channels: timelines.map((line, ch) => ({
        id: `channel-${ch}`, name: `Voice ${ch + 1}`, muted: false, solo: false, collapsed: false,
        volume: 100, pan: ch === 0 || ch === 3 ? -50 : 50, instrumentId: null, color: null,
        rows: Array.from({ length }, (_, r) => line[p * PR_ROWS_PER_PATTERN + r] ?? emptyCell()),
      })),
      importMetadata: {
        sourceFormat: 'MOD' as const, sourceFile, importedAt: new Date().toISOString(),
        originalChannelCount: timelines.length, originalPatternCount: numPatterns, originalInstrumentCount: instrumentCount,
      },
    };
  });
  return {
    patterns, voices: starts.length, filePatternAddrs: starts, filePatternSizes: sizes,
    trackMap: patterns.map(() => starts.map((_, v) => v)), blockRows, placements, effects, ticks, repeats, droppedEffects,
  };
}

export interface PREditResult { data: Uint8Array; patched: number; warnings: string[] }

/** Why an operand cannot take `value`, or null. The replayer's open check rejects a module that names a table it does not have. */
function operandRefusal(buf: Uint8Array, effTyp: number, value: number): string | null {
  if (effTyp === PR_FX.tempo || effTyp === PR_FX.loopStart) return 'a new tempo or loop count would move the notes to other rows';
  const tables = effTyp === PR_FX_BASE + CMD_VIBRATO_TABLE ? prCount(buf, 2) : effTyp === PR_FX_BASE + CMD_ENVELOPE_TABLE ? prCount(buf, 4) : 256;
  return value < tables ? null : `the module has ${tables} of these tables, numbered from 0`;
}

/**
 * Write the grid's edits into the module, each into the byte its cell was read from. `edited` is compared with the grid
 * the module itself draws. A removed note becomes a tie (the voice holds on), a tie takes a note, an instrument goes into
 * the command in force. What a stream has no byte for is a warning in the form exportedEditRefusal.ts looks a cell up by.
 */
export function applyPRGridEdits(source: Uint8Array, edited: readonly Pattern[]): PREditResult {
  const base = buildPRGrid(source, '');
  const out = new Uint8Array(source);
  const warnings: string[] = [];
  if (!base) return { data: out, patched: 0, warnings: ['the module has no voice streams to write into'] };
  const R = PR_ROWS_PER_PATTERN;
  const instruments = prCount(source, 6);
  const wanted = new Map<number, Set<number>>();
  const want = (offset: number, byte: number): void => { wanted.set(offset, (wanted.get(offset) ?? new Set<number>()).add(byte)); };
  const refuseAt = (voice: number, tick: number, why: string): void => {
    warnings.push(`Paul Robotham voice ${voice + 1}, pattern ${Math.floor(tick / R)}, row ${tick % R}: ${why}; it is not written`);
  };
  const cellAt = (voice: number, tick: number): TrackerCell | undefined => edited[Math.floor(tick / R)]?.channels[voice]?.rows[tick % R];

  const placed = new Set<string>();
  for (const pl of base.placements) {
    placed.add(`${pl.voice}:${pl.tick}`);
    const cell = cellAt(pl.voice, pl.tick);
    if (!cell) continue;
    const refuse = (why: string): void => refuseAt(pl.voice, pl.tick, why);
    const note = cell.note ?? 0, instrument = cell.instrument ?? 0;
    if (note !== pl.note) {
      const byte = note - PR_NOTE_BASE;
      if (note === NOTE_OFF_VALUE) { refuse('the format has no note off'); continue; }
      if (note && (byte < 1 || byte >= PR_TABLE_NOTES)) { refuse('the player has the notes C#1 to B-5 only'); continue; }
      if (!pl.note && instrument && instrument !== pl.instrument) { refuse(`instrument ${pl.instrument} is in force on this row, and a note cannot bring its own`); continue; }
      want(pl.offset, note ? byte : PR_TIE);
    }
    if (!note) { if (instrument && (instrument !== pl.instrument || !pl.note)) refuse('a held row has no instrument'); continue; }
    if (!pl.note || instrument === pl.instrument) continue;
    if (instrument < 1) refuse('the instrument in force cannot be removed');
    else if (pl.instOffset < 0) refuse('no instrument command comes before this note, so instrument 1 is fixed');
    else if (instrument > instruments) refuse(`the module has ${instruments} instruments`);
    else want(pl.instOffset, instrument - 1);
  }
  const slots = new Map<string, number[]>();
  for (const fx of base.effects) {
    const key = `${fx.voice}:${fx.tick}`;
    slots.set(key, [...(slots.get(key) ?? []), fx.slot]);
    const cell = cellAt(fx.voice, fx.tick);
    if (!cell) continue;
    const [typKey, valKey] = PR_EFFECT_SLOTS[fx.slot];
    const value = cell[valKey] ?? 0;
    if (cell[typKey] !== fx.effTyp) { refuseAt(fx.voice, fx.tick, `the command in effect column ${fx.slot + 1} cannot be changed or removed`); continue; }
    if (value === fx.value) continue;
    const why = fx.offset < 0 ? 'this command has no parameter' : operandRefusal(source, fx.effTyp, value);
    if (why) refuseAt(fx.voice, fx.tick, why);
    else want(fx.offset, value & 0xff);
  }
  let patched = 0;
  for (const [offset, bytes] of wanted) {
    if (bytes.size > 1) { warnings.push(`stream byte ${offset}: cells that play it were edited to different values; not written`); continue; }
    [out[offset]] = bytes;
    patched++;
  }
  edited.forEach((pat, p) => pat.channels.forEach((chn, v) => chn.rows.forEach((cell, r) => {
    const key = `${v}:${p * R + r}`;
    const a: TrackerCell = { ...cell }, was: TrackerCell = { ...(base.patterns[p]?.channels[v]?.rows[r] ?? emptyCell()) };
    if (placed.has(key)) { a.note = was.note = 0; a.instrument = was.instrument = 0; }
    for (const slot of slots.get(key) ?? []) for (const k of PR_EFFECT_SLOTS[slot]) { a[k] = 0; was[k] = 0; }
    // cellFieldsEqual compares five effect columns, this grid has eight
    const extra = PR_EFFECT_SLOTS.slice(EFFECT_SLOTS.length).some(([t, e]) => (a[t] ?? 0) !== (was[t] ?? 0) || (a[e] ?? 0) !== (was[e] ?? 0));
    if (extra || !cellFieldsEqual(a, was)) refuseAt(v, p * R + r, 'the module has no note or command stored for this');
  })));
  return { data: out, patched, warnings };
}
