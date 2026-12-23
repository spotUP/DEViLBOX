/**
 * "dub bus seems dead on defle sids" (2026-12-23): the level of the music was
 * read only when a dub sound was pressed, so it was near zero at the first press
 * and the sounds sat 20 dB too low under the song.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const master = vi.hoisted(() => ({ rms: 0, peak: 0 }));
const music = vi.hoisted(() => ({ isPlaying: true }));
vi.mock('@/engine/vj/AudioDataBus', () => ({
  AudioDataBus: { getShared: () => ({
    update: () => {},
    getFrame: () => ({ ...master, subEnergy: 0, bassEnergy: 0, midEnergy: 0, highEnergy: 0 }),
  }) },
}));
vi.mock('@/stores/useTransportStore', () => ({ useTransportStore: { getState: () => music } }));
vi.mock('@/stores/useDJStore', () => ({ useDJStore: { getState: () => ({ decks: {} }) } }));

import { getProgrammeLevel, resetProgrammeReference } from '../programmeReference';
import { DubBus } from '../DubBus';

/** What DubBus runs four times a second while it is on. */
function runTrimWatch(seconds: number): void {
  const bus = Object.assign(Object.create(DubBus.prototype), {
    masterInsertActive: true, _disposed: false, _trimWatch: null, _trimRide: { db: 0 },
    _clipInputPeak: () => 0, _clipReferencePeak: () => 0, _applyMasterInsertTone: () => {},
  });
  bus._startTrimWatch();
  vi.advanceTimersByTime(seconds * 1000);
  bus._stopTrimWatch();
}

describe('the level of the music that dub sounds are set against', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetProgrammeReference();
    music.isPlaying = true;
  });

  it('is settled at every press, because the running bus keeps reading it', () => {
    master.rms = 0.02; master.peak = 0.05; // a press while the song starts quietly
    getProgrammeLevel();
    master.rms = 0.17; master.peak = 0.53;
    runTrimWatch(5);
    expect(getProgrammeLevel().rms).toBeGreaterThan(0.15);
  });

  it('stays at the level of the music after a stop, whatever the dub tails do', () => {
    master.rms = 0.17; master.peak = 0.53;
    runTrimWatch(2);
    music.isPlaying = false;
    master.rms = 0.01; master.peak = 0.03;
    runTrimWatch(30);
    expect(getProgrammeLevel().rms).toBeCloseTo(0.17, 5);
  });

  it('does not sink in a silent gap of a playing song', () => {
    master.rms = 0.17; master.peak = 0.53;
    runTrimWatch(2);
    master.rms = 0; master.peak = 0;
    runTrimWatch(10);
    expect(getProgrammeLevel().rms).toBeCloseTo(0.17, 5);
  });
});
