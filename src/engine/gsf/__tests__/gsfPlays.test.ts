/**
 * GSF songs through the real parser, engine, worklet and WASM, headless and silent: they sound, stop, start again
 * from the top, obey mute and say when they are over. Speed at two rates: tools/gsf-render-check.ts.
 * The local set (public/data/songs/nsf) is not in git; without it these tests do not run.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { installWorkletRig, type Rig } from '../../nuade/__tests__/nuadeEngineRig';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { GsfEngine } from '../GsfEngine';

const DIR = resolve('public/data/songs/nsf/Development/GSF Rips/Iridion II (gsf, complete)');
const present = existsSync(DIR);
const songs = present ? readdirSync(DIR).filter((f) => f.endsWith('.minigsf')).sort() : [];
/** Ten songs spread over the set: it is one folder of one game. */
const TEN = present ? Array.from({ length: 10 }, (_, i) => songs[Math.floor((i * songs.length) / 10)]) : [];
const file = (name: string): ArrayBuffer => new Uint8Array(readFileSync(join(DIR, name))).buffer;

let rig: Rig | null = null;
afterEach(() => {
  if (GsfEngine.hasInstance()) GsfEngine.getInstance().dispose();
  rig?.uninstall();
  rig = null;
});

async function loaded(name: string): Promise<GsfEngine> {
  const companions = new Map(readdirSync(DIR).filter((f) => f.endsWith('.gsflib')).map((f) => [f, file(f)]));
  const song = await parseModuleToSong(new File([file(name)], name), 0, undefined, undefined, companions);
  rig = installWorkletRig('gsf', 'Gsf');
  const engine = GsfEngine.getInstance();
  await engine.ready();
  await engine.loadTune(song.gsfFileData!);
  return engine;
}
/** Peak of the next second. */
const second = (): number => Math.max(...rig!.render(375, 1).peaks);

describe.skipIf(!present)('GSF songs play', () => {
  it.each(TEN)('%s', async (name) => {
    const engine = await loaded(name);
    expect(second()).toBe(0); // loaded, not started
    engine.play();
    expect(Math.max(second(), second(), second())).toBeGreaterThan(0.02);
  });

  it('stops, starts again from the top, and mutes', async () => {
    const engine = await loaded(songs[0]);
    engine.play();
    const first = second();
    second();
    engine.stop();
    expect(second()).toBe(0);
    engine.play();
    expect(second()).toBeCloseTo(first, 5);
    engine.setMuteMask(0);
    second();
    expect(second()).toBeLessThan(0.001);
  });

  it('says when it is over, once, and plays again', async () => {
    const engine = await loaded(songs[songs.length - 1]); // Stats: 5.518 s with its fade
    let ends = 0;
    engine.onSongEnd(() => { ends++; });
    engine.play();
    let quanta = 0;
    while (!ends && quanta < 375 * 20) { rig!.render(1, 1); quanta++; }
    expect((quanta * 128) / 48000).toBeCloseTo(5.518, 1);
    expect(second()).toBe(0);
    expect(ends).toBe(1);
    engine.play();
    expect(second()).toBeGreaterThan(0.02);
  });

  it('refuses damaged bytes with a reason', async () => {
    const engine = await loaded(songs[0]);
    await expect(engine.loadTune(new Uint8Array(64).fill(1).buffer)).rejects.toThrow(/Damaged GSF file/);
  });
});
