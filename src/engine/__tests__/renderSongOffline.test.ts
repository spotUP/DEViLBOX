/** tools/render-song-offline.ts: the files the owner listens to hold what the shipped engines make of the song's own data. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { getAmigaHybridWasm, type AmigaHybridWasmModule } from '@/lib/import/formats/amigaHybridWasm';
import { RATE, measure, readTingSong, renderSong, tingRow, wav } from '../../../tools/render-song-offline';
import { ROOT } from './workletHarness';

const HYBRID = resolve(ROOT, 'public/data/songs/amiga-hybrid/ladder-weather.hyb');
const TING = resolve(ROOT, 'up-rough-ting/amiga/tg_play.c');
type Player = AmigaHybridWasmModule & { _hy_wasm_load(at: number, length: number, rate: number): number; _hy_wasm_render(out: number, frames: number): number; HEAPF32: Float32Array };

let restore = (): void => {};
beforeAll(() => { restore = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]); });
afterAll(() => restore());

describe('render-song-offline', () => {
  it('a Hybrid song is sample for sample what the player renders', async () => {
    const { left, right, notes } = await renderSong(HYBRID, 3);
    expect(notes).toEqual(['cut at 3 s, the song goes on']);
    const m = (await getAmigaHybridWasm()) as Player, file = readFileSync(HYBRID), at = m._malloc(file.length), out = m._malloc(1024);
    m.HEAPU8.set(file, at);
    expect(m._hy_wasm_load(at, file.length, RATE)).toBe(0);
    let differ = 0;
    for (let i = 0; i < left.length; i += 128) {
      m._hy_wasm_render(out, 128);
      for (let n = 0; n < 128; n++) if (m.HEAPF32[out / 4 + n * 2] !== left[i + n] || m.HEAPF32[out / 4 + n * 2 + 1] !== right[i + n]) differ++;
    }
    expect(differ).toBe(0);
    expect(measure({ left, right }).rmsDb).toBeGreaterThan(-45);
  }, 60_000);

  it('a Hybrid song ends where it repeats', async () => {
    const { left, notes } = await renderSong(resolve(ROOT, 'public/data/songs/amiga-hybrid/test-song.hyb'), 60);
    expect(notes[0]).toMatch(/^the song repeats from position\/row 1\/0$/); // its restart position
    expect(left.length / RATE).toBeLessThan(60);
  }, 60_000);

  it('the Ting song sends the rows of tg_play.c', () => {
    const song = readTingSong(readFileSync(TING, 'utf8'));
    expect([song.lanes.length, song.rows, song.bars, song.rowBlocks, song.block, song.bpm]).toEqual([21, 16, 4, 6, 572, 125.02]);
    const on = (note: number, velocity: number, pitch?: number) => ({ type: 'noteOn', note, velocity, song: true, ...(pitch && { pitch }) });
    // the first row: kick, hat, and the first bass note at its key; two rows later that note ends
    expect(tingRow(song, 0)).toEqual([{ type: 'clock', beat: 0, bpm: 125.02, beatsPerBar: 4, sure: true }, on(36, 120), on(38, 80), on(48, 115, 36)]);
    expect(tingRow(song, 2).filter((m) => m.type === 'noteOff')).toEqual([{ type: 'noteOff', note: 48, pitch: 36 }]);
    // the last row, bar 4 row 16: hat (0x5555), clap (bars 5, 0x0009), tom (bars 1, 0x000F)
    expect(tingRow(song, 63).filter((m) => m.type === 'noteOn').map((m) => m.note)).toEqual([38, 40, 43]);
    expect(tingRow(song, 1)[0]).toMatchObject({ beat: 0.25, sure: false });
  });

  it('the Ting song sounds from its first row on, without a hole', async () => {
    const m = measure(await renderSong(TING, 8), RATE, 1);
    expect(m.silent).toEqual([]);
    expect(Math.min(...m.rmsDbPerStep)).toBeGreaterThan(-25);
  }, 60_000);

  it('refuses a song that needs the page', async () => {
    await expect(renderSong('song.mod', 1)).rejects.toThrow(/need the audio graph/);
  });

  it('counts what is clipped and silent, and writes 16 bit stereo', () => {
    const left = new Float32Array(RATE), right = new Float32Array(RATE);
    left.fill(0.5, RATE / 2); left[RATE - 1] = 1.5; right[RATE - 1] = -1.5;
    expect(measure({ left, right })).toMatchObject({ seconds: 1, clippedSamples: 2, silent: [[0, 0.5]] });
    const file = wav({ left, right });
    expect([file.length, file.readUInt32LE(24), file.readInt16LE(file.length - 4), file.readInt16LE(file.length - 2)]).toEqual([44 + RATE * 4, RATE, 32767, -32768]);
  });
});
