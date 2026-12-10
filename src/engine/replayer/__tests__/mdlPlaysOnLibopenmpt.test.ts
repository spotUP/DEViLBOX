/**
 * DigiTrakker .mdl threw "UADEEditable could not start this song: UADE could not play:
 * rohadtjo.mdl (ret=-1)": the MDL parser keeps the bytes in uadeEditableFileData (its
 * exporter re-packs from them) and the importer adds libopenmptFileData, so UADE was
 * started beside libopenmpt for a PC module it has no player for.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tryRouteFormat } from '@/lib/import/parsers/AmigaFormatParsers';
import type { FormatEnginePreferences } from '@/stores/useSettingsStore';
import { playingDescriptor, liveEditRoute } from '../liveCellEdits';

describe.each(['rohadtjo.mdl', 'mayday.mdl'])('DigiTrakker %s', (name) => {
  it('plays on libopenmpt alone: no UADE start, no UADE edit route', async () => {
    const b = readFileSync(join(process.cwd(), 'public/data/songs/digi-trakker', name));
    const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const song = await tryRouteFormat(ab, name, name, {} as FormatEnginePreferences, 0);
    expect(song?.libopenmptFileData?.byteLength).toBe(b.byteLength);
    expect(playingDescriptor(song!)).toBeNull();
    expect(liveEditRoute(song!).route).toBe('none');
  });
});

// The PC-format parsers keep the module in libopenmptFileData (their exporters patch it), never in
// uadeEditableFileData: libopenmpt plays them, UADE gets no bytes (the MED rule in withFallback.ts).
describe.each([
  'digi-trakker/rohadtjo.mdl', 'composer-669/speed fighter.669', 'multi-tracker/anonymous in 4ce.mtm',
  'farandole-composer/m31.far', 'disorder-tracker-2/parity_error.plm', 'ultra-tracker/seasons.ult',
  'scream-tracker-2/slideshow i.stm', 'screamtracker-stmik/futurebrain.stx', 'protracker-iff/rew_vibr.ptm',
  'soundtracker-pro-ii/noname.stp', 'unic-tracker/african dreams.unic',
])('%s', (path) => {
  it('imports with libopenmpt bytes and no UADE bytes', async () => {
    const b = readFileSync(join(process.cwd(), 'public/data/songs', path));
    const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    const name = path.split('/').pop()!;
    const song = await tryRouteFormat(ab, name, name, {} as FormatEnginePreferences, 0);
    expect(song?.libopenmptFileData?.byteLength).toBe(b.byteLength);
    expect(song?.uadeEditableFileData).toBeUndefined();
    expect(playingDescriptor(song!)).toBeNull();
    // The grid edit goes to libopenmpt (OpenMPTEditBridge), never to chip RAM of a UADE that holds another song.
    expect(liveEditRoute(song!).route).toBe('none');
  });
});

// The .nru route needs an AudioContext in node, so the parser is read directly.
it('NoiseRunner howiedavies.nru parses with libopenmpt bytes and no UADE bytes', async () => {
  const { parseNRUFile } = await import('@/lib/import/formats/NRUParser');
  const b = readFileSync(join(process.cwd(), 'public/data/songs/noiserunner/howiedavies.nru'));
  const song = await parseNRUFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, 'howiedavies.nru');
  expect(song.libopenmptFileData?.byteLength).toBe(b.byteLength);
  expect(song.uadeEditableFileData).toBeUndefined();
  expect(liveEditRoute(song).route).toBe('none');
});
