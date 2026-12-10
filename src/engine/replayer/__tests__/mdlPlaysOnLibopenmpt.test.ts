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
