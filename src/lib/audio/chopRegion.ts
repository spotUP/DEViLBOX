/**
 * Live chop core: rebuild what a Generate wrote from its Pattern.chopRegion record, find the rows
 * the owner changed by hand, and regenerate a beat range in place. Pure: patterns in, new patterns
 * out. Generate (breakPatternToTracker) and regenerate both build their cells through
 * `chopLaneCells`, so the same record and events give the same cells.
 */

import type { ChopRegion, Pattern, TrackerCell } from '../../types/tracker';
import { Lfsr } from '../../engine/uprough/hitPlacement';
import {
  generateChopPattern, chopEventsToCells, chopEventLanes, chopPatternFingerprint, chopEffects, chopSegmentInstrument, CHOP_ROWS_PER_PATTERN, TRACKER_SAMPLE_OFFSET,
  type ChopCell, type ChopCellOptions, type ChopEvent,
  FURNACE_SAMPLE_POS_HIGH, furnaceOffsetHigh, setOffsetEffect, offsetEffectCode, readEffectCommands,
} from './BreakPatternGenerator';

/** The record before it is stamped onto one pattern. */
export type ChopRegionCore = Omit<ChopRegion, 'index' | 'firstBar' | 'fingerprint'>;
export type ChopOverride = NonNullable<ChopRegion['barOverrides']>[number];
type ChopPattern = Pick<Pattern, 'channels' | 'chopRegion'>;

/** Rows per beat: the smallest range live chop regenerates. */
export const CHOP_ROWS_PER_BEAT = 4;

/** The cell options Generate used, rebuilt from the record. */
export function chopCellOptions(region: ChopRegionCore, lane = 0): ChopCellOptions {
  const instrument = region.sourceInstrumentId;
  const scale = region.furnaceScale;
  return {
    bars: region.options.bars,
    instrumentIds: region.instrumentIds,
    reverseInstrumentIds: new Map(region.reverseInstrumentIds),
    baseNote: region.baseNote,
    speed: region.speed,
    furnaceEffects: region.furnaceEffects,
    effectFormat: region.effectFormat,
    furnaceScale: scale && { ...scale, volMax: scale.volMax[lane] ?? scale.volMax[0] },
    sampleOffset: region.sampleOffset && {
      instrument, offsets: new Map(region.sampleOffset.offsets), sliceRows: region.sampleOffset.sliceRows,
      segments: region.sampleOffset.segments, effTyp: region.sampleOffset.effTyp,
    },
    // Stretch plays 9xx, which Furnace reads as groove speed: on a Furnace song stretch hits stay plain slice hits.
    stretchSource: region.furnaceEffects ? undefined : region.stretchSource && { instrument, ...region.stretchSource },
  };
}

/** Cells per lane (lane k writes channel `region.channels[k]`), `bars * 16` rows each. */
export function chopLaneCells(region: ChopRegionCore, events: readonly ChopEvent[]): ChopCell[][] {
  if (!region.options.splitChannels) return [chopEventsToCells(events, chopCellOptions(region))];
  const split = chopEventLanes(events, region.sliceSnapshot.slices, region.channels.length);
  return region.channels.map((_, lane) => chopEventsToCells(events.filter((_, i) => split.lanes[i] === lane), chopCellOptions(region, lane)));
}

/**
 * What the generator writes for this record, per lane: the stored options, and on every beat with
 * an override the rows of a generation under the merged options (the whole bar is generated, only
 * that beat is taken, so the same knob value always gives the same beat back).
 */
export function expectedChopCells(region: ChopRegionCore): ChopCell[][] {
  const { slices, sourceBars } = region.sliceSnapshot;
  const generate = (override: ChopOverride) => chopLaneCells(region,
    generateChopPattern(slices, sourceBars, { ...region.options, ...override, locked: region.lockedRows }));
  // An adopted region was typed: outside overridden beats the generator wrote nothing.
  const cells = region.adopted ? chopLaneCells(region, []) : generate({});
  const byOptions = new Map<string, ChopCell[][]>();
  for (const [beat, override] of Object.entries(region.barOverrides ?? {})) {
    const key = JSON.stringify(override);
    const other = byOptions.get(key) ?? generate(override);
    byOptions.set(key, other);
    const start = Number(beat) * CHOP_ROWS_PER_BEAT;
    other.forEach((lane, l) => {
      for (let row = start; row < start + CHOP_ROWS_PER_BEAT && row < lane.length; row++) cells[l][row] = lane[row];
    });
  }
  return cells;
}

