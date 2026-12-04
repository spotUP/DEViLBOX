/**
 * Live chop helpers for the pattern editor strip (useChopRange): which patterns form the generation
 * under the cursor, which generation rows the selection covers, what the knobs show there, and
 * which slice instruments a change needs that the first Generate did not make. Pure.
 */

import type { ChopRegion, Pattern } from '../../types/tracker';
import { generateChopPattern, CHOP_ROWS_PER_PATTERN, type ChopEvent, type ChopOptions } from './BreakPatternGenerator';
import { CHOP_ROWS_PER_BEAT, type ChopOverride } from './chopRegion';

type ChopPattern = Pick<Pattern, 'chopRegion'>;

/** Song pattern indices of the generation `patterns[patternIndex]` belongs to, in generation order; [] when none. */
export function chopGenerationIndices(patterns: readonly ChopPattern[], patternIndex: number): number[] {
  const generation = patterns[patternIndex]?.chopRegion?.generation;
  if (generation === undefined) return [];
  return patterns.map((p, i) => (p.chopRegion?.generation === generation ? i : -1)).filter((i) => i >= 0)
    .sort((a, b) => patterns[a].chopRegion!.index - patterns[b].chopRegion!.index);
}

/** Generation rows (end exclusive) the selection covers, widened to whole beats; no selection = the whole region. */
export function chopRangeRows(
  region: ChopRegion, selection: { startRow: number; endRow: number } | null,
): { fromRow: number; toRow: number } {
  const total = region.options.bars * 16;
  if (!selection) return { fromRow: 0, toRow: total };
  const base = region.index * CHOP_ROWS_PER_PATTERN;
  const first = base + Math.min(selection.startRow, selection.endRow);
  const last = base + Math.max(selection.startRow, selection.endRow);
  const fromRow = Math.min(total - CHOP_ROWS_PER_BEAT, Math.floor(first / CHOP_ROWS_PER_BEAT) * CHOP_ROWS_PER_BEAT);
  const toRow = Math.min(total, Math.max(fromRow + CHOP_ROWS_PER_BEAT, Math.ceil((last + 1) / CHOP_ROWS_PER_BEAT) * CHOP_ROWS_PER_BEAT));
  return { fromRow: Math.max(0, fromRow), toRow };
}

/** Plain-text range for the strip: "Whole region" or "Beats 9 to 16" (1-based). */
export function chopRangeLabel(region: ChopRegion, fromRow: number, toRow: number): string {
  if (fromRow === 0 && toRow >= region.options.bars * 16) return 'Whole region';
  const first = fromRow / CHOP_ROWS_PER_BEAT + 1;
  const last = toRow / CHOP_ROWS_PER_BEAT;
  return first === last ? `Beat ${first}` : `Beats ${first} to ${last}`;
}

/** The options the range's first beat plays under (the knobs show these). */
export function chopRangeSettings(region: ChopRegion, fromRow: number): ChopOptions {
  return { ...region.options, ...region.barOverrides?.[Math.floor(fromRow / CHOP_ROWS_PER_BEAT)] };
}

/**
 * Slices whose hits in the range would need an instrument the record does not have once `change`
 * is applied: reversed hits without a reversed slice instrument, and (sample offset mode) pitch-drop
 * slides on a slice that plays the source with 9xx. Same per-beat generation as expectedChopCells.
 */
