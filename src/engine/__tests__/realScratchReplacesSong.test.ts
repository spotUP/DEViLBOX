/**
 * A held record replaces the song; it does not sit on top of it.
 *
 * Owner, 2026-12-09: "it does keep playing the scratches overlay its not a real
 * scratch". The scratch only muted the replayer's separation output, so the synth
 * bus, channel strips, channel-routed FX slots and send returns stayed live under
 * the tape. Now one gate sits where every song source merges (songMix),
 * the tape records there and plays back after the gate (masterChainInput).
 * Plan: thoughts/shared/plans/2026-12-09-real-scratch.md
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const calls: string[] = [];
const engine = {
  songMix: { id: 'songMerge' },
  getScratchPlaybackInput: () => ({ id: 'chainInput' }),
  setScratchLiveGate: (open: boolean) => { calls.push(`gate:${open}`); },
};
vi.mock('../PatternScheduler', () => ({ setScratchRate: () => {} }));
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
import { TrackerScratchController, scratchTapeReachedNeedle, scratchScrollIsInertiaTail } from '../TrackerScratchController';

describe('real scratch: the tape replaces the song', () => {
  it('records at the song merge point and plays back after the live gate', async () => {
    calls.length = 0;
    const connected: string[] = [];
    engine.songMix = { id: 'songMerge', connect: (n: { id: string }) => connected.push(n.id) } as never;
    await new TrackerScratchController().initScratchBuffer();
    expect(connected).toEqual(['capture']);
    expect(calls).toContain('playback->chainInput');
  });

  it('closes the gate after the capture freezes, and reopens it on release', () => {
    calls.length = 0;
    const sc = new TrackerScratchController() as unknown as {
      enterScratchMode(r: unknown): void; exitScratchMode(r: unknown): void;
      scratchBufferReady: boolean; scratchBuffer: unknown; startPhysicsLoop(): void; engageScratchAudio(r: unknown): void;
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
    expect(calls).toEqual([]); // entering leaves the live song audible: no hole on a forward nudge
    sc.engageScratchAudio(r);
    expect(calls).toEqual(['startScratch', 'gate:false']);
    sc.scratchBuffer = null;
    sc.exitScratchMode(r);
    expect(calls[calls.length - 1]).toBe('gate:true');
  });

  it('wires the gate between the song merge and the master FX chain in ToneEngine', () => {
    const src = readFileSync(resolve(__dirname, '../ToneEngine.ts'), 'utf8');
    expect(src).toMatch(/this\.masterEffectsInput\.connect\(this\.masterSeparation\.inputTone\)/);
    expect(src).toMatch(/this\.masterSeparation\.outputTone\.connect\(this\.songMix\)/);
    expect(src).toMatch(/this\.songMix\.connect\(this\.scratchLiveGate\)/);
    expect(src).toMatch(/this\.scratchLiveGate\.connect\(this\.masterChainInput\)/);
    expect(src).toMatch(/this\.masterChainInput\.connect\(this\.blepInput\)/);
    expect(src).not.toMatch(/this\.masterEffectsInput\.connect\(this\.blepInput\)/);
    expect(src).toMatch(/masterEffectsInput: this\.masterChainInput/); // master FX chain context
    const mic = readFileSync(resolve(__dirname, '../AudioInputManager.ts'), 'utf8');
    expect(mic).toMatch(/inputGain\.connect\(engine\.masterChainInput/); // live input stays audible
  });
});

describe('a settled nudge or backspin glides into the song without a jump', () => {
  it('reads the tape from the needle, where the paused song stands', () => {
    const anchors: unknown[] = [];
    const sc = new TrackerScratchController() as unknown as {
      enterScratchMode(r: unknown): void; exitScratchMode(r: unknown): void; scratchRowOffset: number;
      scratchBufferReady: boolean; scratchBuffer: unknown; startPhysicsLoop(): void; engageScratchAudio(r: unknown): void;
    };
    sc.scratchBufferReady = true;
    sc.scratchBuffer = { startScratch: (_rate: number, anchor?: string) => anchors.push(anchor), snapScratchRate() {} };
    sc.startPhysicsLoop = () => {};
    const r = {
      isSuppressNotes: false, setSuppressNotes: vi.fn(), isPlaying: () => true,
      getStateAtTime: () => ({ row: 8, pattern: 0, position: 0, time: 0, duration: 0 }),
      pauseNativeEnginesForScratch: vi.fn(), resumeNativeEnginesAfterScratch: vi.fn(),
      setTempoMultiplier: vi.fn(), setPitchMultiplier: vi.fn(), resyncSchedulerToNow: vi.fn(), seekTo: vi.fn(),
    };
    sc.enterScratchMode(r);
    // Tape ready: the live song plays on until the record slows below the live range. Engaging the
    // tape on every enter left a 30-60 ms hole at the start of each forward nudge (2026-12-09).
    expect(anchors).toEqual([]);
    expect(r.pauseNativeEnginesForScratch).not.toHaveBeenCalled();
    sc.engageScratchAudio(r);
    expect(anchors).toEqual(['write']);
    // The record moved: the song still resumes where it paused, which is where the tape now is.
    sc.scratchRowOffset = -5.4;
    sc.scratchBuffer = null;
    sc.exitScratchMode(r);
    expect(r.seekTo).not.toHaveBeenCalled();
    expect(r.resyncSchedulerToNow).toHaveBeenCalled();
  });

  it('hands over to the song only when the tape is back at the needle moving forward', () => {
    expect(scratchTapeReachedNeedle(-3.2, 1)).toBe(false); // backspin: tape still plays the past
    expect(scratchTapeReachedNeedle(0.01, 1.2)).toBe(true); // forward nudge reaches the needle
    expect(scratchTapeReachedNeedle(0.5, 0.05)).toBe(false); // nearly stopped: the tape holds
  });
});

describe('scratch input is never swallowed while the mode stays active', () => {
  it('lets a new gesture through after the idle gap and still swallows the inertia tail', () => {
    // "it still gets stuck so nothing happens when i try to scratch" (owner, 2026-12-09): the mode
    // stays active for seconds while the tape plays back up to the needle, and every scroll was dropped.
    expect(scratchScrollIsInertiaTail(400, 40)).toBe(false); // new gesture after the gap
    expect(scratchScrollIsInertiaTail(400, 1.5)).toBe(true); // decaying trackpad tail
    expect(scratchScrollIsInertiaTail(100, 1.5)).toBe(false); // inside a gesture: everything counts
  });
});

describe('the scratch tape records from the first play', () => {
  it('starts the tape before any engine branch of play() returns', () => {
    // The LibOpenMPT and WASM-sequencer branches return early; below them the tape never started,
    // so the first scratch had no tape and later ones no history behind them.
    const src = readFileSync(resolve(__dirname, '../TrackerReplayer.ts'), 'utf8');
    const init = src.indexOf('getTrackerScratchController().initScratchBuffer()');
    expect(init).toBeGreaterThan(src.indexOf("_playLog('AudioContext running')"));
    expect(init).toBeLessThan(src.indexOf('ensureWASMSynthsReady(this.song.instruments,'));
    expect(init).toBeLessThan(src.indexOf('Using libopenmpt for playback'));
  });
});
