/**
 * Mark II (astarrsonix.mk2) is editable: the grid is a step reading of the row table, the row table and every played
 * sequence encode back to their file bytes, an unedited export is byte-identical, and an edited note cell changes
 * exactly the note byte that played it, through the export router the live edit uses.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseMarkIIFile, identifyMarkII } from '@/lib/import/formats/MarkIIParser';
import { exportMarkII } from '@/lib/export/MarkIIExporter';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { encodeRobHubbardPattern } from '@/engine/uade/encoders/RobHubbardEncoder';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import { sharedCellEdits } from '@/lib/song/sharedCellEdits';

const NAME = 'astarrsonix.mk2';
const raw = readFileSync(`public/data/songs/mark-ii/${NAME}`);
const bytes = new Uint8Array(raw);
const load = () => parseMarkIIFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, NAME);
const diffAt = (a: Uint8Array, b: Uint8Array) => a.reduce<number[]>((l, v, k) => (v !== b[k] ? [...l, k] : l), []);

describe('Mark II grid and export', () => {
  it('recognises the player version', () => {
    const v = identifyMarkII(bytes);
    expect(v).not.toBeNull();
    expect(v!.holdsNote).toBe(true);
  });

  it('the row table and every played sequence encode back to their file bytes', () => {
    const layout = load().uadeVariableLayout!;
    expect(layout.formatId).toBe('markII');
    expect(layout.numFilePatterns).toBe(200);
    layout.blockRows!.forEach((rows, i) => {
      const addr = layout.filePatternAddrs[i];
      const size = layout.filePatternSizes[i];
      expect(Array.from(encodeRobHubbardPattern(rows))).toEqual(Array.from(bytes.subarray(addr, addr + size)));
    });
  });

  it('note cells name note bytes', () => {
    const song = load();
    const nb = song.uadeVariableLayout!.noteBytes!;
    expect(nb.length).toBeGreaterThan(100);
    for (const n of nb) {
      expect(song.patterns[n.pattern].channels[n.channel].rows[n.row].note).toBe(n.note);
      if (n.note > 0) expect(bytes[n.offset]).toBeLessThan(0x80);
    }
  });

  it('an unedited song exports byte-identical', async () => {
    const song = load();
    setGridBaseline(baselineOf(song.patterns));
    const r = await exportMarkII(song);
    expect(diffAt(r.data, bytes)).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it('an edited note is written to its step and the blank steps that carry it on, through the export router, and reloads', async () => {
    const song = load();
    setGridBaseline(baselineOf(song.patterns));
    const nbs = song.uadeVariableLayout!.noteBytes!;
    const cellOf = (n: { pattern: number; channel: number; row: number }) => song.patterns[n.pattern].channels[n.channel].rows[n.row];
    // A note of a sequence played once, with a blank step behind it.
    const i = nbs.findIndex((y, k) => y.note > 0 && y.note < 40 && nbs[k + 1]?.offset === y.offset + 4 && nbs[k + 1].note === 0 && nbs[k + 1].row > 0
      && nbs.filter((z) => z.offset === y.offset).length === 1);
    expect(i).toBeGreaterThanOrEqual(0);
    const x = nbs[i];
    const held: number[] = [x.offset];
    for (let k = i + 1; nbs[k].row > 0 && nbs[k].note === 0; k++) held.push(nbs[k].offset);
    cellOf(x).note = x.note + 1;
    const out = await exportNativeSong(song, {});
    expect(out).not.toBeNull();
    const data = out!.data instanceof Blob ? new Uint8Array(await out!.data.arrayBuffer()) : new Uint8Array(out!.data as unknown as Uint8Array);
    expect(diffAt(data, bytes)).toEqual(held);
    for (const at of held) expect(data[at]).toBe(bytes[at] + 1);
    const re = parseMarkIIFile(data.slice().buffer as ArrayBuffer, NAME);
    expect(re.patterns).toEqual(song.patterns);
  });

  it('a note typed on a blank step shows in every play of its sequence, whatever the transpose, and reloads', async () => {
    const song = load();
    setGridBaseline(baselineOf(song.patterns));
    const layout = song.uadeVariableLayout!;
    const nbs = layout.noteBytes!;
    const TYPED = 25; // C-2
    const transpose = (n: { pattern: number; channel: number; row: number }) => layout.playTranspose!(n.pattern, n.row, n.channel);
    const x = nbs.find((y) => y.note === 0 && y.row > 0 && nbs.some((z) => z.offset === y.offset && transpose(z) !== transpose(y)))!;
    expect(x, 'a shared blank step under two transposes').toBeDefined();
    const before = structuredClone(song.patterns[x.pattern]);
    Object.assign(song.patterns[x.pattern].channels[x.channel].rows[x.row], { note: TYPED, instrument: 1 });
    const links = sharedCellEdits(layout, x.pattern, before, song.patterns[x.pattern], song.patterns);
    expect(links.length).toBe(nbs.filter((z) => z.offset === x.offset).length - 1);
    for (const e of links) {
      expect(e.values).toEqual({ note: TYPED, instrument: 1 });
      Object.assign(song.patterns[e.pattern].channels[e.channel].rows[e.row], e.values);
    }
    const r = await exportMarkII(song);
    expect(r.warnings).toEqual([]);
    expect(r.data[x.offset]).toBe(TYPED - 1);
    expect(r.data[x.offset + 2] & 1).toBe(0);
    const re = parseMarkIIFile(r.data.slice().buffer as ArrayBuffer, NAME);
    for (const c of [{ ...x, values: { note: TYPED, instrument: 1 } }, ...links]) {
      expect(re.patterns[c.pattern].channels[c.channel].rows[c.row]).toMatchObject(c.values);
    }
  });
});
