/**
 * Owner report 2026-11-28 (live gig): "auto dj doesnt adjust volume when it
 * hits red for a deck". The Auto DJ poll's guard lowers a red deck's trim
 * through the trim knob's own setter, in steps, never raises it, and leaves a
 * deck under the red alone.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const levels: Record<string, number> = { A: -20, B: -20, C: -60 };
const engineTrims: Record<string, number[]> = { A: [], B: [], C: [] };
const fakeEngine = {
  getDeck: (id: string) => ({
    getLevel: () => levels[id],
    setTrimGain: (db: number) => { engineTrims[id].push(db); },
  }),
};
vi.mock('../../DJEngine', () => ({
  getDJEngine: () => fakeEngine,
  getDJEngineIfActive: () => fakeEngine,
}));

import { useDJStore } from '@/stores/useDJStore';
import { guardDeckLevels, DECK_METER_RED_DB, CLIP_GUARD_STEP_DB } from '../clipGuard';

describe('Auto DJ clip guard', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0; });
    for (const id of ['A', 'B', 'C'] as const) {
      engineTrims[id] = [];
      useDJStore.setState((s) => { s.decks[id].isPlaying = id !== 'C'; s.decks[id].trimGain = 0; });
    }
  });

  it('the red threshold is where the mixer VU lights its first red segment', () => {
    expect(DECK_METER_RED_DB).toBeCloseTo(-6.43, 1);
  });

  it('steps a red deck down until it leaves the red, never touches a deck under it', () => {
    levels.A = -3; levels.B = -12;
    guardDeckLevels();
    guardDeckLevels();
    expect(useDJStore.getState().decks.A.trimGain).toBe(-2 * CLIP_GUARD_STEP_DB);
    expect(engineTrims.A).toEqual([-CLIP_GUARD_STEP_DB, -2 * CLIP_GUARD_STEP_DB]);
    expect(engineTrims.B).toEqual([]);
    expect(useDJStore.getState().decks.B.trimGain).toBe(0);

    levels.A = -8; // out of the red: the cut holds, nothing is raised back
    guardDeckLevels();
    expect(useDJStore.getState().decks.A.trimGain).toBe(-2 * CLIP_GUARD_STEP_DB);
    expect(engineTrims.A).toHaveLength(2);
  });

  it('a stopped deck is left alone, and the trim never goes under the knob floor', () => {
    levels.C = 0;
    guardDeckLevels();
    expect(engineTrims.C).toEqual([]);
    levels.A = 0;
    useDJStore.setState((s) => { s.decks.A.trimGain = -11.8; });
    guardDeckLevels();
    guardDeckLevels();
    expect(useDJStore.getState().decks.A.trimGain).toBe(-12);
  });
});
