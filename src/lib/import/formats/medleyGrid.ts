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
 *   otherwise     note (0 = rest: key off) + duration; duration & 0x7f ticks, bit 7 = tie (new pitch, no new attack).
 *                 A duration byte of 0 takes no time; 0x80 counts down from 0 and lasts 256 ticks.
 * One tick = one 50 Hz player tick, the step duration counts down once per tick whatever the song speed.
 * Sounding note = (uint8)(note + song transpose + voice note offset + instrument transpose). The cell is the note as it is
 * typed: the note heard minus those three transposes, which `bias` holds per tick (docs/FORMAT_TYPED_NOTE_GRID.md).
 *
 * Layers (docs/FORMAT_COMMAND_STREAM_GRID.md): `blockRows` carry every track stream byte-exact (cutoff = 2, period =
 * byte 0, pan = byte 1). The display grid is carrier-less, one row per tick, all four voices walked together as the player
 * does. A stored note byte is played from every call and loop pass that reaches it, so `placements` lists each of them.
 * Random choices (command 4, and voices that wait a random time and then play a random track) come from the player's own
 * generator: the running sum of its tick counter, both 0 at the song start. The walk computes the same choices.
 */
import type { Pattern, TrackerCell } from '@/types';
import { cellFieldsEqual } from '@/engine/uade/UADEPatternEncoder';
import { MD_FX } from './commandStreamEffectGlyphs';
import { EFFECT_SLOTS } from './paulRobothamGrid';
import { audibleShift } from '@/lib/amiga/audibleShift';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';

export const MEDLEY_ROWS_PER_PATTERN = 64;
// How far the walk looks for the repeat: combat.mso subsong 7 (Combat) repeats after 123264 ticks, birdfx.mso subsong 10 after 228480.
const MAX_FRAMES = 400000;
/**
 * Ten minutes, drawn of a song that does not repeat: one with random choices, or one whose voices have tracks of different
 * lengths and meet again only after MAX_FRAMES (atmos.mso subsong 1). The second kind is drawn to the end of every voice's first pass at least.
 */
const UNREPEATED_TICKS = 30000;
/** Items one step may run before the player gives up (mdl_internal.h MDL_MAX_STEP_COMMANDS). */
const MAX_STEP_ITEMS = 4096;
const TIE = 0x80;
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

// Pitch (mdl_module.c mdl_note_region / mdl_region_wave / mdl_sample_period_index, medley.c mdl_select_pitch). The
// replayer's period table (mdl_data.c) steps one semitone per index and holds ProTracker's C-1 (856) at index
// MDL_C1_INDEX = 50, so the note a period is named after (periodNotes.ts: 856 = note 13 = C-1) is index - 50 + 13. The
// instruments keep waves of 128 down to 4 bytes, one cycle each, and the period follows the wave's size: one pitch has
// another period on every note range. audibleShift(cycle bytes) turns the period's name into the note heard, so the notes
// of all looped waves, and of the synthesised ones, stand in one scale. A one-shot recording keeps its period's name.
const REGION_START = [0x00, 0x1a, 0x26, 0x32, 0x3e, 0x4a, 0x56, 0x62];
const SAMPLED_PERIOD_BASE = 0x30;
const C1_INDEX = 50;
const PERIOD_COUNT = 110;
const INST_TYPE = 0x10, INST_WAVE = 0x14, WAVE_LENGTH = 0x10, WAVE_OCTAVE = 0x14, TYPE_LOOPED = 1, TYPE_SYNTH = 2;
/** Period index of a synthesised wave's note 0, and its cycle in bytes; each octave halves the period, then the cycle. */
const SYNTH_PERIOD_BASE = 12, SYNTH_CYCLE = 32;
const GRID_NOTE_OF_C1 = 13;

/**
 * The note heard for a sounding value on an instrument. Null when the period index is outside the replayer's table, the
 * wave is missing or the note is outside the grid's range: the grid shows no note there.
 */
