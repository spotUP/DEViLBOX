/**
 * VU-ON-ENGINE-ROWS: a registry engine that reports its own position (nuade, EaglePlayer, Ron Klaren, ...) plays while
 * the TS scheduler runs on its own clock. The playhead followed the engine, but the meters flashed the scheduler's rows
 * and the engine's level jumps besides: ghost flashes on terramex.bds. Now each row the engine reports flashes its notes
 * once and nothing else does. Real replayer, real terramex.bds grid, engine ticks through GridFollow (as EaglePlayer
 * reports them), meter flashes held against UADE's own note-ons (independent oracle) for the first 30 s.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { TrackerReplayer } from '../TrackerReplayer';
import { parseBenDaglishSIDFile } from '@/lib/import/formats/BenDaglishSIDParser';
import { GridFollow, songTickGrid } from '../replayer/tickGridFollow';
import { ChannelMeterFeed, registerChannelMeterSink } from '../tone/channelMeterFeed';
import { useTrackerStore } from '@stores/useTrackerStore';
import { uadeNoteOnsMs, matchOnsets } from './gridOracle';

const meter = vi.hoisted(() => ({ hits: [] as Array<{ ch: number; ms: number }>, ms: 0 }));

vi.mock('tone', async (orig) => {
  const transport = { bpm: { value: 125 }, state: 'stopped', stop() {}, start() {}, cancel() {}, pause() {} };
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {}, setValueAtTime() {}, cancelScheduledValues() {} } });
  return { ...(await orig<object>()), Gain: function () { return node(); }, Player: function () { return { ...node(), stop() {}, volume: { value: 0 } }; }, Panner: function () { return { ...node(), pan: { value: 0 } }; }, getContext: () => ({ rawContext: { state: 'running', currentTime: 10 }, resume: async () => undefined }), start: async () => undefined, context: { rawContext: { state: 'running' }, resume: async () => undefined }, now: () => 10, getTransport: () => transport, getDraw: () => ({ schedule: (fn: () => void) => fn(), cancel() {} }) };
});
vi.mock('../StereoSeparationNode', () => ({
  StereoSeparationNode: function () { return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setSeparation() {}, dispose() {} }; },
}));
vi.mock('@/utils/audio-context', async (orig) => ({ ...(await orig<object>()), getNativeAudioNode: () => null }));
vi.mock('../ToneEngine', () => {
  const engine = new Proxy({}, { get: (_t, key) => (key === 'triggerChannelMeter' ? (ch: number) => meter.hits.push({ ch, ms: meter.ms }) : () => undefined) });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useMixerStore', async (orig) => ({ ...(await orig<object>()), scheduleWasmEffectRebuild: vi.fn() }));
vi.mock('../dj/DeckScratchBuffer', () => ({
  DeckScratchBuffer: function () { return new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : () => undefined) }); },
  TRACKER_SCRATCH_BUFFER_ID: 'tracker',
}));
vi.mock('@lib/import/wasm/OpenMPTSoundlib', () => ({ destroyModule: async () => undefined, createNewModule: async () => false }));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

const SONG = 'public/data/songs/ben-daglish-sid/terramex.bds';

describe('engine-reported rows drive the channel meters', () => {
  it('terramex.bds: one flash per note the engine plays, none from scheduler rows or level jumps', { timeout: 120000 }, async () => {
    const bytes = new Uint8Array(readFileSync(SONG));
    const song = await parseBenDaglishSIDFile(bytes.slice().buffer, 'terramex.bds');
    useTrackerStore.setState({ patterns: song.patterns } as never);
    const replayer = new TrackerReplayer();
    replayer.loadSong(song);
    replayer.setSuppressNotes(true);
    const r = replayer as unknown as {
      playing: boolean; processTick(t: number): void; driveMetersFromEngineRows(on: boolean): void;
      engineRowReported(row: number, songPos: number): void;
    };
    r.playing = true;
    r.driveMetersFromEngineRows(true);   // play() does this when a registry engine reports positions
    const follow = new GridFollow();
    follow.setGrid(songTickGrid(song, song.eaglePlayerTickGrid));
    follow.onPosition((p) => r.engineRowReported(p.row, p.songPos));
    // The engine's level jumps reach the same meters.
    const sink = { updateRealtimeChannelLevels() {}, triggerChannelMeter: (ch: number) => meter.hits.push({ ch, ms: meter.ms }) };
    registerChannelMeterSink(sink);
    const feed = new ChannelMeterFeed();
    for (let tick = 0; tick < 1500; tick++) {   // 30 s of 50 Hz player ticks
      meter.ms = tick * 20;
      follow.followTicks(tick);
      r.processTick(10 + tick * 0.02);           // the TS scheduler runs beside the engine
      feed.report(tick % 2 ? [0, 0, 0, 0] : [0.5, 0.5, 0.5, 0.5]);
    }
    registerChannelMeterSink(null);
    const hits = [0, 1, 2, 3].map((v) => meter.hits.filter((h) => h.ch === v).map((h) => h.ms));
    const uade = await uadeNoteOnsMs(bytes, 'terramex.bds', 30, 40, 'volRise');
    for (const v of [0, 1, 2]) expect(hits[v].length, `voice ${v} flashes vs UADE note-ons`).toBe(uade.ons[v].length);
    const m = matchOnsets(hits, uade.ons);
    expect(m.total).toBeGreaterThan(100);
    expect(m.matched / m.total, `matched ${m.matched}/${m.total} at offset ${m.offset} ms`).toBeGreaterThan(0.97);
  });
});