export function missingChopInstruments(
  region: ChopRegion, fromRow: number, toRow: number, change: ChopOverride,
): { reverse: number[]; forward: number[] } {
  const { slices, sourceBars } = region.sliceSnapshot;
  const byOptions = new Map<string, ChopEvent[]>();
  const hasReverse = new Set(region.reverseInstrumentIds.map(([slice]) => slice));
  const reverse = new Set<number>();
  const forward = new Set<number>();
  for (let beat = Math.floor(fromRow / CHOP_ROWS_PER_BEAT); beat * CHOP_ROWS_PER_BEAT < toRow; beat++) {
    const override = { ...region.barOverrides?.[beat], ...change };
    const key = JSON.stringify(override);
    const events = byOptions.get(key) ?? generateChopPattern(slices, sourceBars, { ...region.options, ...override, locked: region.lockedRows });
    byOptions.set(key, events);
    for (const e of events) {
      if (Math.floor((e.bar * 16 + e.step) / CHOP_ROWS_PER_BEAT) !== beat) continue;
      if (e.reverse && !hasReverse.has(e.slice)) reverse.add(e.slice);
      if (region.sampleOffset && e.slide !== undefined && region.instrumentIds[e.slice] === region.sourceInstrumentId) forward.add(e.slice);
    }
  }
  return { reverse: [...reverse].sort((a, b) => a - b), forward: [...forward].sort((a, b) => a - b) };
}

/** Copies of the patterns whose records know the new instruments (slice -> id), so their hits use them. */
export function withChopInstruments<P extends ChopPattern>(
  patterns: readonly P[], reverse: ReadonlyMap<number, number>, forward: ReadonlyMap<number, number>,
): P[] {
  if (reverse.size === 0 && forward.size === 0) return [...patterns];
  return patterns.map((p) => (p.chopRegion ? {
    ...p,
    chopRegion: {
      ...p.chopRegion,
      instrumentIds: p.chopRegion.instrumentIds.map((id, slice) => forward.get(slice) ?? id),
      reverseInstrumentIds: [...p.chopRegion.reverseInstrumentIds.filter(([slice]) => !reverse.has(slice)), ...reverse],
    },
  } : p));
}

/** What Adopt as Chop reads from an instrument: a slice instrument names its break, a break holds slices. */
export interface AdoptInstrument { id: number; sample?: { sourceInstrumentId?: number; slices?: readonly unknown[] } }

/**
 * The sliced break the hand-typed notes of `channels` play (rows `fromRow` .. `toRow`, exclusive): its
 * slice instruments, or the break itself with 9xx. The break most notes play wins; `channels` keeps the
 * lanes that hold its notes (at most three, kick / snare / hats). `reason` says why Adopt cannot run.
 * `offsetCode` is the song format's sample offset effect (sampleOffsetCode: 09xx, or Furnace 90xx / 91xx).
 */
export function adoptChopSource(
  pattern: Pick<Pattern, 'channels'>, channels: readonly number[], fromRow: number, toRow: number,
  instruments: readonly AdoptInstrument[], offsetCode = 0x09,
): { sourceId: number; channels: number[] } | { reason: string } {
  if (toRow - fromRow < CHOP_ROWS_PER_BEAT) return { reason: 'Select at least one beat (4 rows)' };
  const byId = new Map(instruments.map((inst) => [inst.id, inst]));
  const notes = new Map<number, number>();
  const lanes = new Map<number, Set<number>>();
  for (const channel of channels) {
    for (const cell of pattern.channels[channel]?.rows.slice(fromRow, toRow) ?? []) {
      if (cell.note < 1 || cell.note > 96) continue;
      const inst = byId.get(cell.instrument);
      const source = inst?.sample?.sourceInstrumentId
        ?? (inst?.sample?.slices?.length && cell.effTyp === offsetCode ? inst.id : undefined);
      if (source === undefined || !byId.get(source)?.sample?.slices?.length) continue;
      notes.set(source, (notes.get(source) ?? 0) + 1);
      lanes.set(source, (lanes.get(source) ?? new Set()).add(channel));
    }
  }
  const best = [...notes].sort((a, b) => b[1] - a[1])[0];
  if (!best) return { reason: 'No slice instrument notes in the selection' };
  const used = [...lanes.get(best[0])!].sort((a, b) => a - b);
  if (used.length > 3) return { reason: 'Slice notes on more than three channels' };
  return { sourceId: best[0], channels: used };
}