export function medleySoundingGridNote(buf: Uint8Array, tables: MedleyTables, instrument: number, sounding: number): number | null {
  const inRange = (note: number): number | null => (note >= 1 && note < NOTE_OFF_VALUE ? note : null);
  const rec = medleyEntry(buf, tables.instrument, instrument);
  if (!rec) return null;
  const type = buf[rec + INST_TYPE];
  if (type === TYPE_SYNTH) return inRange(SYNTH_PERIOD_BASE + sounding - C1_INDEX + GRID_NOTE_OF_C1 + audibleShift(SYNTH_CYCLE));
  let region = REGION_START.length - 1;
  while (region > 0 && sounding < REGION_START[region]) region--;
  let wave = buf[rec + INST_WAVE + region];
  while (wave === 0 && region > 0) wave = buf[rec + INST_WAVE + --region];
  const w = medleyEntry(buf, tables.wave, wave);
  if (!w) return null;
  let index = (sounding - buf[w + WAVE_OCTAVE] * 12) & 0xff;
  if (type === TYPE_LOOPED) index = (index - 12) & 0xff;
  index = (index + SAMPLED_PERIOD_BASE) & 0xff;
  if (index >= PERIOD_COUNT) return null;
  const length = (buf[w + WAVE_LENGTH] << 8) | buf[w + WAVE_LENGTH + 1];
  const cycle = type > TYPE_SYNTH ? 0 : type === TYPE_LOOPED ? length >> 1 : length;
  return inRange(index - C1_INDEX + GRID_NOTE_OF_C1 + audibleShift(cycle));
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
  /** Grid note shown (the typed note: the note heard minus the transposes). */
  note: number;
  /** Grid note minus the stored byte: the instrument's scale. */
  delta: number;
  /** Song transpose + voice note offset + instrument transpose in force. */
  transpose: number;
  instrument: number;
  /** File offset of the argument byte of the Instrument command in force (it serves every note until the next one); -1 = the instrument is the song record's. */
  instrOffset: number;
}