function sameCell(a: TrackerCell | undefined, b: ChopCell): boolean {
  return a !== undefined && a.note === b.note && a.instrument === b.instrument && a.volume === b.volume
    && a.effTyp === b.effTyp && a.eff === b.eff && (a.effTyp2 ?? 0) === (b.effTyp2 ?? 0) && (a.eff2 ?? 0) === (b.eff2 ?? 0)
    && (a.effTyp3 ?? 0) === (b.effTyp3 ?? 0) && (a.eff3 ?? 0) === (b.eff3 ?? 0)
    && (a.effTyp4 ?? 0) === (b.effTyp4 ?? 0) && (a.eff4 ?? 0) === (b.eff4 ?? 0);
}

function writeCell(row: TrackerCell, cell: ChopCell): void {
  Object.assign(row, { ...cell, effTyp2: cell.effTyp2 ?? 0, eff2: cell.eff2 ?? 0 });
  // Column 3 is written only where a 92xx is or was: other rows keep their shape.
  if (cell.effTyp3 !== undefined || row.effTyp3 !== undefined) { row.effTyp3 = cell.effTyp3 ?? 0; row.eff3 = cell.eff3 ?? 0; }
  // Column 4 likewise, only where a chip-scaled Furnace pan is or was.
  if (cell.effTyp4 !== undefined || row.effTyp4 !== undefined) { row.effTyp4 = cell.effTyp4 ?? 0; row.eff4 = cell.eff4 ?? 0; }
}

/** Calls `visit` for every lane row of a pattern of the generation: its row in the generation and the cell there. */
function forEachLaneRow(
  pattern: ChopPattern, region: ChopRegion, lanes: number,
  visit: (row: number, lane: number, rows: TrackerCell[], at: number) => void,
): void {
  region.channels.slice(0, lanes).forEach((channel, lane) => {
    const rows = pattern.channels[channel]?.rows ?? [];
    for (let at = 0; at < CHOP_ROWS_PER_PATTERN; at++) visit(region.index * CHOP_ROWS_PER_PATTERN + at, lane, rows, at);
  });
}

/**
 * Rows of the generation (0 .. bars * 16) where a lane cell differs from what the generator writes
 * under the stored settings: retyped, deleted, slice stepped, effect added. Sorted, each row once.
 * Rows inserted or deleted by hand shift the rest, so those all read as edited.
 */
export function handEditedRows(patterns: readonly ChopPattern[], expected?: ChopCell[][]): number[] {
  const first = patterns.find((p) => p.chopRegion)?.chopRegion;
  if (!first) return [];
  const cells = expected ?? expectedChopCells(first);
  const edited = new Set<number>();
  for (const pattern of patterns) {
    if (!pattern.chopRegion) continue;
    forEachLaneRow(pattern, pattern.chopRegion, cells.length, (row, lane, rows, at) => {
      const want = cells[lane][row];
      if (want && !sameCell(rows[at], want)) edited.add(row);
    });
  }
  return [...edited].sort((a, b) => a - b);
}

/**
 * Rows every live edit keeps: hand-edited rows plus the rows locked in the slice lane. Rows Rotate or
 * Shuffle wrote differ from the generator too, but are not hand edits. Sorted, each once.
 */
export function keptChopRows(patterns: readonly ChopPattern[], expected?: ChopCell[][]): number[] {
  const region = patterns.find((p) => p.chopRegion)?.chopRegion;
  const moved = new Set(region?.movedRows ?? []);
  const edited = handEditedRows(patterns, expected).filter((row) => !moved.has(row));
  return [...new Set([...edited, ...(region?.lockedHits ?? [])])].sort((a, b) => a - b);
}

