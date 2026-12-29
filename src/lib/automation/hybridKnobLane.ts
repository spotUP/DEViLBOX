/**
 * An automation lane of an Amiga Hybrid song is not stored: it is a view of the commands Set a Knob (0x10) and Slide a Knob
 * (0x11) in the cells of one track. laneFromCells draws them, cellsFromLane writes a drawn lane back.
 *
 * What a command does comes from the player, amiga-hybrid/core/hy_core.s: `tick` plays the cell on tick 0 of its row and then runs
 * the command on every tick. cmd_set writes once, on the tick the cell plays: tick 0, or that of a Note Delay. cmd_slide_param adds its signed byte on every tick, tick 0 included, and
 * store_param stops at 0 and at the limit of the knob. An instrument number loads the whole patch again, before the command.
 *
 * Plan: thoughts/shared/plans/2026-12-27-automation-lanes-as-effect-commands.md
 */
import type { TrackerCell } from '@/types';
import { interpolateAutomationValue, type AutomationCurve, type AutomationPoint } from '@/types/automation';
import type { HybridParam } from '@/engine/amigahybrid/amigaHybridParams';
import { HYBRID_MAX_COLUMNS, HYBRID_SET_PARAMETER, HYBRID_SLIDE_PARAMETER, hybridClearedColumn, hybridColumnBytes, hybridColumnFields, hybridFreeColumn } from '@/engine/amigahybrid/amigaHybridCommands';

/** The lane of a knob of the patch is named this plus the key of the knob. */
export const HYBRID_LANE = 'amigaHybrid.';

const NOTE_DELAY = 0x09; // the cell plays on the tick of the second byte
const SET_SPEED = 0x0d;

export interface HybridKnob {
  /** The first byte of the command: 0x00 to 0x2F a byte of the patch, 0x80 to 0x9F a byte of the song's effects. */
  parameter: number;
  /** The limit the player holds the knob to. */
  max: number;
  /** The byte counts from -128 to 127, and the middle of the lane is 0. The player slides it as 0 to 255, so a slope is written as Sets. */
  signed?: boolean;
  /** The value when the first row begins: where the row before left the knob. */
  start: number;
  /** The ticks of each row, see hybridRowTicks. */
  ticks: readonly number[];
  /** The value in the patch of an instrument (1 = the first); left out for a knob of the song's effects, which no cell loads again. */
  reload?: (instrument: number) => number | undefined;
}

/** A point that was drawn has none of the extra fields. A point that was read back and then moved must lose them. */
export interface HybridLanePoint extends AutomationPoint {
  /** set (or left out): a Set on this row. slide: a single Slide, `value` is where it ends. none: the knob is here by itself. */
  command?: 'set' | 'slide' | 'none';
  /** The second byte of the command where `value` does not give it: a Slide, or a Set above the limit. */
  p2?: number;
}

export interface HybridLane extends Pick<AutomationCurve, 'mode' | 'interpolation'> {
  points: HybridLanePoint[];
}

interface KnobCommand { command: number; p2: number; /** The effect column it was read from. */ column?: number }

const signed = (byte: number): number => (byte > 127 ? byte - 256 : byte);
const held = (value: number, max: number): number => Math.max(0, Math.min(max, value));

/** The part of a HybridKnob that its place in the patch gives. */
export const hybridKnobLimits = (def: HybridParam): Pick<HybridKnob, 'parameter' | 'max' | 'signed'> =>
  (def.min < 0 ? { parameter: def.offset, max: 255, signed: true } : { parameter: def.offset, max: def.max });

/** The value of a byte in the lane, 0 to 1. */
export const hybridLaneValue = (byte: number, knob: Pick<HybridKnob, 'max' | 'signed'>): number =>
  (knob.signed ? (signed(byte) + 128) / 255 : byte / (knob.max || 1));

/** The byte of a value in the lane. */
const laneByte = (value: number, knob: Pick<HybridKnob, 'max' | 'signed'>): number =>
  (knob.signed ? (held(Math.round(value * 255), 255) - 128) & 0xff : held(Math.round(value * knob.max), knob.max));

/** Ticks of each row. `rows` holds the cells of all tracks, `speed` counts until a Set Speed; the last track with one wins. */
export function hybridRowTicks(rows: readonly (readonly TrackerCell[])[], speed: number): number[] {
  return rows.map((row) => {
    for (const cell of row) {
      for (let column = 0; column < HYBRID_MAX_COLUMNS; column++) {
        const [command, , p2] = hybridColumnBytes(cell, column);
        if (command === SET_SPEED && p2) speed = p2;
      }
    }
    return speed;
  });
}

/**
 * The Set or Slide of this knob in the cell, whichever effect column holds it.
 * shortcut: the first one only. The player runs every command of a cell, so two commands of one knob typed into one cell
 * read as one here; upgrade when the lane must show typed doubles.
 */