/** A Volume, RandomTrack or Transpose command or a tied note, shown in an effect column: `offset` is its parameter byte (the duration byte of a tied note), `slot` the effect column (0-based) of the cell at (voice, tick). */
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
  /** Per voice and tick: the semitones the player adds to the cell's note. */
  bias: number[][];
  /** The tick the song goes back to at its end (a multiple of MEDLEY_ROWS_PER_PATTERN), -1 when it never repeats exactly. */
  loopTick: number;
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
  const voiceTracks = [0, 1, 2, 3].map(v => buf[song + 0x10 + v]);
  const timelines: TrackerCell[][] = [[], [], [], []];
  const bias: number[][] = [[], [], [], []];
  const trackStart = (track: number): number => { const t = medleyEntry(buf, tables.track, track); return t ? t + 0x10 : 0; };

  // The player's voice (medley.c MdlVoice). End on the voice's own track only sets the position back to the track start:
  // note offset, instrument, volume and loop stack stay (mdl_reset_voice clears them once, at the song start).
  interface Voice {
    index: number; active: boolean; restart: number; pos: number; duration: number; noteOffset: number; inst: number; instAt: number; volume: number;
    calls: number[]; loops: Array<[pos: number, count: number]>; waitMin: number; waitMask: number; wait: number;
  }
  const voices: Voice[] = [];
  for (let v = 0; v < 4; v++) {
    const restart = voiceTracks[v] ? trackStart(voiceTracks[v]) : 0;
    if (!restart) continue;
    const waitMin = buf[song + 0x26 + v];
    voices.push({
      index: v, active: waitMin === 0, restart, pos: restart, duration: 1, noteOffset: 0, inst: buf[song + 0x1a + v] || buf[song + 0x1e] || 1, instAt: -1,
      volume: -1, calls: [], loops: [], waitMin, waitMask: buf[song + 0x2a + v], wait: 0,
    });
  }

  let randomState = 0, tickCount = 0, stalled = false, longestPass = 0;
  const passed = new Set<number>();
  let random = voices.some(v => v.waitMin !== 0);
  const nextRandom = (): number => {
    random = true;
    randomState = (randomState + tickCount) & 0xffff;
    return randomState >> 4;
  };

  // mdl_random_start: a waiting voice acts on every fourth tick; at the end of the wait it starts a track from its list.
  const waitStep = (v: Voice): void => {
    if (v.waitMin === 0 || (tickCount & 3) !== 0) return;
    if (v.wait === 0) v.wait = ((nextRandom() & 0xff & ((v.waitMask - 1) & 0xff)) + v.waitMin) & 0xff;
    v.wait = (v.wait - 1) & 0xff;
    if (v.wait !== 0) return;
    const choice = nextRandom() & ((buf[v.restart + 1] - 1) & 0xff);
    const start = trackStart(buf[v.restart + 2 + choice * 2 + 1]);
    if (!start) return;
    v.pos = start;
    v.duration = 1;
    v.active = true;
  };

  const showEffect = (cell: TrackerCell, voice: number, tick: number, offset: number, effTyp: number, value: number): void => {
    const slot = EFFECT_SLOTS.findIndex(([t]) => !cell[t]);
    if (slot < 0) return;
    cell[EFFECT_SLOTS[slot][0]] = effTyp;
    cell[EFFECT_SLOTS[slot][1]] = value;
    effects.push({ voice, tick, offset, effTyp, slot, value });
  };

  // mdl_next_step: commands up to the next note or rest that takes time.
  const nextStep = (v: Voice, tick: number): void => {
    const cell = emptyCell();
    timelines[v.index][tick] = cell;
    for (let items = 0; items < MAX_STEP_ITEMS; items++) {
      const at = v.pos, op = buf[at] ?? 0, arg = buf[at + 1] ?? 0;
      v.pos += 2;
      if (op < 0x80) {
        if (arg === 0) continue;
        v.duration = arg & 0x7f;
        const dur = v.duration || 256;
        const transpose = songTranspose + i8(v.noteOffset) + instTranspose(v.inst);
        bias[v.index][tick] = transpose;
        if (op === 0) cell.note = NOTE_OFF_VALUE;
        else {
          const heard = medleySoundingGridNote(buf, tables, v.inst, (op + transpose) & 0xff);
          if (heard !== null) {
            const typed = heard - transpose;
            const fits = typed >= 1 && typed < NOTE_OFF_VALUE;
            cell.note = fits ? typed : heard;
            if (!fits) bias[v.index][tick] = 0;
            cell.instrument = v.inst;
            placements.push({ voice: v.index, tick, offset: at, note: cell.note, delta: cell.note - op, transpose, instrument: v.inst, instrOffset: v.instAt });
            if (arg & TIE) showEffect(cell, v.index, tick, at + 1, MD_FX.tie, 0);
          }
        }
        for (let t = 1; t < dur; t++) bias[v.index][tick + t] = transpose;
        holds.push({ voice: v.index, tick, dur, offset: at, rest: op === 0, transpose: songTranspose + i8(v.noteOffset), instrument: v.inst });
        return;
      }
      const cmd = op & 0x0f;
      // a command takes no time: its parameter is drawn in an effect column of the cell of the tick it runs on
      const fxTyp = cmd === CMD_VOLUME ? MD_FX.volume : cmd === CMD_RANDOM ? MD_FX.randomTrack : cmd === CMD_TRANSPOSE ? MD_FX.transpose : 0;
      if (fxTyp) showEffect(cell, v.index, tick, at + 1, fxTyp, arg);
      if (cmd === CMD_END) {
        const back = v.calls.pop();
        if (back !== undefined) v.pos = back;
        else if (v.waitMin === 0) {
          v.pos = v.restart;
          if (!passed.has(v.index)) { passed.add(v.index); longestPass = tick; }
        } else {
          v.active = false; // the player switches the voice off until its next random start
          cell.note = NOTE_OFF_VALUE;
          return;
        }
      } else if (cmd === CMD_VOLUME) v.volume = arg >> 1;
      else if (cmd === CMD_INSTRUMENT) {
        if (medleyEntry(buf, tables.instrument, arg)) { v.inst = arg; v.instAt = at + 1; }
      } else if (cmd === CMD_RANDOM) {
        if (arg === 0) continue;
        // the entry's long counts from the table start here, and the track header is not skipped (mdl_track_from_table_start)
        const entry = tables.track + buf[v.pos + (nextRandom() & (arg - 1)) * 2 + 1] * 4;
        const relative = u32(buf, entry);
        if (relative !== 0) v.pos = tables.track + relative;
      } else if (cmd === CMD_CALL) {
        const start = trackStart(arg);
        if (start && v.calls.length < STACK_DEPTH) { v.calls.push(v.pos); v.pos = start; }
      } else if (cmd === CMD_LOOP_START) {
        if (v.loops.length < STACK_DEPTH) v.loops.push([v.pos, arg]);
      } else if (cmd === CMD_LOOP_END) {
        const top = v.loops[v.loops.length - 1];
        if (!top) continue;
        top[1] = (top[1] - 1) & 0xff; // a count of 0 wraps: 256 passes
        if (top[1] === 0) v.loops.pop(); else v.pos = top[0];
      } else if (cmd === CMD_TRANSPOSE) v.noteOffset = arg;
    }
    stalled = true;
  };

  // The song repeats from the first tick whose whole state came before. The loop start is moved to a pattern border, and
  // the ticks before that border are played again at the end.
  const seen = new Map<string, number>();
  let tick = 0, end = MAX_FRAMES, loopTick = -1;
  for (; tick < end && !stalled; tick++) {
    if (random) end = Math.min(end, UNREPEATED_TICKS);
    else if (loopTick < 0) {
      const key = voices.map(v => [v.pos, v.duration, v.noteOffset, v.inst, v.volume, v.calls, v.loops].join()).join('|');
      const first = seen.get(key);
      if (first !== undefined) {
        loopTick = Math.ceil(first / MEDLEY_ROWS_PER_PATTERN) * MEDLEY_ROWS_PER_PATTERN;
        end = loopTick + tick - first;
        if (tick >= end) break;
      } else seen.set(key, tick);
    }
    tickCount = (tickCount + 1) & 0xffff;
    for (const v of voices) {
      if (!v.active) { waitStep(v); continue; }
      v.duration = (v.duration - 1) & 0xff;
      if (v.duration === 0) nextStep(v, tick);
    }
  }
  const ticks = Math.max(1, loopTick < 0 && !random ? Math.min(tick, Math.max(UNREPEATED_TICKS, longestPass)) : tick);
  const drawn = (x: { tick: number }): boolean => x.tick < ticks;

  const numPatterns = Math.ceil(ticks / MEDLEY_ROWS_PER_PATTERN);
  const patterns: Pattern[] = Array.from({ length: numPatterns }, (_, p) => {
    const length = Math.min(MEDLEY_ROWS_PER_PATTERN, ticks - p * MEDLEY_ROWS_PER_PATTERN);
    return {
      id: `pattern-${p}`, name: `Pattern ${p}`, length,
      channels: timelines.map((line, ch) => ({
        id: `channel-${ch}`, name: `Voice ${ch + 1}`, muted: false, solo: false, collapsed: false,
        volume: 100, pan: 0, instrumentId: null, color: null,
        rows: Array.from({ length }, (_, r) => ({ ...(line[p * MEDLEY_ROWS_PER_PATTERN + r] ?? emptyCell()) })),
      })),
      importMetadata: {
        sourceFormat: 'MOD' as const, sourceFile, importedAt: new Date().toISOString(),
        originalChannelCount: 4, originalPatternCount: numPatterns, originalInstrumentCount: buf[tables.instrument - 1] + 1,
      },
    };
  });
  return {
    patterns, voices: 4, filePatternAddrs: addrs, filePatternSizes: sizes,
    trackMap: patterns.map(() => voiceTracks.map(t => t)), blockRows,
    placements: placements.filter(drawn), holds: holds.filter(drawn), effects: effects.filter(drawn), ticks, bias, loopTick,
  };
}

