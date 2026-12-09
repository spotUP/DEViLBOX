/**
 * A scratch really pauses LibOpenMPT and resumes it once.
 *
 * Owner 2026-12-09 (row SCRATCH-SOLID): a noise burst after a backspin. LibOpenMPT was held
 * only by a 0.001 tempo factor, so it rendered on at a crawl behind the tape and the live
 * song came back as low rumble until the stretched tick ran out.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls = vi.hoisted(() => ({ log: [] as string[], instance: true }));

vi.mock('@engine/libopenmpt/LibopenmptEngine', () => ({
  LibopenmptEngine: {
    hasInstance: () => calls.instance,
    getInstance: () => ({ pause: () => { calls.log.push('pause'); }, resume: () => { calls.log.push('resume'); } }),
  },
}));
vi.mock('@engine/uade/UADEEngine', () => ({
  UADEEngine: { hasInstance: () => true, getInstance: () => ({ pause: () => { calls.log.push('uade-toggle'); } }) },
}));
vi.mock('../replayer/NativeEngineRouting', async (orig) => ({
  ...(await orig<object>()),
  pauseNativeEngines: (_routed: Set<string>, forScratch?: boolean) => { if (!forScratch) calls.log.push('teardown'); },
  resumeNativeEngines: () => {},
}));

import { TrackerReplayer } from '../TrackerReplayer';

type Scratchable = {
  routedNativeEngines: Set<string>; useLibopenmptPlayback: boolean; scratchPausedLibopenmpt: boolean; _muted: boolean;
  pauseNativeEnginesForScratch(): void; resumeNativeEnginesAfterScratch(): void;
};
const replayer = (over: Partial<Scratchable> = {}): Scratchable => Object.assign(
  Object.create(TrackerReplayer.prototype) as Scratchable,
  { routedNativeEngines: new Set<string>(), useLibopenmptPlayback: true, scratchPausedLibopenmpt: false, _muted: false },
  over,
);
const settle = () => new Promise((r) => setTimeout(r, 20)); // the engine import is dynamic

describe('scratch pause of LibOpenMPT', () => {
  beforeEach(() => { calls.log = []; calls.instance = true; });

  it('pauses once however often the tape engages, and resumes once', async () => {
    const r = replayer();
    r.pauseNativeEnginesForScratch();
    r.pauseNativeEnginesForScratch();
    await settle();
    expect(calls.log).toEqual(['pause']);
    r.resumeNativeEnginesAfterScratch();
    r.resumeNativeEnginesAfterScratch();
    await settle();
    expect(calls.log).toEqual(['pause', 'resume']);
  });

  it('a release before the pause lands leaves the engine running', async () => {
    const r = replayer();
    r.pauseNativeEnginesForScratch();
    r.resumeNativeEnginesAfterScratch();
    await settle();
    expect(calls.log).not.toContain('pause');
  });

  it('does not touch the engine for a song that does not play through it', async () => {
    const r = replayer({ useLibopenmptPlayback: false });
    r.pauseNativeEnginesForScratch();
    r.resumeNativeEnginesAfterScratch();
    await settle();
    expect(calls.log).toEqual([]);
  });

  it('a muted deck stays paused after the scratch', async () => {
    const r = replayer({ _muted: true });
    r.pauseNativeEnginesForScratch();
    await settle();
    r.resumeNativeEnginesAfterScratch();
    await settle();
    expect(calls.log).toEqual(['pause']);
  });

  // Classic UADE has no resume: the old generic stop tore the song down and it stayed silent after the scratch.
  it('holds classic UADE by one pause toggle and gives it back by one, never a stop', async () => {
    const r = replayer({ useLibopenmptPlayback: false, routedNativeEngines: new Set(['UADESynth']) });
    r.pauseNativeEnginesForScratch();
    r.pauseNativeEnginesForScratch();
    await settle();
    expect(calls.log).toEqual(['uade-toggle']);
    r.resumeNativeEnginesAfterScratch();
    r.resumeNativeEnginesAfterScratch();
    await settle();
    expect(calls.log).toEqual(['uade-toggle', 'uade-toggle']);
  });
});
