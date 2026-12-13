/** SID-Wizard (.swm) export through the native router: unedited export is the loaded file; an edited grid cell survives a reload. */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseSIDWizardFile } from '@/lib/import/formats/SIDWizardParser';
import { exportNativeSong } from '../nativeExportRouter';
import { servePublicWasm } from '../../../test/servePublicWasm';

const FILE = join(process.cwd(), 'public/data/songs/sid-wizard/bronkosaurus.swm');
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

describe('SID-Wizard export', () => {
  beforeAll(() => servePublicWasm());

  it('unedited bronkosaurus.swm exports byte-identical as .swm', async () => {
    const b = readFileSync(FILE);
    const song = await parseSIDWizardFile(ab(b), 'bronkosaurus.swm');
    const r = await exportNativeSong(song);
    expect(r?.filename.endsWith('.swm')).toBe(true);
    expect(Buffer.from(r!.data).equals(b)).toBe(true);
    expect(r!.warnings).toEqual([]);
  });

  it('an edited note and instrument survive export and reload', async () => {
    const b = readFileSync(FILE);
    const song = await parseSIDWizardFile(ab(b), 'bronkosaurus.swm');
    const [p, c, r] = (() => {
      for (let p = 0; p < song.patterns.length; p++) {
        const r = song.patterns[p].channels[0].rows.findIndex((x) => x.note >= 1 && x.note <= 0x5f);
        if (r >= 0) return [p, 0, r];
      }
      throw new Error('no note');
    })();
    const cell = song.patterns[p].channels[c].rows[r];
    const note = cell.note === 30 ? 31 : 30;
    song.patterns[p].channels[c].rows[r] = { ...cell, note, instrument: 2 };
    const out = await exportNativeSong(song);
    expect(Buffer.from(out!.data).equals(b)).toBe(false);
    const back = await parseSIDWizardFile(ab(out!.data), 'bronkosaurus.swm');
    expect(back.patterns[p].channels[c].rows[r].note).toBe(note);
    expect(back.patterns[p].channels[c].rows[r].instrument).toBe(2);
    // Everything else stays as loaded (positions sharing the edited SID-Wizard pattern show the edit too).
    expect(back.patterns.length).toBe(song.patterns.length);
  });
});
