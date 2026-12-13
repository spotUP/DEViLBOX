/**
 * Row 355 EDIT-SILENT-MOD-EXPORT: a note typed on a blank row of apb.dw (David Whittaker) was lost on export. The split
 * grows the track, a grown track was appended to the end of the module, and apb.dw is 45810 bytes: past the 32 KiB a
 * 16-bit position-list pointer reaches, so the edit came back as a warning and the file as it was. The samples are the
 * module's tail and the player finds them through one lea displacement, so the grown track now goes in front of them and
 * that displacement moves up. The edit survives export + reload, the original player (UADE) plays the result, and an
 * unedited export stays byte-exact.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { installDwNodeFetch } from '@/lib/import/__tests__/helpers/dwNodeFetch';
import { parseAs } from '@/lib/export/__tests__/exporterHarness.shared';
import { exportDavidWhittaker } from '@/lib/export/DavidWhittakerExporter';
import { paulaEventStream, eventsOfVoice } from './gridOracle';

const FILE = 'public/data/songs/david-whittaker/apb.dw';
const G1 = 20;   // C-0 = 1

let restoreFetch = () => {};
beforeAll(() => { restoreFetch = installDwNodeFetch(); });
afterAll(() => restoreFetch());

describe('David Whittaker: a grown track past 16-bit pointer reach', { timeout: 120000 }, () => {
  it('apb.dw: G-1 instrument 2 on pattern 0 voice 1 row 1 survives export + reload; the original player plays it', async () => {
    const bytes = new Uint8Array(readFileSync(resolve(process.cwd(), FILE)));
    expect(bytes.length, 'the module is past 32 KiB (sentinel)').toBeGreaterThan(0x8000);

    const plain = await exportDavidWhittaker(await parseAs('apb.dw', bytes));
    expect(plain.warnings).toEqual([]);
    expect(new Uint8Array(await plain.data.arrayBuffer()), 'unedited export is byte-exact').toEqual(bytes);

    const song = await parseAs('apb.dw', bytes);
    const cell = song.patterns[0].channels[0].rows[1];
    expect(cell.note, 'row 1 is blank before the edit').toBe(0);
    cell.note = G1; cell.instrument = 2;
    const ex = await exportDavidWhittaker(song);
    expect(ex.warnings).toEqual([]);
    const out = new Uint8Array(await ex.data.arrayBuffer());
    expect(out.length).toBeGreaterThan(bytes.length);

    const back = (await parseAs('apb.dw', out)).patterns[0].channels[0].rows[1];
    expect({ note: back.note, instrument: back.instrument }, 'the edit reads back').toEqual({ note: G1, instrument: 2 });

    // The original player: every voice writes the same Paula registers in the same order; values differ only by the
    // samples' move (a sample pointer) or on the edited voice. The edited voice's extra note costs the player CPU time,
    // which moves a later write over the edge of its 10 ms chunk: one chunk either way is the same player tick.
    const shift = out.length - bytes.length;
    const was = await paulaEventStream(bytes, 'apb.dw');
    const now = await paulaEventStream(out, 'apb.dw');
    expect(was.length, 'the player ran (sentinel)').toBeGreaterThan(50);
    const changed: number[] = [];
    for (let v = 0; v < 4; v++) {
      const a = eventsOfVoice(was, v), b = eventsOfVoice(now, v);
      const same = a.length === b.length && a.every((e, i) => {
        const [ca, ra, va] = e.split(':').map(Number), [cb, rb, vb] = b[i].split(':').map(Number);
        return Math.abs(ca - cb) <= 1 && ra === rb && (va === vb || vb - va === shift);
      });
      if (!same) changed.push(v);
    }
    expect(changed.length, `only the edited voice plays differently: ${changed.join(',')}`).toBe(1);
  });
});
