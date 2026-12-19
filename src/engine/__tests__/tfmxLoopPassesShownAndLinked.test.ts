/**
 * A TFMX track that loops over a few notes until its step ends plays every pass, but the grid showed the pass once
 * and left the rest of the step empty (owner 2026-12-18 on 8e87404d2f: "i see regular long gaps with music playing
 * but no notes"). Owner decision: "unroll as ghost rows/duplicates but editing any of them should edit all". Then: "repeated loops
 * should not be dimmed they should just be repeated": a later pass looks exactly like its source row.
 *
 * 1. Fed with the real decoder's position stream: every command a track is on (a held note, or the wait after a
 *    note) has a grid cell at the time it plays, on every loop pass.
 * 2. Through the real open path and the pattern editor's own cell edit: a note typed on a later pass writes the
 *    one stored command, and every cell of that command shows it.
 * The unedited export staying the file is held by tfmxExportByteExact.test.ts and tfmxEditNotes.test.ts.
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

import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { loadTfmxWalkModule } from '@/engine/__tests__/helpers/tfmxWalkHost';
import { createTfmxTrackRows, tfmxTicksPassed } from '@/engine/tfmx/tfmxPlayPosition';
import { tfmxCommandTicks } from '@/lib/import/formats/TFMXParser';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import type { TFMXNativeData } from '@/types/tfmxNative';

const DIR = 'public/data/songs/tfmx';
const SECONDS = 60, RATE = 44100, REPORT = 1024;
const bytesOf = (rel: string): ArrayBuffer => {
  const b = readFileSync(rel);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

/** Every cell of grid pattern p that shows the command at a file offset: offset -> [row, column, ...]. */
function cellsOf(layout: UADEPatternLayout, native: TFMXNativeData, p: number, rowCount: number): Map<number, number[]> {
  const at = new Map<number, number[]>();
  const add = (offset: number, row: number, ch: number) => { if (offset >= 0) at.set(offset, [...(at.get(offset) ?? []), row, ch]); };
  for (let ch = 0; ch < layout.numChannels; ch++) for (let row = 0; row < rowCount; row++) add(layout.getCellFileOffset!(p, row, ch), row, ch);
  const stack = native.gridStackOffsets?.[p] ?? [];
  for (let i = 0; i < stack.length; i += 3) add(stack[i], stack[i + 2], stack[i + 1]);
  return at;
}

describe.each(['hbtitle', 'turrican_bonus'])('TFMX loop passes are in the grid: mdat.%s', (name) => {
  it('every command a track is on has a grid cell at the time it plays', async () => {
    const mdat = new Uint8Array(bytesOf(`${DIR}/mdat.${name}`)), smpl = bytesOf(`${DIR}/smpl.${name}`);
    const song = await parseModuleToSong(new File([mdat], 'mdat.x'), undefined, undefined, undefined, new Map([['smpl.x', smpl]]));
    const native = song.tfmxNative!, layout = song.uadePatternLayout!;
    const perRow = native.gridTicksPerRow!;
    expect(native.gridRepeats!.some((flat) => flat.length > 0), 'the song has looped tracks').toBe(true);
    const session = (await loadTfmxWalkModule()).open(mdat, native.activeSubsong ?? 0, new Uint8Array(smpl));
    const trackRows = createTfmxTrackRows();
    const shown = new Map<number, Map<number, number[]>>();
    let lastPhase = -1, notes = 0;
    const bad: string[] = [];
    for (let samples = REPORT; samples <= SECONDS * RATE; samples += REPORT) {
      session.render(REPORT);
      const tracks = session.tracks()!, clock = session.tickClock()!;
      const passed = tfmxTicksPassed(REPORT, clock[1], Math.max(0, lastPhase), clock[0]);
      lastPhase = clock[0];
      const pattern = native.gridSteps.indexOf(tracks[0]);
      if (pattern < 0) continue;
      const rowCount = song.patterns[pattern].length;
      const row = trackRows(layout, native, pattern, rowCount, tracks, clock[0], passed)(0, true)[0];
      const now = row * perRow;
      if (!shown.has(pattern)) shown.set(pattern, cellsOf(layout, native, pattern, rowCount));
      for (let t = 0; 2 + 2 * t < tracks.length; t++) {
        const offset = tracks[1 + 2 * t], wait = tracks[2 + 2 * t];
        // The decoder names the command a track is on: a note that holds its voice, or the wait that follows a note.
        if (offset < 0 || offset + 3 >= mdat.length) continue;
        notes++;
        // The track is on this command: it read it at most its hold ago and, by the decoder's count, at most `wait` ticks from now.
        const from = now - tfmxCommandTicks(mdat, offset) - perRow - 1, to = now + Math.max(0, wait) + perRow + 1;
        const cells = shown.get(pattern)!.get(offset) ?? [];
        let hit = false;
        for (let i = 0; i < cells.length && !hit; i += 2) { const tick = native.gridRowTicks[pattern][cells[i]]; hit = tick >= from && tick <= to; }
        if (!hit) bad.push(`${(samples / RATE).toFixed(2)} s pattern ${pattern} row ${row.toFixed(1)} track ${t}: command at 0x${offset.toString(16)} is on rows ${cells.filter((_, i) => i % 2 === 0).join(',') || 'none'}`);
      }
    }
    expect(notes).toBeGreaterThan(1000);
    expect(bad.slice(0, 12), `${bad.length} of ${notes} track reports have no cell`).toEqual([]);
  }, 120000);
});