/**
 * Regenerate rows `fromRow` .. `toRow` (exclusive, generation rows) of one generation with `change`
 * merged into the options, on every lane of the region. The range widens to whole beats. Rows
 * outside it, other channels and kept rows (keptChopRows) stay byte-equal; `kept` lists the kept
 * rows inside the range. The override is stored per beat on every pattern's record, and the
 * fingerprint becomes the pattern as the generator would leave it (so hand edits still show).
 * `patterns` = every pattern of the generation; the result is new copies in the same order.
 */
export function regenerateChopBars<P extends ChopPattern>(
  patterns: readonly P[], fromRow: number, toRow: number, change: ChopOverride,
): { patterns: P[]; kept: number[] } {
  const region = patterns.find((p) => p.chopRegion)?.chopRegion;
  if (!region) throw new Error('Not a generated chop pattern');
  const old = expectedChopCells(region);
  const edited = new Set(keptChopRows(patterns, old));
  const beats = region.options.bars * 16 / CHOP_ROWS_PER_BEAT;
  const firstBeat = Math.max(0, Math.floor(fromRow / CHOP_ROWS_PER_BEAT));
  const endBeat = Math.min(beats, Math.ceil(toRow / CHOP_ROWS_PER_BEAT));
  const barOverrides = { ...region.barOverrides };
  for (let beat = firstBeat; beat < endBeat; beat++) barOverrides[beat] = { ...barOverrides[beat], ...change };
  const fresh = expectedChopCells({ ...region, barOverrides });
  const inRange = (row: number) => row >= firstBeat * CHOP_ROWS_PER_BEAT && row < endBeat * CHOP_ROWS_PER_BEAT;

  const out = patterns.map((pattern) => {
    const next = structuredClone(pattern);
    const record = next.chopRegion;
    if (!record) return next;
    const generated = structuredClone(next);
    forEachLaneRow(next, record, fresh.length, (row, lane, rows, at) => {
      const cell = fresh[lane][row];
      if (cell && rows[at] && inRange(row) && !edited.has(row)) writeCell(rows[at], cell);
    });
    forEachLaneRow(generated, record, fresh.length, (row, lane, rows, at) => {
      const cell = fresh[lane][row];
      if (cell && rows[at]) writeCell(rows[at], cell);
    });
    const movedRows = record.movedRows?.filter((row) => !inRange(row) || edited.has(row));
    next.chopRegion = { ...record, barOverrides: structuredClone(barOverrides), movedRows, fingerprint: chopPatternFingerprint(generated) };
    return next;
  });
  return { patterns: out, kept: [...edited].filter(inRange) };
}

/** How a hit plays its slice: the slice instrument, the slice's reverse instrument, or the source with 9xx = the slice offset. */
export type ChopHitMode = 'instrument' | 'reverse' | 'offset';


/**
 * The slice a cell plays under this record, or null when the cell is no slice hit (empty, note-off, another
 * instrument, a 9xx that is no slice start such as a time-stretch grain). Two slices with the same 9xx value
 * decode to the lower slice.
 */
export function chopCellSlice(region: ChopRegionCore, cell: TrackerCell): { slice: number; mode: ChopHitMode } | null {
  if (cell.note < 1 || cell.note > 96) return null;
  // First: in 9xx mode the record names the source as the slice instrument of every slice 9xx reaches;
  // a long break plays them from segment instruments, each 9xx relative to its own segment.
  const so = region.sampleOffset;
  if (so && (cell.instrument === region.sourceInstrumentId || so.segments?.some(([, id]) => id === cell.instrument))) {
    const high = offsetHigh(region);
    const effTyp = so.effTyp ?? TRACKER_SAMPLE_OFFSET;
    // A 91xx hit chopped before every hit wrote 92xx has no column 3: byte 2 reads as 0.
    const byte2 = cell.effTyp3 === FURNACE_SAMPLE_POS_HIGH ? cell.eff3 ?? 0 : 0;
    const hit = so.offsets.find(([slice, offset]) => cell.effTyp === offsetEffectCode(effTyp, offset) && (offset & 0xFF) === cell.eff
      && (!high || byte2 === offset >> 8) && chopOffsetInstrument(region, slice) === cell.instrument);
    return hit ? { slice: hit[0], mode: 'offset' } : null;
  }
  const forward = region.instrumentIds.indexOf(cell.instrument);
  if (forward >= 0) return { slice: forward, mode: 'instrument' };
  const reverse = region.reverseInstrumentIds.find(([, id]) => id === cell.instrument);
  if (reverse) return { slice: reverse[0], mode: 'reverse' };
  return null;
}

