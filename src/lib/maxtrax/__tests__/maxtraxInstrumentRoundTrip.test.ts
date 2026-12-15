/**
 * A note typed on the MaxTrax New Song blank with an instrument keeps that instrument through native export and
 * reopen, and the blank's instrument ids are the ones the importer produces for the exported file.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseModuleToSong } from '@lib/import/parseModuleToSong';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { useFormatStore } from '@/stores/useFormatStore';

const openBlank = () =>
  parseModuleToSong(new File([new Uint8Array(readFileSync('public/templates/maxtrax.mxtx'))], 'maxtrax.mxtx'));

afterEach(() => useFormatStore.getState().setMaxTraxData(null));

describe('MaxTrax instrument round trip', () => {
  it('every sample instrument typed on the blank survives export and reopen', async () => {
    const song = await openBlank();
    // the engine instrument keeps an id the instrument store keeps (1-128), not one it renumbers onto a patch's id
    expect(song.instruments.every((i) => i.id >= 1 && i.id <= 128)).toBe(true);
    const ids = song.instruments.filter((i) => i.type === 'sample').map((i) => i.id).reverse();
    expect(ids.length).toBeGreaterThan(1);
    ids.forEach((id, n) => {
      const cell = song.patterns[0].channels[0].rows[n * 2];
      cell.note = 37; cell.instrument = id;
    });
    const out = await exportNativeSong(song);
    expect(out!.warnings).toEqual([]);
    const reopened = await parseModuleToSong(new File([new Uint8Array(out!.data)], out!.filename));
    expect(reopened.instruments.map((i) => i.id)).toEqual(song.instruments.map((i) => i.id));
    expect(ids.map((_, n) => reopened.patterns[0].channels[0].rows[n * 2].instrument)).toEqual(ids);
  });
});
