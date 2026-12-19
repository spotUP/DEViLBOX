/**
 * SunVox patterns lie on a timeline: each has its own start line (x), length and track count, and patterns
 * may overlap. The tracker plays one pattern after another, so the timeline is cut at every pattern start
 * and each slice becomes one tracker pattern, holding the rows every active SunVox pattern has there.
 * Rows before line 0 exist in the file and are kept.
 */
import type { SunVoxNoteEvent, SunVoxPatternData } from '@/engine/sunvox/SunVoxEngine';
import type { TrackerCell } from '@/types';

const NOTE_OFF_SUNVOX = 128;
const NOTE_OFF_CELL = 97;

/** Where a channel's rows live in the SunVox project: row r is line `line + r` of `track`, up to `lines`. */
export interface SunVoxSource { pattern: number; track: number; line: number; lines: number }

export interface SunVoxSlice {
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
      length: end - start,
      names: active.flatMap((p) => (p?.patName ? [p.patName] : [])),
      channels: lanes.flatMap((lane, li) => Array.from({ length: lane.width }, (_, track) => {
        const p = active[li];
        if (!p || track >= p.tracks) return null;
        const line = start - p.x;
        return {
          source: { pattern: p.patIndex, track, line, lines: p.lines },
          events: p.notes[track].slice(line, line + end - start),
        };
      })),
    };
  });
}

/** SunVox notes the cell format has no value for: pitches above B-7, and the player commands (129 and up). */
export function sunVoxNoteFitsCell(note: number): boolean {
  return note < NOTE_OFF_CELL || note === NOTE_OFF_SUNVOX;
}

export function sunVoxEventToCell(ev: SunVoxNoteEvent, instrumentOfModule: ReadonlyMap<number, number>): TrackerCell {
  const ee = ev.ctl & 0xff;
  const cc = ev.ctl >> 8;
  return {
    note: ev.note === NOTE_OFF_SUNVOX ? NOTE_OFF_CELL : sunVoxNoteFitsCell(ev.note) ? ev.note : 0,
    instrument: instrumentOfModule.get(ev.module) ?? 0,
    volume: ev.vel === 0 ? 0 : Math.max(1, Math.round(ev.vel * 64 / 129)),
    effTyp: ee, eff: ee ? ev.ctlVal : 0,
    effTyp2: cc, eff2: cc ? ev.ctlVal : 0,
  };
}

/** How many events the grid cannot show in full; the SunVox player still plays them. */
export function countSunVoxEventsNotShown(
  patterns: readonly SunVoxPatternData[], instrumentOfModule: ReadonlyMap<number, number>,
): number {
  return patterns.flatMap((p) => p.notes.flat()).filter((ev) =>
    !sunVoxNoteFitsCell(ev.note)
    || (ev.module >= 0 && !instrumentOfModule.has(ev.module))
    || ev.ctlVal > (ev.ctl ? 0xff : 0)).length;
}

/**
 * The sv_set_pattern_event arguments for an edited cell, or null when the row lies outside the SunVox
 * pattern. Only the fields the edit changed are written; -1 leaves the project's own value alone.
 */
export function sunVoxPatternEvent(
  source: SunVoxSource | undefined, row: number, cell: TrackerCell, changed: Partial<TrackerCell>,
  moduleOfInstrument: (instrument: number) => number | undefined,
): { pat: number; track: number; line: number; nn: number; vv: number; mm: number; ccee: number; xxyy: number } | null {
  if (!source || source.line + row >= source.lines) return null;
  const effect = ['effTyp', 'eff', 'effTyp2', 'eff2'].some((k) => k in changed);
  const module = cell.instrument > 0 ? moduleOfInstrument(cell.instrument) : undefined;
  return {
    pat: source.pattern, track: source.track, line: source.line + row,
    nn: 'note' in changed ? (cell.note === NOTE_OFF_CELL ? NOTE_OFF_SUNVOX : cell.note) : -1,
    vv: 'volume' in changed ? Math.round(Math.min(64, Math.max(0, cell.volume)) * 129 / 64) : -1,
    mm: !('instrument' in changed) ? -1 : cell.instrument === 0 ? 0 : module === undefined ? -1 : module + 1,
    ccee: effect ? (cell.effTyp & 0xff) | ((cell.effTyp2 & 0xff) << 8) : -1,
    xxyy: effect ? (cell.effTyp ? cell.eff : cell.eff2) & 0xffff : -1,
  };
}
