/**
 * TFMX follow: every grid column shows the command its decoder track is on.
 *
 * Owner reports (2026-12-17): "they made a pause and i heard several chords trigger" and "tfmx channels
 * jumps as if they are fighting against something". The columns ran on the parser's time model, clocked
 * from the first report of a step, not on the decoder: the model drifted behind, ran on past track
 * loops, and held a column still while its track played notes, then snapped at the next step.
 *
 * The real decoder (public/tfmx/TFMX.wasm) plays whole songs here, reporting as the worklet does (every
 * 1024 samples); the column rows of createTfmxTrackRows are checked against the track positions.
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
import { createTfmxTrackRows, tfmxCommandDelay, tfmxTicksPassed } from '@/engine/tfmx/tfmxPlayPosition';

const SONGS = resolve(import.meta.dirname, '../../../../public/data/songs/tfmx');
const SECONDS = 120;

describe.each(['turrican_bonus', 'hbtitle'])('TFMX columns follow the decoder tracks: mdat.%s', (name) => {
  it('no column stands still, runs ahead or jumps away while its track plays', async () => {
    const mdat = readFileSync(`${SONGS}/mdat.${name}`), smpl = readFileSync(`${SONGS}/smpl.${name}`);
    const buffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const song = await parseModuleToSong(new File([mdat], `mdat.${name}`), undefined, undefined, undefined, new Map([[`smpl.${name}`, buffer(smpl)]]));
    const native = song.tfmxNative!, layout = song.uadePatternLayout!;
    const host = await loadTfmxWalkModule();
    const session = host.open(new Uint8Array(mdat), native.activeSubsong ?? 0, new Uint8Array(smpl));
    const trackRows = createTfmxTrackRows();

    // Per track: the command it is on and the wait it had when it came there (the test's own count).
    let lastPhase = -1;
    const came: { offset: number; top: number }[] = [];
    let checked = 0, moved = 0;
    const wrong: string[] = [];
    let previous: { step: number; rows: number[]; cells: Map<number, number> } | null = null;
    for (let samples = 1024; samples <= SECONDS * 44100; samples += 1024) {
      session.render(1024);
      const tracks = session.tracks();
      expect(tracks, 'the decoder reports its track positions').not.toBeNull();
      const pattern = native.gridSteps.indexOf(tracks![0]);
      if (pattern < 0) { previous = null; continue; }
      const length = song.patterns[pattern].length;
      const ticks = native.gridRowTicks[pattern];
      const clock = session.tickClock()!;
      const passed = tfmxTicksPassed(1024, clock[1], Math.max(0, lastPhase), clock[0]);
      lastPhase = clock[0];
      const rows = trackRows(layout, native, pattern, length, tracks!, clock[0], passed)(0);
      expect(rows).toHaveLength(layout.numChannels);

      // Where the decoder is: per column, the [row, ticks played] of every track with a command there.
      const places: [number, number, number][][] = rows.map(() => []);
      const cells = new Map<number, number>();
      for (let t = 0; 2 + 2 * t < tracks!.length; t++) {
        const offset = tracks![1 + 2 * t], wait = tracks![2 + 2 * t];
        if (!came[t] || came[t].offset !== offset || wait > came[t].top) came[t] = { offset, top: wait };
        if (offset < 0) continue;
        // A command stacked on a tick after the first of its voice is in gridStackOffsets, the first in the cell map.
        let cell: [number, number] | null = null;
        const stack = native.gridStackOffsets?.[pattern] ?? [];
        for (let i = 0; i < stack.length && !cell; i += 3) if (stack[i] === offset) cell = [stack[i + 1], stack[i + 2]];
        for (let ch = 0; ch < layout.numChannels && !cell; ch++) for (let row = 0; row < length && !cell; row++) if (layout.getCellFileOffset!(pattern, row, ch) === offset) cell = [ch, row];
        if (!cell) continue;
        places[cell[0]].push([cell[1], came[t].top - wait, tfmxCommandDelay(native.gridDelays?.[pattern], offset, cell[0])]);
        cells.set(cell[0], Math.max(cells.get(cell[0]) ?? -1, cell[1]));
      }
      rows.forEach((row, ch) => {
        if (places[ch].length === 0) return;
        checked++;
        // The column is on one of its tracks' commands: at its row, or the ticks of its wait further on.
        // A row is the song's step (owner 2026-12-17), not a tick: the command plays on row tick + delay, and the
        // part of a row the column has run is that part of the step in ticks.
        const rowStep = native.gridTicksPerRow ?? 1;
        const on = places[ch].some(([cell, played, delay]) => row >= cell && Math.floor(ticks[Math.floor(row)] + (row - Math.floor(row)) * rowStep + 1e-6) <= ticks[cell] + delay + played + 1) // in whole ticks, as before a row was a step: the tick the column is in, at most one after the tick its track plays;
        if (!on && wrong.length < 12) wrong.push(`step ${tracks![0]} column ${ch}: row ${row.toFixed(2)}, tracks at ${places[ch].map(([cell, played, delay]) => `${cell}+${delay}+${played}`).join(' ')}`);
      });
      // A column whose only track moved on to another command moves with it, in the same report.
      if (previous && previous.step === tracks![0]) {
        rows.forEach((row, ch) => {
          const before = previous!.cells.get(ch), now = cells.get(ch);
          if (places[ch].length !== 1 || before === undefined || now === undefined || now === before) return;
          moved++;
          if (row === previous!.rows[ch] && wrong.length < 12) wrong.push(`step ${tracks![0]} column ${ch}: still on row ${row.toFixed(2)} while its track went from row ${before} to ${now}`);
        });
      }
      previous = { step: tracks![0], rows, cells };
    }
    expect(wrong).toEqual([]);
    // The song really played through its columns (a decoder that reports nothing would pass the checks above).
    expect(checked).toBeGreaterThan(5000);
    expect(moved).toBeGreaterThan(500);
  }, 120000);
});
