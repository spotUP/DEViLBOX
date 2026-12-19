/**
 * Owner 2026-12-19 (mdat.hbtitle, stopped, pattern 4): "when i step the pattern with the arrow keys it changes
 * data for every step".
 *
 * Not reproduced at the store: the arrow keys call useCursorStore.moveCursor, and stepping through a pattern with
 * looped rows changes no file byte, no cell and no store reference, before or after an edit of a looped note.
 * This pins that: a cursor step never writes pattern data. The grid drawing itself (render worker) is not covered.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));
vi.mock('@engine/TrackerReplayer', async (orig) => {
  const replayer: object = new Proxy({}, { get: () => () => undefined });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => null };
});

const DIR = 'public/data/songs/tfmx';
const bytesOf = (rel: string): ArrayBuffer => { const b = readFileSync(rel); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

describe('TFMX: stepping the cursor through looped rows changes no data (mdat.hbtitle)', { timeout: 300000 }, () => {
  beforeAll(async () => {
    await import('@stores');
    const { setDevilboxAudioContext } = await import('@/utils/audio-context');
    setDevilboxAudioContext({ sampleRate: 44100, currentTime: 0 } as unknown as AudioContext);
  }, 300000);

  it('file bytes, cells and store references stay as they are, before and after an edit of a looped note', async () => {
    const original = new Uint8Array(bytesOf(`${DIR}/mdat.hbtitle`));
    const { openSong } = await import('@/lib/song/openSong');
    const r = await openSong({ kind: 'bytes', name: 'mdat.hbtitle', bytes: bytesOf(`${DIR}/mdat.hbtitle`), companions: new Map([['smpl.hbtitle', bytesOf(`${DIR}/smpl.hbtitle`)]]) }, { origin: 'mcp' });
    expect(r.ok).toBe(true);
    const { useFormatStore } = await import('@stores/useFormatStore');
    const { useTrackerStore } = await import('@stores/useTrackerStore');
    const { useCursorStore } = await import('@stores/useCursorStore');
    const cells = () => JSON.stringify(useTrackerStore.getState().patterns.map((p) => p.channels.map((c) => c.rows)));
    const changedBytes = () => { const d = new Uint8Array(useFormatStore.getState().tfmxFileData!); const out: number[] = []; for (let i = 0; i < original.length; i++) if (d[i] !== original[i]) out.push(i); return out.join(','); };
    const refs = () => [useTrackerStore.getState().patterns, useFormatStore.getState().tfmxNative, useFormatStore.getState().uadePatternLayout, useFormatStore.getState().tfmxFileData];
    const stepDown = async () => { for (let i = 0; i < 12; i++) { useCursorStore.getState().moveCursor('down'); await wait(30); } };

    const flat = useFormatStore.getState().tfmxNative!.gridRepeats?.[4] ?? [];
    expect(flat.length, 'pattern 4 has looped rows').toBeGreaterThan(0);
    useTrackerStore.getState().setCurrentPattern(4);
    await wait(50);
    const startRow = useCursorStore.getState().cursor.rowIndex;

    const before = cells(), refsBefore = refs();
    await stepDown();
    expect(useCursorStore.getState().cursor.rowIndex, 'the cursor moved').not.toBe(startRow);
    expect(changedBytes()).toBe('');
    expect(cells() === before, 'cells unchanged').toBe(true);
    refs().forEach((ref, i) => expect(ref, `store reference ${i}`).toBe(refsBefore[i]));

    // An edit of a looped note changes the file once; the steps after it change nothing more.
    const patterns = useTrackerStore.getState().patterns;
    let cell: { row: number; ch: number; note: number } | null = null;
    for (let i = 0; i < flat.length && !cell; i += 2) { const note = patterns[4].channels[flat[i + 1]].rows[flat[i]].note ?? 0; if (note > 0 && note < 90) cell = { row: flat[i], ch: flat[i + 1], note }; }
    expect(cell, 'a looped note in pattern 4').not.toBeNull();
    useTrackerStore.getState().setCell(cell!.ch, cell!.row, { note: cell!.note + 1 }, 4);
    await wait(300);
    const afterEdit = cells(), bytesAfterEdit = changedBytes(), refsAfterEdit = refs();
    expect(bytesAfterEdit, 'the edit reached the file').not.toBe('');
    await stepDown();
    expect(changedBytes()).toBe(bytesAfterEdit);
    expect(cells() === afterEdit, 'cells unchanged').toBe(true);
    refs().forEach((ref, i) => expect(ref, `store reference ${i}`).toBe(refsAfterEdit[i]));
  });
});
