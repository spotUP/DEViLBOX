/**
 * XM-POSITION-OVERFLOW: an XM plays in libopenmpt while the TrackerReplayer scheduler runs with notes
 * suppressed, and usePatternPlayback copies that scheduler's onRowChange position into
 * useWasmPositionStore (the position the status bar and MCP show). The owner saw "100+ of 64".
 *
 * Drives the REAL TrackerReplayer row advance on a 64-entry order list (patterns of 4 rows) with notes
 * suppressed, past the song end, after a Right Shift restart (forcePosition(current, 0)), after a Play
 * Song start from a cursor row, with a restart position, and with Bxx / Dxx jumps past the end. Every
 * reported position must stay inside 0..63 and the song end must go to the restart position.
 * Bxx/Dxx are set the way processRowForSynths sets them (songPos = param - 1, posJumpFlag / pBreakPos).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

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

import { TrackerReplayer } from '../TrackerReplayer';
import type { TrackerSong } from '../TrackerReplayer';

const ORDER_LEN = 64;
const ROWS = 4;
const pat = (id: string) => ({ id, name: id, length: ROWS, channels: [] });
const makeSong = (format: string, restartPosition: number): TrackerSong => ({
  name: 'x', format, patterns: [pat('p0'), pat('p1'), pat('p2')], instruments: [],
  songPositions: Array.from({ length: ORDER_LEN }, (_, i) => i % 3),
  songLength: ORDER_LEN, restartPosition, numChannels: 4, initialSpeed: 6, initialBPM: 125,
} as unknown as TrackerSong);

type Internals = { advanceRow(): void; songPos: number; pattPos: number; posJumpFlag: boolean; pBreakPos: number };

function setup(format: string, restartPosition = 0) {
  const r = new TrackerReplayer();
  r.loadSong(makeSong(format, restartPosition));
  r.setSuppressNotes(true);
  const seen: number[] = [];
  r.onRowChange = (_row, _pat, pos) => { seen.push(pos); };
  return { r, i: r as unknown as Internals, seen };
}

const inOrder = (p: number) => p >= 0 && p < ORDER_LEN;

describe.each(['XM', 'MOD', 'S3M', 'IT'])('%s scheduler position stays inside the order list', (format) => {
  let r: TrackerReplayer; let i: Internals; let seen: number[];
  beforeEach(() => { ({ r, i, seen } = setup(format)); });

  it('plays three times through the song with notes suppressed', () => {
    for (let n = 0; n < ORDER_LEN * ROWS * 3; n++) i.advanceRow();
    expect(seen.filter((p) => !inOrder(p))).toEqual([]);
    expect(Math.max(...seen)).toBe(ORDER_LEN - 1);
    expect(inOrder(r.getSongPos())).toBe(true);
  });

  it('Right Shift restart near the end, then past the end', () => {
    for (let n = 0; n < 62 * ROWS; n++) i.advanceRow();
    r.forcePosition(r.getSongPos(), 0);
    for (let n = 0; n < ROWS * 4; n++) i.advanceRow();
    expect(seen.filter((p) => !inOrder(p))).toEqual([]);
    expect(r.getSongPos()).toBe(2);
  });

  it('Play Song from a cursor row past the pattern end of the last position', () => {
    r.forcePosition(ORDER_LEN - 1, 40);
    i.advanceRow();
    expect(r.getSongPos()).toBe(0);
    expect(r.getPattPos()).toBe(0);
  });
});

describe('XM restart position and jumps past the end', () => {
  it('song end goes to the restart position', () => {
    const { r, i, seen } = setup('XM', 10);
    for (let n = 0; n < ORDER_LEN * ROWS + 1; n++) i.advanceRow();
    expect(seen.filter((p) => !inOrder(p))).toEqual([]);
    expect(r.getSongPos()).toBe(10);
  });

  it('a restart position outside the order list goes to 0', () => {
    const { r, i } = setup('XM', 100);
    for (let n = 0; n < ORDER_LEN * ROWS + 1; n++) i.advanceRow();
    expect(r.getSongPos()).toBe(0);
  });

  it('Bxx past the end (B80) goes to the restart position', () => {
    const { r, i, seen } = setup('XM', 5);
    i.songPos = 0x80 - 1; i.posJumpFlag = true;
    i.advanceRow();
    expect(seen).toEqual([5]);
    expect(r.getSongPos()).toBe(5);
  });

  it('Dxx on the last position goes to the restart position at the break row', () => {
    const { r, i } = setup('XM', 7);
    r.forcePosition(ORDER_LEN - 1, 1);
    i.pBreakPos = 2; i.posJumpFlag = true;
    i.advanceRow();
    expect(r.getSongPos()).toBe(7);
    expect(r.getPattPos()).toBe(2);
  });
});
