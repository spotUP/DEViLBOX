/**
 * Future Composer BSI (newtek.bsi) is editable: the grid holds the note bytes nuade's replayer starts, an unedited export is
 * byte-identical, an edited note changes only its pattern byte and reloads as the new note.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseFCBSIFile } from '@/lib/import/formats/FCBSIParser';
import { exportFCBSI } from '@/lib/export/FCBSIExporter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import { encodeStoredCell } from '@/engine/uade/UADEPatternEncoder';
import { fcBsiWalk } from '@/engine/nuade/nuadeFcBsiWalk';
import { populatePatternsFromChipRAM } from '@/engine/uade/UADEChipRAMPatternReader';
import type { UADEChipEditor } from '@/engine/uade/UADEChipEditor';
import { useTrackerStore } from '@/stores/useTrackerStore';

const NAME = 'newtek.bsi';
const raw = readFileSync(`public/data/songs/future-composer-bsi/${NAME}`);
const bytes = new Uint8Array(raw);
const load = async () => (await parseFCBSIFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, NAME))!;
const diffAt = (a: Uint8Array, b: Uint8Array) => a.reduce<number[]>((l, v, k) => (v !== b[k] ? [...l, k] : l), []);

describe('Future Composer BSI grid and export', () => {
  it('grid time is audio time: row = 6 ticks, no Fxx, each note on its tick row with EDx for its offset', async () => {
    const song = await load();
    const w = (await fcBsiWalk(bytes))!;
    const first = w.steps[0].tick;
    const last = w.steps[w.steps.length - 1];
    const speed = song.initialSpeed;
    expect(speed).toBe(6); // owner rule 2026-12-12: fixed 6 ticks a row, EDx for notes between rows
    const fxx = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.effTyp === 0x0f || r.effTyp2 === 0x0f)));
    expect(fxx).toEqual([]);
    expect(song.patterns.length * 64 * speed).toBeGreaterThanOrEqual(last.tick + last.ticks - first);
    expect((song.patterns.length - 1) * 64 * speed).toBeLessThan(last.tick + last.ticks - first);
    const seen = new Set<string>();
    for (const n of w.notes) {
      const r = Math.floor((n.tick - first) / speed), offset = (n.tick - first) % speed;
      if (seen.has(`${r}:${n.voice}`)) continue;
      seen.add(`${r}:${n.voice}`);
      const cell = song.patterns[Math.floor(r / 64)].channels[n.voice].rows[r % 64];
      expect(cell.note).not.toBe(0);
      expect([cell.effTyp, cell.eff]).toEqual(offset > 0 ? [0x0e, 0xd0 | offset] : [0, 0]);
    }
    const edx = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.effTyp === 0x0e && r.eff >> 4 === 0xd)));
    expect(edx.length).toBeGreaterThan(0);
    expect(edx.every((r) => (r.eff & 0x0f) >= 1 && (r.eff & 0x0f) < 6)).toBe(true);
  });

  it('every cell with a place encodes back to its file byte, and the grid has notes', async () => {
    const song = await load();
    const layout = song.uadePatternLayout!;
    expect(layout.formatId).toBe('fcBsi');
    let notes = 0;
    song.patterns.forEach((p, pat) => p.channels.forEach((c, ch) => c.rows.forEach((cell, row) => {
      const at = layout.getCellFileOffset!(pat, row, ch);
      if (at < 0) return;
      expect(encodeStoredCell(layout, pat, row, ch, cell, bytes.subarray(at, at + 1))?.[0]).toBe(bytes[at]);
      if (cell.note !== 0) notes++;
    })));
    expect(notes).toBeGreaterThan(0);
  });

  it('an unedited song exports byte-identical', async () => {
    const song = await load();
    setGridBaseline(baselineOf(song.patterns));
    const r = await exportFCBSI(song);
    expect(diffAt(r.data, bytes)).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it('an edited note changes only its byte and reloads', async () => {
    const song = await load();
    setGridBaseline(baselineOf(song.patterns));
    const layout = song.uadePatternLayout!;
    let hit: { pat: number; ch: number; row: number; at: number; note: number } | null = null;
    song.patterns.forEach((p, pat) => p.channels.forEach((c, ch) => c.rows.forEach((cell, row) => {
      // A note byte with room one semitone up (byte + transpose stays inside the period table).
      const at = layout.getCellFileOffset!(pat, row, ch);
      if (hit || cell.note === 0 || at < 0 || bytes[at] >= 0x20) return;
      hit = { pat, ch, row, at: layout.getCellFileOffset!(pat, row, ch), note: cell.note };
    })));
    expect(hit).not.toBeNull();
    const x = hit!;
    song.patterns[x.pat].channels[x.ch].rows[x.row].note = x.note + 1;
    const r = await exportFCBSI(song);
    expect(diffAt(r.data, bytes)).toEqual([x.at]);
    const re = (await parseFCBSIFile(r.data.slice().buffer as ArrayBuffer, NAME))!;
    expect(re.patterns[x.pat].channels[x.ch].rows[x.row].note).toBe(x.note + 1);
  });

  it('an unedited export reloads with the same cells', async () => {
    const song = await load();
    setGridBaseline(baselineOf(song.patterns));
    const r = await exportFCBSI(song);
    const re = (await parseFCBSIFile(r.data.slice().buffer as ArrayBuffer, NAME))!;
    expect(re.patterns).toEqual(song.patterns);
  });
});

// The chip RAM read on play start decodes only the note byte; it must not wipe the instrument the parser put in the cell.
describe('Future Composer BSI chip RAM read keeps the grid', () => {
  it('every cell keeps its note and instrument after populatePatternsFromChipRAM', async () => {
    const song = await load();
    useTrackerStore.getState().loadPatterns(song.patterns);
    const grid = () => useTrackerStore.getState().patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument, r.effTyp, r.eff])));
    const before = grid();
    const base = 0x1000;
    const editor = {
      getModuleBase: async () => base,
      readBytes: async (addr: number, len: number) => {
        const out = new Uint8Array(len);
        out.set(bytes.subarray(addr - base, Math.min(bytes.length, addr - base + len)));
        return out;
      },
    } as unknown as UADEChipEditor;
    const r = await populatePatternsFromChipRAM(editor, song.uadePatternLayout!, song.instruments.length);
    expect(r.nonEmptyCells).toBeGreaterThan(0);
    expect(before.flat(2).filter(([, ins]) => ins > 0).length).toBeGreaterThan(0);
    expect(grid()).toEqual(before);
  });
});
