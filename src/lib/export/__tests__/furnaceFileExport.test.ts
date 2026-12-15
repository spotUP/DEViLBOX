// Every song the Furnace WASM loader opens (.fur, DefleMask .dmf, FamiTracker) saves through Furnace's own writer
// (saveEditedFurFileWasm); a .dmf goes back as a .dmf (saveDMF), byte-exact when unedited. Before 2026-12-13 only FamiTracker modules carried their bytes: a .fur without Neo Geo voices
// (furnace/a2600/Balmeranda.fur) and every .dmf had no native export at all (census "no-exporter").
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { servePublicWasm } from '../../../test/servePublicWasm';

const load = async (rel: string) => {
  servePublicWasm();
  const bytes = readFileSync(path.resolve(__dirname, '../../../..', rel));
  const { parseModuleToSong } = await import('@lib/import/parseModuleToSong');
  return { bytes, song: await parseModuleToSong(new File([new Uint8Array(bytes)], path.basename(rel))) };
};

describe('Furnace-loaded songs export through Furnace\'s writer', () => {
  it('an unedited .fur without Neo Geo voices saves byte-exact', async () => {
    const { bytes, song } = await load('public/data/songs/furnace/a2600/Balmeranda.fur');
    const { exportNativeSong } = await import('../nativeExportRouter');
    const out = await exportNativeSong(song);
    expect(out?.filename).toMatch(/\.fur$/);
    expect(Buffer.from(out!.data).equals(bytes)).toBe(true);
  }, 120_000);

  it('an unedited DefleMask .dmf saves byte-exact as .dmf', async () => {
    const { bytes, song } = await load('public/data/songs/deflemask/0xfroman/Product01.dmf');
    const { exportNativeSong } = await import('../nativeExportRouter');
    const out = await exportNativeSong(song);
    expect(out?.filename).toMatch(/\.dmf$/);
    expect(Buffer.from(out!.data).equals(bytes)).toBe(true);
  }, 120_000);

  it('an edited DefleMask .dmf exports as a .dmf (saveDMF) that reopens with the grid edit', async () => {
    const { song } = await load('public/data/songs/deflemask/0xfroman/Product01.dmf');
    const { exportNativeSong } = await import('../nativeExportRouter');
    const { loadFurFileWasm } = await import('@lib/import/wasm/FurnaceFileOps');
    const sub = song.furnaceNative!.subsongs[0];
    const [pi, pat] = [...sub.channels[0].patterns][0];
    pat.rows[0] = { ...pat.rows[0], note: 49, ins: 0, vol: 9 };
    const out = await exportNativeSong(song);
    expect(out?.filename).toMatch(/\.dmf$/);
    expect(new TextDecoder().decode(out!.data.subarray(0, 16))).toBe('.DelekDefleMask.');
    const back = await loadFurFileWasm(new Uint8Array(out!.data).buffer as ArrayBuffer);
    expect(back.nativeData.subsongs[0].channels[0].patterns.get(pi)!.rows[0]).toMatchObject({ note: 49, ins: 0, vol: 9 });
  }, 120_000);
});
