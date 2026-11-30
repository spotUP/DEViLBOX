/**
 * A0-NUADE-ADDED-NOTE: a note typed on a row an Anders 0land event holds splits the event (insertAnders0landNote: the grown
 * pattern goes to the end of the mdt chunk, the msm chunk moves up). nuade plays the grown module: the edited voice is the
 * same as the original's up to the typed row and differs from it on; a voice that does not play the edited pattern is
 * untouched; the reload shows the note on its row.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAnders0landFile, readAnders0landGrid } from '@lib/import/formats/Anders0landParser';
import { exportAnders0land } from '@/lib/export/Anders0landExporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { NuadeHeadless } from '../nuadeHeadless';

const NAME = 'primemover 07.hot';
const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/anders-oland', NAME)));
const SR = 48000;
const ab = (d: Uint8Array) => d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) as ArrayBuffer;

async function render(data: Uint8Array): Promise<Float32Array[]> {
  const n = await NuadeHeadless.create(SR);
  n.reinit();
  n.open(data, NAME, 'andersoland');
  expect(n.start(n.defaultSubsong)).toBe(true);
  const out = n.render(SR * 20, true).voices;
  n.close();
  return out;
}

describe('a note on a held Anders 0land row is heard from its row on and survives export and reload', () => {
  it('splits the event, plays in nuade, reloads with the note', async () => {
    const song = await parseAnders0landFile(ab(raw), NAME);
    const grid = readAnders0landGrid(raw)!;
    // The first voice-0 event that holds at least two rows, inside the first pattern; the note goes on its second row.
    const ev = grid.voices[0].find((e) => e.noteAt >= 0 && e.length >= 2 && e.step + 1 < 64)!;
    expect(ev, 'an event that holds a row').toBeDefined();
    const row = ev.step + 1;
    const cells = song.patterns[0].channels[0].rows;
    expect(cells[row].note).toBe(0);
    const note = cells[ev.step].note + 2;
    setGridBaseline(baselineOf(song.patterns));
    cells[row] = { ...cells[row], note };
    const out = await exportAnders0land(song);
    setGridBaseline(null);
    expect(out.warnings).toEqual([]);
    expect(out.data.length).toBeGreaterThan(raw.length);

    const back = await parseAnders0landFile(ab(out.data), NAME);
    expect(back.patterns[0].channels[0].rows[row].note).toBe(note);
    expect(back.patterns[0].channels[0].rows[ev.step].note).toBe(cells[ev.step].note);

    const a = await render(raw);
    const b = await render(out.data);
    const first = b.map((vb, v) => { for (let i = 0; i < vb.length; i++) if (a[v][i] !== vb[i]) return i; return -1; });
    const rowFrame = Math.round((row * grid.speed * SR) / 50);
    console.log('A0 added note: row', row, 'step frame', rowFrame, 'first differing frame per voice', JSON.stringify(first));
    expect(first[0]).toBeGreaterThanOrEqual(rowFrame - SR / 50);
    expect(first[0]).toBeLessThan(rowFrame + 2 * grid.speed * SR / 50);
    for (let v = 1; v < 4; v++) if (!grid.voices[v].some((e) => e.pattern === ev.pattern)) expect(first[v]).toBe(-1);
  });
});
