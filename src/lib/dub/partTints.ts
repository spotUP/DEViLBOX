/**
 * Pattern-grid tints for Auto Dub: which detected part (kick, skank, bass, ...)
 * each note belongs to, so the owner can see where Auto Dub aims its moves.
 * Reads songParts' own regrouping of analyzeSong; no detection here.
 */
import type { Pattern } from '@typedefs/tracker';
import type { InstrumentConfig } from '@typedefs/instrument';
import { songPartsOf, type SongParts } from '@/bridge/analysis/songParts';
import { DUB_PART_PALETTE, dubEchoIndex, dubPartIndex } from '@/constants/dubPartColors';

/** Pattern index -> flat [row, channel, lengthRows, DUB_PART_PALETTE index, ...] (cheap to post to the render worker). */
export type PartTints = Record<number, number[]>;

const _tints = new WeakMap<SongParts, PartTints>();

/**
 * Fold part notes (keyed by order position) onto pattern indices.
 * shortcut: a pattern played at several positions takes the first position's verdict;
 * verdicts are per instrument:channel so repeats almost always agree. Upgrade to
 * per-position tints if a song shows a pattern whose parts differ between plays.
 */
export function partTintsByPattern(parts: SongParts, order: readonly number[]): PartTints {
  const cached = _tints.get(parts);
  if (cached) return cached;
  const out: PartTints = {};
  const seen = new Set<string>();
  for (const part of parts.parts.values()) {
    const color = dubPartIndex(part.kind);
    if (color < 0) continue;
    for (const n of part.notes) {
      const pat = order[n.position];
      if (pat === undefined || pat < 0) continue;
      const key = `${pat}:${n.row}:${n.channel}`;
      if (seen.has(key)) continue;
      seen.add(key);
      (out[pat] ??= []).push(n.row, n.channel, Math.max(1, n.lengthRows), n.echoOf === undefined ? color : dubEchoIndex(color));
    }
  }
  _tints.set(parts, out);
  return out;
}

/**
 * Colour of the part holding `channel` at `row` in one pattern's tints, else the channel's
 * first part in that pattern; undefined when no part sits on the lane there.
 */
export function partColorAt(tints: readonly number[] | undefined, channel: number, row: number): string | undefined {
  if (!tints) return undefined;
  let first: number | undefined;
  let hit: number | undefined;
  for (let k = 0; k < tints.length; k += 4) {
    if (tints[k + 1] !== channel) continue;
    first ??= tints[k + 3];
    if (tints[k] <= row && row < tints[k] + tints[k + 2]) hit = tints[k + 3];
  }
  const index = hit ?? first;
  return index === undefined ? undefined : DUB_PART_PALETTE[index];
}

/** Tints for the loaded song; analyzeSong caches by patterns + order, so repeat calls are cheap. */
export function songPartTints(patterns: Pattern[], order: number[], instruments: readonly InstrumentConfig[]): PartTints {
  if (patterns.length === 0) return {};
  const map = new Map<number, InstrumentConfig>();
  for (const inst of instruments) if (inst && typeof inst.id === 'number') map.set(inst.id, inst);
  return partTintsByPattern(songPartsOf(patterns, order, map), order);
}