describe('TFMX: a note typed on a later loop pass edits the one command (mdat.hbtitle)', { timeout: 300000 }, () => {
  beforeAll(async () => {
    await import('@stores');
    const { setDevilboxAudioContext } = await import('@/utils/audio-context');
    setDevilboxAudioContext({ sampleRate: 44100, currentTime: 0 } as unknown as AudioContext);
  }, 300000);

  it('the stored command changes once and every pass shows the new note', async () => {
    const original = new Uint8Array(bytesOf(`${DIR}/mdat.hbtitle`));
    const { openSong } = await import('@/lib/song/openSong');
    const r = await openSong({ kind: 'bytes', name: 'mdat.hbtitle', bytes: bytesOf(`${DIR}/mdat.hbtitle`), companions: new Map([['smpl.hbtitle', bytesOf(`${DIR}/smpl.hbtitle`)]]) }, { origin: 'mcp' });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const { useFormatStore } = await import('@stores/useFormatStore');
    const { useTrackerStore } = await import('@stores/useTrackerStore');
    const layout = useFormatStore.getState().uadePatternLayout!, native = useFormatStore.getState().tfmxNative!;
    const patterns = useTrackerStore.getState().patterns;

    // a repeat cell (a later pass) that holds a note
    let found: { p: number; row: number; ch: number; offset: number; note: number } | null = null;
    for (let p = 0; p < patterns.length && !found; p++) {
      const flat = native.gridRepeats![p] ?? [];
      for (let i = 0; i < flat.length && !found; i += 2) {
        const row = flat[i], ch = flat[i + 1], note = patterns[p].channels[ch].rows[row].note ?? 0;
        const offset = layout.getCellFileOffset!(p, row, ch);
        if (note > 0 && note < 90 && offset >= 0 && original[offset] < 0x7F) found = { p, row, ch, offset, note };
      }
    }
    expect(found, 'the song has a note on a later loop pass').not.toBeNull();
    const { p, row, ch, offset, note } = found!;
    expect(cellsOf(layout, native, p, patterns[p].length).get(offset)!.length / 2, 'the command is shown more than once').toBeGreaterThan(1);

    useTrackerStore.getState().setCell(ch, row, { note: note + 1 }, p);
    await new Promise((done) => setTimeout(done, 150));

    const after = useTrackerStore.getState().patterns, layoutAfter = useFormatStore.getState().uadePatternLayout!, nativeAfter = useFormatStore.getState().tfmxNative!;
    const data = new Uint8Array(useFormatStore.getState().tfmxFileData!);
    const changed: number[] = [];
    for (let i = 0; i < original.length; i++) if (data[i] !== original[i]) changed.push(i);
    expect(changed, 'only the note byte of the one stored command changed').toEqual([offset]);
    expect(data[offset]).toBe(original[offset] + 1);
    // every pattern that shows the command (a track pattern is used by many steps), every pass
    let copies = 0;
    for (let q = 0; q < after.length; q++) {
      const cells = cellsOf(layoutAfter, nativeAfter, q, after[q].length).get(offset) ?? [];
      for (let i = 0; i < cells.length; i += 2) {
        if (layoutAfter.getCellFileOffset!(q, cells[i], cells[i + 1]) !== offset) continue; // a stacked command is not the cell's note
        expect(after[q].channels[cells[i + 1]].rows[cells[i]].note, `pattern ${q} row ${cells[i]} column ${cells[i + 1]}`).toBe(note + 1);
        copies++;
      }
    }
    expect(copies).toBeGreaterThan(1);
    expect(nativeAfter.gridRepeats![p].length, 'the later passes are still marked').toBeGreaterThan(0);
  });
});