function knobCommand(cell: TrackerCell, knob: HybridKnob): KnobCommand | null {
  for (let column = 0; column < HYBRID_MAX_COLUMNS; column++) {
    const [command, p1, p2] = hybridColumnBytes(cell, column);
    if ((command === HYBRID_SET_PARAMETER || command === HYBRID_SLIDE_PARAMETER) && p1 === knob.parameter) return { command, p2, column };
  }
  return null;
}

/** The tick on which the cell plays (play_tick in hy_core.s). */
const playTick = (cell: TrackerCell): number => (cell.effTyp === NOTE_DELAY ? cell.eff2 ?? 0 : 0);

/** The value of the knob after tick `tick` played the cell, before the command of the row runs. */
function afterCell(value: number, cell: TrackerCell, knob: HybridKnob, tick: number): number {
  return (cell.instrument && tick === playTick(cell) ? knob.reload?.(cell.instrument) : undefined) ?? value;
}

/** The value of the knob after each tick of one row that begins at `value`. */
function playRow(value: number, cell: TrackerCell, knob: HybridKnob, ticks: number): number[] {
  const own = knobCommand(cell, knob);
  return Array.from({ length: ticks }, (_, tick) => {
    value = afterCell(value, cell, knob, tick);
    if (own?.command === HYBRID_SET_PARAMETER && tick === playTick(cell)) value = held(own.p2, knob.max);
    if (own?.command === HYBRID_SLIDE_PARAMETER) value = held(value + signed(own.p2), knob.max);
    return value;
  });
}

/**
 * The value of the knob after each tick of each row, as the player makes it.
 * shortcut: one track only, so a knob of the song's effects that two tracks move is wrong here; pass all tracks when such lanes exist.
 */
export function hybridKnobTicks(cells: readonly TrackerCell[], knob: HybridKnob): number[][] {
  let value = knob.start;
  return cells.map((cell, row) => {
    const values = playRow(value, cell, knob, knob.ticks[row]);
    value = values[values.length - 1] ?? value;
    return values;
  });
}

/**
 * What a straight line writes on a row that begins at `now`; `at` is the line there, `perRow` its slope. Each Slide aims at the line
 * where the row ends, so the rounding of one row is made good by the next. A Set where a Slide is too coarse, or the knob is far off
 * (the instrument was loaded again, or the rows before were taken).
 */
function lineCommand(at: number, perRow: number, now: number, ticks: number): KnobCommand | null {
  const slope = Math.abs(perRow);
  if (slope < ticks || Math.abs(at - now) > slope + ticks) {
    const p2 = Math.round(at);
    return p2 === now ? null : { command: HYBRID_SET_PARAMETER, p2 };
  }
  const step = Math.max(-128, Math.min(127, Math.round((at + perRow - now) / ticks)));
  return step ? { command: HYBRID_SLIDE_PARAMETER, p2: step & 0xff } : null;
}

const byteOf = (point: AutomationPoint, knob: HybridKnob): number => laneByte(point.value, knob);

/** The command that `row` needs between point `p` and the next one, `q`. */
function segmentCommand(lane: HybridLane, p: HybridLanePoint, q: HybridLanePoint | undefined, row: number, now: number, knob: HybridKnob): KnobCommand | null {
  const from = byteOf(p, knob), ticks = knob.ticks[row];
  if (!q || lane.mode === 'steps') return lineCommand(from, 0, now, ticks);
  const at = (r: number): number => interpolateAutomationValue([p, q], r, lane.interpolation, lane.mode) ?? p.value;
  const slope = (q.value - p.value) / (q.row - p.row);
  let straight = true;
  for (let r = Math.floor(p.row) + 1; straight && r < q.row; r++) straight = Math.abs(at(r) - (p.value + slope * (r - p.row))) < 1e-6;
  if (!straight || (knob.signed && byteOf(p, knob) !== byteOf(q, knob))) return { command: HYBRID_SET_PARAMETER, p2: laneByte(at(row), knob) };
  const perRow = (byteOf(q, knob) - from) / (q.row - p.row);
  return lineCommand(from + perRow * (row - p.row), perRow, now, ticks);
}

/**
 * Write a lane into the cells of its track: a straight line as Slides (or Sets where it moves less than one step per tick), every other
 * shape as one Set per row. The Set and Slide commands of this knob that were there go, every other command stays. `refused` are the
 * rows that need a command but have no room: all four effect columns of the cell are taken (the marks count as one). The next free row brings the knob back.
 * A Slide that was not drawn stays a Slide only while it ends on the value the lane shows: the lane is what plays.
 */
