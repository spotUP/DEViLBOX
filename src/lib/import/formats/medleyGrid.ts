/**
 * medleyGrid.ts - the Medley (PV Synth, .mso) tracker grid, read from the module's own track streams.
 *
 * Byte layout (third-party/nuade/players/medley/mdl_module.c, mdl_internal.h; UADE Medley.s): "MSOB", then four u32 at
 * bytes 4/8/12/16, each relative to its own address, giving the Song, Track, Instrument and Wave table bases. The byte
 * before a base is the highest index; an entry is a u32 relative to its own address (0 = empty).
 *   Song record: +0x10..0x13 track of voice 0..3 (0 = unused), +0x1a..0x1d voice instrument, +0x1e default instrument,
 *                +0x1f transpose (int8).
 *   Track: 0x10-byte header (ASCII name), then the stream.
 *   Instrument record: +0x13 transpose (int8).
 * Stream grammar (medley.c mdl_next_step / mdl_run_command): every item is two bytes.
 *   bit 7 set     command (low nibble) + parameter: 0 End, 1 Nop, 2 Volume, 3 Instrument, 4 RandomTrack, 5 Call track,
 *                 6 LoopStart count (0 = 256), 7 LoopEnd, 8 Transpose (voice note offset)
 *   otherwise     note (0 = rest) + duration; duration & 0x7f ticks (0 = skipped, no time), bit 7 = tie
 * One tick = one 50 Hz player tick, the step duration counts down once per tick whatever the song speed.
 * Sounding note = (uint8)(note + song transpose + voice note offset + instrument transpose); the grid shows that value
 * (for a synth instrument it is the replayer's own shown note; for a sampled instrument it is unverified by ear).
 *
 * Layers (docs/FORMAT_COMMAND_STREAM_GRID.md): `blockRows` carry every track stream byte-exact (cutoff = 2, period =
 * byte 0, pan = byte 1). The display grid is carrier-less, one row per tick. A stored note byte is played from every
 * call and loop pass that reaches it, so `placements` lists each of them with the transpose delta in force.
 * RandomTrack (command 4) is shown as an effect (R, pair count) and ends the walk of that voice (the pick is made at run time); random-wait voices are not supported.
 */
import type { Pattern, TrackerCell } from '@/types';
import { cellFieldsEqual } from '@/engine/uade/UADEPatternEncoder';
import { MD_FX } from './commandStreamEffectGlyphs';
import { EFFECT_SLOTS } from './paulRobothamGrid';

export const MEDLEY_ROWS_PER_PATTERN = 64;
// A runaway guard only: combat.mso subsong 7 (Combat) really runs 123264 ticks (16 passes of its loop), so the cap must stay above any real song.
const MAX_FRAMES = 400000;
const MAX_STEPS = 4000000;
const STACK_DEPTH = 8;
const CMD_END = 0, CMD_VOLUME = 2, CMD_INSTRUMENT = 3, CMD_RANDOM = 4, CMD_CALL = 5, CMD_LOOP_START = 6, CMD_LOOP_END = 7, CMD_TRANSPOSE = 8;

const u32 = (b: Uint8Array, o: number): number => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) | 0;
const i8 = (v: number): number => (v << 24) >> 24;

export interface MedleyTables { song: number; track: number; instrument: number; wave: number }

/** Table bases of a Medley module, or null when the header does not hold. */
export function medleyTables(buf: Uint8Array): MedleyTables | null {
  if (buf.length < 0x20 || buf[0] !== 0x4d || buf[1] !== 0x53 || buf[2] !== 0x4f || buf[3] !== 0x42) return null;
  const at = (o: number): number => o + u32(buf, o);
  const t = { song: at(4), track: at(8), instrument: at(12), wave: at(16) };
  return [t.song, t.track, t.instrument, t.wave].every(b => b > 0 && b < buf.length) ? t : null;
}

