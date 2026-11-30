/**
 * Fashion Tracker (.ex) and David Hanney (.dh): an effect edit in the grid reaches the exported file.
 * exporterEditRoundtrip covers note edits only; this gives a note cell of a real song a new effect (the only fixtures
 * carry no effect bytes at all, so there is no existing effect to change), exports, and checks that only that cell's bytes moved, the re-parsed grid reads the new effect back, and an
 * unedited export is the source byte for byte.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { getCellFileOffset } from '@/engine/uade/UADEPatternEncoder';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { parseFashionTrackerFile } from '@lib/import/formats/FashionTrackerParser';
import { parseDavidHanneyFile } from '@lib/import/formats/DavidHanneyParser';
import { exportFashionTracker } from '../FashionTrackerExporter';
import { exportDavidHanney } from '../DavidHanneyExporter';

interface Case {
  name: string;
  file: string;
  parse: (b: ArrayBuffer, n: string) => TrackerSong;
  exp: (s: TrackerSong) => Promise<{ data: Uint8Array }>;
  /** A different, non-zero effect for the edited cell (the format's effect field width). */
  bump: (effTyp: number, eff: number) => [number, number];
}

const CASES: Case[] = [
  { name: 'Fashion Tracker', file: 'public/data/songs/fashion-tracker/ivory tover ii.ex', parse: parseFashionTrackerFile, exp: exportFashionTracker,
    bump: (t, e) => [t, (e + 0x11) & 0xff] },
  { name: 'David Hanney', file: 'public/data/songs/david-hanney/tearaway_thomas.dh', parse: parseDavidHanneyFile, exp: exportDavidHanney,
    bump: (t, e) => [t, (e + 1) & 0x0f] },
];

function load(c: Case): { raw: Uint8Array; song: TrackerSong } {
  const raw = new Uint8Array(readFileSync(join(process.cwd(), c.file)));
  const name = c.file.split('/').pop()!;
  return { raw, song: c.parse(raw.slice().buffer, name) };
}

afterEach(() => setGridBaseline(null));

describe.each(CASES)('$name effect edit round trip', (c) => {
  it('unedited export is the source byte for byte', async () => {
    const { raw, song } = load(c);
    setGridBaseline(baselineOf(song.patterns));
    const out = (await c.exp(song)).data;
    expect(out.length).toBe(raw.length);
    expect(out.every((b, i) => b === raw[i])).toBe(true);
  });

  it('an edited effect is written into its cell and nowhere else', async () => {
    const { raw, song } = load(c);
    const layout = song.uadePatternLayout!;
    setGridBaseline(baselineOf(song.patterns));
    let at: [number, number, number] | undefined;
    for (let p = 0; p < song.patterns.length && !at; p++)
      for (let ch = 0; ch < song.patterns[p].channels.length && !at; ch++)
        song.patterns[p].channels[ch].rows.forEach((cell, r) => {
          if (!at && cell.note > 0 && getCellFileOffset(layout, p, r, ch) > 0) at = [p, r, ch];
        });
    expect(at, 'the song has an editable note cell').toBeTruthy();
    const [p, r, ch] = at!;
    const cell = song.patterns[p].channels[ch].rows[r];
    const [effTyp, eff] = c.bump(cell.effTyp, cell.eff);
    song.patterns[p].channels[ch].rows[r] = { ...cell, effTyp, eff };

    const out = (await c.exp(song)).data;
    expect(out.length).toBe(raw.length);
    const off = getCellFileOffset(layout, p, r, ch);
    const moved = [...out.keys()].filter((i) => out[i] !== raw[i]);
    expect(moved.length).toBeGreaterThan(0);
    expect(moved.every((i) => i >= off && i < off + layout.bytesPerCell), `changed bytes ${moved} outside cell @${off}`).toBe(true);

    const back = c.parse(out.slice().buffer, 'x').patterns[p].channels[ch].rows[r];
    expect([back.effTyp, back.eff, back.note, back.instrument]).toEqual([effTyp, eff, cell.note, cell.instrument]);
  });
});
