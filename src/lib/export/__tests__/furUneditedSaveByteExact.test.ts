/**
 * A .fur loaded (fileops WASM, the app's path) and saved unedited is the same file. The WASM load kept its compat
 * flags only packed for the sequencer, so the writer fell back to new-song values: afterburn-run.fur (loopModality 1)
 * came out with loopModality 2, which changes where the song loops.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { exportFurnaceModule } from '../FurnaceModuleExporter';
import { parseFurnaceFile } from '@lib/import/parsers/FurnaceToSong';
import { FurnaceDispatchPlatform } from '@/engine/furnace-dispatch/platforms';
import '@lib/import/formats/FurnaceSongParser';
import '@lib/import/InstrumentConverter';
import '@lib/import/formats/furnace/FurnaceInstrumentParser';
import { installFurnaceFileOpsWasm, readSong } from '@lib/import/__tests__/furnaceFileOpsWasmHarness';

describe('unedited .fur save', () => {
  beforeAll(installFurnaceFileOpsWasm);

  it('carries the loaded compat flags by name', async () => {
    const song = await parseFurnaceFile(readSong('devilbox/afterburn-run.fur'), 'afterburn-run.fur');
    expect(song.compatFlags?.loopModality).toBe(1);
  });

  it.each(['devilbox/afterburn-run.fur', 'devilbox/ironwing.fur'])('%s writes back byte-exact', async (name) => {
    const raw = readSong(name);
    const song = await parseFurnaceFile(raw, name);
    const extendedFm = song.furnaceNative?.chipIds.includes(FurnaceDispatchPlatform.YM2610_EXT) ?? false;
    const out = exportFurnaceModule({ ...song, extendedFm }).bytes;
    expect(Buffer.from(out).equals(Buffer.from(raw))).toBe(true);
  });
});
