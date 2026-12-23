/**
 * SunVox patterns lie on a timeline: each has its own start line (x), length and track count, and patterns
 * may overlap. The tracker plays one pattern after another, so the timeline is cut at every pattern start
 * and each slice becomes one tracker pattern, holding the rows every active SunVox pattern has there.
 * Rows before line 0 exist in the file and are kept.
 */
import type { SunVoxNoteEvent, SunVoxPatternData } from '@/engine/sunvox/SunVoxEngine';
import type { Pattern, TrackerCell } from '@/types';
import { playerNoteByte, playerNoteValue } from '@/lib/tracker/noteValue';

const NOTE_OFF_SUNVOX = 128;
const NOTE_OFF_CELL = 97;
/** Velocity column: 0 = empty, 1..129 (81 hex) = velocity 0..128. */
export const SUNVOX_MAX_VELOCITY = 129;

/**
 * Where a channel's rows live in the SunVox project: row r is line `line + r` of `track`, up to `lines`.
 * `data` is the pattern that holds the events: a clone shares them with the pattern it was cloned from.
 */
export interface SunVoxSource { pattern: number; track: number; line: number; lines: number; data?: number }

export interface SunVoxSlice {
  /** The song line of row 0. */
  start: number;
  length: number;
  names: string[];
  /** One entry per lane track; null where no SunVox pattern covers the lane in this slice. */
  channels: ({ source: SunVoxSource; events: SunVoxNoteEvent[] } | null)[];
}

export function sliceSunVoxTimeline(patterns: readonly SunVoxPatternData[]): SunVoxSlice[] {
  // A lane holds patterns that never overlap; a pattern prefers the lane at its own height.
  const lanes: { y: number; end: number; width: number; patterns: SunVoxPatternData[] }[] = [];
  for (const p of [...patterns].sort((a, b) => a.x - b.x || a.y - b.y)) {
    const free = lanes.filter((l) => l.end <= p.x);
    let lane = free.find((l) => l.y === p.y) ?? free[0];
    if (!lane) lanes.push(lane = { y: p.y, end: 0, width: 0, patterns: [] });
    lane.patterns.push(p);
    lane.end = p.x + p.lines;
    lane.width = Math.max(lane.width, p.tracks);
  }
  lanes.sort((a, b) => a.y - b.y);

  const starts = [...new Set(patterns.map((p) => p.x))].sort((a, b) => a - b);
  if (starts[0] > 0) starts.unshift(0); // silence before the first pattern is part of the song
  const songEnd = Math.max(...patterns.map((p) => p.x + p.lines));

  return starts.map((start, i) => {
    const end = starts[i + 1] ?? songEnd;
    const active = lanes.map((l) => l.patterns.find((p) => p.x < end && p.x + p.lines > start));
    return {
      start,
      length: end - start,
      names: active.flatMap((p) => (p?.patName ? [p.patName] : [])),
      channels: lanes.flatMap((lane, li) => Array.from({ length: lane.width }, (_, track) => {
        const p = active[li];
        if (!p || track >= p.tracks) return null;
        const line = start - p.x;
        return {
          source: { pattern: p.patIndex, track, line, lines: p.lines, data: p.cloneOf >= 0 ? p.cloneOf : p.patIndex },
          events: p.notes[track].slice(line, line + end - start),
        };
      })),
    };
  });
}

/**
 * The rows of a lane whose top edge is a pattern border: where the lane's own SunVox pattern starts and where it ends.
 * A cut made for another lane's pattern gives none; `length` itself is the bottom edge of the last row.
 */
export function sunVoxPatternEdges(source: SunVoxSource | undefined, length: number): number[] | undefined {
  return source && [-source.line, source.lines - source.line].filter((row) => row >= 0 && row <= length);
}

/** The song line of each row, the one ruler all lanes share; undefined for a pattern off the SunVox timeline. */
export function sunVoxRowNumbers(pattern: { length: number; sunvoxStartLine?: number }): number[] | undefined {
  const start = pattern.sunvoxStartLine;
  return start === undefined ? undefined : Array.from({ length: pattern.length }, (_, row) => start + row);
}

interface SunVoxOrder {
  patterns: readonly { length: number; sunvoxStartLine?: number }[];
  songPositions: readonly number[];
}

/** The order position and row that show a line of the song; null for a line no position shows. */
export function sunVoxLineToPosition(line: number, song: SunVoxOrder): { songPos: number; row: number } | null {
  for (let songPos = 0; songPos < song.songPositions.length; songPos++) {
    const pattern = song.patterns[song.songPositions[songPos]];
    if (pattern?.sunvoxStartLine === undefined) continue;
    const row = line - pattern.sunvoxStartLine;
    if (row >= 0 && row < pattern.length) return { songPos, row };
  }
  return null;
}

/** The line SunVox starts at for an order position and row; undefined when the song has no SunVox timeline. */
export function sunVoxPositionToLine(songPos: number, row: number, song: SunVoxOrder): number | undefined {
  const pattern = song.patterns[song.songPositions[songPos]];
  if (pattern?.sunvoxStartLine === undefined) return undefined;
  return Math.max(0, pattern.sunvoxStartLine + (row < pattern.length ? row : 0)); // SunVox plays from line 0 on
}

/**
 * A cell holds the event's own bytes, in the columns SunVox's editor writes them: note, module column MM
 * (module number + 1), velocity VV (1..81 hex), then CCEE and XXYY as the two effect columns. Nothing is scaled.
 */
