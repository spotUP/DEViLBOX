/**
 * SCR-TRACKER P11.2: the tracker view's song replays its Xnn scratch commands
 * on the song output. getTrackerScratchController() wires the tracker
 * replayer's onScratchEffect; X0n / X2n start that slot's pattern (the DJ
 * deck's slot numbers), X00 stops it, X1n (deck fader LFO) does nothing.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

const replayer: { onScratchEffect?: (param: number) => void; getMasterGain: () => null } = { getMasterGain: () => null };
vi.mock('../TrackerReplayer', () => ({ getTrackerReplayer: () => replayer }));
vi.mock('../ToneEngine', () => ({ getToneEngine: () => ({}) }));
vi.mock('../dj/DeckScratchBuffer', () => ({ DeckScratchBuffer: class {}, TRACKER_SCRATCH_BUFFER_ID: 'x' }));
import { getTrackerScratchController } from '../TrackerScratchController';
import { SCRATCH_PATTERNS } from '../dj/DJScratchEngine';

afterEach(() => { vi.useRealTimers(); });

describe('tracker view Xnn replay', () => {
  it('wires the tracker replayer and maps Xnn onto the same pattern slots as the DJ deck', () => {
    vi.useFakeTimers();
    const ctrl = getTrackerScratchController();
    expect(replayer.onScratchEffect).toBeTypeOf('function');

    replayer.onScratchEffect!(0x07);                       // slot 7
    expect(ctrl.activePatternName).toBe(SCRATCH_PATTERNS[6]!.name);
    replayer.onScratchEffect!(0x12);                       // fader LFO: no tracker target
    expect(ctrl.activePatternName).toBe(SCRATCH_PATTERNS[6]!.name);
    replayer.onScratchEffect!(0x20);                       // slot 16 (X20 = slot 16, as DeckEngine)
    expect(ctrl.activePatternName).toBe(SCRATCH_PATTERNS[15]!.name);
    replayer.onScratchEffect!(0x00);                       // stop
    expect(ctrl.activePatternName).toBeNull();
  });
});
