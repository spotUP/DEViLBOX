/**
 * A note typed on the MaxTrax New Song blank with an instrument keeps that instrument through native export and
 * reopen, and the blank's instrument ids are the ones the importer produces for the exported file.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseModuleToSong } from '@lib/import/parseModuleToSong';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { useFormatStore } from '@/stores/useFormatStore';
import { WASM_ENGINES, playsOnDedicatedEngine } from '@/engine/replayer/wasmEngineRegistry';

const openBlank = () =>
  parseModuleToSong(new File([new Uint8Array(readFileSync('public/templates/maxtrax.mxtx'))], 'maxtrax.mxtx'));

afterEach(() => useFormatStore.getState().setMaxTraxData(null));

describe('MaxTrax instrument round trip', () => {
  it('lists only the bank instruments, and the engine still plays the song', async () => {
    const song = await openBlank();
    // no 'MaxTrax Engine' handle: it showed as an extra instrument that played nothing
    expect(song.instruments.filter((i) => i.synthType === 'MaxTraxSynth')).toEqual([]);
    expect(song.instruments.every((i) => i.type === 'sample')).toBe(true);
    expect(song.instruments.map((i) => i.id)).toEqual(song.instruments.map((_, n) => n + 1));
    // MaxTraxEngine starts from the song's file data, not from an instrument
    expect(playsOnDedicatedEngine(song)).toBe(true);
    expect(WASM_ENGINES.find((d) => d.fileDataKey === 'maxTraxFileData')?.synthType).toBe('MaxTraxSynth');
  });

  it('every sample instrument typed on the blank survives export and reopen', async () => {
    const song = await openBlank();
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
