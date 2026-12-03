/**
 * A JamCracker cell holds speed, arpeggio, vibrato and portamento in separate bytes at once (jamcracker.c NoteField), while the
 * grid shows one of them. Typing a note into such a cell must keep every other stored byte of that cell and of the module.
 * bartmanintro.jam (pattern 4 row 0: speed 0x80 + porta 0x80) and living on video.jam (11 cells) carry such cells; neither is in
 * the repo, so a real freehand-spreadtro.jam note cell with a speed byte gets a vibrato and a porta byte set here.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseJamCrackerFile } from '@/lib/import/formats/JamCrackerParser';
import { exportAsJamCracker } from '@/lib/export/JamCrackerExporter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import { getCellFileOffset } from '@/engine/uade/UADEPatternEncoder';

const orig = new Uint8Array(readFileSync('public/data/songs/jamcracker/freehand-spreadtro.jam'));
const load = async (b: Uint8Array) => {
  const song = await parseJamCrackerFile(b.slice().buffer as ArrayBuffer, 'freehand-spreadtro.jam');
  setGridBaseline(baselineOf(song.patterns));
  return song;
};
const save = async (s: Awaited<ReturnType<typeof load>>) => new Uint8Array(await (await exportAsJamCracker(s)).data.arrayBuffer());

describe('JamCracker multi-field cell', () => {
  it('keeps the hidden effect bytes of a cell a note is typed into', async () => {
    const probe = await load(orig);
    const layout = probe.uadePatternLayout!;
    let at: { p: number; ch: number; r: number; off: number } | null = null;
    probe.patterns.forEach((pat, p) => pat.channels.forEach((c, ch) => c.rows.forEach((cell, r) => {
      const off = getCellFileOffset(layout, p, r, ch);
      if (!at && cell.note > 0 && cell.note !== 25 && orig[off + 2] !== 0) at = { p, ch, r, off };
    })));
    const e = at!;
    expect(e).not.toBeNull();

    const raw = orig.slice();
    raw[e.off + 4] = 0x23; // vibrato, hidden behind the speed byte the grid shows
    raw[e.off + 7] = 0x05; // portamento, hidden too
    expect(await save(await load(raw))).toEqual(raw);

    const song = await load(raw);
    song.patterns[e.p].channels[e.ch].rows[e.r].note = 25; // typed C-2 (JamCracker note index 13)
    const out = await save(song);
    expect(out.length).toBe(raw.length);
    expect(out[e.off]).toBe(13);
    const want = raw.slice();
    want[e.off] = 13;
    expect(Array.from(out.subarray(e.off, e.off + 8))).toEqual(Array.from(want.subarray(e.off, e.off + 8)));
    expect(out).toEqual(want);
  });
});
