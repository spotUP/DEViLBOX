/**
 * A song playing on nuade holds its module in nuadeFileData (playOnNuade drops uadeEditableFileData). Its descriptor
 * exporter reads uadeEditableFileData, so it runs on the song the app's export resolves (resolveNativeExportSong), which
 * puts the module back. The editability census called the exporter on the raw song: Dave Lowe, Sean Conran and Ben
 * Daglish SID failed with "needs the module the song was loaded from" (census 2026-12-12).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDaveLoweNewFile } from '@lib/import/formats/DaveLoweNewParser';
import { playOnNuade } from '@lib/import/parsers/withNuade';
import { resolveNativeExportSong } from '../nativeExportRouter';
import { exportDaveLowe } from '../DaveLoweExporter';

describe('descriptor export of a song on nuade', () => {
  it('exports the Dave Lowe module byte-exact from the resolved export song', async () => {
    const raw = readFileSync(path.resolve(__dirname, '../../../../public/data/songs/dave-lowe-new/Dave Lowe/balrog.dln'));
    const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
    const song = playOnNuade(parseDaveLoweNewFile(buf, 'balrog.dln'), 'davelowe', buf, 'balrog.dln');
    expect(song.uadeEditableFileData).toBeUndefined();
    const resolved = await resolveNativeExportSong(song);
    if (!resolved || resolved === 'cinter') throw new Error('no export song');
    const out = await exportDaveLowe(resolved);
    expect(Buffer.from(out.data).equals(raw)).toBe(true);
  });
});
