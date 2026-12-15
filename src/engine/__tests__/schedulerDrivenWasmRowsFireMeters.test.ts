/**
 * RK-JOURNEY-VU-SILENT: a WASM engine that posts no position (Ron Klaren, ...) plays under the TS scheduler with
 * suppressNotes. Since 5ca0804618 nothing on that path fired the row's meters (no triggerNote, no
 * dispatchEnginePosition), so a channel lit only when its waveform jumped >0.1 in one frame: soft-attack voices
 * (rk.journey channel 1) never moved. processTick now fires the row's notes like dispatchEnginePosition does.
 * Real replayer, real rk.journey grid.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { TrackerReplayer } from '../TrackerReplayer';
import { parseRonKlarenFile } from '@/lib/import/formats/RonKlarenParser';
import { isPitchedNote } from '@/lib/tracker/noteValue';
import { useTrackerStore } from '@stores/useTrackerStore';

const meter = vi.hoisted(() => ({ hits: [] as number[] }));

vi.mock('tone', async (orig) => {
  const transport = { bpm: { value: 125 }, state: 'stopped', stop() {}, start() {}, cancel() {}, pause() {} };
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {}, setValueAtTime() {}, cancelScheduledValues() {} } });
  return { ...(await orig<object>()), Gain: function () { return node(); }, Player: function () { return { ...node(), stop() {}, volume: { value: 0 } }; }, Panner: function () { return { ...node(), pan: { value: 0 } }; }, getContext: () => ({ rawContext: { state: 'running' }, resume: async () => undefined }), start: async () => undefined, context: { rawContext: { state: 'running' }, resume: async () => undefined }, now: () => 10, getTransport: () => transport, getDraw: () => ({ schedule: (fn: () => void) => fn(), cancel() {} }) };
});
vi.mock('../StereoSeparationNode', () => ({
  StereoSeparationNode: function () { return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setSeparation() {}, dispose() {} }; },
}));
vi.mock('@/utils/audio-context', async (orig) => ({ ...(await orig<object>()), getNativeAudioNode: () => null }));
vi.mock('../ToneEngine', () => {
  const engine = new Proxy({}, { get: (_t, key) => (key === 'triggerChannelMeter' ? (ch: number) => meter.hits.push(ch) : () => undefined) });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useMixerStore', async (orig) => ({ ...(await orig<object>()), scheduleWasmEffectRebuild: vi.fn() }));
vi.mock('../dj/DeckScratchBuffer', () => ({
  DeckScratchBuffer: function () { return new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : () => undefined) }); },
  TRACKER_SCRATCH_BUFFER_ID: 'tracker',
}));
vi.mock('@lib/import/wasm/OpenMPTSoundlib', () => ({ destroyModule: async () => undefined, createNewModule: async () => false }));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

describe('a scheduler-driven WASM song fires its row meters', () => {
  it('every rk.journey channel with a note on a row flashes its meter on that row', () => {
    const song = parseRonKlarenFile(new Uint8Array(readFileSync('public/data/songs/ron-klaren/rk.journey')), 'rk.journey')!;
    useTrackerStore.setState({ patterns: song.patterns } as never);
    const replayer = new TrackerReplayer();
    replayer.loadSong(song);
    replayer.setSuppressNotes(true);
    const r = replayer as unknown as { playing: boolean; currentTick: number; speed: number; processTick(t: number): void };
    r.playing = true;
    const expected = new Set<number>();
    const pattern = song.patterns[song.songPositions[0]];
    for (let row = 0; row < pattern.length; row++) {
      pattern.channels.forEach((c, ch) => { if (isPitchedNote(c.rows[row]?.note)) expected.add(ch); });
    }
    for (let i = 0; i < pattern.length * Math.max(1, r.speed); i++) r.processTick(10 + i * 0.02);
    expect(expected.size, 'the first pattern has notes').toBeGreaterThan(1);
    expect(new Set(meter.hits), 'meters fired per channel').toEqual(expected);
  });
});