/** The notes typed inside one stream item: `k` ticks after its first tick, the note byte (0 = key off), and an instrument when it is not the one in force. */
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
 * Write the grid's note edits into the module. Each changed cell becomes the stored byte that sounds as it
 * under the transposes in force there (a key off is byte 0) in place; cells that play the same byte must agree, else the byte is left and a warning returned.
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
  const instTranspose = (inst: number): number => { const r = tables ? medleyEntry(source, tables.instrument, inst) : 0; return r ? i8(source[r + 0x13]) : 0; };
  const wantedInst = new Map<number, Set<number>>();
  // The stored byte that plays a typed note on an instrument under a transpose, or null.
  const byteOf = (note: number, inst: number, transpose: number): number | null => {
    if (note === NOTE_OFF_VALUE) return 0;
    if (!tables || note < 1 || note > NOTE_OFF_VALUE) return null;
    const typed = note + transpose;
    const heard = typed >= 1 && typed < NOTE_OFF_VALUE ? typed : note; // as buildMedleyGrid shows a note its cell cannot hold
    const sounding = medleySoundingForGridNote(source, tables, inst, heard);
    if (sounding === null || medleySoundingGridNote(source, tables, inst, sounding) !== heard) return null;
    const byte = (sounding - transpose) & 0xff;
    return byte >= 1 && byte < 0x80 ? byte : null;
  };
  for (const pl of base.placements) {
    placed.add(`${pl.voice}:${pl.tick}`);
    const cell = cellAt(pl.voice, pl.tick);
    if (!cell) continue;
    if (cell.note !== pl.note) {
      const b = byteOf(cell.note ?? 0, pl.instrument, pl.transpose);
      if (b !== null) {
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
    if (fx.effTyp === MD_FX.tie && typ === 0) {
      if (!wantedParam.has(fx.offset)) wantedParam.set(fx.offset, new Set());
      wantedParam.get(fx.offset)!.add(source[fx.offset] & ~TIE); // the tie is taken away
      continue;
    }
    if (fx.effTyp === MD_FX.tie && val !== 0) { warnings.push(`voice ${fx.voice + 1} tick ${fx.tick}: a tie has no value; not written`); continue; }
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
  // Returns a warning text, or null when the typed note is taken into `splits`.
  const split = (v: number, tick: number, cell: TrackerCell): string | null => {
    const hold = base.holds.find((h) => h.voice === v && h.tick <= tick && tick < h.tick + h.dur && (h.rest || tick > h.tick));
    if (!hold || !tables) return 'no stream item lasts over this tick';
    if (hasRandom) return 'the module uses RandomTrack, its streams cannot grow';
    const inst = cell.instrument || hold.instrument;
    const byte = byteOf(cell.note, inst, hold.transpose + instTranspose(inst));
    if (byte === null) return `instrument ${inst} cannot play note ${cell.note}`;
    if (hold.dur > 0x7f) return 'the item lasts 256 ticks, its parts do not fit a duration byte';
    const add = { k: tick - hold.tick, byte, instrument: byte !== 0 && inst !== hold.instrument ? inst : 0 };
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
    if ((cell.note ?? 0) > 0 && cell.note <= NOTE_OFF_VALUE && cellFieldsEqual({ ...a, note: 0, instrument: 0 }, { ...b, note: 0, instrument: 0 })) {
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
