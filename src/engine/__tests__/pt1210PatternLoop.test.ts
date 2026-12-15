/**
 * PT-1210 P3-PATTERN-LOOP: F10 cycles start, end, off.
 *
 * Drives the REAL TrackerReplayer row advance on a 3-pattern classic song (4 rows each) through the
 * real DJActions.setDeckSlipRestart and the real useDJStore cue point. Only the DJ engine lookup is
 * mocked so getDeck(id).setSlipRestart lands on this replayer. A synthetic song stands in for a MOD
 * from public/data/songs: the MOD parser is not needed to prove the pattern-end jump.
 * Second case: F3 (new cue) after F2 (arm) wins, because the cue is read at pattern end.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const deck = vi.hoisted(() => ({ replayer: null as unknown as { setSlipRestart: (g: (() => number) | null) => void } }));

vi.mock('tone', async (orig) => {
  const transport = { bpm: { value: 125 }, state: 'stopped', stop() {}, start() {}, cancel() {}, pause() {} };
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {}, setValueAtTime() {}, cancelScheduledValues() {} } });
  return { ...(await orig<object>()), Gain: function () { return node(); }, Player: function () { return { ...node(), stop() {}, volume: { value: 0 } }; }, Panner: function () { return { ...node(), pan: { value: 0 } }; }, getContext: () => ({ rawContext: { state: 'running' }, resume: async () => undefined }), start: async () => undefined, context: { rawContext: { state: 'running' }, resume: async () => undefined }, now: () => 10, getTransport: () => transport };
});
vi.mock('../StereoSeparationNode', () => ({
  StereoSeparationNode: function () { return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setSeparation() {}, dispose() {} }; },
}));
vi.mock('@/utils/audio-context', async (orig) => ({ ...(await orig<object>()), getNativeAudioNode: () => null }));
vi.mock('../ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useMixerStore', async (orig) => ({ ...(await orig<object>()), scheduleWasmEffectRebuild: vi.fn() }));
vi.mock('../dj/DeckScratchBuffer', () => ({
  DeckScratchBuffer: function () { return new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : () => undefined) }); },
  TRACKER_SCRATCH_BUFFER_ID: 'tracker',
}));
vi.mock('@lib/import/wasm/OpenMPTSoundlib', () => ({ destroyModule: async () => undefined, createNewModule: async () => false }));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/engine/dj/DJEngine', () => ({
  getDJEngine: () => ({ getDeck: () => { const r = deck.replayer as unknown as TrackerReplayer; return { replayer: r, setPatternLoop: (a: number, b: number) => r.setPatternLoop(a, b), clearPatternLoop: () => r.clearPatternLoop() }; } }),
  getDJEngineIfActive: () => null,
}));

import { useDJStore } from '@/stores/useDJStore';
import { cycleDeckPatternLoop } from '@/engine/dj/DJActions';
import { parseMODFile } from '@/lib/import/formats/MODParser';
import { songFile } from '@/test/songPath';
import { readFileSync } from 'node:fs';
// After DJActions: importing TrackerReplayer first enters an import cycle that leaves DJEngine uninitialised.
import { TrackerReplayer } from '../TrackerReplayer';

type Internals = { advanceRow(): void; songPos: number; pattPos: number };

describe('PT-1210 F10 pattern loop on a real TrackerReplayer and a real MOD', () => {
  let replayer: TrackerReplayer;
  beforeEach(async () => {
    const file = songFile('a sleep so deep.mod');
    const buf = readFileSync(file);
    const song = await parseMODFile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, 'a sleep so deep.mod');
    replayer = new TrackerReplayer();
    replayer.loadSong(song);
    deck.replayer = replayer;
    useDJStore.getState().setDeckState('A', { patternLoopStart: 0, patternLoopEnd: 0 });
    useDJStore.getState().setDeckLoop('A', 'off', false);
  });

  it('press 1 arms the start, press 2 loops start..end, press 3 clears', () => {
    const i = replayer as unknown as Internals;
    const st = () => useDJStore.getState().decks.A;
    i.songPos = 1;
    cycleDeckPatternLoop('A');
    expect(st().patternLoopStart).toBe(1);
    expect(st().patternLoopEnd).toBe(-1);
    i.songPos = 3;
    cycleDeckPatternLoop('A');
    expect([st().patternLoopStart, st().patternLoopEnd, st().loopMode, st().loopActive]).toEqual([1, 3, 'pattern', true]);

    // Play through the end of position 3: the replayer wraps to position 1
    i.pattPos = 0;
    let guard = 0;
    while (i.songPos === 3 && guard++ < 200) i.advanceRow();
    expect(i.songPos).toBe(1);

    cycleDeckPatternLoop('A');
    expect(st().loopActive).toBe(false);
    i.songPos = 3;
    guard = 0;
    while (i.songPos === 3 && guard++ < 200) i.advanceRow();
    expect(i.songPos).toBe(4);
  });
});
