/** The chip that plays the dub deck's generated sounds, for one real song of each family. */
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { registerFormatStore } from '@stores/storeAccess';
import { FurnaceDispatchPlatform as P } from '@/engine/furnace-dispatch/platforms';
import { loadedSongChip } from '../loadedSongChip';

const format: { sourceFileName: string | null; songFormat: string | null; editorMode: string; furnaceNative: { chipIds: number[] } | null } =
  { sourceFileName: null, songFormat: null, editorMode: 'classic', furnaceNative: null };
registerFormatStore({ getState: () => format, setState: () => undefined, subscribe: () => () => undefined });

afterEach(() => { Object.assign(format, { sourceFileName: null, songFormat: null, editorMode: 'classic', furnaceNative: null }); });

const SONGS = resolve(__dirname, '../../../../public/data/songs');

describe('loadedSongChip', () => {
  it.each([
    ['mod/break the box.mod', P.AMIGA],
    ['ad-lib/astaris.imf', P.OPL3],
    ['nsfe/lifeforce.nsfe', P.NES],
    ['gbs/airforce delta.gbs', P.GB],
    ['ym/17th.ym', P.AY8910],
    ['ay-emul/spring.emul', P.AY8910],
  ])('%s', (song, platform) => {
    expect(existsSync(resolve(SONGS, song)), song).toBe(true);
    format.sourceFileName = basename(song);
    if (song.endsWith('.mod')) format.songFormat = 'MOD'; // the MOD importer's tag
    expect(loadedSongChip()).toBe(platform);
  });

  it('a Furnace song names its chips itself', () => {
    format.sourceFileName = 'song.fur';
    format.furnaceNative = { chipIds: [P.NES] };
    expect(loadedSongChip()).toBe(P.NES);
    format.furnaceNative = { chipIds: [P.SNES] };
    expect(loadedSongChip()).toBeNull();
  });

  it.each(['song.xm', 'song.it', 'song.sunvox', 'song.v2m', 'song.sid', null])('%s keeps the other sounds', (file) => {
    format.sourceFileName = file;
    expect(loadedSongChip()).toBeNull();
  });
});
