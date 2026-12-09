/**
 * SCRATCH-FWD-NUDGE (owner 2026-12-09, break the box.mod): a forward scratch or nudge
 * changed neither the sound nor the pattern speed; backward worked.
 *
 * Forward motion at rate >= 0.1 plays the live song, and the scratch controller wrote
 * the rate only into the TypeScript replayer's tempo. LibOpenMPT (which plays MOD/XM/
 * S3M/IT), the C64 SID and native tempo/pitch engines keep their own clock and stayed
 * at 1x, so the song sounded unchanged and the view (driven by the engine row) did not
 * speed up. The scratch rate now goes through PatternScheduler, the one path from
 * tempo/pitch to every engine.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const state = vi.hoisted(() => ({ replayerTempo: 1, mptTempo: 1, mptPitch: 1, synthBusCalls: 0 }));

vi.mock('../TrackerReplayer', () => ({
  getTrackerReplayer: () => ({
    setTempoMultiplier: (m: number) => { state.replayerTempo = m; },
    updateAllPlaybackRates: () => {},
    getC64SIDEngine: () => null,
  }),
}));
vi.mock('../ToneEngine', () => ({
  getToneEngine: () => ({
    setGlobalPlaybackRate: () => {},
    setGlobalDetune: () => {},
    setSynthBusPitchRate: () => { state.synthBusCalls++; },
  }),
}));
vi.mock('@engine/libopenmpt/LibopenmptEngine', () => ({
  LibopenmptEngine: {
    hasInstance: () => true,
    getInstance: () => ({
      setTempoFactor: (f: number) => { state.mptTempo = f; },
      setPitchFactor: (f: number) => { state.mptPitch = f; },
    }),
  },
}));

import { getPatternScheduler, setScratchRate } from '../PatternScheduler';
import { useTransportStore } from '@stores/useTransportStore';

const settle = () => new Promise((r) => setTimeout(r, 20)); // the LibOpenMPT import is dynamic

describe('the tracker scratch rate reaches every engine', () => {
  beforeEach(async () => {
    await import('@engine/libopenmpt/LibopenmptEngine'); // warm the dynamic import the scheduler uses
    useTransportStore.getState().setGlobalPitch(0);
    setScratchRate(1);
    getPatternScheduler().reapplyGlobalPitch();
  });

  it('a forward nudge at 1.8x speeds LibOpenMPT up, tempo and pitch', async () => {
    const busBefore = state.synthBusCalls;
    setScratchRate(1.8);
    await settle();
    expect(state.replayerTempo).toBeCloseTo(1.8, 6);
    expect(state.mptTempo).toBeCloseTo(1.8, 6);
    expect(state.mptPitch).toBeCloseTo(1.8, 6);
    expect(state.synthBusCalls).toBe(busBefore); // the latency-adding shifter is never driven per frame
  });

  it('the tape hold freezes LibOpenMPT at the needle within its legal range', async () => {
    setScratchRate(0.001);
    await settle();
    expect(state.mptTempo).toBeCloseTo(0.001, 6);
    setScratchRate(9);
    await settle();
    expect(state.mptTempo).toBe(4); // libopenmpt rejects factors above 4
  });

  it('the end of a scratch restores the pitch slider, not a flat 1.0', async () => {
    useTransportStore.getState().setGlobalPitch(12);
    getPatternScheduler().reapplyGlobalPitch();
    setScratchRate(1.5);
    setScratchRate(1);
    await settle();
    expect(state.replayerTempo).toBeCloseTo(2, 6);
    expect(state.mptTempo).toBeCloseTo(2, 6);
  });

  it('the scratch controller never writes the replayer tempo past the scheduler', () => {
    const src = readFileSync(join(__dirname, '..', 'TrackerScratchController.ts'), 'utf8');
    expect(src).not.toMatch(/replayer\.setTempoMultiplier\(/);
    expect(src).toMatch(/setScratchRate\(rate\)/);
  });
});
