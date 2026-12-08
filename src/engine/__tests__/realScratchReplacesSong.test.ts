/**
 * A held record replaces the song; it does not sit on top of it.
 *
 * Owner, 2026-12-09: "it does keep playing the scratches overlay its not a real
 * scratch". The scratch only muted the replayer's separation output, so the synth
 * bus, channel strips, channel-routed FX slots and send returns stayed live under
 * the tape. Now one gate sits where every song source merges (masterEffectsInput),
 * the tape records there and plays back after the gate (masterChainInput).
 * Plan: thoughts/shared/plans/2026-12-09-real-scratch.md
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const calls: string[] = [];
const engine = {
  masterEffectsInput: { id: 'songMerge' },
  getScratchPlaybackInput: () => ({ id: 'chainInput' }),
  setScratchLiveGate: (open: boolean) => { calls.push(`gate:${open}`); },
};
vi.mock('../TrackerReplayer', () => ({ getTrackerReplayer: () => null }));
vi.mock('../ToneEngine', () => ({ getToneEngine: () => engine }));
vi.mock('@/utils/audio-context', () => ({ getNativeAudioNode: (n: { id: string }) => n }));
vi.mock('../dj/DeckScratchBuffer', () => ({
  TRACKER_SCRATCH_BUFFER_ID: 'x',
  DeckScratchBuffer: class {
    captureInput = { id: 'capture' };
    playbackGain = { connect: (n: { id: string }) => calls.push(`playback->${n.id}`) };
    async init() {}
    resetCapture() {}
    startScratch() { calls.push('startScratch'); }
    snapScratchRate() {}
  },
}));
import { TrackerScratchController, scratchReleasePosition } from '../TrackerScratchController';

describe('real scratch: the tape replaces the song', () => {
  it('records at the song merge point and plays back after the live gate', async () => {
    calls.length = 0;
    const connected: string[] = [];
    engine.masterEffectsInput = { id: 'songMerge', connect: (n: { id: string }) => connected.push(n.id) } as never;
    await new TrackerScratchController().initScratchBuffer();
    expect(connected).toEqual(['capture']);
    expect(calls).toContain('playback->chainInput');
  });

  it('closes the gate after the capture freezes, and reopens it on release', () => {
    calls.length = 0;
    const sc = new TrackerScratchController() as unknown as {
      enterScratchMode(r: unknown): void; exitScratchMode(r: unknown): void;
      scratchBufferReady: boolean; scratchBuffer: unknown; startPhysicsLoop(): void;
    };
    sc.scratchBufferReady = true;
    sc.scratchBuffer = { startScratch: () => calls.push('startScratch'), snapScratchRate() {} };
    sc.startPhysicsLoop = () => {};
    const r = {
      isSuppressNotes: false, setSuppressNotes: vi.fn(), isPlaying: () => true,
      getStateAtTime: () => ({ row: 0, pattern: 0, position: 0 }),
      pauseNativeEnginesForScratch: vi.fn(), resumeNativeEnginesAfterScratch: vi.fn(),
      setTempoMultiplier: vi.fn(), setPitchMultiplier: vi.fn(), resyncSchedulerToNow: vi.fn(), seekTo: vi.fn(),
    };
    sc.enterScratchMode(r);
    expect(calls).toEqual(['startScratch', 'gate:false']);
    sc.scratchBuffer = null;
    sc.exitScratchMode(r);
    expect(calls[calls.length - 1]).toBe('gate:true');
  });

  it('wires the gate between the song merge and the master FX chain in ToneEngine', () => {
    const src = readFileSync(resolve(__dirname, '../ToneEngine.ts'), 'utf8');
    expect(src).toMatch(/this\.masterEffectsInput\.connect\(this\.scratchLiveGate\)/);
    expect(src).toMatch(/this\.scratchLiveGate\.connect\(this\.masterChainInput\)/);
    expect(src).toMatch(/this\.masterChainInput\.connect\(this\.blepInput\)/);
    expect(src).not.toMatch(/this\.masterEffectsInput\.connect\(this\.blepInput\)/);
    expect(src).toMatch(/masterEffectsInput: this\.masterChainInput/); // master FX chain context
    const mic = readFileSync(resolve(__dirname, '../AudioInputManager.ts'), 'utf8');
    expect(mic).toMatch(/inputGain\.connect\(engine\.masterChainInput/); // live input stays audible
  });
});

describe('scratchReleasePosition', () => {
  const len = (pos: number) => [64, 32, 64][pos];
  it('stays in the pattern', () => expect(scratchReleasePosition(0, 10, 5.7, len, 3)).toEqual({ songPos: 0, row: 15 }));
  it('carries forward into the next order position', () => expect(scratchReleasePosition(0, 60, 10, len, 3)).toEqual({ songPos: 1, row: 6 }));
  it('carries backward into the previous order position', () => expect(scratchReleasePosition(1, 2, -5, len, 3)).toEqual({ songPos: 0, row: 61 }));
  it('wraps at the end of the order list', () => expect(scratchReleasePosition(2, 63, 1, len, 3)).toEqual({ songPos: 0, row: 0 }));
});
