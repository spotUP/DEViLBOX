/**
 * A tracker Xnn row moves the DJ deck's platter: TrackerScratchController.onScratchEffect hands the slot's gesture
 * to the scratch voice pool's stroke path (the one Auto Scratch uses) as a visual-only stroke. The stroke lands on
 * Deck C's motion (what the platter views read) and never on a Deck C bus (the song already sounds the row).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { GestureViz } from '../dj/scratch/scratchRender';
import type { ScratchRecord } from '../dj/scratch/scratchCatalogue';

const replayer: { onScratchEffect?: (param: number) => void; getMasterGain: () => null } = { getMasterGain: () => null };
vi.mock('../TrackerReplayer', () => ({ getTrackerReplayer: () => replayer }));
vi.mock('../ToneEngine', () => ({ getToneEngine: () => ({}) }));
vi.mock('../dj/DeckScratchBuffer', () => ({ DeckScratchBuffer: class {}, TRACKER_SCRATCH_BUFFER_ID: 'x' }));
vi.mock('../dj/DJEngine', () => ({ getDJEngineIfActive: () => ({}), getDJEngine: () => ({}) }));

const N = 4410;
const viz = (): GestureViz => ({ recordVel: new Float64Array(N).fill(-1), slipVel: new Float64Array(N), fade: new Float64Array(N).fill(1), position: new Float64Array(N).fill(1) });

const testPool = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../dj/scratch/scratchVoicePool', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../dj/scratch/scratchVoicePool')>();
  return { ...mod, getScratchVoicePool: () => testPool.current };
});

import { ScratchVoicePool } from '../dj/scratch/scratchVoicePool';
import { getDeckCMotion, resetDeckCMotion, DECK_C_MOTION_RATE } from '../dj/scratch/deckCMotion';
import { getTrackerScratchController } from '../TrackerScratchController';

describe('tracker Xnn drives the Deck C platter', () => {
  beforeEach(() => { resetDeckCMotion(); });

  it('an X07 row places a visual-only stroke on Deck C motion, with no bus stroke', async () => {
    vi.useFakeTimers();
    const pool = new ScratchVoicePool({ currentTime: 1 } as BaseAudioContext, {} as AudioNode);
    vi.spyOn(pool, 'resolveRecord').mockReturnValue({} as ScratchRecord);
    vi.spyOn(pool, 'renderStrokeViz').mockResolvedValue({ out: new Float64Array(N), viz: viz() });
    const bus = vi.spyOn(pool, 'deckCBus');
    const perform = vi.spyOn(pool, 'perform');
    testPool.current = pool;

    getTrackerScratchController();
    expect(getDeckCMotion().busyFrom(0)).toBe(false);
    replayer.onScratchEffect!(0x07);
    await vi.waitFor(() => expect(perform).toHaveBeenCalledTimes(1));
    expect(perform.mock.calls[0]![1].visualOnly).toBe(true);
    await perform.mock.results[0]!.value!.started;

    expect(bus).not.toHaveBeenCalled();
    const s = getDeckCMotion().sampleAt(DECK_C_MOTION_RATE + 10);
    expect(s.active).toBe(true);
    expect(s.recordVel).toBe(-1);                      // the stroke's record velocity, not the nominal spin
    replayer.onScratchEffect!(0x00);                   // stop places nothing
    await Promise.resolve();
    expect(perform).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
