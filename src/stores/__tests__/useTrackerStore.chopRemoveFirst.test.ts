/**
 * Owner 2026-12-03: "i generated a pattern from it now and deleted the first empty position and it plays
 * silent". The song the old Generate left: empty default pattern 0 at position 0, the chop in pattern 1.
 * Removing position 0 must leave everything playback reads pointing at the chop.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useTrackerStore, createEmptyPattern } from '../useTrackerStore';
import { computeEffectiveSongOrder } from '@/lib/tracker/playbackOrder';
import { chopPatternFingerprint, findChopRegeneration } from '@/lib/audio/BreakPatternGenerator';
import type { ChopRegion } from '@/types/tracker';

function oldGenerateLayout(cursorPos: number): void {
  const s = useTrackerStore.getState();
  const channels = s.patterns[0].channels.length;
  const empty = createEmptyPattern(64, channels);
  const chop = createEmptyPattern(64, channels);
  chop.channels[0].rows[0] = { ...chop.channels[0].rows[0], note: 49, instrument: 2 };
  chop.chopRegion = { generation: 5, sourceInstrumentId: 1, index: 0, firstBar: 0, options: { bars: 4 } } as unknown as ChopRegion;
  chop.chopRegion.fingerprint = chopPatternFingerprint(chop);
  useTrackerStore.setState({ patterns: [empty, chop], patternOrder: [0, 1], currentPositionIndex: cursorPos, currentPatternIndex: cursorPos });
}

function expectPlaysTheChop(): void {
  const s = useTrackerStore.getState();
  expect(s.patternOrder).toEqual([1]);
  expect(s.currentPositionIndex).toBe(0);
  expect(s.currentPatternIndex).toBe(1);
  for (const looping of [false, true]) {
    const eff = computeEffectiveSongOrder(looping, s.patternOrder, s.currentPositionIndex);
    expect(eff.songPositions).toEqual([1]);
    expect(eff.songLength).toBe(1);
    if (looping) expect(eff.loopRange).toEqual({ start: 0, end: 0 });
    expect(s.patterns[eff.songPositions[0]].channels[0].rows[0].note).toBe(49);
  }
  // The chop region still resolves to its pattern, and a later Generate may still replace it.
  expect(findChopRegeneration(s.patterns, 1)).toEqual({ generation: 5, indices: [1], replaceable: true });
}

describe('removing the empty first position in front of a generated chop', () => {
  beforeEach(() => oldGenerateLayout(0));

  it('cursor on the removed position: playback walks the chop', () => {
    useTrackerStore.getState().removeFromOrder(0);
    expectPlaysTheChop();
  });

  it('cursor on the chop: playback walks the chop', () => {
    oldGenerateLayout(1);
    useTrackerStore.getState().removeFromOrder(0);
    expectPlaysTheChop();
  });
});
