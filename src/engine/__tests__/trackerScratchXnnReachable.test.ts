/**
 * SCR-TRACKER P11.R12: an Xnn cell typed into the tracker store reaches the tracker view's
 * scratch controller. Real TrackerReplayer singleton (the one usePatternPlayback plays), real
 * getTrackerScratchController wiring, real useTrackerStore; only the audio graph is fake.
 * X07 on the playing row starts slot 7's fader pattern; editing the cell to X00 stops it
 * (the tracker singleton reads live store edits, not the song copy loaded at play).
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('tone', async (importOriginal) => {
  const actual = await importOriginal<typeof import('tone')>();
  class Node { connect() { return this; } disconnect() { return this; } dispose() { return this; } gain = { value: 1, setValueAtTime() {}, rampTo() {} }; }
  return {
    ...actual,
    Gain: Node,
    Panner: Node,
    Player: Node,
    ToneAudioNode: Node,
    Draw: { schedule: (cb: () => void) => { cb(); } }, getDraw: () => ({ schedule: (cb: () => void) => { cb(); } }),
    getTransport: () => ({ bpm: { value: 125 }, loop: false, cancel() {}, stop() {}, position: 0 }),
    getContext: () => ({ rawContext: {}, lookAhead: 0 }),
    setContext: () => {},
    now: () => 0,
  };
});
vi.mock('@engine/StereoSeparationNode', () => ({
  StereoSeparationNode: class { inputTone = { connect() {} }; outputTone = { connect() {}, disconnect() {} }; setSeparation() {} dispose() {} },
}));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ masterInput: { connect() {} } } as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : () => undefined),
  }),
}));
vi.mock('@engine/dj/DeckScratchBuffer', () => ({ DeckScratchBuffer: class {}, TRACKER_SCRATCH_BUFFER_ID: 'x' }));

import { getTrackerReplayer, type TrackerSong } from '@engine/TrackerReplayer';
import { getTrackerScratchController } from '@engine/TrackerScratchController';
import { SCRATCH_PATTERNS } from '@engine/dj/DJScratchEngine';
import { useTrackerStore } from '@stores/useTrackerStore';
import type { Pattern } from '@typedefs';

const cell = (eff: number) => ({ note: 0, instrument: 0, volume: 0, effTyp: 0x21, eff, effTyp2: 0, eff2: 0 });
const pattern = (eff: number) => ({ id: 'p0', name: '', length: 1, channels: [{ rows: [cell(eff)] }] }) as unknown as Pattern;

describe('tracker Xnn reaches the scratch controller', () => {
  it('X07 on the playing row starts slot 7, an edit to X00 stops it', () => {
    const replayer = getTrackerReplayer();
    replayer.loadSong({
      name: 'xnn', format: 'MOD', patterns: [pattern(0x07)], instruments: [], songPositions: [0], songLength: 1,
      restartPosition: 0, numChannels: 1, initialSpeed: 6, initialBPM: 125,
    } as unknown as TrackerSong);
    const ctrl = getTrackerScratchController();                       // usePatternPlayback creates it on play
    const start = vi.spyOn(ctrl, 'startFaderPattern').mockImplementation(() => {});
    const stop = vi.spyOn(ctrl, 'stopFaderPattern').mockImplementation(() => {});
    const fireRow = (replayer as unknown as { fireScratchEffectsForRow(t: number): void }).fireScratchEffectsForRow.bind(replayer);

    useTrackerStore.setState({ patterns: [pattern(0x07)] });
    fireRow(0);
    expect(start).toHaveBeenCalledWith(SCRATCH_PATTERNS[6]!.name);

    useTrackerStore.setState({ patterns: [pattern(0x00)] });         // live edit, no reload
    fireRow(0);
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