/**
 * Step a hit `delta` slices along (wrapping at both ends), in place, keeping how it plays when the new slice
 * can: a reverse hit takes the new slice's reverse instrument, a 9xx hit the new slice's offset. Otherwise it
 * plays the new slice instrument, and a 9xx hit's retrigger or delay moves back to the first effect column.
 * Note, volume and other effects stay. Returns false (cell untouched) when the cell is no slice hit.
 */
export function stepChopSlice(region: ChopRegionCore, cell: TrackerCell, delta: number): boolean {
  const hit = chopCellSlice(region, cell);
  const count = region.instrumentIds.length;
  if (!hit || count < 2) return false;
  const slice = (((hit.slice + delta) % count) + count) % count;
  const reversed = new Map(region.reverseInstrumentIds).get(slice);
  const offset = new Map(region.sampleOffset?.offsets).get(slice);
  if (hit.mode === 'reverse' && reversed !== undefined) cell.instrument = reversed;
  else if (hit.mode === 'offset' && offset !== undefined) { cell.instrument = chopOffsetInstrument(region, slice); setOffsetEffect(cell, cell.effTyp, offset, offsetHigh(region)); }
  else {
    cell.instrument = region.instrumentIds[slice];
    if (hit.mode === 'offset') column2ToColumn1(cell);
  }
  return true;
}

/** The instrument a slice's 9xx plays: its segment instrument, or the source when the break has no segments. */
function chopOffsetInstrument(region: ChopRegionCore, slice: number): number {
  return chopSegmentInstrument(region.sampleOffset?.segments, slice, region.sourceInstrumentId);
}

/** True when the record's 91xx hits carry 92xx in column 3 (furnaceOffsetHigh). */
function offsetHigh(region: ChopRegionCore): boolean {
  const so = region.sampleOffset;
  return !!so && furnaceOffsetHigh(so.effTyp ?? TRACKER_SAMPLE_OFFSET);
}

/** 9xx leaves column 1: the retrigger or delay that sat beside it in column 2 moves there, and its 92xx leaves column 3. */
function column2ToColumn1(cell: TrackerCell): void {
  cell.effTyp = cell.effTyp2 ?? 0;
  cell.eff = cell.eff2 ?? 0;
  cell.effTyp2 = 0;
  cell.eff2 = 0;
  if (cell.effTyp3 === FURNACE_SAMPLE_POS_HIGH) { cell.effTyp3 = 0; cell.eff3 = 0; }
}

/**
 * Turn a hit's reverse on or off, in place. On: the slice's reverse instrument (the record must
 * know it; create it first), a 9xx hit's column-2 effect moving to column 1. Off: the slice's 9xx
 * offset on the source when the record has one (column 1's effect moves to column 2), else its slice
 * instrument. Returns false (cell untouched) for no slice hit, a missing reverse instrument, or a
 * 9xx return with both effect columns in use.
 */
export function toggleChopReverse(region: ChopRegionCore, cell: TrackerCell): boolean {
  const hit = chopCellSlice(region, cell);
  if (!hit) return false;
  if (hit.mode !== 'reverse') {
    const reversed = new Map(region.reverseInstrumentIds).get(hit.slice);
    if (reversed === undefined) return false;
    cell.instrument = reversed;
    if (hit.mode === 'offset') column2ToColumn1(cell);
    return true;
  }
  // A 9xx record names the source as the instrument of every slice 9xx reaches; any other slice has its own.
  const own = region.instrumentIds[hit.slice];
  const offset = new Map(region.sampleOffset?.offsets).get(hit.slice);
  if (offset === undefined || (own !== undefined && own !== region.sourceInstrumentId)) {
    if (own === undefined) return false;
    cell.instrument = own;
    return true;
  }
  if ((cell.effTyp !== 0 && (cell.effTyp2 ?? 0) !== 0) || (offsetHigh(region) && (cell.effTyp3 ?? 0) !== 0)) return false;
  if (cell.effTyp !== 0) { cell.effTyp2 = cell.effTyp; cell.eff2 = cell.eff; }
  cell.instrument = chopOffsetInstrument(region, hit.slice);
  setOffsetEffect(cell, region.sampleOffset?.effTyp ?? TRACKER_SAMPLE_OFFSET, offset, offsetHigh(region));
  return true;
}

