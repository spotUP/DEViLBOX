/**
 * Owner rule 2026-12-01: the grid shows what HivelyTracker shows. The track editor shows the TYPED step note; the
 * per-position transpose lives in the position list and is applied only at play time (engine, PatternAccessor).
 * Before the fix hivelyStepToCell folded `step.note + pos.transpose[ch]` into every cell.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseHivelyFile } from '../HivelyParser';
import { exportAsHively } from '@/lib/export/HivelyExporter';

const FILES = ['public/data/songs/ahx/amanda.ahx', 'public/data/songs/hivelytracker/hexplosion.hvl'];

describe('Hively grid shows the typed track note, not the transposed pitch', () => {
  for (const f of FILES) {
    it(`${f}: every cell holds the typed step note and save is byte-exact`, async () => {
      const b = readFileSync(f);
      const bytes = new Uint8Array(b);
      const song = parseHivelyFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, f);
      const native = song.hivelyNative!;
      let transposedSteps = 0;
      native.positions.forEach((pos, p) => {
        for (let ch = 0; ch < native.channels; ch++) {
          const steps = native.tracks[pos.track[ch]]?.steps ?? [];
          steps.forEach((s, r) => {
            if (s.note < 1 || s.note > 60) return;
            if (pos.transpose[ch]) transposedSteps++;
            expect(song.patterns[p].channels[ch].rows[r].note, `pos ${p} ch ${ch} row ${r}`).toBe(s.note);
          });
        }
      });
      expect(transposedSteps, 'fixture must carry a non-zero position transpose on a note').toBeGreaterThan(0);
      const out = new Uint8Array(await exportAsHively(song, { format: f.endsWith('.ahx') ? 'ahx' : 'hvl' }).data.arrayBuffer());
      expect(out.length).toBe(bytes.length);
      expect(Buffer.from(out).equals(Buffer.from(bytes))).toBe(true);
    });
  }
});