/** File offset an entry of a table points at, or 0 for an empty or out-of-range entry. */
export function medleyEntry(buf: Uint8Array, base: number, index: number): number {
  const count = buf[base - 1] + 1;
  if (index < 0 || index >= count || base + index * 4 + 4 > buf.length) return 0;
  const rel = u32(buf, base + index * 4);
  const target = rel === 0 ? 0 : base + index * 4 + rel;
  return target > 0 && target < buf.length ? target : 0;
}

/**
 * Every filled entry of the instrument table: `number` is the table index the stream's Instrument command and the song
 * record's instrument bytes use (index 0 is never filled), `name` the NUL-padded ASCII name in the record's first 16 bytes.
 */
export function medleyInstrumentList(buf: Uint8Array): Array<{ number: number; name: string }> {
  const tables = medleyTables(buf);
  if (!tables) return [];
  const out: Array<{ number: number; name: string }> = [];
  for (let n = 0; n <= buf[tables.instrument - 1]; n++) {
    const rec = medleyEntry(buf, tables.instrument, n);
    if (!rec || rec + 0x10 > buf.length) continue;
    let name = '';
    for (let i = 0; i < 16 && buf[rec + i] !== 0; i++) name += String.fromCharCode(buf[rec + i]);
    out.push({ number: n, name });
  }
  return out;
}

/** Stream start and one-past-end (just after the End command) of a track; null for an empty entry. */
export function medleyTrackSpan(buf: Uint8Array, tables: MedleyTables, track: number): { start: number; end: number } | null {
  const t = medleyEntry(buf, tables.track, track);
  if (!t) return null;
  const start = t + 0x10;
  let pos = start;
  while (pos + 1 < buf.length) {
    const op = buf[pos];
    pos += 2;
    if (op >= 0x80 && (op & 0x0f) === CMD_END) break;
  }
  return { start, end: Math.min(pos, buf.length) };
}

/** One carrier cell per two-byte item of a track stream. */
export function decodeMedleyStream(buf: Uint8Array, start: number, end: number): TrackerCell[] {
  const rows: TrackerCell[] = [];
  for (let p = start; p + 1 < end + 1 && p + 1 < buf.length; p += 2) {
    rows.push({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, cutoff: 2, period: buf[p], pan: buf[p + 1] });
  }
  return rows;
}

export function encodeMedleyStream(rows: TrackerCell[]): Uint8Array {
  const out: number[] = [];
  for (const c of rows) { out.push((c.period ?? 0) & 0xff, (c.pan ?? 0) & 0xff); }
  return new Uint8Array(out);
}

// Sampled-instrument pitch (mdl_module.c mdl_note_region / mdl_region_wave / mdl_sample_period_index, medley.c
// mdl_select_pitch). The replayer's period table (mdl_data.c) steps one semitone per index and holds ProTracker's C-1 (856)
// at index MDL_C1_INDEX = 50, so DEViLBOX's note for period 856 (periodNotes.ts: 856 = note 13 = C-1, 428 = note 25 =
// C-2) is index - 50 + 13. The medleyRoundtrip test reads mdl_data.c to hold the index of 856 and 428.
const REGION_START = [0x00, 0x1a, 0x26, 0x32, 0x3e, 0x4a, 0x56, 0x62];
const SAMPLED_PERIOD_BASE = 0x30;
const C1_INDEX = 50;
const PERIOD_COUNT = 110;
const INST_TYPE = 0x10, INST_WAVE = 0x14, WAVE_OCTAVE = 0x14, TYPE_LOOPED = 1, TYPE_SYNTH = 2;
const GRID_NOTE_OF_C1 = 13;

/**
 * The grid note a note byte sounds on an instrument: for a synth instrument the sounding value itself, for a sampled one
 * the note of the period the replayer picks. Null when the period index is outside the replayer's table (or the wave is
 * missing), where the grid shows no note.
 */
