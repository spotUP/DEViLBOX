/** The chip that plays the dub deck's generated sounds, for one real song of each family. */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { basename, resolve } from 'node:path';
import { registerFormatStore, registerInstrumentStore } from '@stores/storeAccess';
import { FurnaceDispatchPlatform as P } from '@/engine/furnace-dispatch/platforms';
import { installFurnaceFileOpsWasm, readSong } from '@/lib/import/__tests__/furnaceFileOpsWasmHarness';
import { loadedSongChip } from '../loadedSongChip';

const format: { sourceFileName: string | null; songFormat: string | null; editorMode: string; furnaceNative: { chipIds: number[] } | null; gmeFileData: ArrayBuffer | null } =
  { sourceFileName: null, songFormat: null, editorMode: 'classic', furnaceNative: null, gmeFileData: null };
const instruments: { instruments: Array<{ synthType?: string }> } = { instruments: [] };
registerInstrumentStore({ getState: () => instruments, setState: () => undefined, subscribe: () => () => undefined });
registerFormatStore({ getState: () => format, setState: () => undefined, subscribe: () => () => undefined });

afterEach(() => { Object.assign(format, { sourceFileName: null, songFormat: null, editorMode: 'classic', furnaceNative: null, gmeFileData: null }); instruments.instruments = []; });

const SONGS = resolve(__dirname, '../../../../public/data/songs');

/** A song file as the loader hands it over: a .vgz is inflated. */
function bytes(song: string): ArrayBuffer {
  const file = readFileSync(resolve(SONGS, song));
  return new Uint8Array(file[0] === 0x1f && file[1] === 0x8b ? gunzipSync(file) : file).buffer;
}

beforeAll(installFurnaceFileOpsWasm);

describe('loadedSongChip', () => {
  it.each([
    ['mod/break the box.mod', P.AMIGA],
    ['ad-lib/astaris.imf', P.OPL3],
    ['nsfe/lifeforce.nsfe', P.NES],
    ['gbs/airforce delta.gbs', P.GB],
    ['ym/17th.ym', P.AY8910],
    ['ay-emul/spring.emul', P.AY8910],
    ['gym/level1.gym', P.YM2612],
    ['spc/01 - main theme.spc', P.SNES],
    ['hes/impossamole.hes', P.PCE],
    ['sap/warhawk.sap', P.POKEY],
    ['kss/gradius 2.kss', P.SCC],
    ['pmd/ah01.m', P.YM2203],
    ['s98/ys2x105.s98', P.YM2203],
    ['tfm-music-maker/rainstorm.tfe', P.YM2203],
    ['mdx/1943kaia.mdx', P.YM2151],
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
    format.furnaceNative = { chipIds: [P.TIA] };
    expect(loadedSongChip()).toBeNull();
  });

  it.each([
    ['deflemask/220hertz/Andrew_haggles.dmf', P.YM2612],
    ['deflemask/S_Stands_For_SID.dmf', P.C64_6581],
    ['deflemask/DevEd/telefang_indoors_pce.dmf', P.PCE],
    ['deflemask/CrazySoundEnginer/Sonic The Hedgehog Bonus (Master System).dmf', P.SMS],
  ])('%s, by the chips in the file', async (song, platform) => {
    const { loadFurFileWasm } = await import('@/lib/import/wasm/FurnaceFileOps');
    format.sourceFileName = basename(song);
    format.furnaceNative = { chipIds: [...((await loadFurFileWasm(readSong(song))).nativeData.chipIds ?? [])] };
    expect(loadedSongChip()).toBe(platform);
  });

  it.each([
    ['vgm/03 title screen.vgz', P.SMS],
    ['vgm/sparkster - continue.vgz', P.YM2612], // YM2612 and SN76489: FM first
  ])('%s, by the clocks of its header', (song, platform) => {
    format.sourceFileName = basename(song);
    format.gmeFileData = bytes(song);
    expect(loadedSongChip()).toBe(platform);
  });

  it('a VGM of other chips, by the instruments VGMParser made from its header', async () => {
    const { parseVGMFile } = await import('@/lib/import/formats/VGMParser');
    format.sourceFileName = 'BeyondSN.vgm';
    instruments.instruments = (await parseVGMFile(bytes('vgm/BeyondSN.vgm'), 'BeyondSN.vgm')).instruments;
    expect(loadedSongChip()).toBe(P.OPL3);
  });

  it('a KSS names a Sega PSG or a YM2413 in its header', () => {
    format.sourceFileName = 'song.kss';
    const kss = new Uint8Array(32);
    format.gmeFileData = kss.buffer;
    kss[0x0f] = 2;
    expect(loadedSongChip()).toBe(P.SMS);
    kss[0x0f] = 3;
    expect(loadedSongChip()).toBe(P.OPLL);
  });

  it.each(['song.xm', 'song.it', 'song.sunvox', 'song.v2m', 'song.sid', null])('%s keeps the other sounds', (file) => {
    format.sourceFileName = file;
    expect(loadedSongChip()).toBeNull();
  });
});
