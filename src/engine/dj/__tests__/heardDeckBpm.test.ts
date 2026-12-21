/**
 * The BPM a deck shows follows its pitch fader. An analysed audio deck used to show the file's
 * own BPM whatever the fader did, so the tempo looked dead (owner report 2026-12-21).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const setRepitchLock = vi.fn();
vi.mock('../DJEngine', () => ({
  getDJEngine: () => ({ getDeck: () => ({ setRepitchLock }) }),
  getDJEngineIfActive: () => null,
}));

import { useDJStore } from '@/stores/useDJStore';
import { heardDeckBpm } from '../DJAutoSync';
import { setDeckRepitchLock } from '../DJActions';

const deckA = () => useDJStore.getState().decks.A;
const set = (state: Partial<ReturnType<typeof deckA>>) => useDJStore.getState().setDeckState('A', state);

describe('heardDeckBpm', () => {
  beforeEach(() => {
    setDeckRepitchLock('A', false);
    set({
      playbackMode: 'audio', pitchOffset: 0, detectedBPM: 100, effectiveBPM: 125, keyLockEnabled: false,
      beatGrid: { bpm: 120 } as ReturnType<typeof deckA>['beatGrid'],
    });
  });

  it.each([false, true])('follows the fader on an analysed deck, key lock %s', (keyLockEnabled) => {
    set({ keyLockEnabled, pitchOffset: 2 });
    expect(heardDeckBpm(deckA())).toBeCloseTo(134.7, 1);
  });

  it('follows the fader on an audio deck without analysis', () => {
    set({ beatGrid: null, pitchOffset: 12 });
    expect(heardDeckBpm(deckA())).toBe(200);
  });

  it('does not add the fader twice on a tracker deck', () => {
    set({ beatGrid: null, playbackMode: 'tracker', pitchOffset: 2 });
    expect(heardDeckBpm(deckA())).toBe(125);
  });

  it('holds while the fader is locked, and follows again after unlocking', () => {
    set({ pitchOffset: 2 });
    setDeckRepitchLock('A', true);
    set({ pitchOffset: -12 });
    setDeckRepitchLock('A', true); // the deck's own subscription repeats the call
    expect(heardDeckBpm(deckA())).toBeCloseTo(134.7, 1);
    setDeckRepitchLock('A', false);
    expect(heardDeckBpm(deckA())).toBe(60);
  });
});