export function medleySoundingGridNote(buf: Uint8Array, tables: MedleyTables, instrument: number, sounding: number): number | null {
  const rec = medleyEntry(buf, tables.instrument, instrument);
  if (!rec || buf[rec + INST_TYPE] === TYPE_SYNTH) return sounding;
  let region = REGION_START.length - 1;
  while (region > 0 && sounding < REGION_START[region]) region--;
  let wave = buf[rec + INST_WAVE + region];
  while (wave === 0 && region > 0) wave = buf[rec + INST_WAVE + --region];
  const w = medleyEntry(buf, tables.wave, wave);
  if (!w) return null;
  let index = (sounding - buf[w + WAVE_OCTAVE] * 12) & 0xff;
  if (buf[rec + INST_TYPE] === TYPE_LOOPED) index = (index - 12) & 0xff;
  index = (index + SAMPLED_PERIOD_BASE) & 0xff;
  const note = index - C1_INDEX + GRID_NOTE_OF_C1;
  return index < PERIOD_COUNT && note >= 1 ? note : null;
}

/**
 * The sounding value (the replayer's note value, mdl_select_pitch input) that plays `gridNote` on `instrument`: the
 * inverse of medleySoundingGridNote, used by the keyboard voice. Nearest sounding when no value lands exactly; null when
 * the instrument plays no pitch at all.
 */
export function medleySoundingForGridNote(buf: Uint8Array, tables: MedleyTables, instrument: number, gridNote: number): number | null {
  let best: number | null = null, bestDist = Infinity;
  for (let s = 0; s < 256; s++) {
    const note = medleySoundingGridNote(buf, tables, instrument, s);
    if (note === null) continue;
    const d = Math.abs(note - gridNote);
    if (d < bestDist) { best = s; bestDist = d; if (d === 0) break; }
  }
  return best;
}

const MEDLEY_TYPE_NAMES = ['Sample', 'Looped', 'Synth', 'OneShot'] as const;
export type MedleyInstrumentType = typeof MEDLEY_TYPE_NAMES[number];
/** The instrument's type byte (record + 0x10, medley.h MdlInstrumentType); null when the table names no record. */
export function medleyInstrumentType(buf: Uint8Array, tables: MedleyTables, instrument: number): MedleyInstrumentType | null {
  const rec = medleyEntry(buf, tables.instrument, instrument);
  if (!rec) return null;
  return MEDLEY_TYPE_NAMES[Math.min(buf[rec + INST_TYPE], 3)];
}

export interface MedleyPlacement {
  voice: number; tick: number;
  /** File offset of the stored note byte. */
  offset: number;
  /** Grid note shown. */
  note: number;
  /** Grid note minus the stored byte: song + voice + instrument transpose in force. Two cells of one byte with different deltas are not the same note. */
  delta: number;
  instrument: number;
  /** File offset of the argument byte of the Instrument command in force (it serves every note until the next one); -1 = the instrument is the song record's. */
  instrOffset: number;
}

/** A Volume, RandomTrack or Transpose command shown in an effect column: `offset` is its parameter byte, `slot` the effect column (0-based) of the cell at (voice, tick). */
export interface MedleyEffect { voice: number; tick: number; offset: number; effTyp: number; slot: number; value: number }

/**
 * One play of a timed stream item (a note or a rest): the ticks it lasts and the state in force. A note typed on a later tick
 * of it (or on the first tick of a rest) splits the item (applyMedleyGridEdits).
 */
export interface MedleyHold {
  voice: number; tick: number;
  /** Ticks the item lasts. */
  dur: number;
  /** File offset of the item's first byte. */
  offset: number;
  rest: boolean;
  /** Song transpose + voice note offset in force. */
  transpose: number;
  /** Instrument in force. */
  instrument: number;
}

export interface MedleyGrid {
  patterns: Pattern[];
  voices: number;
  filePatternAddrs: number[];
  filePatternSizes: number[];
  trackMap: number[][];
  blockRows: TrackerCell[][];
  placements: MedleyPlacement[];
  holds: MedleyHold[];
  effects: MedleyEffect[];
  ticks: number;
  /** Voices whose walk stopped at a RandomTrack command. */
  unsupportedVoices: number[];
}

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

