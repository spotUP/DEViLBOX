/**
 * Auto DJ clip guard: while Auto DJ runs, a deck whose meter reaches the red
 * zone gets its trim pulled down in small steps until it leaves the red.
 *
 * Invariant: while Auto DJ is enabled, no playing deck's meter (the same
 * post-limiter Tone.Meter level the mixer VU shows) stays at or above the
 * red threshold; the guard only ever LOWERS the trim (never above the level
 * the owner or the load set), in CLIP_GUARD_STEP_DB steps per Auto DJ poll,
 * and each step is ramped by DeckEngine.setTrimGain. A new load resets the
 * trim (DJPipeline), so the cut lasts for that track only.
 */
import type { DeckId } from '../DeckEngine';
import { getDJEngineIfActive } from '../DJEngine';
import { setDeckTrimGain } from '../DJActions';
import { useDJStore } from '@/stores/useDJStore';

/** The mixer VU meter (MixerVUMeter.tsx): segments over a 60 dB range, red from this segment index. */
export const VU_SEGMENTS = 14;
export const VU_RANGE_DB = 60;
export const VU_RED_FROM_SEGMENT = 12;
/** The meter level that lights the first red segment (segments round to nearest): about -6.4 dBFS. */
export const DECK_METER_RED_DB = -VU_RANGE_DB + (VU_RANGE_DB * (VU_RED_FROM_SEGMENT + 0.5)) / VU_SEGMENTS;

export const CLIP_GUARD_STEP_DB = 0.5;
/** The trim knob's floor (useDJStore / DJActions clamp). */
export const CLIP_GUARD_MIN_TRIM_DB = -12;

/** The trim the guard sets for a deck at `levelDb` with trim `trimDb`, or null when it leaves the deck alone. */
export function clipGuardTrim(levelDb: number, trimDb: number): number | null {
  if (!(levelDb >= DECK_METER_RED_DB) || trimDb <= CLIP_GUARD_MIN_TRIM_DB) return null;
  return Math.max(CLIP_GUARD_MIN_TRIM_DB, trimDb - CLIP_GUARD_STEP_DB);
}

/** One guard pass over the playing decks, through the trim knob's own setter. Called from the Auto DJ poll only. */
export function guardDeckLevels(): void {
  const engine = getDJEngineIfActive();
  if (!engine) return;
  const decks = useDJStore.getState().decks;
  for (const id of ['A', 'B', 'C'] as DeckId[]) {
    if (!decks[id].isPlaying) continue;
    let level: number;
    try { level = engine.getDeck(id).getLevel(); } catch { continue; }
    // shortcut: reads the store trim, which DJActions batches per animation frame; in a hidden tab it lags a step.
    const next = clipGuardTrim(level, decks[id].trimGain);
    if (next !== null) setDeckTrimGain(id, next);
  }
}
