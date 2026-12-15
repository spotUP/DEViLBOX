/**
 * MaxTrax New Song blank + native export round-trip through the product paths: parseModuleToSong opens the
 * template, the tracker grid edit goes through exportNativeSong (applyMaxTraxGridEdits + encodeMaxTrax), and the
 * exported file reopens with the typed note. A real song exports byte-identical when unedited.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseModuleToSong } from '@lib/import/parseModuleToSong';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { parseMaxTrax } from '@/lib/import/formats/maxtrax/maxtraxFormat';
import { useFormatStore } from '@/stores/useFormatStore';

const open = (path: string) => {
  const raw = readFileSync(join('public', path));
  return parseModuleToSong(new File([new Uint8Array(raw)], path.split('/').pop()!));
};
const noteCells = (song: Awaited<ReturnType<typeof open>>) =>
  song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).filter((r) => r.note > 0 && r.note < 97);

afterEach(() => useFormatStore.getState().setMaxTraxData(null));

describe('MaxTrax New Song and native export', () => {
  it('a real song exports byte-identical when unedited', async () => {
    const song = await open('data/songs/maxtrax/contraptionzack-march.mxtx');
    const out = await exportNativeSong(song);
    expect(Buffer.from(out!.data)).toEqual(readFileSync('public/data/songs/maxtrax/contraptionzack-march.mxtx'));
  });

  it('an edited note in a real song survives export and reopen', async () => {
    const song = await open('data/songs/maxtrax/contraptionzack-march.mxtx');
    const cell = song.patterns[0].channels[0].rows.find((r) => r.note > 0 && r.note < 97)!;
    cell.note = cell.note === 40 ? 41 : 40;
    const want = cell.note;
    const out = await exportNativeSong(song);
    expect(out!.warnings).toEqual([]);
    const reopened = await parseModuleToSong(new File([new Uint8Array(out!.data)], out!.filename));
    expect(reopened.patterns[0].channels[0].rows.some((r) => r.note === want)).toBe(true);
  });

  it('the blank opens with 4 voices, no notes, the sample bank kept', async () => {
    const song = await open('templates/maxtrax.mxtx');
    expect(song.numChannels).toBe(4);
    expect(noteCells(song)).toHaveLength(0);
    expect(song.instruments.some((i) => i.type === 'sample')).toBe(true);
  });

  it.each([0, 2])('a note typed on the blank in voice %i saves and reopens', async (voice) => {
    const song = await open('templates/maxtrax.mxtx');
    song.patterns[0].channels[voice].rows[4].note = 37;
    const out = await exportNativeSong(song);
    expect(out!.warnings).toEqual([]);
    expect(parseMaxTrax(out!.data).scores.flatMap((s) => s.events).filter((e) => e.command === 37)).toHaveLength(1);
    const reopened = await parseModuleToSong(new File([new Uint8Array(out!.data)], out!.filename));
    expect(noteCells(reopened).map((r) => r.note)).toEqual([37]);
  });
});
