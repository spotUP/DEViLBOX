/**
 * DJ-UNPITCHED-BPM-SIBLINGS: timers, sweeps and transition lead times count wall-clock beats, so a deck
 * pitched up an octave (+12, rate 2) gets them twice as fast. They read the grid's unpitched BPM: a
 * "4 beat" sweep on a deck at +8 % ended late, off the beat the listener hears. A jump inside the track
 * is the reverse: it counts track seconds, and the pitch must not change it.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const h = vi.hoisted(() => ({ seeks: [] as number[], position: 0.25 }));
vi.mock('@/engine/dj/DJEngine', () => {
  const deck = { playbackMode: 'audio', isPlaying: () => true, getHeardPosition: () => h.position, audioPlayer: { getPosition: () => h.position, seek: (s: number) => { h.seeks.push(s); } } };
  const engine = { getDeck: () => deck, mixer: {}, setCrossfader: () => {} };
  return { getDJEngine: () => engine, getDJEngineIfActive: () => engine };
});

import '@/engine/dj/DJEngine'; // the mock first, alone: it must be registered before the store/engine import cycle starts
import { useDJStore } from '@/stores/useDJStore';
import { timeToNextBeat, timeToNextDownbeat } from '../DJAutoSync';
import { crossfaderSweep } from '../DJQuantizedFX';
import { getAutoDJ } from '../DJAutoDJ';
import { DJControllerMapper } from '@/midi/DJControllerMapper';

const beats = Array.from({ length: 200 }, (_, i) => i * 0.5);
const beatGrid = { bpm: 120, beats, downbeats: beats.filter((_, i) => i % 4 === 0), timeSignature: 4 };

function pitchTo(pitchOffset: number): void {
  useDJStore.getState().setDeckState('A', {
    isPlaying: true, beatGrid, detectedBPM: 120, effectiveBPM: 120 * 2 ** (pitchOffset / 12), pitchOffset, repitchLockedPitch: null,
    audioPosition: h.position, elapsedMs: h.position * 1000, durationMs: 100_000, playbackMode: 'audio',
  });
}
/** Run `measure` on the deck at pitch 0 and at +12 semitones. */
function atBothPitches<T>(measure: () => T): [T, T] {
  pitchTo(0); const plain = measure();
  pitchTo(12); return [plain, measure()];
}

describe('a pitched deck is timed in the beats it is heard at', () => {
  beforeEach(() => { vi.useFakeTimers(); h.seeks.length = 0; });
  afterEach(() => { vi.useRealTimers(); });

  it('the wait for the next beat and the next bar halves at double speed', () => {
    for (const wait of [timeToNextBeat, timeToNextDownbeat]) {
      const [plain, fast] = atBothPitches(() => wait('A'));
      expect(plain).toBeGreaterThan(0);
      expect(fast).toBeCloseTo(plain / 2, 6);
    }
  });

  it('a 4 beat crossfader sweep ends after 4 heard beats', () => {
    const sweepMs = (): number => {
      let done = false;
      const t0 = Date.now();
      crossfaderSweep(1, 4, 'A', () => { done = true; });
      while (!done && Date.now() - t0 < 5000) vi.advanceTimersByTime(10);
      return Date.now() - t0;
    };
    const [plain, fast] = atBothPitches(sweepMs);
    expect(Math.abs(plain - 2000)).toBeLessThan(60);
    expect(Math.abs(fast - 1000)).toBeLessThan(60);
  });

  it('the Auto DJ starts a transition as many heard bars before the end', () => {
    const dj = getAutoDJ() as unknown as { activeDeck: string; plan: unknown; getTransitionDurationSec(): number };
    dj.activeDeck = 'A'; dj.plan = null;
    const [plain, fast] = atBothPitches(() => dj.getTransitionDurationSec());
    expect(fast).toBeCloseTo(plain / 2, 6);
  });

  it('a controller beat jump covers the same stretch of the track at every pitch', () => {
    const mapper = Object.create((DJControllerMapper as unknown as { prototype: object }).prototype) as { beatJump(d: 'A', b: number): void };
    atBothPitches(() => mapper.beatJump('A', 4));
    expect(h.seeks[1]).toBeCloseTo(h.seeks[0], 6);
    expect(h.seeks[0]).toBeGreaterThan(2);
  });
});