/**
 * Index convention. The file-subsong registry (fileSubsongs.ts) counts tunes from 0; Medley's song table has an empty entry 0
 * and holds its tunes at 1..N, and UADE's Medley player (DTP_SubSongRange 1..N, N = the count word before the table) plays
 * the same numbers. Registry tune i is therefore table entry / UADE subsong i + MEDLEY_FIRST_TUNE.
 */
export const MEDLEY_FIRST_TUNE = 1;

/** Tunes in the file: the count word two bytes before the song table (what the UADE player reports), clamped to 1..64; 0 when it is no Medley module. */
export function medleySubsongCount(buf: Uint8Array): number {
  const tables = medleyTables(buf);
  if (!tables || tables.song < 2) return 0;
  const raw = (buf[tables.song - 2] << 8) | buf[tables.song - 1];
  return Math.min(Math.max(raw, 1), 64);
}

/** Does registry tune `subsong` (0-based) start a note? The replayer walk of buildMedleyGrid decides, never the header. */
export function medleySubsongAudible(buf: Uint8Array, subsong: number): boolean {
  const grid = buildMedleyGrid(buf, '', subsong + MEDLEY_FIRST_TUNE);
  return !!grid && grid.placements.length > 0;
}

/** Build the grid of one subsong (1-based, as the song table is indexed). */
export function buildMedleyGrid(buf: Uint8Array, sourceFile: string, subsong = 1): MedleyGrid | null {
  const tables = medleyTables(buf);
  if (!tables) return null;
  const song = medleyEntry(buf, tables.song, subsong);
  if (!song || song + 0x30 > buf.length) return null;
  const songTranspose = i8(buf[song + 0x1f]);
  const trackCount = buf[tables.track - 1] + 1;

  const blockRows: TrackerCell[][] = [];
  const addrs: number[] = [];
  const sizes: number[] = [];
  for (let t = 0; t < trackCount; t++) {
    const span = medleyTrackSpan(buf, tables, t);
    const rows = span ? decodeMedleyStream(buf, span.start, span.end) : [];
    blockRows.push(rows);
    addrs.push(span ? span.start : 0);
    sizes.push(rows.length * 2);
  }

  const instTranspose = (inst: number): number => {
    const r = medleyEntry(buf, tables.instrument, inst);
    return r ? i8(buf[r + 0x13]) : 0;
  };

  const placements: MedleyPlacement[] = [];
  const holds: MedleyHold[] = [];
  const effects: MedleyEffect[] = [];
  const unsupported: number[] = [];
  const voiceTracks = [0, 1, 2, 3].map(v => buf[song + 0x10 + v]);

  // The state a voice keeps from one pass of its track to the next: End on the voice's own track only sets the position
  // back to the track start (medley.c mdl_command_end); note offset, instrument and loop stack are not reset
  // (mdl_reset_voice clears them once, at the song start).
  interface VoiceState { noteOffset: number; inst: number; instAt: number; loops: Array<{ pos: number; count: number }> }
  const states: VoiceState[] = [];

  // One pass of a voice's own track from `tick`; returns the tick it ends on (null = RandomTrack met).
  const runPass = (voice: number, track: number, tick: number, line: TrackerCell[]): number | null => {
    const span = medleyTrackSpan(buf, tables, track);
    if (!span) return tick;
    const state = states[voice];
    let pos = span.start, steps = 0;
    const calls: number[] = [];
    const loops = state.loops;
    while (pos + 1 < buf.length && steps++ < MAX_STEPS && tick < MAX_FRAMES) {
      const op = buf[pos], arg = buf[pos + 1];
      if (op >= 0x80) {
        const cmd = op & 0x0f;
        if (cmd === CMD_END) {
          const ret = calls.pop();
          if (ret === undefined) return tick;
          pos = ret;
          continue;
        }
        // a command takes no time: its parameter is drawn in an effect column of the cell of the tick it runs on
        const fxTyp = cmd === CMD_VOLUME ? MD_FX.volume : cmd === CMD_RANDOM ? MD_FX.randomTrack : cmd === CMD_TRANSPOSE ? MD_FX.transpose : 0;
        if (fxTyp) {
          const cell = (line[tick] ??= emptyCell());
          const slot = EFFECT_SLOTS.findIndex(([t]) => !cell[t]);
          if (slot >= 0) {
            cell[EFFECT_SLOTS[slot][0]] = fxTyp;
            cell[EFFECT_SLOTS[slot][1]] = arg;
            effects.push({ voice, tick, offset: pos + 1, effTyp: fxTyp, slot, value: arg });
          }
        }
        // RandomTrack picks its track at run time (random state = sum of the tick counter): the voice's notes after it are not known
        if (cmd === CMD_RANDOM) return null;
        if (cmd === CMD_INSTRUMENT && medleyEntry(buf, tables.instrument, arg)) { state.inst = arg; state.instAt = pos + 1; }
        else if (cmd === CMD_TRANSPOSE) state.noteOffset = arg;
        else if (cmd === CMD_CALL) {
          const s = medleyTrackSpan(buf, tables, arg);
          if (calls.length < STACK_DEPTH && s) { calls.push(pos + 2); pos = s.start; continue; }
        } else if (cmd === CMD_LOOP_START) {
          if (loops.length < STACK_DEPTH) loops.push({ pos: pos + 2, count: arg === 0 ? 256 : arg });
        } else if (cmd === CMD_LOOP_END) {
          const top = loops[loops.length - 1];
          if (top) {
            if (--top.count > 0) { pos = top.pos; continue; }
            loops.pop();
          }
        }
        pos += 2;
        continue;
      }
      const dur = arg & 0x7f;
      if (dur !== 0) {
        if (op !== 0) {
          const sounding = (op + songTranspose + state.noteOffset + instTranspose(state.inst)) & 0xff;
          const note = medleySoundingGridNote(buf, tables, state.inst, sounding);
          if (note !== null) {
            line[tick] = { ...(line[tick] ?? emptyCell()), note, instrument: state.inst };
            placements.push({ voice, tick, offset: pos, note, delta: note - op, instrument: state.inst, instrOffset: state.instAt });
          }
        }
        holds.push({ voice, tick, dur, offset: pos, rest: op === 0, transpose: songTranspose + state.noteOffset, instrument: state.inst });
        tick += dur;
      }
      pos += 2;
    }
    return tick;
  };

  const timelines: TrackerCell[][] = [];
  const passLen: number[] = [];
  const startInst = buf[song + 0x1e];
  for (let v = 0; v < 4; v++) {
    const line: TrackerCell[] = [];
    const track = voiceTracks[v];
    let end = 0;
    if (track) {
      states[v] = { noteOffset: 0, inst: buf[song + 0x1a + v] || startInst || 1, instAt: -1, loops: [] };
      const e = runPass(v, track, 0, line);
      if (e === null) { unsupported.push(v); } else end = e;
    }
    line.length = Math.max(line.length, Math.min(end, MAX_FRAMES));
    timelines.push(line);
    passLen.push(end);
  }
  const ticks = Math.max(1, ...passLen);
  // shorter voices loop (the voice restarts its own track on End) until the longest pass is full
  for (let v = 0; v < 4; v++) {
    const track = voiceTracks[v];
    if (!track || passLen[v] <= 0 || unsupported.includes(v)) continue;
    let t = passLen[v];
    while (t < ticks) {
      const e = runPass(v, track, t, timelines[v]);
      if (e === null || e <= t) break;
      t = e;
    }
    timelines[v].length = Math.max(timelines[v].length, ticks);
  }
  const rows = Math.max(ticks, ...timelines.map(l => l.length));
  const numPatterns = Math.ceil(Math.min(rows, MAX_FRAMES) / MEDLEY_ROWS_PER_PATTERN);
  const patterns: Pattern[] = Array.from({ length: numPatterns }, (_, p) => ({
    id: `pattern-${p}`, name: `Pattern ${p}`, length: MEDLEY_ROWS_PER_PATTERN,
    channels: timelines.map((line, ch) => ({
      id: `channel-${ch}`, name: `Voice ${ch + 1}`, muted: false, solo: false, collapsed: false,
      volume: 100, pan: 0, instrumentId: null, color: null,
      rows: Array.from({ length: MEDLEY_ROWS_PER_PATTERN }, (_, r) => ({ ...(line[p * MEDLEY_ROWS_PER_PATTERN + r] ?? emptyCell()) })),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const, sourceFile, importedAt: new Date().toISOString(),
      originalChannelCount: 4, originalPatternCount: numPatterns, originalInstrumentCount: buf[tables.instrument - 1] + 1,
    },
  }));
  return {
    patterns, voices: 4, filePatternAddrs: addrs, filePatternSizes: sizes,
    trackMap: patterns.map(() => voiceTracks.map(t => t)), blockRows, placements, holds, effects, ticks, unsupportedVoices: unsupported,
  };
}

/** The notes typed inside one stream item: `k` ticks after its first tick, the note byte, and an instrument when it is not the one in force. */
interface MedleySplit { hold: MedleyHold; adds: Array<{ k: number; byte: number; instrument: number }> }

/**
 * Replaces each split item by [item cut to k ticks] [note, the rest]: the pieces last the item's ticks together, so the
 * stream keeps its length in time and grows two bytes per typed note. A typed instrument that is not the one in force gets
 * an Instrument command before the note and the one in force again behind it. The tie bit stays on the first piece (it ties
 * the item to the one before). Every table pointer (the four header longs and each table entry, relative to its own
 * address) is moved with the bytes behind a grown item.
 */
function growMedleyStreams(module: Uint8Array, tables: MedleyTables, splits: Map<number, MedleySplit>): Uint8Array {
  const order = [...splits].sort((a, b) => a[0] - b[0]);
  const grown: Array<{ at: number; by: number; ins: number[] }> = [];
  for (const [at, { hold, adds }] of order) {
    const op = module[at], arg = module[at + 1];
    const ins: number[] = [];
    adds.sort((a, b) => a.k - b.k);
    if (adds[0].k > 0) ins.push(op, (arg & 0x80) | adds[0].k);
    adds.forEach((a, i) => {
      if (a.instrument) ins.push(0x80 | CMD_INSTRUMENT, a.instrument);
      ins.push(a.byte, (adds[i + 1]?.k ?? hold.dur) - a.k);
      if (a.instrument) ins.push(0x80 | CMD_INSTRUMENT, hold.instrument);
    });
    grown.push({ at, by: ins.length - 2, ins });
  }
  // an address behind a grown item moves by the growth of every such item
  const moved = (x: number): number => grown.reduce((n, g) => (g.at < x ? n + g.by : n), x);
  const pointers: number[] = [4, 8, 12, 16];
  for (const base of [tables.song, tables.track, tables.instrument, tables.wave]) {
    for (let i = 0; i <= module[base - 1]; i++) if (base + i * 4 + 4 <= module.length && u32(module, base + i * 4) !== 0) pointers.push(base + i * 4);
  }
  const bytes = Array.from(module);
  for (const a of pointers) {
    const rel = moved(a + u32(module, a)) - moved(a);
    bytes[a] = (rel >>> 24) & 0xff; bytes[a + 1] = (rel >>> 16) & 0xff; bytes[a + 2] = (rel >>> 8) & 0xff; bytes[a + 3] = rel & 0xff;
  }
  for (const g of grown.reverse()) bytes.splice(g.at, 2, ...g.ins);
  return new Uint8Array(bytes);
}

export interface MedleyEditResult { data: Uint8Array; patched: number; warnings: string[] }

/**
 * Write the grid's note edits into the module. Each changed cell becomes its stored note byte (grid note minus the transpose
 * in force there, 1..127) in place; cells that play the same byte must agree, else the byte is left and a warning returned.
 * A note typed on a tick inside an item's duration (or on a rest) splits the item (growMedleyStreams); the module grows.
 */
export function applyMedleyGridEdits(source: Uint8Array, edited: Pattern[], subsong = 1): MedleyEditResult {
  const base = buildMedleyGrid(source, '', subsong);
  const out = new Uint8Array(source);
  const warnings: string[] = [];
  if (!base) return { data: out, patched: 0, warnings: ['the module has no track streams to write into'] };
  const cellAt = (voice: number, tick: number): TrackerCell | undefined =>
    edited[Math.floor(tick / MEDLEY_ROWS_PER_PATTERN)]?.channels[voice]?.rows[tick % MEDLEY_ROWS_PER_PATTERN];
  const placed = new Set<string>();
  const wanted = new Map<number, Set<number>>();
  const tables = medleyTables(source);
  const wantedInst = new Map<number, Set<number>>();
  for (const pl of base.placements) {
    placed.add(`${pl.voice}:${pl.tick}`);
    const cell = cellAt(pl.voice, pl.tick);
    if (!cell) continue;
    if (cell.note !== pl.note) {
      const b = (((cell.note ?? 0) - pl.delta) | 0);
      if (b >= 1 && b < 0x80 && (cell.note ?? 0) > 0) {
        if (!wanted.has(pl.offset)) wanted.set(pl.offset, new Set());
        wanted.get(pl.offset)!.add(b);
      } else warnings.push(`voice ${pl.voice + 1} tick ${pl.tick}: note ${cell.note} is outside the stored range or removes the note; not written`);
    }
    if ((cell.instrument ?? 0) !== pl.instrument) {
      const inst = cell.instrument ?? 0;
      if (pl.instrOffset < 0) warnings.push(`voice ${pl.voice + 1} tick ${pl.tick}: the instrument comes from the song record, no Instrument command to write; not written`);
      else if (inst < 0 || inst > 255 || (!tables || !medleyEntry(source, tables.instrument, inst))) warnings.push(`voice ${pl.voice + 1} tick ${pl.tick}: instrument ${inst} does not exist; not written`);
      else {
        if (!wantedInst.has(pl.instrOffset)) wantedInst.set(pl.instrOffset, new Set());
        wantedInst.get(pl.instrOffset)!.add(inst);
      }
    }
  }
  const wantedParam = new Map<number, Set<number>>();
  const fxSlots = new Map<string, Set<number>>();
  for (const fx of base.effects) {
    const key = `${fx.voice}:${fx.tick}`;
    if (!fxSlots.has(key)) fxSlots.set(key, new Set());
    fxSlots.get(key)!.add(fx.slot);
    const cell = cellAt(fx.voice, fx.tick);
    if (!cell) continue;
    const [typKey, valKey] = EFFECT_SLOTS[fx.slot];
    const typ = cell[typKey] ?? 0, val = (cell[valKey] ?? 0) & 0xff;
    if (typ !== fx.effTyp) { warnings.push(`voice ${fx.voice + 1} tick ${fx.tick}: the command in effect column ${fx.slot + 1} was changed or removed; not written`); continue; }
    if (val !== fx.value) {
      if (!wantedParam.has(fx.offset)) wantedParam.set(fx.offset, new Set());
      wantedParam.get(fx.offset)!.add(val);
    }
  }
  let patched = 0;
  for (const [offset, set] of wantedParam) {
    if (set.size === 1) { out[offset] = [...set][0]; patched++; }
    else warnings.push(`stream byte ${offset}: cells that run this command were edited to different values; not written`);
  }
  for (const [offset, set] of wantedInst) {
    if (set.size === 1) { out[offset] = [...set][0]; patched++; }
    else warnings.push(`stream byte ${offset}: cells served by this Instrument command were edited to different instruments; not written`);
  }
  for (const [offset, set] of wanted) {
    if (set.size === 1) { out[offset] = [...set][0]; patched++; }
    else warnings.push(`stream byte ${offset}: cells that play it were edited to different notes; not written`);
  }
  let stray = 0;
  const splits = new Map<number, MedleySplit>();
  // shortcut: RandomTrack reads a track entry relative to the table base (mdl_track_from_table_start), which a grown stream
  // cannot keep beside the normal entry-relative reading; modules with that command get no split. Upgrade when one needs it.
  const hasRandom = base.blockRows.some((rows) => rows.some((c) => ((c.period ?? 0) & 0x8f) === (0x80 | CMD_RANDOM)));
  const instTranspose = (inst: number): number => { const r = tables ? medleyEntry(source, tables.instrument, inst) : 0; return r ? i8(source[r + 0x13]) : 0; };
  // Returns a warning text, or null when the typed note is taken into `splits`.
  const split = (v: number, tick: number, cell: TrackerCell): string | null => {
    const hold = base.holds.find((h) => h.voice === v && h.tick <= tick && tick < h.tick + h.dur && (h.rest || tick > h.tick));
    if (!hold || !tables) return 'no stream item lasts over this tick';
    if (hasRandom) return 'the module uses RandomTrack, its streams cannot grow';
    const inst = cell.instrument || hold.instrument;
    const sounding = medleyEntry(source, tables.instrument, inst) ? medleySoundingForGridNote(source, tables, inst, cell.note) : null;
    if (sounding === null || medleySoundingGridNote(source, tables, inst, sounding) !== cell.note) return `instrument ${inst} cannot play note ${cell.note}`;
    const byte = (sounding - hold.transpose - instTranspose(inst)) & 0xff;
    if (byte < 1 || byte > 0x7f) return `note ${cell.note} is outside the stored range`;
    const add = { k: tick - hold.tick, byte, instrument: inst !== hold.instrument ? inst : 0 };
    // the instrument in force is written back behind the note, so every play of the item must have the same one
    if (add.instrument && base.holds.some((h) => h.offset === hold.offset && h.instrument !== hold.instrument)) return 'the item plays under several instruments, a typed instrument cannot be written';
    const list = splits.get(hold.offset) ?? { hold, adds: [] };
    const same = list.adds.find((a) => a.k === add.k);
    if (same && (same.byte !== add.byte || same.instrument !== add.instrument)) return 'shares its stream item with an earlier edit (a track played more than once)';
    if (!same) list.adds.push(add);
    splits.set(hold.offset, list);
    return null;
  };
  const typed = (v: number, tick: number, cell: TrackerCell, a: TrackerCell, b: TrackerCell): void => {
    if (cellFieldsEqual(a, b)) return;
    // a note (with or without an instrument) and nothing else: split the item that lasts over the tick
    if ((cell.note ?? 0) > 0 && cell.note < 97 && cellFieldsEqual({ ...a, note: 0, instrument: 0 }, { ...b, note: 0, instrument: 0 })) {
      const why = split(v, tick, cell);
      if (why) warnings.push(`voice ${v + 1} tick ${tick}: ${why}; not written`);
    } else stray++;
  };
  edited.forEach((pat, p) => pat.channels.forEach((chn, v) => chn.rows.forEach((cell, r) => {
    const tick = p * MEDLEY_ROWS_PER_PATTERN + r;
    if (placed.has(`${v}:${tick}`)) return;
    const was = base.patterns[p]?.channels[v]?.rows[r] ?? emptyCell();
    const masked = fxSlots.get(`${v}:${tick}`);
    if (masked) {
      // the effect columns that hold a command are compared by the command edit above
      const a = { ...cell }, b = { ...was };
      for (const sl of masked) for (const k of EFFECT_SLOTS[sl]) { a[k] = 0; b[k] = 0; }
      typed(v, tick, cell, a, b);
    } else typed(v, tick, cell, cell, was);
  })));
  if (stray > 0) warnings.push(`${stray} edited cell(s) are not on a note; not written (the stream would change length)`);
  return { data: splits.size && tables ? growMedleyStreams(out, tables, splits) : out, patched: patched + splits.size, warnings };
}