/**
 * Turn a hit's retrigger on or off, in place: the retrigger a generated roll plays (chopEffects of the
 * record's format at its speed), in column 1, or column 2 when column 1 holds 9xx or another effect
 * outside the retrigger's family (tracker Exx; Furnace 0Cxx / EDxx), as the generator writes it. A
 * delay in that column gives way, as in a generated roll. Returns false (cell untouched) when the cell is no slice hit.
 */
export function toggleChopRetrig(region: ChopRegionCore, cell: TrackerCell): boolean {
  if (!chopCellSlice(region, cell)) return false;
  const fx = chopEffects(region.furnaceEffects);
  const [effTyp, eff] = fx.retrig(region.speed);
  if (fx.isRetrig(cell.effTyp, cell.eff)) Object.assign(cell, { effTyp: 0, eff: 0 });
  else if (fx.isRetrig(cell.effTyp2, cell.eff2)) Object.assign(cell, { effTyp2: 0, eff2: 0 });
  else if (cell.effTyp === 0 || fx.sharesColumn(cell.effTyp)) Object.assign(cell, { effTyp, eff });
  else Object.assign(cell, { effTyp2: effTyp, eff2: eff });
  return true;
}

/** One step of a lane in the slice lane: the hit's slice (null on a row without a hit) and its lock. */
export interface ChopLaneStep { row: number; slice: number | null; locked: boolean }

/** The steps of lane `lane` for generation rows `fromRow` .. `toRow` (exclusive). */
export function chopLaneSteps(patterns: readonly ChopPattern[], fromRow: number, toRow: number, lane: number): ChopLaneStep[] {
  const steps: ChopLaneStep[] = [];
  for (const pattern of patterns) {
    const region = pattern.chopRegion;
    if (!region) continue;
    const locked = new Set(region.lockedHits ?? []);
    forEachLaneRow(pattern, region, lane + 1, (row, at, rows, index) => {
      if (at !== lane || row < fromRow || row >= toRow) return;
      const cell = rows[index];
      steps.push({ row, slice: cell ? chopCellSlice(region, cell)?.slice ?? null : null, locked: locked.has(row) });
    });
  }
  return steps.sort((a, b) => a.row - b.row);
}

/** `locked` with `row` added, or removed when it was there; sorted. */
export function toggleLockedHit(locked: readonly number[] | undefined, row: number): number[] {
  const set = new Set(locked ?? []);
  if (set.has(row)) set.delete(row); else set.add(row);
  return [...set].sort((a, b) => a - b);
}

/**
 * Reorder the free cells of every lane in rows `fromRow` .. `toRow` of one generation, in place
 * (`patterns` may be immer drafts). Kept rows (keptChopRows) stay. `order(cells)` returns the new
 * order of the free cells as indices into the list it gets.
 */
function reorderChopRange(
  patterns: readonly ChopPattern[], fromRow: number, toRow: number,
  pick: (cell: TrackerCell, region: ChopRegion) => boolean, order: (count: number) => number[],
): void {
  const region = patterns.find((p) => p.chopRegion)?.chopRegion;
  if (!region) return;
  const kept = new Set(keptChopRows(patterns));
  const moved = new Set(region.movedRows ?? []);
  region.channels.forEach((_, lane) => {
    const slots: { row: number; cell: TrackerCell }[] = [];
    for (const pattern of patterns) {
      if (!pattern.chopRegion) continue;
      forEachLaneRow(pattern, pattern.chopRegion, lane + 1, (row, at, rows, index) => {
        const cell = rows[index];
        if (at === lane && cell && row >= fromRow && row < toRow && !kept.has(row) && pick(cell, region)) slots.push({ row, cell });
      });
    }
    const before = slots.map(({ cell }) => ({ ...cell }));
    order(slots.length).forEach((from, to) => { Object.assign(slots[to].cell, before[from]); if (from !== to) moved.add(slots[to].row); });
  });
  const movedRows = [...moved].sort((a, b) => a - b);
  for (const pattern of patterns) if (pattern.chopRegion) pattern.chopRegion.movedRows = movedRows;
}

