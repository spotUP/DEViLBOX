/**
 * Regression: choosing another TFMX song changed the grid but not the sound. The app names a song by its slot in the
 * file header (0-31), the decoder counted only the slots it lists (no duplicate, fragment or silent slot), and the
 * engine was never told the song at all: song 0 always played.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';
import { tfmxStartFrame, WASM_ENGINES } from '@/engine/replayer/wasmEngineRegistry';
import { loadTfmxWalkModule } from '@/engine/__tests__/helpers/tfmxWalkHost';

const SONGS = 'public/data/songs/tfmx';
const RATE = 44100, BLOCK = 512;
const read = (file: string) => new Uint8Array(readFileSync(`${SONGS}/${file}`));
const descriptor = WASM_ENGINES.find((d) => d.key === 'TFMXModule')!;

/** The song opened at `slot` and the decoder loaded with the arguments the app gives the engine for it. */
async function openAsApp(name: string, slot: number) {
  const mdat = read(`mdat.${name}`), smpl = read(`smpl.${name}`);
  const song = { ...parseTFMXFile(mdat.slice().buffer as ArrayBuffer, `mdat.${name}`, slot), tfmxSmplData: smpl.slice().buffer as ArrayBuffer };
  const [, subsong] = descriptor.getLoadArgs!(song) as [ArrayBuffer, number | undefined];
  const session = (await loadTfmxWalkModule()).open(mdat, subsong ?? 0, smpl);
  return { song, session };
}

describe('the chosen TFMX song', () => {
  it.each([
    ['turrican 2 level 1-desert', 0],
    ['turrican 2 level 1-desert', 2],
    // steps 68-79, of which the first goes to step 8, outside the slot
    ['turrican 2 level 1-desert', 30],
    // behind a slot the decoder leaves out of its list
    ['turrican 2 level 2-cave', 9],
    ['m.u.d.s', 30],
    ['x-out (title)', 1],
  ] as const)('%s, slot %i: the decoder plays the steps the grid shows', async (name, slot) => {
    if (!existsSync(`${SONGS}/mdat.${name}`)) return;
    const { song, session } = await openAsApp(name, slot);
    session.render(BLOCK);
    expect(session.tracks()![0]).toBe(song.tfmxNative!.gridSteps[song.tfmxTimingTable![0].patternIndex]);
  }, 60000);

  it('a slot that is only a stop command takes no time (turrican intro, slot 3)', () => {
    const name = 'turrican intro';
    if (!existsSync(`${SONGS}/mdat.${name}`)) return;
    const song = parseTFMXFile(read(`mdat.${name}`).slice().buffer as ArrayBuffer, `mdat.${name}`, 3);
    expect(song.tfmxNative!.gridSteps).toEqual([50]);
    expect(song.tfmxTimingTable).toEqual([]);
  });

  it('starts at 50 Hz after a dry run in which a 7 voice step changed the rate (bundesliga manager-title)', async () => {
    const name = 'bundesliga manager-title';
    if (!existsSync(`${SONGS}/mdat.${name}`)) return;
    const { song, session } = await openAsApp(name, 1);
    const at = tfmxStartFrame(song, song.tfmxNative!.gridSteps.indexOf(10), 0, 48000)! / 48000;
    let entered = 0;
    for (let samples = BLOCK; !entered && samples < 20 * RATE; samples += BLOCK) {
      session.render(BLOCK);
      if (session.tracks()![0] === 10) entered = samples / RATE;
    }
    expect(entered).toBeCloseTo(at, 1);
  }, 60000);
});
