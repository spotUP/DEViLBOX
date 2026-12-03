/**
 * Live chop core: rebuild what a Generate wrote from its Pattern.chopRegion record, find the rows
 * the owner changed by hand, and regenerate a beat range in place. Pure: patterns in, new patterns
 * out. Generate (breakPatternToTracker) and regenerate both build their cells through
 * `chopLaneCells`, so the same record and events give the same cells.
 */

import type { ChopRegion, Pattern, TrackerCell } from '../../types/tracker';
import {
  generateChopPattern, chopEventsToCells, chopEventLanes, chopPatternFingerprint, CHOP_ROWS_PER_PATTERN,
  type ChopCell, type ChopCellOptions, type ChopEvent,
} from './BreakPatternGenerator';

/** The record before it is stamped onto one pattern. */
export type ChopRegionCore = Omit<ChopRegion, 'index' | 'firstBar' | 'fingerprint'>;
export type ChopOverride = NonNullable<ChopRegion['barOverrides']>[number];
type ChopPattern = Pick<Pattern, 'channels' | 'chopRegion'>;

/** Rows per beat: the smallest range live chop regenerates. */
export const CHOP_ROWS_PER_BEAT = 4;

/** The cell options Generate used, rebuilt from the record. */
export function chopCellOptions(region: ChopRegionCore): ChopCellOptions {
  const instrument = region.sourceInstrumentId;
  return {
    bars: region.options.bars,
    instrumentIds: region.instrumentIds,
    reverseInstrumentIds: new Map(region.reverseInstrumentIds),
    baseNote: region.baseNote,
    speed: region.speed,
    sampleOffset: region.sampleOffset && {
      instrument, offsets: new Map(region.sampleOffset.offsets), sliceRows: region.sampleOffset.sliceRows,
    },
    stretchSource: region.stretchSource && { instrument, ...region.stretchSource },
  };
}

/** Cells per lane (lane k writes channel `region.channels[k]`), `bars * 16` rows each. */
export function chopLaneCells(region: ChopRegionCore, events: readonly ChopEvent[]): ChopCell[][] {
  const cellOptions = chopCellOptions(region);
  if (!region.options.splitChannels) return [chopEventsToCells(events, cellOptions)];
  const split = chopEventLanes(events, region.sliceSnapshot.slices, region.channels.length);
  return region.channels.map((_, lane) => chopEventsToCells(events.filter((_, i) => split.lanes[i] === lane), cellOptions));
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
  const cells = generate({});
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
    && a.effTyp === b.effTyp && a.eff === b.eff && (a.effTyp2 ?? 0) === (b.effTyp2 ?? 0) && (a.eff2 ?? 0) === (b.eff2 ?? 0);
}

function writeCell(row: TrackerCell, cell: ChopCell): void {
  Object.assign(row, { ...cell, effTyp2: cell.effTyp2 ?? 0, eff2: cell.eff2 ?? 0 });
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
 * Regenerate rows `fromRow` .. `toRow` (exclusive, generation rows) of one generation with `change`
 * merged into the options, on every lane of the region. The range widens to whole beats. Rows
 * outside it, other channels and hand-edited rows stay byte-equal; `kept` lists the hand-edited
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
  const edited = new Set(handEditedRows(patterns, old));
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
    next.chopRegion = { ...record, barOverrides: structuredClone(barOverrides), fingerprint: chopPatternFingerprint(generated) };
    return next;
  });
  return { patterns: out, kept: [...edited].filter(inRange) };
}

/** How a hit plays its slice: the slice instrument, the slice's reverse instrument, or the source with 9xx = the slice offset. */
export type ChopHitMode = 'instrument' | 'reverse' | 'offset';

const EFFECT_SAMPLE_OFFSET = 0x09;

/**
 * The slice a cell plays under this record, or null when the cell is no slice hit (empty, note-off, another
 * instrument, a 9xx that is no slice start such as a time-stretch grain). Two slices with the same 9xx value
 * decode to the lower slice.
 */
export function chopCellSlice(region: ChopRegionCore, cell: TrackerCell): { slice: number; mode: ChopHitMode } | null {
  if (cell.note < 1 || cell.note > 96) return null;
  const forward = region.instrumentIds.indexOf(cell.instrument);
  if (forward >= 0) return { slice: forward, mode: 'instrument' };
  const reverse = region.reverseInstrumentIds.find(([, id]) => id === cell.instrument);
  if (reverse) return { slice: reverse[0], mode: 'reverse' };
  if (cell.instrument === region.sourceInstrumentId && cell.effTyp === EFFECT_SAMPLE_OFFSET) {
    const hit = region.sampleOffset?.offsets.find(([, offset]) => offset === cell.eff);
    if (hit) return { slice: hit[0], mode: 'offset' };
  }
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
  else if (hit.mode === 'offset' && offset !== undefined) cell.eff = offset;
  else {
    cell.instrument = region.instrumentIds[slice];
    if (hit.mode === 'offset') {
      cell.effTyp = cell.effTyp2 ?? 0;
      cell.eff = cell.eff2 ?? 0;
      cell.effTyp2 = 0;
      cell.eff2 = 0;
    }
  }
  return true;
}