export function cellsFromLane(lane: HybridLane, knob: HybridKnob, cells: readonly TrackerCell[]): { cells: TrackerCell[]; refused: number[] } {
  const points = [...lane.points].sort((a, b) => a.row - b.row);
  const refused: number[] = [];
  let now = knob.start, next = 0;
  const written = cells.map((stored, row) => {
    const own = knobCommand(stored, knob);
    let cell: TrackerCell = own ? { ...stored, ...hybridClearedColumn(own.column ?? 0) } : stored;
    while (next < points.length && points[next].row <= row) next++;
    const p = points[next - 1];
    // The first effect column that is empty; the accent and slide marks keep one for themselves. null: no room.
    const place = (wanted: KnobCommand | null): TrackerCell | null => {
      const fields = wanted && hybridColumnFields(hybridFreeColumn(cell));
      return !wanted ? cell : fields ? { ...cell, [fields[0]]: wanted.command, [fields[1]]: knob.parameter, [fields[2]]: wanted.p2 } : null;
    };
    let wanted: KnobCommand | null = null;
    if (p?.row === row) {
      if (p.command === 'slide' || p.command === 'none') {
        // A Slide or a still row stays as it was while it still ends on the value of its point. After rows that were drawn
        // anew it would go on from another value, so the point is set there and the rows after it play as before.
        wanted = p.command === 'slide' ? { command: HYBRID_SLIDE_PARAMETER, p2: p.p2 ?? 0 } : null;
        // The value of a Slide is where the row ends, of a still row where it begins: a Note Delay may load the instrument again
        // later in the row, and a Set there would play on that same tick and undo the load.
        const kept = place(wanted);
        const loadsLater = p.command === 'none' && playTick(cell) > 0 && !!cell.instrument && !!knob.reload;
        if (kept && !loadsLater && playRow(now, kept, knob, knob.ticks[row]).at(p.command === 'slide' ? -1 : 0) !== byteOf(p, knob)) wanted = { command: HYBRID_SET_PARAMETER, p2: byteOf(p, knob) };
      } else wanted = { command: HYBRID_SET_PARAMETER, p2: p.p2 ?? byteOf(p, knob) };
    } else if (p) wanted = segmentCommand(lane, p, points[next], row, afterCell(now, cell, knob, 0), knob);
    const placed = place(wanted);
    if (placed) cell = placed; else refused.push(row);
    now = playRow(now, cell, knob, knob.ticks[row]).at(-1) ?? now;
    return cell;
  });
  return { cells: written, refused };
}

/**
 * The lane that the commands of a track make. A run of commands is one straight line only where cellsFromLane writes exactly that
 * run for it; every other command is a point of its own. So writing the lane back gives the same cells.
 */
export function laneFromCells(cells: readonly TrackerCell[], knob: HybridKnob): HybridLane {
  const played = hybridKnobTicks(cells, knob);
  const commands = cells.map((cell) => knobCommand(cell, knob));
  const begin = (row: number): number => (row ? played[row - 1].at(-1) ?? knob.start : knob.start);
  const points: HybridLanePoint[] = [];
  const value = (byte: number): number => hybridLaneValue(byte, knob);

  /** A knob that stands still up to `point` gets a point on the row before it, so the lane does not draw a ramp there. */
  const add = (point: HybridLanePoint): void => {
    const last = points.at(-1), before = Math.ceil(point.row) - 1;
    if (last && before > last.row && last.value !== point.value) points.push({ row: before, value: last.value, command: 'none' });
    points.push(point);
  };
  const setPoint = (row: number): HybridLanePoint => {
    const { p2 } = commands[row]!;
    return { row, value: value(held(p2, knob.max)), command: 'set', ...(p2 > knob.max ? { p2 } : {}) };
  };
  const isLine = (a: number, b: number): boolean => {
    const from = held(commands[a]!.p2, knob.max), perRow = (held(commands[b]!.p2, knob.max) - from) / (b - a);
    if (knob.signed && perRow) return false;
    for (let row = a + 1; row < b; row++) {
      const want = lineCommand(from + perRow * (row - a), perRow, afterCell(begin(row), cells[row], knob, 0), knob.ticks[row]);
      if (want?.command !== commands[row]?.command || want?.p2 !== commands[row]?.p2) return false;
    }
    return true;
  };

  const sets = commands.flatMap((c, row) => (c?.command === HYBRID_SET_PARAMETER ? [row] : []));
  let row = commands.findIndex((c) => c !== null);
  if (row < 0) row = cells.length;
  for (; row < cells.length; row++) {
    const own = commands[row];
    if (own?.command === HYBRID_SLIDE_PARAMETER) add({ row, value: value(played[row].at(-1) ?? begin(row)), command: 'slide', p2: own.p2 });
    else if (own) {
      add(setPoint(row));
      for (let i = sets.length - 1; i >= 0 && sets[i] > row + 1; i--) {
        if (!isLine(row, sets[i])) continue;
        row = sets[i];
        points.push(setPoint(row));
        i = sets.length; // on from the end of this line
      }
    } else {
      const tick = played[row].findIndex((v) => v !== begin(row));
      if (tick >= 0) add({ row: row + tick / knob.ticks[row], value: value(played[row][tick]), command: 'none' });
    }
  }
  return { points, mode: 'curve', interpolation: 'linear' };
}
