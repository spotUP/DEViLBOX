/** Zound Monitor typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseZoundMonitorFile } from '../ZoundMonitorParser';
import { exportZoundMonitor } from '@/lib/export/ZoundMonitorExporter';
import { sharedCellEdits } from '@/lib/song/sharedCellEdits';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Zound Monitor',
  song: 'zoundmonitor/sonjavanveen.sng',
  parse: (b, n) => parseZoundMonitorFile(asArrayBuffer(b), n),
  save: exportZoundMonitor,
  byteExact: true,
  // A part plays at every table row naming it; the editor writes all of them (propagateSharedCells), so must the test.
  linked: (song, p, before, after) => sharedCellEdits(song.uadePatternLayout!, p, before, after, song.patterns),
});

describe('Zound Monitor grid holds the typed note, the table adds stay play-time', () => {
  it('cell = stored part note/sample; cell + playTranspose = the note the player sounds', async () => {
    const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/zoundmonitor/sonjavanveen.sng')));
    const song = await parseZoundMonitorFile(asArrayBuffer(raw), 'sonjavanveen.sng');
    const layout = song.uadePatternLayout!;
    const tableStart = 5 + 16 * 54;
    const partStart = tableStart + (raw[0] + 1) * 16;
    let transposed = 0;
    song.patterns.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const tb = tableStart + p * 16 + c * 4;
      const off = partStart + Math.min(raw[tb], raw[1]) * 128 + r * 4;
      const zm = raw[off] & 0x3F, smp = raw[off + 1] >> 4, ctl = raw[off + 1] & 0x0F;
      if (zm >= 1 && zm <= 36) {
        expect(cell.note, `${p}:${c}:${r}`).toBe(zm + 12);
        // ZoundMonitor player: note + noteadd (clamped to 36) unless NO_NOTE_ADD.
        const heard = (ctl & 0x04) === 0 ? Math.min(zm + raw[tb + 3], 36) : zm;
        expect(Math.min(zm + layout.playTranspose!(p, r, c), 36)).toBe(heard);
        if (heard !== zm) transposed++;
      }
      if (smp > 0) {
        expect(cell.instrument).toBe(smp);
        const played = (ctl & 0x08) === 0 ? Math.min(smp + raw[tb + 2], 15) : smp;
        expect(Math.min(smp + layout.playInstrumentTranspose!(p, r, c), 15)).toBe(played);
      }
    })));
    expect(transposed, 'song uses noteadd').toBeGreaterThan(0);
  });
});
