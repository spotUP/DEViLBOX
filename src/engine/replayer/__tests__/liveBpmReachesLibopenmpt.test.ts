/**
 * FT2-BPM-STATIC (owner 2026-12-16): a BPM typed while a song plays through libopenmpt only took effect at the
 * next Play. libopenmpt owns the clock then and the TS scheduler (which reads the store BPM) is skipped, so the
 * typed BPM has to reach the running module live, as a tempo factor against the tempo the module started at.
 */
import { describe, it, expect, vi } from 'vitest';

const setTempoFactor = vi.fn();
vi.mock('@engine/libopenmpt/LibopenmptEngine', () => ({
  LibopenmptEngine: { hasInstance: () => true, getInstance: () => ({ setTempoFactor }) },
}));

import { TrackerReplayer } from '@/engine/TrackerReplayer';

type Internals = {
  song: { initialBPM: number };
  _playing: boolean; useLibopenmptPlayback: boolean; isDJDeck: boolean; _transportBpmSeen: number;
  applyLiveTransportBPM(bpm: number): void;
};

function libopenmptPlayingAt(bpm: number): Internals {
  const r = Object.create(TrackerReplayer.prototype) as Internals;
  r.song = { initialBPM: bpm };
  r._playing = true; r.useLibopenmptPlayback = true; r.isDJDeck = false; r._transportBpmSeen = bpm;
  return r;
}

describe('live BPM under libopenmpt', () => {
  it('scales the running module to a BPM typed while playing', async () => {
    const r = libopenmptPlayingAt(125);
    r.applyLiveTransportBPM(150); // warms the cached engine import
    await vi.dynamicImportSettled();
    setTempoFactor.mockClear();
    r.applyLiveTransportBPM(150);
    expect(setTempoFactor).toHaveBeenCalledWith(150 / 125);
  });

  it('leaves the module alone for the replayer\'s own write and when stopped', async () => {
    await vi.dynamicImportSettled();
    const r = libopenmptPlayingAt(125);
    setTempoFactor.mockClear();
    r.applyLiveTransportBPM(125);
    r._playing = false;
    r.applyLiveTransportBPM(180);
    expect(setTempoFactor).not.toHaveBeenCalled();
  });
});
