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
import { decodeMaxTraxSamples, parseMaxTrax } from '@/lib/import/formats/maxtrax/maxtraxFormat';
import { keyboardPeriod } from '@/engine/keyboardPeriod';
import { deriveGrid, patchAtEvents, shownNoteCells } from '@/lib/maxtrax/maxtraxGrid';
import { midiToNoteValue, noteValueName } from '@/lib/tracker/noteValue';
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

  it('names a note by its MIDI number, as SMUS does: 45 is A-2, and its key plays the period the player uses', async () => {
    const song = await open('data/songs/maxtrax/antmusic.mxtx');
    const raw = parseMaxTrax(readFileSync('public/data/songs/maxtrax/antmusic.mxtx'));
    const score = raw.scores.find((s) => s.events.some((e) => e.command >= 1 && e.command < 0x80))!;
    const numbers = new Map<string, number>();
    for (const c of deriveGrid(score, 24).noteCells) {
      const key = `${c.column}:${c.row}`;
      if (c.kind === 'noteOn' && !numbers.has(key)) numbers.set(key, c.pitch);
    }
    expect(numbers.size).toBeGreaterThan(100);
    const shown = [...numbers].map(([key]) => { const [c, r] = key.split(':').map(Number); return song.patterns[r >> 6].channels[c].rows[r & 63].note; });
    expect(shown).toEqual([...numbers.values()].map((n) => midiToNoteValue(n)));
    expect(noteValueName(midiToNoteValue(45))).toBe('A-2');
    // max.asm CalcNote: log2(period) * 65536 = 654711 - (number - 45 + tune / 24) * 5461
    decodeMaxTraxSamples(raw).forEach((smp, i) => {
      const inst = song.instruments[i];
      for (const number of [45, 57, 64]) {
        const key = keyboardPeriod(inst.metadata!.modPlayback, noteValueName(midiToNoteValue(number))!, true, undefined, inst.sample!.detune)!;
        const player = 2 ** ((654711 - (number - 45 + smp.tune / 24) * 5461) / 65536);
        expect(Math.abs(1200 * Math.log2(key / player))).toBeLessThan(10);
      }
    });
    const out = await exportNativeSong(song);
    expect(Buffer.from(out!.data).equals(readFileSync('public/data/songs/maxtrax/antmusic.mxtx'))).toBe(true);
  });

  it('a note is shown, not the end of the note before it, when both fall on one row', () => {
    const at = (startTime: number, stopTime: number, command: number) => ({ command, data: 0xf0, startTime, stopTime });
    // 45 ends on row 1, where 47 starts and ends; 47 ends before 48 starts on row 2.
    const { noteCells } = deriveGrid({ events: [at(0, 24, 45), at(30, 6, 47), at(20, 24, 48)] }, 24);
    const shown = shownNoteCells(noteCells);
    expect([0, 1, 2, 3].map((r) => [shown.get(`0:${r}`)?.kind, shown.get(`0:${r}`)?.pitch])).toEqual([['noteOn', 45], ['noteOn', 47], ['noteOn', 48], ['noteOff', 48]]);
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
    expect(parseMaxTrax(out!.data).scores.flatMap((s) => s.events).filter((e) => e.command === 48)).toHaveLength(1);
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
    const at = score.events.findIndex((e) => e.command === 48);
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