/** Move every free row of the range one step later (`delta` 1) or earlier (-1), wrapping inside the range. */
export function rotateChopRange(patterns: readonly ChopPattern[], fromRow: number, toRow: number, delta: 1 | -1): void {
  reorderChopRange(patterns, fromRow, toRow, () => true,
    (n) => Array.from({ length: n }, (_, to) => (to - delta + n) % n));
}

/** Shuffle the free hits of the range among the free hit rows (the rhythm stays), seeded: the same seed gives the same order. */
export function shuffleChopRange(patterns: readonly ChopPattern[], fromRow: number, toRow: number, seed: number): void {
  const rnd = new Lfsr(seed);
  reorderChopRange(patterns, fromRow, toRow, (cell, region) => chopCellSlice(region, cell) !== null, (n) => {
    const order = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.min(i, Math.floor(rnd.next() * (i + 1)));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  });
}

const isEmptyCell = (c: TrackerCell) => c.note === 0 && c.instrument === 0 && c.volume === 0
  && c.effTyp === 0 && c.eff === 0 && (c.effTyp2 ?? 0) === 0 && (c.eff2 ?? 0) === 0;

/**
 * Adopt as Chop: the record of a hand-typed break in `pattern`, so live chop works on it. `core` names
 * the lanes, slices and instruments (options.bars sets the rows, 16 per bar, from row 0). Every slice hit
 * the cells play becomes a locked event (slice, reverse, pitch, velocity, retrigger, delay), and every
 * non-empty lane row is a locked hit, so cells a chop hit cannot express (another instrument, a cut, a
 * note-off) are kept as typed. Cells are not touched. Null when the lanes hold no slice hit.
 */
export function adoptChopRegion(pattern: Pick<Pattern, 'channels'>, core: ChopRegionCore): ChopRegion | null {
  const region: ChopRegionCore = { ...core, adopted: true };
  const fx = chopEffects(region.furnaceEffects);
  const rowCount = region.options.bars * 16;
  const events: ChopEvent[] = [];
  const lockedHits = new Set<number>();
  region.channels.forEach((channel, lane) => {
    const cellOptions = chopCellOptions(region, lane);
    const rows = pattern.channels[channel]?.rows ?? [];
    for (let row = 0; row < rowCount && row < rows.length; row++) {
      const cell = rows[row];
      if (isEmptyCell(cell)) continue;
      lockedHits.add(row);
      const hit = chopCellSlice(region, cell);
      if (!hit) continue;
      const delay = (fx.delayTicks(cell.effTyp, cell.eff) || fx.delayTicks(cell.effTyp2, cell.eff2)) / region.speed;
      events.push({
        bar: Math.floor(row / 16), step: row % 16, slice: hit.slice, reverse: hit.mode === 'reverse',
        pitch: cell.note - region.baseNote,
        velocity: cell.volume >= 0x10 && cell.volume <= 0x50 ? (cell.volume - 0x10) / 64 : 1,
        retrig: fx.isRetrig(cell.effTyp, cell.eff) || fx.isRetrig(cell.effTyp2, cell.eff2),
        delay,
        // Gate, fade, sweep and pan the cell plays, so a regenerate writes them back.
        ...readEffectCommands(cell, delay, cellOptions),
      });
    }
  });
  if (events.length === 0) return null;
  return {
    ...region, index: 0, firstBar: 0,
    lockedRows: events,
    lockedHits: [...lockedHits].sort((a, b) => a - b),
    fingerprint: chopPatternFingerprint(pattern),
  };
}