export function sunVoxEventToCell(ev: SunVoxNoteEvent): TrackerCell {
  return {
    note: ev.note === NOTE_OFF_SUNVOX ? NOTE_OFF_CELL : ev.note < NOTE_OFF_CELL ? ev.note : playerNoteValue(ev.note),
    instrument: ev.module + 1,
    volume: ev.vel,
    effTyp: ev.ctl >> 8, eff: ev.ctl & 0xff,
    effTyp2: ev.ctlVal >> 8, eff2: ev.ctlVal & 0xff,
  };
}

/**
 * The SunVox note byte a MIDI key plays: the byte of the cell that key writes. SunVox counts its notes from C-0 = 1,
 * so MIDI 60 is byte 49. It has no note below C-0.
 */
export function sunVoxNoteForKey(midi: number): number {
  return Math.max(1, Math.min(127, midi - 11));
}

/** Digits of the module column: SunVox's MM is 16 bits; two hold every number up to 99 in hex and in decimal. */
export function sunVoxInstrumentDigits(patterns: readonly SunVoxPatternData[], instrumentIds: readonly number[]): 2 | 4 {
  return instrumentIds.some((id) => id > 99) || patterns.some((p) => p.notes.some((track) => track.some((ev) => ev.module + 1 > 99))) ? 4 : 2;
}

export interface SunVoxEventWrite { pat: number; track: number; line: number; nn: number; vv: number; mm: number; ccee: number; xxyy: number }

/**
 * The sv_set_pattern_event arguments for an edited cell, or null when the row lies outside the SunVox
 * pattern. Only the fields the edit changed are written; -1 leaves the project's own value alone.
 */
export function sunVoxPatternEvent(
  source: SunVoxSource | undefined, row: number, cell: TrackerCell, changed: Partial<TrackerCell>,
): SunVoxEventWrite | null {
  if (!source || source.line + row >= source.lines) return null;
  const effect = ['effTyp', 'eff', 'effTyp2', 'eff2'].some((k) => k in changed);
  return {
    pat: source.pattern, track: source.track, line: source.line + row,
    nn: 'note' in changed ? (cell.note === NOTE_OFF_CELL ? NOTE_OFF_SUNVOX : playerNoteByte(cell.note) ?? cell.note) : -1,
    vv: 'volume' in changed ? Math.min(SUNVOX_MAX_VELOCITY, Math.max(0, cell.volume)) : -1,
    mm: 'instrument' in changed ? cell.instrument : -1,
    ccee: effect ? ((cell.effTyp & 0xff) << 8) | (cell.eff & 0xff) : -1,
    xxyy: effect ? (((cell.effTyp2 ?? 0) & 0xff) << 8) | ((cell.eff2 ?? 0) & 0xff) : -1,
  };
}

const EVENT_FIELDS = ['note', 'instrument', 'volume', 'effTyp', 'eff', 'effTyp2', 'eff2'] as const;
type SunVoxFields = Partial<Pick<TrackerCell, (typeof EVENT_FIELDS)[number]>>;

/** The cells inside a SunVox pattern that an edit changed, each with only the fields that differ. */
function changedSunVoxCells(before: Pattern, after: Pattern) {
  return after.channels.flatMap((channel, c) => {
    const source = channel.channelMeta?.sunvoxSource;
    const old = before.channels[c];
    // A channel that was moved brings its own SunVox track along: its cells did not change.
    if (!source || old?.id !== channel.id) return [];
    return channel.rows.flatMap((cell, row) => {
      const was = old.rows[row];
      if (!was || was === cell || source.line + row >= source.lines) return [];
      const values: SunVoxFields = {};
      for (const field of EVENT_FIELDS) if ((was[field] ?? 0) !== (cell[field] ?? 0)) values[field] = cell[field] ?? 0;
      return Object.keys(values).length > 0 ? [{ source, channel: c, row, cell, values }] : [];
    });
  });
}

/** Every event a pattern edit (paste, transpose, insert row, undo ...) changes in the SunVox project. */
export function sunVoxEventWrites(before: Pattern, after: Pattern): SunVoxEventWrite[] {
  return changedSunVoxCells(before, after).flatMap(({ source, row, cell, values }) => sunVoxPatternEvent(source, row, cell, values) ?? []);
}

/** The other grid cells that show an event the edit changed: those of the pattern's clones. */
export function sunVoxLinkedEdits(
  patternIndex: number, before: Pattern, after: Pattern, patterns: readonly Pattern[],
): { pattern: number; row: number; channel: number; values: SunVoxFields }[] {
  const eventKey = (s: SunVoxSource, row: number) => `${s.data ?? s.pattern}:${s.track}:${s.line + row}`;
  // One value per event: an edit over two clones at once leaves the value written last, as it does in SunVox.
  const edited = new Map<string, SunVoxFields>();
  for (const { source, row, values } of changedSunVoxCells(before, after)) {
    const key = eventKey(source, row);
    edited.set(key, { ...edited.get(key), ...values });
  }
  if (edited.size === 0) return [];
  return patterns.flatMap((p, pattern) => (pattern === patternIndex ? after : p).channels.flatMap((channel, c) => {
    const source = channel.channelMeta?.sunvoxSource;
    if (!source) return [];
    return channel.rows.flatMap((cell, row) => {
      const values = source.line + row < source.lines ? edited.get(eventKey(source, row)) : undefined;
      const differs = values && EVENT_FIELDS.some((f) => values[f] !== undefined && values[f] !== (cell[f] ?? 0));
      return differs ? [{ pattern, row, channel: c, values }] : [];
    });
  }));
}
