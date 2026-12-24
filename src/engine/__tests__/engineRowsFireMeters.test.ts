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
import { parseJasonBrookeFile } from '@/lib/import/formats/JasonBrookeParser';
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

describe('engine-reported tempo', () => {
  it('shows a Psycle song\'s own tempo command in the transport while it plays, and not on a DJ deck', async () => {
    const file = readFileSync('public/data/songs/psycle/acidate.psy');
    const { parsePsycleFile } = await import('@/lib/import/formats/CpsycleParser');
    const { useTransportStore } = await import('@/stores/useTransportStore');
    const replayer = new TrackerReplayer();
    replayer.loadSong(await parsePsycleFile(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, 'acidate.psy'));
    const r = replayer as unknown as { playing: boolean; isDJDeck: boolean; engineTempoReported(speed: number, bpm: number): void };
    const shown = () => { const { speed, bpm } = useTransportStore.getState(); return { speed, bpm }; };
    r.playing = true;
    r.engineTempoReported(3, 125);
    r.engineTempoReported(6, 250);
    expect(shown()).toEqual({ speed: 6, bpm: 250 });
    r.isDJDeck = true;
    r.engineTempoReported(3, 140);
    r.isDJDeck = false;
    r.playing = false;
    r.engineTempoReported(3, 150);
    expect(shown()).toEqual({ speed: 6, bpm: 250 });
  });
});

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
  // TFMX-OWNER-FAIL "some vu's are living their own life firing or not firing": every TFMX column has its own rows, and
  // the meters read one shared row index in all of them. Each column fires the notes of the rows it reaches itself.
  it('TFMX hbtitle: a column fires for the notes of its own rows, not for the playhead row of another column', { timeout: 120000 }, async () => {
    const { parseTFMXFile } = await import('@/lib/import/formats/TFMXParser');
    const { tfmxStepChannelRows } = await import('../tfmx/tfmxPlayPosition');
    const { isPitchedNote } = await import('@/lib/tracker/noteValue');
    const b = readFileSync('public/data/songs/tfmx/mdat.hbtitle');
    const song = parseTFMXFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, 'mdat.hbtitle');
    const native = song.tfmxNative!;
    useTrackerStore.setState({ patterns: song.patterns } as never);
    const replayer = new TrackerReplayer();
    replayer.loadSong(song);
    replayer.setSuppressNotes(true);
    const r = replayer as unknown as {
      playing: boolean; driveMetersFromEngineRows(on: boolean): void;
      engineRowReported(row: number, songPos: number, channelRows?: readonly number[]): void;
    };
    r.playing = true;
    r.driveMetersFromEngineRows(true);
    meter.hits.length = 0;
    const columns = song.patterns[0].channels.length;
    const want = new Array<number>(columns).fill(0);
    let columnsApart = 0;
    for (let pos = 0; pos < song.songPositions.length; pos++) {
      const pattern = song.songPositions[pos];
      const reached = Array.from({ length: columns }, () => new Set<number>());
      for (let tick = 0; tick < native.gridStepTicks![pattern]; tick += 0.25) {
        const rows = tfmxStepChannelRows(native, pattern, tick)!;
        if (rows.some((row) => Math.floor(row) !== Math.floor(rows[0]))) columnsApart++;
        rows.forEach((row, ch) => reached[ch].add(Math.floor(row)));
        r.engineRowReported(Math.floor(rows[0]), pos, rows);   // as the TFMX position report gives it
      }
      reached.forEach((set, ch) => set.forEach((row) => { if (isPitchedNote(song.patterns[pattern].channels[ch].rows[row]?.note)) want[ch]++; }));
    }
    expect(columnsApart, 'columns are on different rows of their own').toBeGreaterThan(100);
    expect(want.reduce((a, n) => a + n, 0)).toBeGreaterThan(100);
    const got = want.map((_, ch) => meter.hits.filter((h) => h.ch === ch).length);
    expect(got).toEqual(want);
  });
  // JASON-BROOKE-TRANSPORT-ROW-AHEAD: the scheduler's look-ahead rows reached the transport store while nuade played, so
  // the status bar, minimap and piano roll stood 1-2 rows before the sound.
  it.each([true, false])('pacland.jb song 3: the transport gets the engine rows when the engine reports (%s), else the scheduler rows', async (reports) => {
    const bytes = new Uint8Array(readFileSync('public/data/songs/jason-brooke/pacland.jb'));
    const song = await parseJasonBrookeFile(bytes.slice().buffer, 'pacland.jb', { count: 10, current: 2, fileName: 'pacland.jb' });
    useTrackerStore.setState({ patterns: song.patterns } as never);
    const replayer = new TrackerReplayer();
    replayer.loadSong(song);
    replayer.setSuppressNotes(true);
    const r = replayer as unknown as {
      playing: boolean; processTick(t: number): void; driveMetersFromEngineRows(on: boolean): void;
      engineRowReported(row: number, songPos: number): void;
    };
    r.playing = true;
    r.driveMetersFromEngineRows(true);
    const published: string[] = [];
    replayer.onRowChange = (row, pattern, pos) => published.push(`${pos}:${pattern}:${row}`);
    const engine: string[] = [];
    const follow = new GridFollow();
    follow.setGrid(songTickGrid(song));
    follow.onPosition((p) => {
      const at = `${p.songPos}:${song.songPositions[p.songPos]}:${p.row}`;
      if (engine[engine.length - 1] !== at) engine.push(at);
      r.engineRowReported(p.row, p.songPos);
    });
    const AHEAD = 10;   // scheduler ticks queued before the sound
    for (let tick = 0; tick < 400; tick++) {
      if (reports) follow.followTicks(tick);
      for (let t = tick ? tick + AHEAD : 0; t <= tick + AHEAD; t++) r.processTick(10 + t * 0.02);
    }
    if (reports) {
      expect(engine.length).toBeGreaterThan(20);
      expect(published).toEqual(engine);
    } else {
      expect(published.length).toBeGreaterThan(20);
    }
  });
});
