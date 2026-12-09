/**
 * A forward nudge after a backspin speeds every engine up.
 *
 * Owner 2026-12-09 (row SCRATCH-SETTLE-GAP): after a backspin some forward nudges
 * did nothing and some sounded broken. The spinback never completed (its drag held
 * the record at 0.936, outside the 5% window), so scratch mode never exited and the
 * idle guard in onScrollDelta swallowed every later nudge.
 */
import { describe, it, expect, vi } from 'vitest';

const state = vi.hoisted(() => ({ replayerTempo: 1, mptTempo: 1, sent: [] as number[] }));

vi.mock('../TrackerReplayer', () => ({
  getTrackerReplayer: () => ({
    isPlaying: () => true,
    setTempoMultiplier: (m: number) => { state.replayerTempo = m; state.sent.push(m); },
    setPitchMultiplier: (m: number) => { state.sent.push(m); },
    updateAllPlaybackRates: () => {},
    getC64SIDEngine: () => null,
  }),
}));
vi.mock('../ToneEngine', () => ({
  getToneEngine: () => ({
    setScratchLiveGate: () => {}, setGlobalPlaybackRate: () => {}, setGlobalDetune: () => {}, setSynthBusPitchRate: () => {},
  }),
}));
vi.mock('../dj/DeckScratchBuffer', () => ({ DeckScratchBuffer: class {}, TRACKER_SCRATCH_BUFFER_ID: 'x' }));
vi.mock('@engine/libopenmpt/LibopenmptEngine', () => ({
  LibopenmptEngine: {
    hasInstance: () => true,
    getInstance: () => ({ setTempoFactor: (f: number) => { state.mptTempo = f; state.sent.push(f); }, setPitchFactor: (f: number) => { state.sent.push(f); } }),
  },
}));

import { TrackerScratchController, spinbackStep } from '../TrackerScratchController';
import { spinbackTrack } from '../turntable/platterGestures';
import type { TurntablePhysics } from '../turntable/TurntablePhysics';

const DT_MS = 1000 / 60;

describe('forward nudge after a backspin', () => {
  it('reaches the replayer and LibOpenMPT at more than 1x', async () => {
    await import('@engine/libopenmpt/LibopenmptEngine');
    let frame: ((now: number) => void) | null = null;
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => { frame = cb; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const sc = new TrackerScratchController() as unknown as {
      _isActive: boolean; physics: TurntablePhysics; lastEventTime: number; lastTickTime: number;
      _playbackStartTime: number; rafId: number | null;
      startPhysicsLoop(): void; enterScratchMode(r: unknown): void; exitScratchMode(r: unknown): void;
      engageScratchAudio(r: unknown): void; onScrollDelta(d: number, t: number, m?: number): boolean;
      triggerSpinback(): void;
    };
    // Audio buffer paths are out of scope here: the tape never engages, the live song follows the rate.
    sc.engageScratchAudio = () => {};
    sc.enterScratchMode = () => { sc._isActive = true; sc.startPhysicsLoop(); };
    sc.exitScratchMode = () => { sc._isActive = false; sc.rafId = null; };
    sc._playbackStartTime = -1e9;

    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    sc.triggerSpinback();
    for (let i = 0; i < 180 && sc._isActive; i++) { now += DT_MS; frame!(now); } // 3 s to settle
    expect(sc._isActive).toBe(false);

    for (let i = 0; i < 6; i++) { now += DT_MS; sc.onScrollDelta(-120, now); frame!(now); }
    await new Promise((r) => setTimeout(r, 20)); // the LibOpenMPT import is dynamic
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    expect(state.replayerTempo).toBeGreaterThan(1);
    expect(state.mptTempo).toBeGreaterThan(1);
    // No NaN or out-of-range rate reached an engine at any point (LibOpenMPT accepts (0, 4]).
    expect(state.sent.filter((v) => !Number.isFinite(v) || v > 4)).toEqual([]);
  });

  // Owner 2026-12-09: the spinback was heard for about 130 ms. The motor physics impulse
  // took 17 ms of record back; the decks' flick model takes about 0.6 s.
  it('plays backward for at least 0.4 s and is over, at speed, inside 2 s', () => {
    const motion = spinbackTrack();
    let wentReverse = false, reverseSec = 0, endSec = -1, endRate = 0;
    for (let sec = 0; sec <= 3 && endSec < 0; sec += 1 / 60) {
      const step = spinbackStep(motion, sec, wentReverse);
      wentReverse = step.wentReverse;
      if (step.rate < 0) reverseSec += 1 / 60;
      if (step.over) { endSec = sec; endRate = step.rate; }
    }
    expect(reverseSec).toBeGreaterThanOrEqual(0.4);
    expect(endSec).toBeGreaterThan(0);
    expect(endSec).toBeLessThanOrEqual(2);
    expect(endRate).toBeGreaterThanOrEqual(0.97);
  });

  // A hidden tab gets no animation frames (visibilitychange calls forceStop): nothing of the
  // spinback may stay behind, or the next scratch starts with the record driven from outside.
  it('a forced stop in the middle of a spinback leaves no spinback and frees the physics', () => {
    let frame: ((now: number) => void) | null = null;
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => { frame = cb; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const sc = new TrackerScratchController() as unknown as {
      _isActive: boolean; physics: TurntablePhysics; spinback: unknown; rafId: number | null;
      startPhysicsLoop(): void; enterScratchMode(r: unknown): void; releaseSmoothScrollAtRowLine(r: unknown): void;
      triggerSpinback(): void; forceStop(): void;
    };
    sc.enterScratchMode = () => { sc._isActive = true; sc.startPhysicsLoop(); };
    sc.releaseSmoothScrollAtRowLine = () => {};
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    sc.triggerSpinback();
    for (let i = 0; i < 12; i++) { now += DT_MS; frame!(now); } // 200 ms in: the record runs backward
    expect(sc.spinback).not.toBeNull();
    expect(sc.physics.externallyDriven).toBe(true);
    sc.forceStop();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    expect(sc._isActive).toBe(false);
    expect(sc.spinback).toBeNull();
    expect(sc.physics.externallyDriven).toBe(false);
    expect(sc.rafId).toBeNull();
    expect(state.replayerTempo).toBe(1);
  });
});
