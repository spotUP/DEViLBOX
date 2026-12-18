/**
 * The TFMX grid scrolls as one, steadily, one row per step of the song (owner 2026-12-18 on ff0ec70152: "Grid stops
 * then jumps", "channels scrolling down and disappearing in the ghost pattern"). Each column ran on its own track's
 * row: a column stopped when its track rested, jumped when it looped, and the centre row (the furthest column) held
 * at a pattern's last row because the pattern ended at the step's last command, not at the step's end
 * (mdat.hbtitle step 4: 9 rows of 16, a 1.3 s stop). Fed with the real decoder's position stream.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/engine/ToneEngine', () => {
  const engine = { releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}), invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn() };
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@stores/useInstrumentTypeStore', () => ({ useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) } }));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { loadTfmxWalkModule } from '@/engine/__tests__/helpers/tfmxWalkHost';
import { createTfmxTrackRows, tfmxTicksPassed } from '@/engine/tfmx/tfmxPlayPosition';

const ROOT = resolve(import.meta.dirname, '../../../..');
const SECONDS = 60, RATE = 44100, REPORT = 1024;

describe.each(['hbtitle', 'turrican_bonus'])('TFMX grid scrolls steadily: mdat.%s', (name) => {
  it('every column is on one row that advances one row per step, with no stop and no jump inside a pattern', async () => {
    const mdat = readFileSync(`${ROOT}/public/data/songs/tfmx/mdat.${name}`), smpl = readFileSync(`${ROOT}/public/data/songs/tfmx/smpl.${name}`);
    const buffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const song = await parseModuleToSong(new File([mdat], 'mdat.x'), undefined, undefined, undefined, new Map([['smpl.x', buffer(smpl)]]));
    const native = song.tfmxNative!, layout = song.uadePatternLayout!;
    const perRow = native.gridTicksPerRow!;
    const session = (await loadTfmxWalkModule()).open(new Uint8Array(mdat), native.activeSubsong ?? 0, new Uint8Array(smpl));
    const trackRows = createTfmxTrackRows();
    let lastPhase = -1, before: { pattern: number; row: number } | null = null, reports = 0, patternChanges = 0;
    const bad: string[] = [];
    for (let samples = REPORT; samples <= SECONDS * RATE; samples += REPORT) {
      session.render(REPORT);
      const tracks = session.tracks()!, clock = session.tickClock()!;
      const passed = tfmxTicksPassed(REPORT, clock[1], Math.max(0, lastPhase), clock[0]);
      lastPhase = clock[0];
      const pattern = native.gridSteps.indexOf(tracks[0]);
      if (pattern < 0) { before = null; continue; }
      const rows = trackRows(layout, native, pattern, song.patterns[pattern].length, tracks, clock[0], passed)(0, true);
      const at = `${(samples / RATE).toFixed(3)} s pattern ${pattern}`;
      if (rows.some((row) => row !== rows[0])) bad.push(`${at}: columns on different rows ${rows.join(' ')}`);
      // One report is REPORT samples of ticks, and a row is perRow ticks: the row moves by exactly that much.
      const rowsPerReport = REPORT / clock[1] / perRow;
      if (before && before.pattern === pattern) {
        const moved = rows[0] - before.row;
        if (Math.abs(moved - rowsPerReport) > 0.02) bad.push(`${at}: row ${before.row.toFixed(3)} -> ${rows[0].toFixed(3)}, a report is ${rowsPerReport.toFixed(3)} row`);
      } else if (before) {
        patternChanges++;
        // A pattern change: the new pattern starts at its top, and the old one was not left standing on a row.
        if (rows[0] > 2 * rowsPerReport + 0.02) bad.push(`${at}: new pattern starts at row ${rows[0].toFixed(3)}`);
      }
      before = { pattern, row: rows[0] };
      reports++;
    }
    expect(bad.slice(0, 12), `${bad.length} of ${reports} reports`).toEqual([]);
    expect(patternChanges).toBeGreaterThan(5);
  }, 120000);
});
