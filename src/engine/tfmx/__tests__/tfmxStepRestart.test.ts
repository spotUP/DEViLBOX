/**
 * A song that loops back to the step it is on keeps its step number: the decoder reports no step change.
 * mdat.monkey island is one step of 3456 ticks (about 43 s) played again and again. The columns must start
 * the step again with the decoder, not stand on its last row (owner 2026-12-19: "does not move at a constant rate").
 */
import { describe, it, expect, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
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

const SONGS = resolve(import.meta.dirname, '../../../../public/data/songs/tfmx');
const SECONDS = 100;

describe.each(['monkey island'])('TFMX step played again: %s', (name) => {
  // The corpus songs are not in git: the test runs where the song is on disk (as tfmxOwnRowsMatchDecoder does).
  it.skipIf(!existsSync(`${SONGS}/mdat.${name}`) || !existsSync(`${SONGS}/smpl.${name}`))('the columns follow the decoder into the second and third run of the same step', async () => {
    const mdat = readFileSync(`${SONGS}/mdat.${name}`), smpl = readFileSync(`${SONGS}/smpl.${name}`);
    const buffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const song = await parseModuleToSong(new File([mdat], `mdat.${name}`), undefined, undefined, undefined, new Map([[`smpl.${name}`, buffer(smpl)]]));
    const native = song.tfmxNative!;
    const session = (await loadTfmxWalkModule()).open(new Uint8Array(mdat), native.activeSubsong ?? 0, new Uint8Array(smpl));
    const trackRows = createTfmxTrackRows();
    let lastPhase = -1, lastOffset = -1, lastRow = 0;
    // Each time the first track goes back to an earlier command the decoder started the step again.
    let decoderRestarts = 0, shownRestarts = 0, stoodStill = 0, longestStill = 0;
    const steps = new Set<number>();
    for (let samples = 1024; samples <= SECONDS * 44100; samples += 1024) {
      session.render(1024);
      const tracks = session.tracks()!, clock = session.tickClock()!;
      const passed = tfmxTicksPassed(1024, clock[1], Math.max(0, lastPhase), clock[0]);
      lastPhase = clock[0];
      const pattern = native.gridSteps.indexOf(tracks[0]);
      if (pattern < 0) continue;
      steps.add(tracks[0]);
      const row = trackRows(native, pattern, tracks, clock[0], passed)(0)[0];
      if (tracks[1] >= 0) { if (lastOffset >= 0 && tracks[1] < lastOffset) decoderRestarts++; lastOffset = tracks[1]; }
      if (row < lastRow - 1) shownRestarts++;
      stoodStill = row === lastRow ? stoodStill + 1 : 0;
      longestStill = Math.max(longestStill, stoodStill);
      lastRow = row;
    }
    expect(steps.size, 'the song stays on one step').toBe(1);
    expect(decoderRestarts, 'the decoder played the step more than once').toBeGreaterThan(0);
    expect(shownRestarts, 'the first column went back to the top as often as the decoder did').toBe(decoderRestarts);
    // One report is 23 ms: a column that stands on one row for a second has stopped following the song.
    expect(longestStill, 'reports in a row with the first column on the same place').toBeLessThan(43);
  }, 240_000);
});

/**
 * A step no track ends (17 of the 148 local songs reach one). Every track stops: the song is over, and the decoder
 * stays there (15 songs, m.u.d.s-2: 1046 ticks); the grid went back to the top as if the step played again. Or a
 * track loops for ever (F1 without a count): the decoder starts the song again, one tick after the loop
 * (mdat.turrican aliens: one step, again every 814 ticks; mdat.gemz-gemz4).
 */
describe('TFMX step no track ends', () => {
  it.skipIf(!existsSync(`${SONGS}/mdat.turrican aliens`) || !existsSync(`${SONGS}/mdat.m.u.d.s-2`)).each([
    ['turrican aliens', [814, 1628, 2442, 3256]],
    ['m.u.d.s-2', []],
  ])('%s: the first column goes back to the top on the tick the decoder does, and only then', async (name, expected) => {
    const mdat = readFileSync(`${SONGS}/mdat.${name}`), smpl = readFileSync(`${SONGS}/smpl.${name}`);
    const buffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const song = await parseModuleToSong(new File([mdat], `mdat.${name}`), undefined, undefined, undefined, new Map([[`smpl.${name}`, buffer(smpl)]]));
    const native = song.tfmxNative!;
    const session = (await loadTfmxWalkModule()).open(new Uint8Array(mdat), native.activeSubsong ?? 0, new Uint8Array(smpl));
    const trackRows = createTfmxTrackRows();
    const shown: number[] = [], decoder: number[] = [];
    let tick = 0, lastPhase = 0, lastRow = 0, lastOffset = -1, start = -1;
    for (let samples = 512; samples <= 70 * 44100; samples += 512) {
      session.render(512);
      const tracks = session.tracks()!, clock = session.tickClock()!;
      const passed = tfmxTicksPassed(512, clock[1], lastPhase, clock[0]);
      lastPhase = clock[0];
      tick += passed;
      const row = trackRows(native, native.gridSteps.indexOf(tracks[0]), tracks, clock[0], passed)(0)[0];
      if (row < lastRow - 1) shown.push(tick);
      lastRow = row;
      if (start < 0) start = tracks[1];
      // Back on the song's first command. The F1 loop goes there too, two ticks before the song starts again.
      if (tracks[1] === start && lastOffset !== start && lastOffset >= 0) {
        if (decoder.length && tick - decoder[decoder.length - 1] <= 2) decoder.pop();
        decoder.push(tick);
      }
      if (tracks[1] >= 0) lastOffset = tracks[1];
    }
    expect(tick, 'ticks played, past the end of the step').toBeGreaterThan(1100);
    expect(decoder, 'the decoder starts the song again').toEqual(expected);
    expect(shown, 'the grid goes back to the top').toEqual(expected);
  }, 240_000);
});
