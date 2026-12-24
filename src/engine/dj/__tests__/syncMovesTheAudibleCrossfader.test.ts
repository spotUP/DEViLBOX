/**
 * The audible crossfader follows the store's crossfader.
 *
 * Owner 2026-10-11: deck B playing, crossfader fully on B, SYNC on deck A ->
 * both decks audible at once. syncDeckBPM wrote the crossfader to the store
 * only; the mixer stayed at 0.5 (both decks at 71 %) while the fader showed B.
 * Ten call sites wrote the store and each had to remember the mixer too.
 * DJEngine now makes the mixer follow the store, so none can drift.
 *
 * Drives the real DJEngine constructor and syncDeckBPM; the audio nodes are
 * stand-ins (no AudioContext in the test).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mixerCalls: number[] = [];
const mixerState = { position: 0.5, curve: 'smooth' as string };

vi.mock('../DJMixerEngine', () => ({
  DJMixerEngine: class {
    inputA = {}; inputB = {}; inputC = {};
    setCueEngine() {}
    getOutputNode() { return {}; }
    getMasterGain() { return { connect() {} }; }
    setCrossfader(p: number) { mixerCalls.push(p); mixerState.position = p; }
    getCrossfader() { return mixerState.position; }
    setCurve(c: string) { mixerState.curve = c; }
    getCurve() { return mixerState.curve; }
    dispose() {}
  },
}));
const cueCalls = vi.hoisted(() => [] as string[]);
vi.mock('../DJCueEngine', () => ({
  DJCueEngine: class { getMasterTap() { return {}; } setMasterDelaySink() {} init() { return Promise.resolve(); } dispose() {}
    setSplitStereo(on: boolean) { cueCalls.push(on ? 'split on' : 'split off'); }
    setCueDevice(id: string | null) { cueCalls.push(`device ${id}`); return Promise.resolve(); } },
}));
vi.mock('../DJMicEngine', () => ({ DJMicEngine: class { dispose() {} } }));
vi.mock('../DeckEngine', () => ({
  DeckEngine: class {
    playbackMode = 'audio';
    replayer = { getSong: () => null };
    stop() {}
    dispose() {}
    play() { return Promise.resolve(); }
    // The DJEngine constructor wires the scratch sinks on every deck (351a0cf29).
    setScratchCrossfaderSink() {}
    setScratchEffectSink() {}
  },
}));

import { useDJStore } from '@/stores/useDJStore';
import { getDJEngine } from '../DJEngine';
import { syncDeckBPM } from '../DJActions';

describe('the mixer follows the store crossfader', () => {
  beforeEach(() => {
    mixerCalls.length = 0;
  });

  it('SYNC on a stopped deck A (auto-starts) moves the audible mix fully to deck B, not just the fader on screen', () => {
    getDJEngine();
    useDJStore.getState().setCrossfader(0.5);
    useDJStore.getState().setDeckState('B', { fileName: 'b.mod', detectedBPM: 140, isPlaying: true });
    useDJStore.getState().setDeckState('A', { fileName: 'a.mod', detectedBPM: 125, isPlaying: false });

    syncDeckBPM('A');

    expect(useDJStore.getState().crossfaderPosition).toBe(1);
    expect(mixerState.position).toBe(1);
  });

  it('SYNC on a playing (on-air) deck changes tempo only: the crossfader stays put', () => {
    getDJEngine();
    useDJStore.getState().setCrossfader(0.3);
    useDJStore.getState().setDeckState('A', { fileName: 'a.mod', detectedBPM: 125, isPlaying: true });
    useDJStore.getState().setDeckState('B', { fileName: 'b.mod', detectedBPM: 140, isPlaying: true });

    syncDeckBPM('B');

    expect(useDJStore.getState().crossfaderPosition).toBe(0.3);
    expect(mixerState.position).toBe(0.3);
  });

  it('a store-only crossfader write reaches the mixer', () => {
    getDJEngine();
    useDJStore.getState().setCrossfader(0.25);
    expect(mixerCalls.at(-1)).toBe(0.25);
  });
});

describe('the cue engine follows the store cue mode', () => {
  it('split output on re-routes the cue; off gives it back to the chosen headphone device', () => {
    getDJEngine();
    cueCalls.length = 0;
    useDJStore.getState().setCueDevice('headphones');
    useDJStore.getState().setCueMode('split-stereo');
    expect(cueCalls).toEqual(['split on']);
    useDJStore.getState().setCueMode('none');
    expect(cueCalls).toEqual(['split on', 'split off', 'device headphones']);
  });
});
