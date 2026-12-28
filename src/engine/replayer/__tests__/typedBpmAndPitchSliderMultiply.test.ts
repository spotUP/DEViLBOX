/**
 * A BPM typed while a song plays through libopenmpt and the pitch slider multiply. Each sent its own tempo factor and
 * the last one won: moving the slider played the song at its start tempo again under a display of the typed BPM, and
 * typing a BPM undid the slider. A tape stop's release did the same to both. After Stop and Play the module started
 * at the tempo in its file again, not at the typed one.
 *
 * Real TrackerReplayer.applyLiveTransportBPM, PatternScheduler, transportRate, liveTrackerSong and LibopenmptEngine;
 * the worklet port is a stub that keeps the last factors.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../ToneEngine', () => ({
  getToneEngine: () => ({ setGlobalPlaybackRate: () => {}, setGlobalDetune: () => {}, setSynthBusPitchRate: () => {} }),
}));

import { TrackerReplayer } from '../../TrackerReplayer';
import * as Replayer from '../../TrackerReplayer';
import { LibopenmptEngine } from '../../libopenmpt/LibopenmptEngine';
import { getPatternScheduler } from '../../PatternScheduler';
import { getTransportRateTarget } from '../../dub/transportRate';
import { PlaybackCoordinator } from '../../PlaybackCoordinator';
import { useTransportStore } from '@stores/useTransportStore';
import { useFormatStore } from '@stores/useFormatStore';
import { liveTrackerSong } from '@/lib/song/liveSong';

type ReplayerInternals = {
  song: { initialBPM: number };
  _playing: boolean; useLibopenmptPlayback: boolean; isDJDeck: boolean; _transportBpmSeen: number;
  applyLiveTransportBPM(bpm: number): void;
};

const OCTAVE_UP = 12; // pitch slider in semitones: twice the tempo
const sent = { tempo: 1, pitch: 1 };
let replayer: ReplayerInternals;

/** The dynamic imports on the slider's way to the engine. */
const settle = async (): Promise<void> => { await vi.dynamicImportSettled(); await new Promise((r) => setTimeout(r, 5)); };
const slider = async (semitones: number): Promise<void> => {
  useTransportStore.getState().setGlobalPitch(semitones);
  getPatternScheduler().reapplyGlobalPitch();
  await settle();
};
const type = (bpm: number): void => {
  useTransportStore.getState().setBPM(bpm);
  replayer.applyLiveTransportBPM(bpm);
};
/** Play, as usePatternPlayback and TrackerReplayer.play start a file libopenmpt plays. */
const play = async (): Promise<void> => {
  const song = liveTrackerSong();
  replayer.song = song;
  replayer._transportBpmSeen = song.initialBPM;
  await LibopenmptEngine.getInstance().startWithCoordinator(new PlaybackCoordinator(), { song, editBridge: false } as never);
  getPatternScheduler().reapplyGlobalPitch();
  await settle();
};

describe('typed BPM and pitch slider under libopenmpt', () => {
  beforeEach(async () => {
    const engine = Object.create(LibopenmptEngine.prototype) as Record<string, unknown>;
    Object.assign(engine, {
      _available: true, _isolationSlotMasks: [null, null, null, null], _playToken: 0, _routed: true, gainNode: null,
      _tempoFactors: { start: 1, bpm: 1, slider: 1, tape: 1 }, _pitchFactors: { slider: 1, tape: 1 },
      ready: async () => undefined, isAvailable: () => true, output: {},
      workletNode: { port: { postMessage: (m: { cmd: string; val: number }) => {
        if (m.cmd === 'load') sent.tempo = sent.pitch = 1; // a fresh module plays at factor 1
        if (m.cmd === 'setTempo') sent.tempo = m.val;
        if (m.cmd === 'setPitch') sent.pitch = m.val;
      } } },
    });
    vi.spyOn(LibopenmptEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(LibopenmptEngine, 'getInstance').mockReturnValue(engine as unknown as LibopenmptEngine);

    replayer = Object.create(TrackerReplayer.prototype) as ReplayerInternals;
    Object.assign(replayer, {
      _playing: true, useLibopenmptPlayback: true, isDJDeck: false,
      setTempoMultiplier: () => {}, updateAllPlaybackRates: () => {}, getC64SIDEngine: () => null,
    });
    vi.spyOn(Replayer, 'getTrackerReplayer').mockReturnValue(replayer as unknown as TrackerReplayer);

    useTransportStore.setState({ globalPitch: 0, trackerKeyLock: false });
    useTransportStore.getState().setBPM(125);
    useFormatStore.setState({ libopenmptFileData: new ArrayBuffer(16), libopenmptStartBpm: 125 });
    await play();
    type(126); // warms the replayer's cached engine import
    await settle();
    type(125);
  });

  it('keeps the typed BPM when the slider moves after it', async () => {
    type(100);
    await slider(OCTAVE_UP);
    expect(sent.tempo).toBeCloseTo((100 / 125) * 2, 6);
    await slider(0);
    expect(sent.tempo).toBeCloseTo(100 / 125, 6);
  });

  it('keeps the slider when a BPM is typed after it', async () => {
    await slider(OCTAVE_UP);
    type(100);
    expect(sent.tempo).toBeCloseTo((100 / 125) * 2, 6);
    expect(sent.pitch).toBeCloseTo(2, 6);
  });

  it('plays at the typed BPM and the slider after Stop and Play, and follows the next typed BPM', async () => {
    type(100);
    await slider(OCTAVE_UP);
    await play(); // Stop left the typed BPM in the transport (stopKeepsTypedStartTempo.test.ts)
    expect(sent.tempo).toBeCloseTo((100 / 125) * 2, 6);
    type(125);
    expect(sent.tempo).toBeCloseTo(2, 6);
  });

  it('plays an untouched song, and a module built at Play, at factor 1', async () => {
    await play();
    expect(sent.tempo).toBe(1);
    useFormatStore.setState({ libopenmptFileData: null }); // its module is built at the transport's BPM
    useTransportStore.getState().setBPM(90);
    expect(liveTrackerSong().libopenmptStartBpm).toBeUndefined();
  });

  it('lands back on the typed BPM and the slider after a tape stop', async () => {
    type(100);
    await slider(OCTAVE_UP);
    const tape = await getTransportRateTarget();
    tape!.setRate(0.5);
    expect(sent.tempo).toBeCloseTo(100 / 125, 6);
    tape!.setRate(1);
    expect(sent.tempo).toBeCloseTo((100 / 125) * 2, 6);
    expect(sent.pitch).toBeCloseTo(2, 6);
  });
});
