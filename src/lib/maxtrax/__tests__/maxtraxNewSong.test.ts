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
import { patchAtEvents } from '@/lib/maxtrax/maxtraxGrid';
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

  it('the blank lists its bank instruments as 1, 2 (MAXTRAX-NEWSONG: not patch + 1 = 7, 12)', async () => {
    const song = await open('templates/maxtrax.mxtx');
    expect(song.instruments.filter((i) => i.type === 'sample').map((i) => i.id)).toEqual([1, 2]);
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

  it('the empty voices stay after a note is typed in voice 0, through export and reopen', async () => {
    const song = await open('templates/maxtrax.mxtx');
    song.patterns[0].channels[0].rows[0].note = 37;
    const out = await exportNativeSong(song);
    expect(out!.warnings).toEqual([]);
    const reopened = await parseModuleToSong(new File([new Uint8Array(out!.data)], out!.filename));
    expect(reopened.numChannels).toBe(4);
    expect(reopened.patterns[0].channels).toHaveLength(4);
    expect(reopened.patterns[0].channels[0].rows[0].note).toBe(37);
    // typing into another voice of the reopened song lands in that voice, not a new one
    reopened.patterns[0].channels[3].rows[2].note = 40;
    const again = await exportNativeSong(reopened);
    const third = await parseModuleToSong(new File([new Uint8Array(again!.data)], again!.filename));
    expect(third.patterns[0].channels).toHaveLength(4);
    expect(third.patterns[0].channels[3].rows[2].note).toBe(40);
  });

  it('a note typed in voice 2 stays in voice 2 through export, reopen and a second edit', async () => {
    const song = await open('templates/maxtrax.mxtx');
    song.patterns[0].channels[2].rows[4].note = 37;
    const out = await exportNativeSong(song);
    const reopened = await parseModuleToSong(new File([new Uint8Array(out!.data)], out!.filename));
    const at = (s: typeof song) => s.patterns[0].channels.map((c) => c.rows.flatMap((r, i) => (r.note > 0 && r.note < 97 ? [`${i}:${r.note}`] : [])));
    expect(at(reopened)).toEqual([[], [], ['4:37'], []]);
    reopened.patterns[0].channels[0].rows[1].note = 40;
    const again = await exportNativeSong(reopened);
    const third = await parseModuleToSong(new File([new Uint8Array(again!.data)], again!.filename));
    expect(at(third)).toEqual([['1:40'], [], ['4:37'], []]);
  });

  it('a note typed on the blank in voice 1 with no instrument plays patch 6, not an empty patch', async () => {
    // The bank holds samples 6 and 11 only; the blank's tick-0 program changes put voices 1-4 on patch 6.
    const song = await open('templates/maxtrax.mxtx');
    expect(noteCells(song)).toHaveLength(0);
    song.patterns[0].channels[0].rows[4].note = 37;
    const out = await exportNativeSong(song);
    expect(out!.warnings).toEqual([]);
    const score = parseMaxTrax(out!.data).scores[0];
    const at = score.events.findIndex((e) => e.command === 37);
    expect(patchAtEvents(score)[at]).toBe(6);
    const reopened = await parseModuleToSong(new File([new Uint8Array(out!.data)], out!.filename));
    expect(noteCells(reopened).map((r) => r.instrument)).toEqual([1]); // patch 6 = bank instrument 1;
  });

  it('a note shows the patch of its channel: channel n starts on patch n (max.asm InitMusic)', async () => {
    // contraptionzack-march has no program change; its notes sit on MIDI channels 6 and 11, the bank's samples 6 and 11.
    const song = await open('data/songs/maxtrax/contraptionzack-march.mxtx');
    const ids = new Set(noteCells(song).map((r) => r.instrument));
    expect([...ids].sort((a, b) => a - b)).toEqual([1, 2]); // patches 6, 11 = bank instruments 1, 2;
  });
});
