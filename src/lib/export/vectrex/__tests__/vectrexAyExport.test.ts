/**
 * The Vectrex cartridge carries the song as loaded. The export wrote the arcade Scramble file first, so the cartridge
 * lost grooves, second speeds, the tick rate, ADSR and LFO macros, release points and most effects.
 * The PT3 data of the song as loaded is what tools/vectrex-pt3-check.ts plays per tick on the 6809 player.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useFormatStore, useInstrumentStore, useTrackerStore } from '@stores';
import { servePublicWasm } from '../../../../test/servePublicWasm';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { exportVectrexAyCartridge, vectrexPt3Song } from '../vectrexAyExport';
import { buildVectrexPt3Cartridge, fetchVectrexPlayer } from '../vectrexCartridge';

const dir = join(__dirname, '../../../../../public/data/songs/furnace/ay8910');

describe('Vectrex cartridge of the live AY song', () => {
  beforeAll(() => servePublicWasm());

  it.each(['demoscenetypebeat', 'AyMate', 'Drifting in Colour'])('%s goes out as loaded', async (name) => {
    const bytes = new Uint8Array(readFileSync(join(dir, `${name}.fur`)));
    const { parseModuleToSong } = await import('@lib/import/parseModuleToSong');
    const song = await parseModuleToSong(new File([bytes], `${name}.fur`));
    useTrackerStore.setState({ patterns: song.patterns, patternOrder: song.songPositions });
    useInstrumentStore.setState({ instruments: song.instruments });
    useFormatStore.setState({ furnaceNative: song.furnaceNative, furnaceFileData: song.furnaceFileData, furnaceActiveSubsong: 0 });
    const player = await fetchVectrexPlayer();
    const want = vectrexPt3Song(await parseFurnaceSong(bytes.slice().buffer), player, name, '');
    const got = await exportVectrexAyCartridge(name);
    expect(got.seconds).toBe(want.frames / 50);
    expect(Buffer.from(got.bin).equals(Buffer.from(buildVectrexPt3Cartridge(want.module, player, name.slice(0, 16)).bin))).toBe(true);
  }, 240_000);
});
