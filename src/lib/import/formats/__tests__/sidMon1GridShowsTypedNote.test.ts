/**
 * SidMon 1 grid shows the TYPED note (owner rule 2026-12-01): a cell holds the row's note byte as SidMon's editor
 * shows it, never the note plus the track transpose. The transpose stays in the track list and the sidmon1 WASM
 * player adds it at play time. Unedited export stays byte-exact.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseSidMon1File } from '../SidMon1Parser';
import { exportSidMon1 } from '@/lib/export/SidMon1Exporter';

const FILES = ['anarchy.sid1', 'myfunnymazea.sid'];

describe('SidMon 1 grid shows the typed note', () => {
  for (const name of FILES) {
    it(`${name}: every note cell equals its stored note byte, export is byte-exact`, async () => {
      const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/sidmon-1', name)));
      const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
      const song = parseSidMon1File(buf, name);
      const layout = song.uadePatternLayout!;
      let checked = 0;
      for (let p = 0; p < song.patterns.length; p++) {
        for (let ch = 0; ch < song.patterns[p].channels.length; ch++) {
          const rows = song.patterns[p].channels[ch].rows;
          for (let r = 0; r < rows.length; r++) {
            const cell = rows[r];
            if (!cell.note || cell.note >= 97) continue;
            const off = layout.getCellFileOffset!(p, r, ch);
            if (off < 0) continue;
            expect(cell.note, `pattern ${p} ch ${ch} row ${r}`).toBe(layout.decodeCell!(raw.subarray(off, off + 5)).note);
            checked++;
          }
        }
      }
      expect(checked).toBeGreaterThan(0);
      const out = await exportSidMon1(song);
      const bytes = new Uint8Array(await (out.data as Blob).arrayBuffer());
      expect(Buffer.compare(Buffer.from(bytes), Buffer.from(raw))).toBe(0);
    });
  }
});
